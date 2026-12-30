"""Armazenamento criptografado em repouso (Fernet) da API key BYOK por conta do usuário."""

from __future__ import annotations

import base64
import hashlib
import logging

from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai.provider import normalize_provider_name
from app.config import Settings
from app.db.models import UserAiSetting, utc_now
from app.schemas.settings import UserAiSettingsRead

logger = logging.getLogger(__name__)


def mask_api_key(api_key: str) -> str:
    """Gera prévia mascarada segura (ex.: AIza…4x9Q) sem expor o segredo."""
    clean = api_key.strip()
    if len(clean) <= 8:
        return "••••••••"
    return f"{clean[:4]}…{clean[-4:]}"


def _build_fernet(settings: Settings) -> Fernet:
    raw = (settings.byok_encryption_key or "").strip()
    if not raw:
        if settings.app_env in ("development", "test"):
            seed = f"trama-local-dev-key:{settings.firebase_project_id or 'local'}".encode()
            derived = base64.urlsafe_b64encode(hashlib.sha256(seed).digest())
            return Fernet(derived)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Criptografia de chaves não configurada no servidor "
                "(defina a variável de ambiente BYOK_ENCRYPTION_KEY)."
            ),
        )

    # Aceita tanto chave Fernet direta (44 chars base64) quanto passphrase arbitrária (derivada via SHA-256)
    try:
        return Fernet(raw.encode("utf-8"))
    except ValueError:
        derived = base64.urlsafe_b64encode(hashlib.sha256(raw.encode("utf-8")).digest())
        return Fernet(derived)


def encrypt_api_key(plain_api_key: str, settings: Settings) -> str:
    fernet = _build_fernet(settings)
    return fernet.encrypt(plain_api_key.strip().encode("utf-8")).decode("ascii")


def decrypt_api_key(encrypted_api_key: str, settings: Settings) -> str | None:
    try:
        fernet = _build_fernet(settings)
        return fernet.decrypt(encrypted_api_key.encode("ascii")).decode("utf-8")
    except (InvalidToken, HTTPException, ValueError):
        logger.warning("Não foi possível descriptografar chave BYOK salva (chave rotacionada ou inválida).")
        return None


def get_user_ai_setting(db: Session, owner_uid: str) -> UserAiSettingsRead:
    record = db.get(UserAiSetting, owner_uid)
    if record is None:
        return UserAiSettingsRead(configured=False)
    return UserAiSettingsRead(
        configured=True,
        provider=normalize_provider_name(record.provider),
        key_hint=record.key_hint,
        updated_at=record.updated_at,
    )


def upsert_user_ai_setting(
    db: Session,
    *,
    owner_uid: str,
    provider: str,
    api_key: str,
    settings: Settings,
) -> UserAiSettingsRead:
    clean_key = api_key.strip()
    if len(clean_key) < 8:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A chave de API parece curta demais. Cole a chave completa do provedor.",
        )

    normalized_provider = normalize_provider_name(provider)
    ciphertext = encrypt_api_key(clean_key, settings)
    hint = mask_api_key(clean_key)
    now = utc_now()

    record = db.get(UserAiSetting, owner_uid)
    if record is None:
        record = UserAiSetting(
            owner_uid=owner_uid,
            provider=normalized_provider,
            encrypted_api_key=ciphertext,
            key_hint=hint,
            created_at=now,
            updated_at=now,
        )
        db.add(record)
    else:
        record.provider = normalized_provider
        record.encrypted_api_key = ciphertext
        record.key_hint = hint
        record.updated_at = now

    db.commit()
    db.refresh(record)
    return UserAiSettingsRead(
        configured=True,
        provider=normalized_provider,
        key_hint=record.key_hint,
        updated_at=record.updated_at,
    )


def delete_user_ai_setting(db: Session, owner_uid: str) -> None:
    record = db.get(UserAiSetting, owner_uid)
    if record is not None:
        db.delete(record)
        db.commit()


def has_saved_user_key(db: Session, owner_uid: str | None) -> bool:
    if not owner_uid:
        return False
    found = db.scalar(select(UserAiSetting.owner_uid).where(UserAiSetting.owner_uid == owner_uid))
    return found is not None


def resolve_saved_user_credentials(
    db: Session,
    *,
    owner_uid: str | None,
    settings: Settings,
) -> tuple[str | None, str | None]:
    """Descriptografa em RAM (provider, api_key) salvos para o owner_uid autenticado."""
    if not owner_uid:
        return None, None
    record = db.get(UserAiSetting, owner_uid)
    if record is None:
        return None, None
    plain_key = decrypt_api_key(record.encrypted_api_key, settings)
    if not plain_key:
        return None, None
    return normalize_provider_name(record.provider), plain_key
