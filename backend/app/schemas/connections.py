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
    chosen_note_id: str | None = None

    @model_validator(mode="after")
    def validate_action(self) -> ConnectionUpdate:
        if self.confirm is None and self.resolution is None:
            raise ValueError("Informe 'confirm' ou 'resolution' para atualizar a conexão.")
        if self.chosen_note_id is not None:
            self.chosen_note_id = self.chosen_note_id.strip() or None
        return self


class SupportingNoteRef(BaseModel):
    """Nota do restante do projeto citada pela IA para embasar a recomendação."""

    id: str
    title: str
    primary_theme: str | None = None


class ConflictAdviceResponse(BaseModel):
    """Parecer estruturado da IA recomendando qual opção seguir em uma contradição."""

    connection_id: str
    recommended_option: Literal["A", "B", "both"]
    recommended_note_id: str | None = None
    reasoning: str
    tradeoffs: str = ""
    supporting_notes: list[SupportingNoteRef] = []
