"""Schemas Pydantic v2 para conexões e resolução de contradições (F10, F11)."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, model_validator

from app.db.models import ConnectionOrigin, ConnectionStatus, ConnectionType


class ConnectionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    source_note_id: str
    target_note_id: str
    type: ConnectionType
    confidence: float
    justification: str
    origin: ConnectionOrigin
    status: ConnectionStatus
    created_at: datetime


class ConnectionUpdate(BaseModel):
    """Confirma ligação sugerida (F10) ou resolve contradição (F11)."""

    confirm: bool | None = None
    resolution: Literal["resolved_evolution", "resolved_context", "dismissed"] | None = None

    @model_validator(mode="after")
    def validate_action(self) -> ConnectionUpdate:
        if self.confirm is None and self.resolution is None:
            raise ValueError("Informe 'confirm' ou 'resolution' para atualizar a conexão.")
        return self
