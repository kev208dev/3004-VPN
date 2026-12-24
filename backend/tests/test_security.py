"""Regression tests for the remote agent, its transport and login rate limiting."""
from __future__ import annotations

import base64
import hashlib
import os
import secrets
import socket
import ssl
import subprocess
import tempfile
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

os.environ["VPN3004_MOCK_WG"] = "1"

import uvicorn
from fastapi.testclient import TestClient

from app.agent import create_agent_app
from app.agent_client import AgentConnectionError, RemoteNodeAgentClient, validate_agent_url
from app.main import create_app

SECRET = "s" * 32
CONF = "[Interface]\nAddress = 10.77.0.1/24\nPrivateKey = K\n"


def wg_key() -> str:
    return base64.b64encode(secrets.token_bytes(32)).decode()


class TempDirCase(unittest.TestCase):
    def setUp(self) -> None:
        td = tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        self.root = Path(td.name)
        self.conf = self.root / "wg0.conf"
        self.conf.write_text(CONF, encoding="utf-8")

    def peer_count(self, conf: Path | None = None) -> int:
        return (conf or self.conf).read_text(encoding="utf-8").count("[Peer]")

    def serve(self, app: object, **kwargs: object) -> int:
        """Run an app on a real uvicorn server and return its port."""
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="error", **kwargs))
        thread = threading.Thread(target=server.run, daemon=True)
        thread.start()

        def stop() -> None:
            server.should_exit = True
            thread.join(10)

        self.addCleanup(stop)
        deadline = time.monotonic() + 10
        while not server.started and time.monotonic() < deadline:
            time.sleep(0.02)
        self.assertTrue(server.started)
        return port


class TestAgent(TempDirCase):
    def test_restart_keeps_peers(self) -> None:
        client = TestClient(create_agent_app(SECRET, self.conf))
        for i in range(3):
            res = client.post(
                "/agent/v1/peers/sync",
                headers={"X-Node-Secret": SECRET},
                json={"public_key": wg_key(), "assigned_ip": f"10.78.0.{i + 2}", "device_label": f"d{i}"},
            )
            self.assertEqual(res.status_code, 200)
        create_agent_app(SECRET, self.conf)
        self.assertEqual(self.peer_count(), 3)

    def test_exposes_only_authenticated_agent_routes(self) -> None:
        client = TestClient(create_agent_app(SECRET, self.conf))
        self.assertEqual(
            client.post("/api/v1/auth/bootstrap", json={"username": "evil", "password": "password123"}).status_code, 404
        )
        self.assertEqual(client.get("/docs").status_code, 404)
        for headers in ({}, {"X-Node-Secret": "wrong"}):
            self.assertEqual(client.get("/agent/v1/info", headers=headers).status_code, 401)
            self.assertEqual(
                client.post("/agent/v1/peers/reconcile", headers=headers, json={"peers": []}).status_code, 401
            )

    def test_refuses_weak_secret(self) -> None:
        for bad in ("", "short"):
            with self.assertRaises(RuntimeError):
                create_agent_app(bad, self.conf)

    def test_control_plane_has_no_agent_routes(self) -> None:
        client = TestClient(create_app(self.root / "data", self.conf))
        self.assertEqual(client.get("/agent/v1/info", headers={"X-Node-Secret": SECRET}).status_code, 404)


class TestAgentTransport(TempDirCase):
    def _tls_agent(self) -> tuple[str, str]:
        key, cert = self.root / "agent.key", self.root / "agent.crt"
        subprocess.run(
            ["openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes",
             "-days", "2", "-subj", "/CN=3004-vpn-agent", "-keyout", str(key), "-out", str(cert)],
            check=True, capture_output=True,
        )
        port = self.serve(create_agent_app(SECRET, self.conf), ssl_keyfile=str(key), ssl_certfile=str(cert))
        pin = hashlib.sha256(ssl.PEM_cert_to_DER_cert(cert.read_text())).hexdigest()
        return f"https://127.0.0.1:{port}", pin

    def test_url_rules(self) -> None:
        for ok in ("https://node.example.com:8000", "http://10.77.0.5:8000", f"https://1.2.3.4:8000#sha256={'a' * 64}"):
            self.assertEqual(validate_agent_url(ok + ""), ok)
        for bad in ("http://1.2.3.4:8000", "http://node.example.com", "https://1.2.3.4#sha256=zz", "ftp://10.0.0.1",
                    "https://u:p@host", "https://", "https://h:notaport"):
            with self.assertRaises(ValueError, msg=bad):
                validate_agent_url(bad)

    def test_pinned_certificate(self) -> None:
        url, pin = self._tls_agent()
        agent = RemoteNodeAgentClient(f"{url}#sha256={pin}", SECRET)
        self.assertIn("server_public_key", agent.get_info())
        with self.assertRaises(AgentConnectionError):
            RemoteNodeAgentClient(f"{url}#sha256={'0' * 64}", SECRET).get_info()
        with self.assertRaises(Exception):  # self-signed without a pin must not be trusted
            RemoteNodeAgentClient(url, SECRET).get_info()

    def test_control_plane_restores_wiped_node(self) -> None:
        url, pin = self._tls_agent()
        home_conf = self.root / "home.conf"
        home_conf.write_text(CONF, encoding="utf-8")
        client = TestClient(create_app(self.root / "data", home_conf))
        token = client.post("/api/v1/auth/bootstrap", json={"username": "admin", "password": "password123"}).json()
        hdr = {"Authorization": f"Bearer {token['access_token']}"}
        node = {"id": "us-1", "name": "US", "region": "US", "endpoint": "1.2.3.4:51820", "agent_secret": SECRET}
        insecure = client.post("/api/v1/admin/nodes", headers=hdr, json={**node, "agent_url": "http://1.2.3.4:8000"})
        self.assertEqual(insecure.status_code, 422)
        added = client.post("/api/v1/admin/nodes", headers=hdr, json={**node, "agent_url": f"{url}#sha256={pin}"})
        self.assertEqual(added.status_code, 200)
        for i in range(2):
            res = client.post(
                "/api/v1/connect",
                headers=hdr,
                json={"node_id": "us-1", "device_uid": f"dev-{i}", "device_name": f"d{i}"},
            )
            self.assertEqual(res.status_code, 200, res.text)
        self.assertEqual(self.peer_count(), 2)

        self.conf.write_text(CONF, encoding="utf-8")  # node rebuilt from scratch
        res = client.post("/api/v1/admin/reconcile", headers=hdr).json()
        self.assertEqual((res["remote_synced"], res["remote_failed"]), (1, 0))
        self.assertEqual(self.peer_count(), 2)
        self.assertEqual(self.peer_count(home_conf), 0)

        self.conf.write_text(CONF, encoding="utf-8")
        create_app(self.root / "data", home_conf)  # control plane restart resyncs in the background
        deadline = time.monotonic() + 10
        while self.peer_count() != 2 and time.monotonic() < deadline:
            time.sleep(0.05)
        self.assertEqual(self.peer_count(), 2)


class TestRateLimit(TempDirCase):
    def _client(self, **kwargs: object) -> TestClient:
        client = TestClient(create_app(self.root / "data", self.conf), **kwargs)
        client.post("/api/v1/auth/bootstrap", json={"username": "admin", "password": "password123"})
        return client

    @staticmethod
    def _login(client: TestClient, password: str = "wrong", **headers: str) -> int:
        return client.post(
            "/api/v1/auth/login", headers=headers, json={"username": "admin", "password": password}
        ).status_code

    def test_direct_client_cannot_forge_address(self) -> None:
        client = self._client()
        codes = [
            self._login(client, **{"cf-connecting-ip": f"9.9.9.{i}", "x-forwarded-for": f"8.8.8.{i}"}) for i in range(8)
        ]
        self.assertEqual(codes, [401] * 5 + [429] * 3)

    def test_trusted_proxy_uses_last_hop_only(self) -> None:
        client = self._client(client=("127.0.0.1", 5000))
        codes = [self._login(client, **{"x-forwarded-for": f"8.8.8.{i}, 203.0.113.7"}) for i in range(6)]
        self.assertEqual(codes, [401] * 5 + [429])
        # a different real client behind the same tunnel is unaffected
        self.assertEqual(self._login(client, "password123", **{"x-forwarded-for": "203.0.113.8"}), 200)

    def test_account_limit_across_addresses(self) -> None:
        client = self._client(client=("127.0.0.1", 5000))
        codes = [self._login(client, **{"x-forwarded-for": f"203.0.113.{i}"}) for i in range(32)]
        self.assertEqual(codes, [401] * 30 + [429] * 2)

    def test_parallel_guesses_are_counted(self) -> None:
        client = self._client()
        with ThreadPoolExecutor(12) as pool:
            codes = list(pool.map(lambda _: self._login(client), range(12)))
        self.assertEqual(codes.count(401), 5)

    def test_successful_logins_do_not_lock_out(self) -> None:
        client = self._client()
        self.assertEqual({self._login(client, "password123") for _ in range(35)}, {200})

    def test_through_real_uvicorn(self) -> None:
        import httpx

        self._client()
        port = self.serve(create_app(self.root / "data", self.conf))
        with httpx.Client(base_url=f"http://127.0.0.1:{port}", trust_env=False) as client:
            seen = client.get("/api/v1/my-ip", headers={"x-forwarded-for": "1.1.1.1, 203.0.113.7"}).json()["ip"]
            self.assertEqual(seen, "203.0.113.7")
            codes = [self._login(client, **{"x-forwarded-for": f"8.8.8.{i}, 203.0.113.7"}) for i in range(6)]
        self.assertEqual(codes, [401] * 5 + [429])


class TestConcurrentConnect(TempDirCase):
    def test_parallel_connects_all_succeed(self) -> None:
        client = TestClient(create_app(self.root / "data", self.conf))
        token = client.post("/api/v1/auth/bootstrap", json={"username": "admin", "password": "password123"}).json()
        hdr = {"Authorization": f"Bearer {token['access_token']}"}

        def connect(i: int) -> int:
            return client.post(
                "/api/v1/connect",
                headers=hdr,
                json={"node_id": "kr-home-1", "device_uid": f"dev-{i}", "device_name": f"d{i}"},
            ).status_code

        with ThreadPoolExecutor(10) as pool:
            self.assertEqual(list(pool.map(connect, range(10))), [200] * 10)
        self.assertEqual(self.peer_count(), 10)


if __name__ == "__main__":
    unittest.main()
