"""Serviço de montagem do grafo vivo e agrupamento temático automático (F09, F13)."""

from __future__ import annotations

from collections import defaultdict

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import Connection, ConnectionStatus, ConnectionType, Note
from app.schemas.connections import ConnectionRead
from app.schemas.graph import ConflictsSummary, GraphResponse, GraphStats, ThemeCluster
from app.services.note_service import note_to_read


def build_graph(db: Session, *, include_resolved: bool = False) -> GraphResponse:
    """Retorna nós, arestas, agrupamentos temáticos (F09) e resumo de conflitos."""
    notes = list(db.scalars(select(Note).order_by(Note.created_at.asc())).all())
    all_connections = list(db.scalars(select(Connection).order_by(Connection.created_at.asc())).all())

    visible_statuses = {ConnectionStatus.ACTIVE.value, ConnectionStatus.RESOLVED_EVOLUTION.value}
    if include_resolved:
        visible_statuses.add(ConnectionStatus.RESOLVED_CONTEXT.value)

    visible_edges = [
        ConnectionRead.model_validate(conn)
        for conn in all_connections
        if conn.status in visible_statuses
    ]

    # Agrupamento temático automático (F09 — custo zero de IA)
    theme_buckets: dict[str, list[str]] = defaultdict(list)
    for note in notes:
        theme_name = (note.primary_theme or "Sem tema").strip() or "Sem tema"
        theme_buckets[theme_name].append(note.id)

    themes = [
        ThemeCluster(name=name, note_ids=ids, count=len(ids))
        for name, ids in sorted(theme_buckets.items(), key=lambda item: (-len(item[1]), item[0]))
    ]

    open_conflict_ids = [
        conn.id
        for conn in all_connections
        if conn.type == ConnectionType.CONTRADICTION.value
        and conn.status == ConnectionStatus.ACTIVE.value
    ]
    resolved_conflicts_count = sum(
        1
        for conn in all_connections
        if conn.status
        in (ConnectionStatus.RESOLVED_EVOLUTION.value, ConnectionStatus.RESOLVED_CONTEXT.value)
    )

    is_demo_active = any(note.is_demo for note in notes)

    return GraphResponse(
        nodes=[note_to_read(n) for n in notes],
        edges=visible_edges,
        themes=themes,
        conflicts=ConflictsSummary(
            open_count=len(open_conflict_ids),
            resolved_count=resolved_conflicts_count,
            open_connection_ids=open_conflict_ids,
        ),
        stats=GraphStats(
            total_notes=len(notes),
            total_connections=len(visible_edges),
            open_conflicts=len(open_conflict_ids),
            is_demo_active=is_demo_active,
        ),
    )
