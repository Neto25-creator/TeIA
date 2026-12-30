"""Modelos ORM SQLAlchemy 2.0 conforme Plano 04 (notes, connections, rejected_pairs, processing_jobs)."""

from __future__ import annotations

from datetime import UTC, datetime
from enum import StrEnum
from typing import Any
from uuid import uuid4

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.database import Base


def utc_now() -> datetime:
    return datetime.now(UTC)


def new_uuid() -> str:
    return str(uuid4())


def owner_filter(column: object, owner_uid: str | None):
    """Retorna filtro SQL seguro para SQLite e PostgreSQL (IS NULL quando anônimo)."""
    if owner_uid is None:
        return column.is_(None)  # type: ignore[attr-defined]
    return column == owner_uid


class SourceType(StrEnum):
    TEXT = "text"
    CODE = "code"
    LINK = "link"


class NoteStatus(StrEnum):
    PENDING = "pending"
    PROCESSING = "processing"
    READY = "ready"
    SHORT_CONTENT = "short_content"
    FAILED = "failed"


class ConnectionType(StrEnum):
    COMPLEMENT = "complement"
    THEMATIC = "thematic"
    EVOLUTION = "evolution"
    CONTRADICTION = "contradiction"


class ConnectionOrigin(StrEnum):
    AI = "ai"
    USER = "user"


class ConnectionStatus(StrEnum):
    ACTIVE = "active"
    RESOLVED_EVOLUTION = "resolved_evolution"
    RESOLVED_CONTEXT = "resolved_context"
    DISMISSED = "dismissed"


class JobStatus(StrEnum):
    PENDING = "pending"
    RUNNING = "running"
    DONE = "done"
    FAILED = "failed"


class Note(Base):
    """Registro de conhecimento capturado pelo usuário."""

    __tablename__ = "notes"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    owner_uid: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True, default=None)
    title: Mapped[str] = mapped_column(String(160), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    source_type: Mapped[str] = mapped_column(String(16), nullable=False, default=SourceType.TEXT.value)
    source_url: Mapped[str | None] = mapped_column(String(2048), nullable=True)
    code_language: Mapped[str | None] = mapped_column(String(64), nullable=True)
    primary_theme: Mapped[str | None] = mapped_column(String(100), nullable=True, index=True)
    concepts_json: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    embedding_json: Mapped[list[float] | None] = mapped_column(JSON, nullable=True)
    status: Mapped[str] = mapped_column(
        String(24),
        nullable=False,
        default=NoteStatus.PENDING.value,
        index=True,
    )
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_demo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, index=True)
    archived: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, index=True)
    decision_history_json: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utc_now,
        onupdate=utc_now,
    )

    outgoing_connections: Mapped[list[Connection]] = relationship(
        "Connection",
        foreign_keys="Connection.source_note_id",
        back_populates="source_note",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    incoming_connections: Mapped[list[Connection]] = relationship(
        "Connection",
        foreign_keys="Connection.target_note_id",
        back_populates="target_note",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    processing_jobs: Mapped[list[ProcessingJob]] = relationship(
        "ProcessingJob",
        back_populates="note",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class Connection(Base):
    """Ligação semântica ou alerta de contradição entre duas notas."""

    __tablename__ = "connections"
    __table_args__ = (
        CheckConstraint("source_note_id <> target_note_id", name="ck_connections_no_self_loop"),
        CheckConstraint("confidence >= 0.0 AND confidence <= 1.0", name="ck_connections_confidence_range"),
        UniqueConstraint("source_note_id", "target_note_id", "type", name="uq_connections_pair_type"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    owner_uid: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True, default=None)
    source_note_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("notes.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    target_note_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("notes.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    type: Mapped[str] = mapped_column(String(24), nullable=False, index=True)
    confidence: Mapped[float] = mapped_column(Float, nullable=False)
    justification: Mapped[str] = mapped_column(Text, nullable=False)
    origin: Mapped[str] = mapped_column(String(16), nullable=False, default=ConnectionOrigin.AI.value)
    status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default=ConnectionStatus.ACTIVE.value,
        index=True,
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    source_note: Mapped[Note] = relationship(
        "Note",
        foreign_keys=[source_note_id],
        back_populates="outgoing_connections",
    )
    target_note: Mapped[Note] = relationship(
        "Note",
        foreign_keys=[target_note_id],
        back_populates="incoming_connections",
    )


class RejectedPair(Base):
    """Pares de notas cujas conexões foram rejeitadas pelo usuário (F10)."""

    __tablename__ = "rejected_pairs"
    __table_args__ = (
        CheckConstraint("note_a_id < note_b_id", name="ck_rejected_pairs_ordered"),
    )

    note_a_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("notes.id", ondelete="CASCADE"),
        primary_key=True,
    )
    note_b_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("notes.id", ondelete="CASCADE"),
        primary_key=True,
    )
    owner_uid: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True, default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)

    @classmethod
    def normalized_ids(cls, note_id_1: str, note_id_2: str) -> tuple[str, str]:
        return (note_id_1, note_id_2) if note_id_1 < note_id_2 else (note_id_2, note_id_1)


class ProcessingJob(Base):
    """Fila persistente de processamento assíncrono de notas."""

    __tablename__ = "processing_jobs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    owner_uid: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True, default=None)
    note_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("notes.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    status: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default=JobStatus.PENDING.value,
        index=True,
    )
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    next_run_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utc_now,
        index=True,
    )
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utc_now,
        onupdate=utc_now,
    )

    note: Mapped[Note] = relationship("Note", back_populates="processing_jobs")


class UserAiSetting(Base):
    """Provedor e API key BYOK salvos com criptografia em repouso na conta do usuário."""

    __tablename__ = "user_ai_settings"

    owner_uid: Mapped[str] = mapped_column(String(128), primary_key=True)
    provider: Mapped[str] = mapped_column(String(32), nullable=False)
    encrypted_api_key: Mapped[str] = mapped_column(Text, nullable=False)
    key_hint: Mapped[str] = mapped_column(String(32), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=utc_now,
        onupdate=utc_now,
    )
