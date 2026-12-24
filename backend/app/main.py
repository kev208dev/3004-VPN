"""FastAPI Central Control Plane for 삼천포(3004) VPN. Remote nodes run ``app.agent`` instead."""
from __future__ import annotations

import ipaddress
import logging
import os
import re
import subprocess
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

import httpx
from fastapi import BackgroundTasks, Depends, FastAPI, Header, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .agent_client import AgentConnectionError, RemoteNodeAgentClient
from .auth import (
    InMemoryRateLimiter,
    create_jwt,
    decode_jwt,
    generate_invite_code,
    get_or_create_secret,
    hash_password,
    verify_password,
)
from .db import ControlPlaneDB, utc_now_iso
from .schemas import (
    AuthResponse,
    BootstrapRequest,
    ChangePasswordRequest,
    ConnectRequest,
    ConnectResponse,
    CreateInviteRequest,
    CreateNodeRequest,
    DeleteAccountRequest,
    LoginRequest,
    NodeOut,
    RegisterRequest,
    UpdateUserRoleRequest,
    UserOut,
)
from .wireguard_driver import LocalWireGuardDriver

logger = logging.getLogger("vpn3004")


def _default_data_dir() -> Path:
    env_dir = os.environ.get("VPN3004_DATA_DIR")
    if env_dir:
        return Path(env_dir)
    sys_dir = Path("/opt/3004-vpn/data")
    if getattr(os, "geteuid", lambda: -1)() == 0 or os.access("/opt", os.W_OK):
        return sys_dir
    return Path(__file__).resolve().parent.parent / "data"


def create_app(data_dir: Path | None = None, wg_conf_path: Path | None = None) -> FastAPI:
    resolved_dir = Path(data_dir) if data_dir is not None else _default_data_dir()
    db = ControlPlaneDB(resolved_dir)
    jwt_secret = get_or_create_secret(resolved_dir)
    wg_driver = LocalWireGuardDriver(
        interface=os.environ.get("VPN3004_IFACE", "wg0"),
        wg_conf_path=wg_conf_path,
    )

    enable_docs = os.environ.get("VPN3004_ENABLE_DOCS") == "1"
    app = FastAPI(
        title="삼천포(3004) VPN Control Plane API",
        version="1.0.0",
        description="Multi-node WireGuard VPN Backend for Windows, macOS, Android, and iOS clients",
        docs_url="/docs" if enable_docs else None,
        redoc_url="/redoc" if enable_docs else None,
        openapi_url="/openapi.json" if enable_docs else None,
    )

    cors_env = os.environ.get("VPN3004_CORS_ORIGINS", "*").strip()
    allowed_origins = [o.strip() for o in cors_env.split(",") if o.strip()] or ["*"]
    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "Accept"],
    )

    @app.middleware("http")
    async def add_security_headers(request: Request, call_next: Any) -> Any:
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        if request.url.path.startswith("/api/v1/auth/") or request.url.path == "/api/v1/connect":
            response.headers["Cache-Control"] = "no-store"
        return response

    rate_limiter = InMemoryRateLimiter()
    app.state.db = db
    app.state.jwt_secret = jwt_secret
    app.state.wg_driver = wg_driver
    app.state.rate_limiter = rate_limiter

    trusted_proxies = {
        p.strip()
        for p in os.environ.get("VPN3004_TRUSTED_PROXIES", "127.0.0.1,::1").split(",")
        if p.strip()
    }

    def _client_ip(request: Request) -> str:
        """Client address for rate limiting. Forwarding headers count only when a trusted proxy sent them.

        The tunnel on this host appends the real client as the last X-Forwarded-For entry; anything
        before it, and cf-connecting-ip on other tunnels, can be forged by the client.
        """
        peer = request.client.host if request.client else "unknown"
        if peer not in trusted_proxies:
            return peer
        last_hop = request.headers.get("x-forwarded-for", "").split(",")[-1].strip()
        try:
            return str(ipaddress.ip_address(last_hop))
        except ValueError:
            return peer

    def _format_wait(seconds: int) -> str:
        if seconds >= 60:
            mins = (seconds + 59) // 60
            return f"약 {mins}분"
        return f"{seconds}초"

    def _check_rate_limit(key: str, limit: int, window_sec: int, action: str) -> None:
        _raise_if_limited(rate_limiter.retry_after(key, limit, window_sec), action)

    def _count_attempt(rules: list[tuple[str, int, int]], action: str) -> None:
        _raise_if_limited(rate_limiter.acquire(rules), action)

    def _raise_if_limited(wait: int | None, action: str) -> None:
        if wait is not None:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"{action} 시도가 너무 많습니다. {_format_wait(wait)} 후 다시 시도해 주세요.",
                headers={"Retry-After": str(wait)},
            )

    def _issue_user_token(row: Any) -> str:
        return create_jwt(
            {"sub": row["id"], "role": row["role"], "tv": int(row["token_version"])},
            jwt_secret,
        )

    def _row_to_user(row: Any) -> UserOut:
        return UserOut(
            id=row["id"],
            username=row["username"],
            role=row["role"],
            enabled=bool(row["enabled"]),
            created_at=row["created_at"],
        )

    def get_current_user(authorization: str | None = Header(default=None)) -> dict[str, Any]:
        if not authorization or not authorization.lower().startswith("bearer "):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="로그인이 필요합니다.")
        token = authorization.split(" ", 1)[1].strip()
        try:
            payload = decode_jwt(token, jwt_secret)
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc

        with db.conn() as c:
            row = c.execute("SELECT * FROM users WHERE id = ?", (payload.get("sub"),)).fetchone()
            if not row or not row["enabled"]:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="비활성화되었거나 존재하지 않는 계정입니다.")
            token_ver = int(payload.get("tv", 1))
            if token_ver != int(row["token_version"]):
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="비밀번호 또는 보안 설정이 변경되어 세션이 만료되었습니다. 다시 로그인해 주세요.",
                )
            return dict(row)

    def require_admin(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
        if user["role"] != "admin":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="관리자 권한이 필요합니다.")
        return user

    @app.get("/")
    def index() -> dict[str, str]:
        info = {"service": "삼천포(3004) VPN API", "version": "1.0.0"}
        if enable_docs:
            info["docs"] = "/docs"
        return info

    @app.get("/api/v1/health")
    def health() -> dict[str, Any]:
        with db.conn() as c:
            user_count = c.execute("SELECT COUNT(*) AS cnt FROM users").fetchone()["cnt"]
        return {
            "status": "ok",
            "service": "3004-VPN",
            "bootstrap_required": user_count == 0,
            "ts": int(time.time() * 1000),
        }

    @app.get("/api/v1/ping")
    def ping() -> dict[str, Any]:
        return {"pong": True, "ts": int(time.time() * 1000)}

    @app.get("/api/v1/my-ip")
    def my_ip(request: Request) -> dict[str, str]:
        return {"ip": _client_ip(request)}

    @app.post("/api/v1/auth/bootstrap", response_model=AuthResponse)
    def bootstrap_admin(req: BootstrapRequest, request: Request) -> AuthResponse:
        ip = _client_ip(request)
        _count_attempt([(f"bootstrap:{ip}", 5, 600)], action="초기 관리자 설정")
        with db.conn() as c:
            cnt = c.execute("SELECT COUNT(*) AS cnt FROM users").fetchone()["cnt"]
            if cnt > 0:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="이미 초기 관리자가 설정되어 있습니다.")
            now = utc_now_iso()
            cur = c.execute(
                "INSERT INTO users (username, password_hash, role, enabled, created_at) VALUES (?, ?, 'admin', 1, ?)",
                (req.username, hash_password(req.password), now),
            )
            row = c.execute("SELECT * FROM users WHERE id = ?", (cur.lastrowid,)).fetchone()
        token = _issue_user_token(row)
        return AuthResponse(access_token=token, user=_row_to_user(row))

    @app.post("/api/v1/auth/register", response_model=AuthResponse)
    def register(req: RegisterRequest, request: Request) -> AuthResponse:
        ip = _client_ip(request)
        _count_attempt([(f"register:{ip}", 5, 600)], action="회원가입")
        code = req.invite_code.strip().upper()
        with db.conn() as c:
            inv = c.execute("SELECT * FROM invites WHERE code = ?", (code,)).fetchone()
            if not inv or inv["used_count"] >= inv["max_uses"]:
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="유효하지 않거나 이미 사용 만료된 초대코드입니다.")
            if c.execute("SELECT 1 FROM users WHERE username = ?", (req.username,)).fetchone():
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="이미 사용 중인 아이디입니다.")

            now = utc_now_iso()
            cur = c.execute(
                "INSERT INTO users (username, password_hash, role, enabled, created_at) VALUES (?, ?, 'member', 1, ?)",
                (req.username, hash_password(req.password), now),
            )
            c.execute("UPDATE invites SET used_count = used_count + 1 WHERE id = ?", (inv["id"],))
            row = c.execute("SELECT * FROM users WHERE id = ?", (cur.lastrowid,)).fetchone()

        token = _issue_user_token(row)
        return AuthResponse(access_token=token, user=_row_to_user(row))

    @app.post("/api/v1/auth/login", response_model=AuthResponse)
    def login(req: LoginRequest, request: Request) -> AuthResponse:
        ip = _client_ip(request)
        account = req.username.strip().lower()
        pair_key = f"login:{ip}:{account}"
        ip_key = f"login-ip:{ip}"
        acct_key = f"login-acct:{account}"  # catches guessing spread over many addresses
        _count_attempt([(pair_key, 5, 300), (ip_key, 20, 300), (acct_key, 30, 900)], action="로그인")

        with db.conn() as c:
            row = c.execute("SELECT * FROM users WHERE username = ?", (req.username,)).fetchone()
        if not row or not verify_password(req.password, row["password_hash"]):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="아이디 또는 비밀번호가 올바르지 않습니다.")
        if not row["enabled"]:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="관리자에 의해 정지된 계정입니다.")

        rate_limiter.reset(pair_key)
        rate_limiter.forgive(ip_key)
        rate_limiter.forgive(acct_key)
        token = _issue_user_token(row)
        return AuthResponse(access_token=token, user=_row_to_user(row))

    @app.post("/api/v1/auth/change-password")
    def change_password(
        req: ChangePasswordRequest,
        user: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        pw_key = f"chgpw:{user['id']}"
        _check_rate_limit(pw_key, limit=5, window_sec=600, action="비밀번호 변경")
        if not verify_password(req.current_password, user["password_hash"]):
            rate_limiter.record(pw_key, window_sec=600)
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="현재 비밀번호가 일치하지 않습니다.")
        rate_limiter.reset(pw_key)
        with db.conn() as c:
            c.execute(
                "UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?",
                (hash_password(req.new_password), user["id"]),
            )
            row = c.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()
        new_token = _issue_user_token(row)
        return {"ok": True, "access_token": new_token}

    @app.get("/api/v1/me")
    def get_me(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
        with db.conn() as c:
            devices = [
                dict(r)
                for r in c.execute(
                    "SELECT id, node_id, device_uid, device_name, platform, assigned_ip, mode, enabled, updated_at "
                    "FROM devices WHERE user_id = ? ORDER BY id DESC",
                    (user["id"],),
                )
            ]
        return {"user": _row_to_user(user), "devices": devices}

    peer_locks: dict[str, threading.Lock] = {}
    peer_locks_guard = threading.Lock()

    @contextmanager
    def _peer_lock(*node_ids: str) -> Iterator[None]:
        """Keep a node's peers and their DB rows in step, so a full resync never works from a stale list."""
        with db.conn() as c:
            known = {r["id"] for r in c.execute("SELECT id FROM nodes")}
        with peer_locks_guard:
            locks = [peer_locks.setdefault(n, threading.Lock()) for n in sorted(set(node_ids) & known)]
        for lock in locks:
            lock.acquire()
        try:
            yield
        finally:
            for lock in reversed(locks):
                lock.release()

    def _device_node_id(device_id: int) -> str:
        with db.conn() as c:
            row = c.execute("SELECT node_id FROM devices WHERE id = ?", (device_id,)).fetchone()
        return row["node_id"] if row else ""

    @app.exception_handler(httpx.HTTPError)
    @app.exception_handler(AgentConnectionError)
    def _remote_node_failed(_: Request, exc: Exception) -> JSONResponse:
        logger.warning("remote node agent request failed: %s", exc)
        detail = str(exc) if isinstance(exc, AgentConnectionError) else "원격 노드 에이전트와 통신하지 못했습니다."
        return JSONResponse(status_code=status.HTTP_502_BAD_GATEWAY, content={"detail": detail})

    def _perform_delete_account(
        req: DeleteAccountRequest,
        user: dict[str, Any],
    ) -> dict[str, Any]:
        del_key = f"delacct:{user['id']}"
        _check_rate_limit(del_key, limit=5, window_sec=600, action="계정 삭제")
        if not verify_password(req.password, user["password_hash"]):
            rate_limiter.record(del_key, window_sec=600)
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="비밀번호가 일치하지 않습니다.",
            )
        rate_limiter.reset(del_key)

        with db.conn() as c:
            node_ids = [r["node_id"] for r in c.execute("SELECT node_id FROM devices WHERE user_id = ?", (user["id"],))]
        with _peer_lock(*node_ids), db.conn() as c:
            if user["role"] == "admin":
                other_users = c.execute(
                    "SELECT COUNT(*) AS cnt FROM users WHERE id != ?",
                    (user["id"],),
                ).fetchone()["cnt"]
                other_admins = c.execute(
                    "SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND enabled = 1 AND id != ?",
                    (user["id"],),
                ).fetchone()["cnt"]
                if other_users > 0 and other_admins == 0:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail="다른 사용자가 남아 있어 마지막 관리자 계정은 삭제할 수 없습니다. 먼저 다른 계정에 관리자 권한을 부여해 주세요.",
                    )

            dev_rows = c.execute(
                """
                SELECT d.public_key, n.is_local, n.agent_url, n.agent_secret
                FROM devices d
                JOIN nodes n ON n.id = d.node_id
                WHERE d.user_id = ?
                """,
                (user["id"],),
            ).fetchall()

            for row in dev_rows:
                try:
                    if row["is_local"]:
                        wg_driver.remove_peer(row["public_key"])
                    else:
                        RemoteNodeAgentClient(row["agent_url"], row["agent_secret"]).remove_peer(row["public_key"])
                except Exception:
                    pass

            c.execute("UPDATE invites SET created_by = NULL WHERE created_by = ?", (user["id"],))
            c.execute("DELETE FROM users WHERE id = ?", (user["id"],))

        return {"deleted": True, "username": user["username"]}

    @app.delete("/api/v1/me")
    def delete_me(
        req: DeleteAccountRequest,
        user: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        return _perform_delete_account(req, user)

    @app.post("/api/v1/auth/delete-account")
    def delete_account_post(
        req: DeleteAccountRequest,
        user: dict[str, Any] = Depends(get_current_user),
    ) -> dict[str, Any]:
        return _perform_delete_account(req, user)

    @app.get("/api/v1/my-devices")
    def list_my_devices(user: dict[str, Any] = Depends(get_current_user)) -> list[dict[str, Any]]:
        live_stats = wg_driver.get_live_stats()
        with db.conn() as c:
            rows = c.execute(
                """
                SELECT d.*, n.name AS node_name, n.region AS node_region, n.is_local
                FROM devices d
                JOIN nodes n ON n.id = d.node_id
                WHERE d.user_id = ?
                ORDER BY d.updated_at DESC, d.id DESC
                """,
                (user["id"],),
            ).fetchall()

        result: list[dict[str, Any]] = []
        for d in rows:
            st = live_stats.get(d["public_key"], {}) if d["is_local"] else {}
            result.append(
                {
                    "id": d["id"],
                    "node_id": d["node_id"],
                    "node_name": d["node_name"],
                    "node_region": d["node_region"],
                    "device_uid": d["device_uid"],
                    "device_name": d["device_name"],
                    "platform": d["platform"],
                    "assigned_ip": d["assigned_ip"],
                    "mode": d["mode"],
                    "enabled": bool(d["enabled"]),
                    "online": st.get("online", False) if d["enabled"] else False,
                    "handshake_ago_sec": st.get("handshake_ago_sec"),
                    "rx_bytes": st.get("rx_bytes", 0),
                    "tx_bytes": st.get("tx_bytes", 0),
                    "created_at": d["created_at"],
                    "updated_at": d["updated_at"],
                }
            )
        return result

    @app.delete("/api/v1/my-devices/{device_id}")
    def delete_my_device(device_id: int, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
        with _peer_lock(_device_node_id(device_id)), db.conn() as c:
            row = c.execute(
                """
                SELECT d.*, n.is_local, n.agent_url, n.agent_secret
                FROM devices d
                JOIN nodes n ON n.id = d.node_id
                WHERE d.id = ? AND d.user_id = ?
                """,
                (device_id, user["id"]),
            ).fetchone()
            if not row:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="해당 계정의 기기를 찾을 수 없습니다.")

            if row["is_local"]:
                wg_driver.remove_peer(row["public_key"])
            else:
                RemoteNodeAgentClient(row["agent_url"], row["agent_secret"]).remove_peer(row["public_key"])
            c.execute("DELETE FROM devices WHERE id = ? AND user_id = ?", (device_id, user["id"]))
        return {"id": device_id, "deleted": True}

    @app.get("/api/v1/nodes", response_model=list[NodeOut])
    def list_nodes(_: dict[str, Any] = Depends(get_current_user)) -> list[NodeOut]:
        with db.conn() as c:
            rows = c.execute("SELECT * FROM nodes WHERE enabled = 1 ORDER BY is_local DESC, created_at ASC").fetchall()
        result: list[NodeOut] = []
        for r in rows:
            ep = r["endpoint"]
            host, port_str = ep.rsplit(":", 1) if ":" in ep else (ep, "51820")
            result.append(
                NodeOut(
                    id=r["id"],
                    name=r["name"],
                    region=r["region"],
                    country_flag=r["country_flag"],
                    host=host,
                    port=int(port_str),
                    endpoint=ep,
                    subnet=r["subnet"],
                    is_local=bool(r["is_local"]),
                    enabled=bool(r["enabled"]),
                )
            )
        return result

    def _managed_peers(node_id: str) -> list[dict[str, str]]:
        with db.conn() as c:
            rows = c.execute(
                """
                SELECT d.public_key, d.preshared_key, d.assigned_ip, d.device_name, u.username
                FROM devices d
                JOIN users u ON u.id = d.user_id
                WHERE d.node_id = ? AND d.enabled = 1 AND u.enabled = 1
                ORDER BY d.id ASC
                """,
                (node_id,),
            ).fetchall()
        return [
            {
                "public_key": r["public_key"],
                "preshared_key": r["preshared_key"] or "",
                "assigned_ip": r["assigned_ip"],
                "label": f"{r['username']}:{r['device_name']}",
            }
            for r in rows
        ]

    def _reconcile_local_node() -> dict[str, int]:
        with db.conn() as c:
            node_id = c.execute("SELECT id FROM nodes WHERE is_local = 1").fetchone()["id"]
        with _peer_lock(node_id):
            return wg_driver.reconcile_authoritative_peers(_managed_peers(node_id))

    def _reconcile_remote_nodes() -> dict[str, int]:
        """Resend each remote node its full peer list, so a rebuilt or restarted node recovers."""
        with db.conn() as c:
            nodes = c.execute("SELECT * FROM nodes WHERE is_local = 0 AND enabled = 1").fetchall()
        result = {"remote_synced": 0, "remote_failed": 0}
        for node in nodes:
            try:
                with _peer_lock(node["id"]):
                    RemoteNodeAgentClient(node["agent_url"], node["agent_secret"]).reconcile(_managed_peers(node["id"]))
                result["remote_synced"] += 1
            except Exception as exc:
                logger.warning("could not resync remote node %s: %s", node["id"], exc)
                result["remote_failed"] += 1
        return result

    # Purge any legacy raw unmanaged peers on startup so 3004-VPN exclusively manages wg0
    _reconcile_local_node()
    # Remote nodes can be slow or offline, so they must not delay startup
    threading.Thread(target=_reconcile_remote_nodes, name="remote-resync", daemon=True).start()

    def _allocate_ip_for_node(c: Any, node_row: Any) -> str:
        net = ipaddress.ip_network(node_row["subnet"], strict=False)
        used = {node_row["server_ip"]}
        used.update(
            r["assigned_ip"]
            for r in c.execute("SELECT assigned_ip FROM devices WHERE node_id = ?", (node_row["id"],))
        )

        for host in net.hosts():
            ip_str = str(host)
            if ip_str not in used:
                return ip_str
        raise HTTPException(status_code=status.HTTP_507_INSUFFICIENT_STORAGE, detail="해당 노드에 남는 VPN IP가 없습니다.")

    @app.post("/api/v1/connect", response_model=ConnectResponse)
    def connect_device(
        req: ConnectRequest,
        background_tasks: BackgroundTasks,
        user: dict[str, Any] = Depends(get_current_user),
    ) -> ConnectResponse:
        with _peer_lock(req.node_id), db.conn() as c:
            node = c.execute("SELECT * FROM nodes WHERE id = ? AND enabled = 1", (req.node_id,)).fetchone()
            if not node:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="선택한 VPN 노드를 찾을 수 없습니다.")

            existing = c.execute(
                "SELECT * FROM devices WHERE user_id = ? AND node_id = ? AND device_uid = ?",
                (user["id"], node["id"], req.device_uid),
            ).fetchone()

            if existing and not existing["enabled"]:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="관리자에 의해 사용이 일시 정지된 기기입니다.")

            assigned_ip = existing["assigned_ip"] if existing else _allocate_ip_for_node(c, node)
            old_pub = existing["public_key"] if existing else None
            psk = (existing["preshared_key"] if existing and existing["preshared_key"] else None) or wg_driver.generate_preshared_key()

            if req.client_public_key:
                priv_key = None
                pub_key = req.client_public_key.strip()
            else:
                priv_key, pub_key = wg_driver.generate_keypair()

            label = f"{user['username']}:{req.device_name}"
            if node["is_local"]:
                # IMPORTANT: Never remove old_pub synchronously before the HTTP response is flushed over wg0!
                wg_driver.upsert_peer(
                    pub_key,
                    assigned_ip,
                    label=label,
                    old_public_key=None,
                    preshared_key=psk,
                )
                server_pub = wg_driver.get_server_public_key()
                if old_pub and old_pub != pub_key:
                    def _deferred_remove(stale_key: str) -> None:
                        time.sleep(2.5)
                        wg_driver.remove_peer(stale_key)

                    background_tasks.add_task(_deferred_remove, old_pub)
            else:
                agent = RemoteNodeAgentClient(node["agent_url"], node["agent_secret"])
                server_pub = agent.sync_peer(
                    pub_key,
                    assigned_ip,
                    label=label,
                    old_public_key=old_pub,
                    preshared_key=psk,
                )

            now = utc_now_iso()
            if existing:
                c.execute(
                    """
                    UPDATE devices
                    SET device_name = ?, platform = ?, public_key = ?, preshared_key = ?, mode = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (req.device_name, req.platform, pub_key, psk, req.mode, now, existing["id"]),
                )
                device_id = existing["id"]
            else:
                cur = c.execute(
                    """
                    INSERT INTO devices (
                        user_id, node_id, device_uid, device_name, platform,
                        assigned_ip, public_key, preshared_key, mode, enabled, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
                    """,
                    (
                        user["id"],
                        node["id"],
                        req.device_uid,
                        req.device_name,
                        req.platform,
                        assigned_ip,
                        pub_key,
                        psk,
                        req.mode,
                        now,
                        now,
                    ),
                )
                device_id = int(cur.lastrowid)

        allowed_ips = "0.0.0.0/0, ::/0" if req.mode == "full" else node["subnet"]
        dns_line = f"DNS = {node['dns']}\n" if req.mode == "full" else ""
        priv_placeholder = priv_key or "<CLIENT_LOCAL_PRIVATE_KEY>"
        config_text = (
            f"# 삼천포(3004) VPN | {node['name']} ({node['region']}) | {req.device_name}\n"
            f"[Interface]\n"
            f"PrivateKey = {priv_placeholder}\n"
            f"Address = {assigned_ip}/32\n"
            f"{dns_line}\n"
            f"[Peer]\n"
            f"PublicKey = {server_pub}\n"
            f"PresharedKey = {psk}\n"
            f"Endpoint = {node['endpoint']}\n"
            f"AllowedIPs = {allowed_ips}\n"
            f"PersistentKeepalive = 25\n"
        )
        return ConnectResponse(
            device_id=device_id,
            node_id=node["id"],
            node_name=node["name"],
            region=node["region"],
            assigned_ip=assigned_ip,
            dns=node["dns"],
            endpoint=node["endpoint"],
            server_public_key=server_pub,
            allowed_ips=allowed_ips,
            client_private_key=priv_key,
            client_public_key=pub_key,
            preshared_key=psk,
            config=config_text,
        )

    # ---------------- Admin Endpoints ---------------- #

    _TUNNEL_URL_RE = re.compile(r"https://[a-zA-Z0-9.-]+\.(?:trycloudflare\.com|lhr\.life)")

    def _get_onboarding_tunnel_state() -> dict[str, Any]:
        if os.environ.get("VPN3004_MOCK_WG") == "1":
            return {"active": False, "url": None}
        try:
            st = subprocess.run(
                ["systemctl", "is-active", "3004-vpn-tunnel.service"],
                capture_output=True,
                text=True,
                timeout=2,
            )
            active = st.returncode == 0 and st.stdout.strip() == "active"
            if not active:
                return {"active": False, "url": None}
            logs = subprocess.run(
                ["journalctl", "-u", "3004-vpn-tunnel.service", "-b", "-n", "100", "--no-pager"],
                capture_output=True,
                text=True,
                timeout=3,
            )
            matches = _TUNNEL_URL_RE.findall(logs.stdout or "")
            return {"active": True, "url": matches[-1] if matches else None}
        except Exception:
            return {"active": False, "url": None}

    @app.post("/api/v1/admin/tunnel/restart")
    def admin_restart_onboarding_tunnel(_: dict[str, Any] = Depends(require_admin)) -> dict[str, Any]:
        if os.environ.get("VPN3004_MOCK_WG") == "1":
            return {"active": True, "url": "https://mock-onboarding-tunnel.trycloudflare.com"}
        unit_path = Path("/etc/systemd/system/3004-vpn-tunnel.service")
        cf_bin = "/usr/bin/cloudflared" if Path("/usr/bin/cloudflared").exists() else "/usr/local/bin/cloudflared"
        if Path(cf_bin).exists():
            unit_path.write_text(
                "[Unit]\n"
                "Description=External HTTPS Onboarding Tunnel for 3004-VPN API\n"
                "After=3004-vpn-api.service\n"
                "Wants=3004-vpn-api.service\n\n"
                "[Service]\n"
                "Type=simple\n"
                f"ExecStart={cf_bin} tunnel --no-autoupdate --url http://127.0.0.1:8000\n"
                "Restart=always\n"
                "RestartSec=5\n\n"
                "[Install]\n"
                "WantedBy=multi-user.target\n",
                encoding="utf-8",
            )
            subprocess.run(["systemctl", "daemon-reload"], check=False, timeout=5)
            subprocess.run(["systemctl", "enable", "3004-vpn-tunnel.service"], check=False, timeout=5)
            subprocess.run(["systemctl", "restart", "3004-vpn-tunnel.service"], check=False, timeout=8)
            for _ in range(10):
                time.sleep(0.5)
                cur = _get_onboarding_tunnel_state()
                if cur["active"] and cur["url"]:
                    return cur

        # Automatic fallback to OpenSSH localhost.run HTTPS tunnel when trycloudflare hits HTTP 429!
        unit_path.write_text(
            "[Unit]\n"
            "Description=External HTTPS Onboarding Tunnel (localhost.run) for 3004-VPN API\n"
            "After=3004-vpn-api.service\n"
            "Wants=3004-vpn-api.service\n\n"
            "[Service]\n"
            "Type=simple\n"
            "ExecStart=/usr/bin/ssh -T -o StrictHostKeyChecking=accept-new -o ExitOnForwardFailure=yes -o ServerAliveInterval=25 -R 80:127.0.0.1:8000 nokey@localhost.run\n"
            "Restart=always\n"
            "RestartSec=5\n\n"
            "[Install]\n"
            "WantedBy=multi-user.target\n",
            encoding="utf-8",
        )
        subprocess.run(["systemctl", "daemon-reload"], check=False, timeout=5)
        subprocess.run(["systemctl", "enable", "3004-vpn-tunnel.service"], check=False, timeout=5)
        subprocess.run(["systemctl", "restart", "3004-vpn-tunnel.service"], check=False, timeout=8)
        for _ in range(12):
            time.sleep(0.5)
            cur = _get_onboarding_tunnel_state()
            if cur["active"] and cur["url"]:
                return cur
        return _get_onboarding_tunnel_state()

    @app.get("/api/v1/admin/overview")
    def admin_overview(_: dict[str, Any] = Depends(require_admin)) -> dict[str, Any]:
        live_stats = wg_driver.get_live_stats()
        with db.conn() as c:
            users = [_row_to_user(r).model_dump() for r in c.execute("SELECT * FROM users ORDER BY id ASC")]
            invites = [dict(r) for r in c.execute("SELECT * FROM invites ORDER BY id DESC")]
            nodes = [
                {
                    "id": r["id"],
                    "name": r["name"],
                    "region": r["region"],
                    "country_flag": r["country_flag"],
                    "endpoint": r["endpoint"],
                    "subnet": r["subnet"],
                    "is_local": bool(r["is_local"]),
                    "enabled": bool(r["enabled"]),
                }
                for r in c.execute("SELECT * FROM nodes ORDER BY is_local DESC, created_at ASC")
            ]
            dev_rows = c.execute(
                """
                SELECT d.*, u.username, n.name AS node_name, n.is_local
                FROM devices d
                JOIN users u ON u.id = d.user_id
                JOIN nodes n ON n.id = d.node_id
                ORDER BY d.id DESC
                """
            ).fetchall()

        devices = []
        for d in dev_rows:
            st = live_stats.get(d["public_key"], {}) if d["is_local"] else {}
            devices.append(
                {
                    "id": d["id"],
                    "username": d["username"],
                    "node_id": d["node_id"],
                    "node_name": d["node_name"],
                    "device_name": d["device_name"],
                    "platform": d["platform"],
                    "assigned_ip": d["assigned_ip"],
                    "mode": d["mode"],
                    "enabled": bool(d["enabled"]),
                    "online": st.get("online", False) if d["enabled"] else False,
                    "handshake_ago_sec": st.get("handshake_ago_sec"),
                    "rx_bytes": st.get("rx_bytes", 0),
                    "tx_bytes": st.get("tx_bytes", 0),
                    "updated_at": d["updated_at"],
                }
            )
        return {
            "users": users,
            "invites": invites,
            "nodes": nodes,
            "devices": devices,
            "onboarding_tunnel": _get_onboarding_tunnel_state(),
        }

    @app.post("/api/v1/admin/users/{user_id}/role")
    def admin_update_user_role(
        user_id: int,
        req: UpdateUserRoleRequest,
        admin: dict[str, Any] = Depends(require_admin),
    ) -> dict[str, Any]:
        if user_id == admin["id"] and req.role != "admin":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="본인 계정의 관리자 권한은 해제할 수 없습니다.",
            )
        with db.conn() as c:
            row = c.execute("SELECT id, username, role FROM users WHERE id = ?", (user_id,)).fetchone()
            if not row:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="사용자를 찾을 수 없습니다.")
            c.execute("UPDATE users SET role = ? WHERE id = ?", (req.role, user_id))
        return {"id": user_id, "username": row["username"], "role": req.role}

    @app.post("/api/v1/admin/invites")
    def admin_create_invite(
        req: CreateInviteRequest,
        admin: dict[str, Any] = Depends(require_admin),
    ) -> dict[str, Any]:
        code = generate_invite_code()
        now = utc_now_iso()
        with db.conn() as c:
            c.execute(
                "INSERT INTO invites (code, memo, max_uses, used_count, created_by, created_at) VALUES (?, ?, ?, 0, ?, ?)",
                (code, req.memo.strip(), req.max_uses, admin["id"], now),
            )
        return {"code": code, "memo": req.memo.strip(), "max_uses": req.max_uses, "used_count": 0, "created_at": now}

    @app.post("/api/v1/admin/devices/{device_id}/toggle")
    def admin_toggle_device(device_id: int, _: dict[str, Any] = Depends(require_admin)) -> dict[str, Any]:
        with _peer_lock(_device_node_id(device_id)), db.conn() as c:
            row = c.execute(
                """
                SELECT d.*, u.username, n.is_local, n.agent_url, n.agent_secret
                FROM devices d
                JOIN users u ON u.id = d.user_id
                JOIN nodes n ON n.id = d.node_id
                WHERE d.id = ?
                """,
                (device_id,),
            ).fetchone()
            if not row:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="기기를 찾을 수 없습니다.")

            new_enabled = 0 if row["enabled"] else 1
            label = f"{row['username']}:{row['device_name']}"
            psk = row["preshared_key"] or None
            if row["is_local"]:
                if new_enabled:
                    wg_driver.upsert_peer(row["public_key"], row["assigned_ip"], label=label, preshared_key=psk)
                else:
                    wg_driver.remove_peer(row["public_key"])
            else:
                agent = RemoteNodeAgentClient(row["agent_url"], row["agent_secret"])
                if new_enabled:
                    agent.sync_peer(row["public_key"], row["assigned_ip"], label=label, preshared_key=psk)
                else:
                    agent.remove_peer(row["public_key"])

            c.execute("UPDATE devices SET enabled = ?, updated_at = ? WHERE id = ?", (new_enabled, utc_now_iso(), device_id))
        return {"id": device_id, "enabled": bool(new_enabled)}

    @app.delete("/api/v1/admin/devices/{device_id}")
    def admin_delete_device(device_id: int, _: dict[str, Any] = Depends(require_admin)) -> dict[str, Any]:
        with _peer_lock(_device_node_id(device_id)), db.conn() as c:
            row = c.execute(
                """
                SELECT d.*, n.is_local, n.agent_url, n.agent_secret
                FROM devices d
                JOIN nodes n ON n.id = d.node_id
                WHERE d.id = ?
                """,
                (device_id,),
            ).fetchone()
            if not row:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="기기를 찾을 수 없습니다.")

            if row["is_local"]:
                wg_driver.remove_peer(row["public_key"])
            else:
                RemoteNodeAgentClient(row["agent_url"], row["agent_secret"]).remove_peer(row["public_key"])
            c.execute("DELETE FROM devices WHERE id = ?", (device_id,))
        return {"id": device_id, "deleted": True}

    @app.post("/api/v1/admin/reconcile")
    def admin_reconcile_peers(_: dict[str, Any] = Depends(require_admin)) -> dict[str, int]:
        return {**_reconcile_local_node(), **_reconcile_remote_nodes()}

    @app.post("/api/v1/admin/nodes")
    def admin_add_node(req: CreateNodeRequest, _: dict[str, Any] = Depends(require_admin)) -> dict[str, Any]:
        now = utc_now_iso()
        with db.conn() as c:
            if c.execute("SELECT 1 FROM nodes WHERE id = ?", (req.id,)).fetchone():
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="이미 존재하는 노드 ID입니다.")
            c.execute(
                """
                INSERT INTO nodes (
                    id, name, region, country_flag, endpoint, subnet, server_ip, dns,
                    is_local, agent_url, agent_secret, enabled, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 1, ?)
                """,
                (
                    req.id,
                    req.name,
                    req.region.upper(),
                    req.country_flag,
                    req.endpoint,
                    req.subnet,
                    req.server_ip,
                    req.dns,
                    req.agent_url,
                    req.agent_secret,
                    now,
                ),
            )
        return {"id": req.id, "name": req.name, "region": req.region.upper()}

    return app


app = create_app()
