"""Contratos Pydantic das configurações de IA salvas na conta do usuário."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

AiProviderName = Literal["gemini", "openai", "claude", "deepseek"]


class UserAiSettingsUpdate(BaseModel):
    """Payload para salvar ou atualizar provedor + API key na conta autenticada."""

    provider: AiProviderName
    api_key: str = Field(..., min_length=8, max_length=512)


class UserAiSettingsRead(BaseModel):
    """Metadados públicos da configuração de IA (nunca retorna a chave descriptografada)."""

    configured: bool
    provider: AiProviderName | None = None
    key_hint: str | None = None
    updated_at: datetime | None = None
