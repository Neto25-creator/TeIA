"""Schemas Pydantic v2 para GET /api/graph (nós, arestas, temas e conflitos)."""

from __future__ import annotations

from pydantic import BaseModel, Field

from app.schemas.connections import ConnectionRead
from app.schemas.notes import NoteRead


class ThemeCluster(BaseModel):
    """Grupo temático calculado automaticamente (F09)."""

    name: str
    note_ids: list[str]
    count: int


class ConflictsSummary(BaseModel):
    """Resumo de contradições abertas e resolvidas."""

    open_count: int
    resolved_count: int
    open_connection_ids: list[str] = Field(default_factory=list)


class GraphStats(BaseModel):
    total_notes: int
    total_connections: int
    open_conflicts: int
    is_demo_active: bool


class GraphResponse(BaseModel):
    nodes: list[NoteRead]
    edges: list[ConnectionRead]
    themes: list[ThemeCluster]
    conflicts: ConflictsSummary
    stats: GraphStats
