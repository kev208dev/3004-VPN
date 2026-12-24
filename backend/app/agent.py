"""Standalone peer agent for remote 3004-VPN nodes (e.g. Oracle Cloud).

Deliberately separate from ``app.main``: a remote node has no user database, no login and no
bootstrap endpoint. It only applies peer changes sent by the control plane, and it never purges
peers on its own at startup because the control plane is the single source of truth.
"""
from __future__ import annotations

import hmac
import os
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException, status

from .schemas import AgentReconcileRequest, AgentRemovePeerRequest, AgentSyncPeerRequest
from .wireguard_driver import LocalWireGuardDriver

MIN_SECRET_LENGTH = 24


def create_agent_app(secret: str | None = None, wg_conf_path: Path | None = None) -> FastAPI:
    expected = (secret if secret is not None else os.environ.get("VPN3004_AGENT_SECRET", "")).strip()
    if len(expected) < MIN_SECRET_LENGTH:
        raise RuntimeError(f"VPN3004_AGENT_SECRET must be at least {MIN_SECRET_LENGTH} characters")

    wg_driver = LocalWireGuardDriver(
        interface=os.environ.get("VPN3004_IFACE", "wg0"),
        wg_conf_path=wg_conf_path,
    )
    wg_driver.ensure_pmtu_clamping()

    def verify_agent_secret(x_node_secret: str | None = Header(default=None)) -> None:
        if not x_node_secret or not hmac.compare_digest(
            x_node_secret.encode("utf-8"), expected.encode("utf-8")
        ):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="유효하지 않은 노드 시크릿입니다.")

    app = FastAPI(
        title="3004 VPN Node Agent",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        dependencies=[Depends(verify_agent_secret)],
    )

    @app.get("/agent/v1/info")
    def agent_info() -> dict[str, Any]:
        return {"server_public_key": wg_driver.get_server_public_key(), "stats": wg_driver.get_live_stats()}

    @app.post("/agent/v1/peers/sync")
    def agent_sync_peer(req: AgentSyncPeerRequest) -> dict[str, str]:
        wg_driver.upsert_peer(
            req.public_key,
            req.assigned_ip,
            label=req.device_label,
            preshared_key=req.preshared_key,
        )
        return {"status": "ok", "server_public_key": wg_driver.get_server_public_key()}

    @app.post("/agent/v1/peers/remove")
    def agent_remove_peer(req: AgentRemovePeerRequest) -> dict[str, str]:
        wg_driver.remove_peer(req.public_key)
        return {"status": "ok"}

    @app.post("/agent/v1/peers/reconcile")
    def agent_reconcile(req: AgentReconcileRequest) -> dict[str, int]:
        """Replace every peer with the full list held by the control plane."""
        return wg_driver.reconcile_authoritative_peers(
            [
                {
                    "public_key": p.public_key,
                    "preshared_key": p.preshared_key or "",
                    "assigned_ip": p.assigned_ip,
                    "label": p.device_label,
                }
                for p in req.peers
            ]
        )

    return app
