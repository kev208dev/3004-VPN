"""Pydantic request and response schemas for 3004-VPN API."""
from __future__ import annotations

import base64
import ipaddress
import re
from typing import Literal
from pydantic import BaseModel, Field, field_validator

from .agent_client import validate_agent_url
from .auth import PASSWORD_MIN_LENGTH, validate_password_strength

_CONTROL_CHAR_RE = re.compile(r"[\x00-\x1f\x7f]")
_USERNAME_RE = re.compile(r"^[a-zA-Z0-9_-]+$")
_WG_KEY_RE = re.compile(r"^[A-Za-z0-9+/]{43}=$")


def _validate_username(value: str) -> str:
    cleaned = value.strip()
    if len(cleaned) < 3 or len(cleaned) > 32:
        raise ValueError("아이디는 3~32자로 입력해 주세요.")
    if not _USERNAME_RE.match(cleaned):
        raise ValueError("아이디는 영문, 숫자, 밑줄(_), 하이픈(-)만 사용할 수 있습니다.")
    return cleaned


def _validate_single_line_text(value: str, field_label: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError(f"{field_label} 값을 입력해 주세요.")
    if _CONTROL_CHAR_RE.search(cleaned):
        raise ValueError(f"{field_label}에 줄바꿈이나 제어 문자를 포함할 수 없습니다.")
    return cleaned


def _validate_wg_public_key(value: str) -> str:
    cleaned = value.strip()
    if not _WG_KEY_RE.match(cleaned):
        raise ValueError("유효하지 않은 WireGuard 공개키 형식입니다.")
    try:
        raw = base64.b64decode(cleaned, validate=True)
    except Exception as exc:
        raise ValueError("유효하지 않은 WireGuard 공개키 형식입니다.") from exc
    if len(raw) != 32:
        raise ValueError("유효하지 않은 WireGuard 공개키 길이입니다.")
    return cleaned


class BootstrapRequest(BaseModel):
    username: str = Field(..., max_length=64)
    password: str = Field(..., max_length=128)

    @field_validator("username")
    @classmethod
    def _check_username(cls, v: str) -> str:
        return _validate_username(v)

    @field_validator("password")
    @classmethod
    def _check_password(cls, v: str) -> str:
        return validate_password_strength(v)


class RegisterRequest(BaseModel):
    username: str = Field(..., max_length=64)
    password: str = Field(..., max_length=128)
    invite_code: str = Field(..., max_length=64)

    @field_validator("username")
    @classmethod
    def _check_username(cls, v: str) -> str:
        return _validate_username(v)

    @field_validator("password")
    @classmethod
    def _check_password(cls, v: str) -> str:
        return validate_password_strength(v)

    @field_validator("invite_code")
    @classmethod
    def _check_invite_code(cls, v: str) -> str:
        cleaned = v.strip()
        if len(cleaned) < 4 or len(cleaned) > 32:
            raise ValueError("관리자에게 받은 초대코드를 정확히 입력해 주세요.")
        return cleaned


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=32)
    password: str = Field(..., min_length=1, max_length=128)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., max_length=128)

    @field_validator("new_password")
    @classmethod
    def _check_new_password(cls, v: str) -> str:
        return validate_password_strength(v)


class DeleteAccountRequest(BaseModel):
    password: str = Field(..., min_length=1, max_length=128)


class UpdateUserRoleRequest(BaseModel):
    role: Literal["admin", "member"]


class UserOut(BaseModel):
    id: int
    username: str
    role: Literal["admin", "member"]
    enabled: bool
    created_at: str


class AuthResponse(BaseModel):
    access_token: str
    user: UserOut


class NodeOut(BaseModel):
    id: str
    name: str
    region: str
    country_flag: str
    host: str
    port: int
    endpoint: str
    subnet: str
    is_local: bool
    enabled: bool


class ConnectRequest(BaseModel):
    node_id: str = Field(..., min_length=1, max_length=64)
    device_uid: str = Field(..., min_length=4, max_length=128)
    device_name: str = Field(..., min_length=1, max_length=64)
    platform: Literal["windows", "macos", "android", "ios", "linux", "other"] = "other"
    mode: Literal["full", "split"] = "full"
    client_public_key: str | None = None

    @field_validator("device_name")
    @classmethod
    def _check_device_name(cls, v: str) -> str:
        return _validate_single_line_text(v, "기기 이름")

    @field_validator("client_public_key")
    @classmethod
    def _check_client_public_key(cls, v: str | None) -> str | None:
        if v is None or not v.strip():
            return None
        return _validate_wg_public_key(v)


class ConnectResponse(BaseModel):
    device_id: int
    node_id: str
    node_name: str
    region: str
    assigned_ip: str
    dns: str
    endpoint: str
    server_public_key: str
    allowed_ips: str
    client_private_key: str | None = None
    client_public_key: str
    preshared_key: str | None = None
    config: str


class CreateInviteRequest(BaseModel):
    memo: str = Field(default="", max_length=100)
    max_uses: int = Field(default=1, ge=1, le=100)


class CreateNodeRequest(BaseModel):
    id: str = Field(..., min_length=2, max_length=64, pattern=r"^[a-zA-Z0-9_-]+$")
    name: str = Field(..., min_length=2, max_length=64)
    region: str = Field(..., min_length=2, max_length=8)
    country_flag: str = Field(default="🌐", max_length=8)
    endpoint: str = Field(..., min_length=5, max_length=128)
    subnet: str = Field(default="10.78.0.0/24")
    server_ip: str = Field(default="10.78.0.1")
    dns: str = Field(default="1.1.1.1, 8.8.8.8")
    agent_url: str = Field(..., min_length=8, max_length=255)
    agent_secret: str = Field(..., min_length=24, max_length=255)

    @field_validator("agent_url")
    @classmethod
    def _check_agent_url(cls, v: str) -> str:
        return validate_agent_url(v)


class AgentSyncPeerRequest(BaseModel):
    public_key: str
    assigned_ip: str
    device_label: str
    preshared_key: str | None = None

    @field_validator("public_key")
    @classmethod
    def _check_public_key(cls, v: str) -> str:
        return _validate_wg_public_key(v)

    @field_validator("preshared_key")
    @classmethod
    def _check_preshared_key(cls, v: str | None) -> str | None:
        if v is None or not v.strip():
            return None
        return _validate_wg_public_key(v)

    @field_validator("assigned_ip")
    @classmethod
    def _check_assigned_ip(cls, v: str) -> str:
        try:
            ipaddress.IPv4Address(v.strip())
        except Exception as exc:
            raise ValueError("유효하지 않은 IPv4 주소입니다.") from exc
        return v.strip()

    @field_validator("device_label")
    @classmethod
    def _check_device_label(cls, v: str) -> str:
        return _validate_single_line_text(v, "기기 라벨")


class AgentRemovePeerRequest(BaseModel):
    public_key: str

    @field_validator("public_key")
    @classmethod
    def _check_public_key(cls, v: str) -> str:
        return _validate_wg_public_key(v)


class AgentReconcileRequest(BaseModel):
    peers: list[AgentSyncPeerRequest] = Field(..., max_length=65536)
