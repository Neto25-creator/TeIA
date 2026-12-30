"""Serviço de curadoria de conexões e resolução de contradições (F10, F11)."""

from __future__ import annotations

import asyncio

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai.provider import AiProvider, AiRateLimitError
from app.ai.schemas import ConflictOptionInput, ProjectContextNoteInput
from app.db.models import (
    Connection,
    ConnectionOrigin,
    ConnectionStatus,
    ConnectionType,
    Note,
    RejectedPair,
    owner_filter,
    utc_now,
)
from app.schemas.connections import (
    ConflictAdviceResponse,
    ConnectionRead,
    ConnectionUpdate,
    SupportingNoteRef,
)


def _record_rejected_pair(
    db: Session,
    note_id_1: str,
    note_id_2: str,
    *,
    owner_uid: str | None = None,
) -> None:
    note_a_id, note_b_id = RejectedPair.normalized_ids(note_id_1, note_id_2)
    existing = db.get(RejectedPair, (note_a_id, note_b_id))
    if existing is None:
        db.add(RejectedPair(note_a_id=note_a_id, note_b_id=note_b_id, owner_uid=owner_uid))


def _get_owned_connection(
    db: Session,
    connection_id: str,
    *,
    owner_uid: str | None = None,
) -> Connection:
    conn = db.scalar(
        select(Connection).where(
            Connection.id == connection_id,
            owner_filter(Connection.owner_uid, owner_uid),
        )
    )
    if conn is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conexão não encontrada.")
    return conn


def update_connection(
    db: Session,
    connection_id: str,
    payload: ConnectionUpdate,
    *,
    owner_uid: str | None = None,
) -> ConnectionRead:
    """Confirma uma conexão sugerida ou resolve uma contradição (F10, F11)."""
    conn = _get_owned_connection(db, connection_id, owner_uid=owner_uid)

    if payload.confirm is True:
        conn.origin = ConnectionOrigin.USER.value

    if payload.resolution == "resolved_evolution":
        if payload.chosen_note_id is not None:
            if payload.chosen_note_id not in (conn.source_note_id, conn.target_note_id):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="A nota escolhida precisa fazer parte desta contradição.",
                )
            discarded_note_id = (
                conn.target_note_id
                if payload.chosen_note_id == conn.source_note_id
                else conn.source_note_id
            )
            chosen_note = db.scalar(
                select(Note).where(
                    Note.id == payload.chosen_note_id,
                    owner_filter(Note.owner_uid, owner_uid),
                )
            )
            discarded_note = db.scalar(
                select(Note).where(
                    Note.id == discarded_note_id,
                    owner_filter(Note.owner_uid, owner_uid),
                )
            )
            if chosen_note is not None and discarded_note is not None:
                discarded_note.archived = True
                discarded_note.updated_at = utc_now()

                existing_history = list(chosen_note.decision_history_json or [])
                existing_history.append(
                    {
                        "discarded_note_id": discarded_note.id,
                        "discarded_title": discarded_note.title,
                        "discarded_summary": discarded_note.summary or discarded_note.content[:240],
                        "justification": conn.justification,
                        "decided_at": utc_now().isoformat(),
                    }
                )
                chosen_note.decision_history_json = existing_history
                chosen_note.updated_at = utc_now()

        # Converte conflito em relação de Evolução (evitando colisão se já houver evolution entre o par)
        duplicate_evolution = db.scalar(
            select(Connection).where(
                owner_filter(Connection.owner_uid, owner_uid),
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
        _record_rejected_pair(db, conn.source_note_id, conn.target_note_id, owner_uid=conn.owner_uid)

    db.commit()
    db.refresh(conn)
    return ConnectionRead.model_validate(conn)


def delete_connection(
    db: Session,
    connection_id: str,
    *,
    owner_uid: str | None = None,
) -> None:
    """Remove uma ligação e registra o par em rejected_pairs (F10)."""
    conn = _get_owned_connection(db, connection_id, owner_uid=owner_uid)

    _record_rejected_pair(db, conn.source_note_id, conn.target_note_id, owner_uid=conn.owner_uid)
    db.delete(conn)
    db.commit()


async def advise_conflict(
    db: Session,
    connection_id: str,
    *,
    ai_provider: AiProvider,
    owner_uid: str | None = None,
    api_key_override: str | None = None,
    provider_override: str | None = None,
) -> ConflictAdviceResponse:
    """Consulta a IA para recomendar Opção A, Opção B ou ambas considerando o restante do projeto."""
    conn = _get_owned_connection(db, connection_id, owner_uid=owner_uid)

    source_note = db.scalar(
        select(Note).where(Note.id == conn.source_note_id, owner_filter(Note.owner_uid, owner_uid))
    )
    target_note = db.scalar(
        select(Note).where(Note.id == conn.target_note_id, owner_filter(Note.owner_uid, owner_uid))
    )
    if source_note is None or target_note is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Notas associadas à contradição não encontradas.",
        )

    other_notes = list(
        db.scalars(
            select(Note)
            .where(
                owner_filter(Note.owner_uid, owner_uid),
                Note.archived.is_(False),
                Note.id.notin_([source_note.id, target_note.id]),
            )
            .order_by(Note.updated_at.desc())
            .limit(20)
        ).all()
    )
    other_by_id = {n.id: n for n in other_notes}

    option_a = ConflictOptionInput(
        id=source_note.id,
        title=source_note.title,
        summary=source_note.summary,
        content=source_note.content,
        primary_theme=source_note.primary_theme,
        concepts=list(source_note.concepts_json or []),
        created_at_iso=source_note.created_at.isoformat(),
    )
    option_b = ConflictOptionInput(
        id=target_note.id,
        title=target_note.title,
        summary=target_note.summary,
        content=target_note.content,
        primary_theme=target_note.primary_theme,
        concepts=list(target_note.concepts_json or []),
        created_at_iso=target_note.created_at.isoformat(),
    )
    project_context = [
        ProjectContextNoteInput(
            id=n.id,
            title=n.title,
            summary=n.summary,
            content_excerpt=n.content[:500],
            primary_theme=n.primary_theme,
            concepts=list(n.concepts_json or []),
        )
        for n in other_notes
    ]

    try:
        output = await ai_provider.advise_conflict(
            option_a,
            option_b,
            conn.justification,
            project_context,
            api_key_override=api_key_override,
            provider_override=provider_override,
        )
    except AiRateLimitError:
        await asyncio.sleep(1.5)
        output = await ai_provider.advise_conflict(
            option_a,
            option_b,
            conn.justification,
            project_context,
            api_key_override=api_key_override,
            provider_override=provider_override,
        )

    recommended_note_id: str | None = None
    if output.opcao_recomendada == "A":
        recommended_note_id = source_note.id
    elif output.opcao_recomendada == "B":
        recommended_note_id = target_note.id

    supporting_notes: list[SupportingNoteRef] = []
    seen_ids: set[str] = set()
    for raw_id in output.notas_de_apoio:
        clean_id = raw_id.strip()
        if clean_id in other_by_id and clean_id not in seen_ids:
            seen_ids.add(clean_id)
            ref = other_by_id[clean_id]
            supporting_notes.append(
                SupportingNoteRef(
                    id=ref.id,
                    title=ref.title,
                    primary_theme=ref.primary_theme,
                )
            )

    return ConflictAdviceResponse(
        connection_id=conn.id,
        recommended_option=output.opcao_recomendada,
        recommended_note_id=recommended_note_id,
        reasoning=output.justificativa.strip(),
        tradeoffs=output.pontos_de_atencao.strip(),
        supporting_notes=supporting_notes,
    )
