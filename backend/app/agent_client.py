"""Control-plane client for remote node agents. Secrets only ever travel over an authenticated channel."""
from __future__ import annotations

import hashlib
import hmac
import ipaddress
import re
import ssl
from typing import Any
from urllib.parse import urlsplit

import httpx

_PIN_RE = re.compile(r"^sha256=([0-9a-f]{64})$")
_URL_MESSAGE = (
    "에이전트 URL은 https:// 주소여야 합니다. "
    "http://는 사설망 IP(예: WireGuard 내부 주소)에만 사용할 수 있습니다."
)


class AgentConnectionError(RuntimeError):
    """The agent could not be reached over a channel we trust."""


def _split_pin(url: str) -> tuple[str, str | None]:
    base, _, fragment = url.partition("#")
    match = _PIN_RE.match(fragment)
    return base.rstrip("/"), match.group(1) if match else None


def validate_agent_url(raw: str) -> str:
    """Accept https:// (optionally pinned with ``#sha256=<cert fingerprint>``) or http:// to a private IP."""
    url = raw.strip()
    base, _, fragment = url.partition("#")
    try:
        parts = urlsplit(base)
        host = parts.hostname or ""
        _ = parts.port
    except ValueError as exc:
        raise ValueError(_URL_MESSAGE) from exc
    if not host or parts.username or parts.password or parts.query or re.search(r"[\s\x00-\x1f]", url):
        raise ValueError(_URL_MESSAGE)
    if parts.scheme == "https":
        if fragment:
            fragment = fragment.lower().replace(":", "")
            if not _PIN_RE.match(fragment):
                raise ValueError("에이전트 인증서 지문은 #sha256=<64자리 16진수> 형식이어야 합니다.")
            return f"{base.rstrip('/')}#{fragment}"
        return base.rstrip("/")
    if parts.scheme == "http" and not fragment:
        try:
            if ipaddress.ip_address(host).is_private:
                return base.rstrip("/")
        except ValueError:
            pass
    raise ValueError(_URL_MESSAGE)


def _pinned_context(base_url: str, fingerprint: str) -> ssl.SSLContext:
    """Trust exactly one self-signed certificate, identified by its SHA-256 fingerprint."""
    parts = urlsplit(base_url)
    try:
        pem = ssl.get_server_certificate((parts.hostname or "", parts.port or 443), timeout=8.0)
    except (OSError, ValueError) as exc:
        raise AgentConnectionError("원격 노드 에이전트에 연결할 수 없습니다.") from exc
    actual = hashlib.sha256(ssl.PEM_cert_to_DER_cert(pem)).hexdigest()
    if not hmac.compare_digest(actual, fingerprint):
        raise AgentConnectionError("원격 노드의 인증서 지문이 등록된 값과 다릅니다. 연결을 중단했습니다.")
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    ctx.check_hostname = False  # identity comes from the pinned certificate, not its name
    ctx.verify_mode = ssl.CERT_REQUIRED
    ctx.load_verify_locations(cadata=pem)
    return ctx


class RemoteNodeAgentClient:
    """Communicates with secondary VPN nodes (e.g. Oracle Cloud Free Tier servers)."""

    def __init__(self, agent_url: str, agent_secret: str) -> None:
        self.base_url, self._fingerprint = _split_pin(validate_agent_url(agent_url))
        self.headers = {"X-Node-Secret": agent_secret}

    def _client(self, timeout: float = 8.0) -> httpx.Client:
        verify: ssl.SSLContext | bool = True
        if self._fingerprint:
            verify = _pinned_context(self.base_url, self._fingerprint)
        # trust_env=False: never hand the node secret to a proxy picked up from the environment
        return httpx.Client(timeout=timeout, verify=verify, trust_env=False)

    def get_info(self) -> dict[str, Any]:
        with self._client() as client:
            resp = client.get(f"{self.base_url}/agent/v1/info", headers=self.headers)
            resp.raise_for_status()
            return resp.json()

    def sync_peer(
        self,
        public_key: str,
        assigned_ip: str,
        label: str,
        old_public_key: str | None = None,
        preshared_key: str | None = None,
    ) -> str:
        with self._client() as client:
            if old_public_key and old_public_key != public_key:
                client.post(
                    f"{self.base_url}/agent/v1/peers/remove",
                    headers=self.headers,
                    json={"public_key": old_public_key},
                )
            payload: dict[str, Any] = {
                "public_key": public_key,
                "assigned_ip": assigned_ip,
                "device_label": label,
            }
            if preshared_key:
                payload["preshared_key"] = preshared_key
            resp = client.post(
                f"{self.base_url}/agent/v1/peers/sync",
                headers=self.headers,
                json=payload,
            )
            resp.raise_for_status()
            return resp.json()["server_public_key"]

    def remove_peer(self, public_key: str) -> None:
        with self._client() as client:
            resp = client.post(
                f"{self.base_url}/agent/v1/peers/remove",
                headers=self.headers,
                json={"public_key": public_key},
            )
            resp.raise_for_status()

    def reconcile(self, peers: list[dict[str, str]]) -> dict[str, int]:
        """Send the full peer list so the node matches the control plane exactly."""
        payload = {
            "peers": [
                {
                    "public_key": p["public_key"],
                    "assigned_ip": p["assigned_ip"],
                    "device_label": p["label"],
                    "preshared_key": p.get("preshared_key") or None,
                }
                for p in peers
            ]
        }
        with self._client(timeout=20.0) as client:
            resp = client.post(f"{self.base_url}/agent/v1/peers/reconcile", headers=self.headers, json=payload)
            resp.raise_for_status()
            return resp.json()
