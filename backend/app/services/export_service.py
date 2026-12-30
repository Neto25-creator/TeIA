"""Serviço de exportação portátil do conhecimento em JSON e Markdown (F17)."""

from __future__ import annotations

from collections import defaultdict

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings
from app.db.models import Connection, ConnectionStatus, Note, owner_filter, utc_now
from app.schemas.common import ExportJsonResponse
from app.schemas.connections import ConnectionRead
from app.services.note_service import note_to_read


def build_export_json(
    db: Session,
    *,
    settings: Settings,
    owner_uid: str | None = None,
) -> ExportJsonResponse:
    """Exporta todas as notas e conexões não descartadas do usuário em JSON portátil."""
    notes = list(
        db.scalars(
            select(Note)
            .where(owner_filter(Note.owner_uid, owner_uid), Note.archived.is_(False))
            .order_by(Note.created_at.asc())
        ).all()
    )
    active_ids = {n.id for n in notes}
    connections = [
        conn
        for conn in db.scalars(
            select(Connection)
            .where(
                owner_filter(Connection.owner_uid, owner_uid),
                Connection.status != ConnectionStatus.DISMISSED.value,
            )
            .order_by(Connection.created_at.asc())
        ).all()
        if conn.source_note_id in active_ids and conn.target_note_id in active_ids
    ]

    return ExportJsonResponse(
        exported_at=utc_now(),
        version=settings.app_version,
        notes_count=len(notes),
        connections_count=len(connections),
        notes=[note_to_read(n) for n in notes],
        connections=[ConnectionRead.model_validate(c) for c in connections],
    )


def build_export_markdown(db: Session, *, owner_uid: str | None = None) -> str:
    """Exporta toda a base do usuário em documento Markdown legível organizado por tema."""
    notes = list(
        db.scalars(
            select(Note)
            .where(owner_filter(Note.owner_uid, owner_uid), Note.archived.is_(False))
            .order_by(Note.created_at.asc())
        ).all()
    )
    active_ids = {n.id for n in notes}
    connections = [
        conn
        for conn in db.scalars(
            select(Connection)
            .where(
                owner_filter(Connection.owner_uid, owner_uid),
                Connection.status != ConnectionStatus.DISMISSED.value,
            )
            .order_by(Connection.created_at.asc())
        ).all()
        if conn.source_note_id in active_ids and conn.target_note_id in active_ids
    ]

    notes_by_id = {n.id: n for n in notes}
    by_theme: dict[str, list[Note]] = defaultdict(list)
    for note in notes:
        theme = (note.primary_theme or "Sem tema").strip() or "Sem tema"
        by_theme[theme].append(note)

    lines: list[str] = [
        "# Trama — Exportação da Base de Conhecimento",
        "",
        f"- **Exportado em:** {utc_now().isoformat()}",
        f"- **Total de notas:** {len(notes)}",
        f"- **Total de conexões:** {len(connections)}",
        "",
        "---",
        "",
        "## Notas por Tema",
        "",
    ]

    for theme, theme_notes in sorted(by_theme.items(), key=lambda item: (-len(item[1]), item[0])):
        lines.append(f"### {theme} ({len(theme_notes)})")
        lines.append("")
        for note in theme_notes:
            lines.append(f"#### {note.title}")
            lines.append(f"- **ID:** `{note.id}`")
            lines.append(f"- **Tipo:** `{note.source_type}` | **Status:** `{note.status}`")
            if note.source_url:
                lines.append(f"- **URL:** {note.source_url}")
            if note.concepts_json:
                concepts_str = ", ".join(f"`{c}`" for c in note.concepts_json)
                lines.append(f"- **Conceitos:** {concepts_str}")
            if note.summary:
                lines.append(f"- **Resumo:** {note.summary}")
            lines.append("")
            if note.source_type == "code":
                lang = note.code_language or ""
                lines.append(f"```{lang}")
                lines.append(note.content)
                lines.append("```")
            else:
                lines.append(note.content)
            lines.append("")

    lines.append("---")
    lines.append("")
    lines.append("## Conexões e Contradições")
    lines.append("")

    if not connections:
        lines.append("_Nenhuma conexão registrada._")
    else:
        for conn in connections:
            src = notes_by_id.get(conn.source_note_id)
            tgt = notes_by_id.get(conn.target_note_id)
            src_title = src.title if src else conn.source_note_id
            tgt_title = tgt.title if tgt else conn.target_note_id
            lines.append(
                f"- **[{conn.type} | {conn.status} | {conn.confidence:.0%}]** "
                f"{src_title} ↔ {tgt_title}: {conn.justification}"
            )

    lines.append("")
    return "\n".join(lines)
