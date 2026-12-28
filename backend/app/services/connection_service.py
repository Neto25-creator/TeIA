"""Serviço de curadoria de conexões e resolução de contradições (F10, F11)."""

from __future__ import annotations

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import (
    Connection,
    ConnectionOrigin,
    ConnectionStatus,
    ConnectionType,
    RejectedPair,
)
from app.schemas.connections import ConnectionRead, ConnectionUpdate


def _record_rejected_pair(db: Session, note_id_1: str, note_id_2: str) -> None:
    note_a_id, note_b_id = RejectedPair.normalized_ids(note_id_1, note_id_2)
    existing = db.get(RejectedPair, (note_a_id, note_b_id))
    if existing is None:
        db.add(RejectedPair(note_a_id=note_a_id, note_b_id=note_b_id))


def update_connection(db: Session, connection_id: str, payload: ConnectionUpdate) -> ConnectionRead:
    """Confirma uma conexão sugerida ou resolve uma contradição (F10, F11)."""
    conn = db.get(Connection, connection_id)
    if conn is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conexão não encontrada.")

    if payload.confirm is True:
        conn.origin = ConnectionOrigin.USER.value

    if payload.resolution == "resolved_evolution":
        # Converte conflito em relação de Evolução (evitando colisão se já houver evolution entre o par)
        duplicate_evolution = db.scalar(
            select(Connection).where(
                Connection.source_note_id == conn.source_note_id,
                Connection.target_note_id == conn.target_note_id,
                Connection.type == ConnectionType.EVOLUTION.value,
                Connection.id != conn.id,
            )
        )
        if duplicate_evolution is None:
            conn.type = ConnectionType.EVOLUTION.value
        conn.status = ConnectionStatus.RESOLVED_EVOLUTION.value
        conn.origin = ConnectionOrigin.USER.value

    elif payload.resolution == "resolved_context":
        conn.status = ConnectionStatus.RESOLVED_CONTEXT.value
        conn.origin = ConnectionOrigin.USER.value

    elif payload.resolution == "dismissed":
        conn.status = ConnectionStatus.DISMISSED.value
        conn.origin = ConnectionOrigin.USER.value
        _record_rejected_pair(db, conn.source_note_id, conn.target_note_id)

    db.commit()
    db.refresh(conn)
    return ConnectionRead.model_validate(conn)


def delete_connection(db: Session, connection_id: str) -> None:
    """Remove uma ligação e registra o par em rejected_pairs (F10)."""
    conn = db.get(Connection, connection_id)
    if conn is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conexão não encontrada.")

    _record_rejected_pair(db, conn.source_note_id, conn.target_note_id)
    db.delete(conn)
    db.commit()
