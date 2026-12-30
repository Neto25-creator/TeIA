"""Schemas Pydantic v2 para CRUD e leitura de notas."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.db.models import ConnectionOrigin, ConnectionStatus, ConnectionType, NoteStatus, SourceType


class NoteCreate(BaseModel):
    """Payload para criação de nova nota (texto, código ou link)."""

    title: str | None = Field(default=None, max_length=160)
    content: str | None = Field(default=None, max_length=10_000)
    source_type: SourceType = Field(default=SourceType.TEXT)
    source_url: str | None = Field(default=None, max_length=2048)
    code_language: str | None = Field(default=None, max_length=64)

    @model_validator(mode="after")
    def validate_by_source_type(self) -> NoteCreate:
        if self.title is not None:
            self.title = self.title.strip() or None
        if self.content is not None:
            self.content = self.content.strip()
        if self.source_url is not None:
            self.source_url = self.source_url.strip() or None
        if self.code_language is not None:
            self.code_language = self.code_language.strip().lower() or None

        if self.source_type == SourceType.LINK:
            if not self.source_url:
                raise ValueError("O campo 'source_url' é obrigatório quando source_type='link'.")
        else:
            if not self.content:
                raise ValueError("O campo 'content' é obrigatório para notas de texto ou código.")
        return self


class NoteUpdate(BaseModel):
    """Payload para edição parcial de nota (F04)."""

    title: str | None = Field(default=None, max_length=160)
    content: str | None = Field(default=None, min_length=1, max_length=10_000)
    source_url: str | None = Field(default=None, max_length=2048)
    code_language: str | None = Field(default=None, max_length=64)

    @model_validator(mode="after")
    def validate_non_empty(self) -> NoteUpdate:
        if self.title is not None:
            self.title = self.title.strip()
            if not self.title:
                raise ValueError("O título não pode ser vazio.")
        if self.content is not None:
            self.content = self.content.strip()
            if not self.content:
                raise ValueError("O conteúdo não pode ser vazio.")
        if self.source_url is not None:
            self.source_url = self.source_url.strip() or None
        if self.code_language is not None:
            self.code_language = self.code_language.strip().lower() or None
        return self


class DecisionRecord(BaseModel):
    """Registro histórico de contradição resolvida mantido na nota escolhida."""

    discarded_note_id: str
    discarded_title: str
    discarded_summary: str | None = None
    justification: str
    decided_at: datetime


class NoteRead(BaseModel):
    """Representação pública de uma nota (sem despejar embedding_json)."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    title: str
    content: str
    summary: str | None
    source_type: SourceType
    source_url: str | None
    code_language: str | None
    primary_theme: str | None
    concepts: list[str]
    status: NoteStatus
    error_message: str | None
    is_demo: bool
    archived: bool = False
    decisions: list[DecisionRecord] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class NoteConnectionPeer(BaseModel):
    """Resumo de uma conexão vista a partir do Inspetor de uma nota."""

    id: str
    type: ConnectionType
    confidence: float
    justification: str
    origin: ConnectionOrigin
    status: ConnectionStatus
    direction: str
    peer_note_id: str
    peer_note_title: str
    peer_note_summary: str | None
    peer_note_theme: str | None
    created_at: datetime


class NoteDetail(NoteRead):
    """Detalhes completos da nota + suas conexões diretas."""

    connections: list[NoteConnectionPeer] = Field(default_factory=list)
    open_contradictions_count: int = 0
