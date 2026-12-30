"""Schemas Pydantic v2 para rotas de saúde, demo e exportação."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel

from app.schemas.connections import ConnectionRead
from app.schemas.notes import NoteRead


class HealthResponse(BaseModel):
    status: Literal["ok"]
    database: Literal["ok"]
    version: str
    notes_count: int
    open_conflicts: int
    demo_active: bool
    free_notes_limit: int = 5
    free_notes_remaining: int = 5
    free_queries_limit: int = 10
    free_queries_remaining: int = 10


class DemoResetResponse(BaseModel):
    status: Literal["reset"]
    notes_created: int
    connections_created: int
    contradictions_count: int


class WorkspaceClearResponse(BaseModel):
    status: Literal["cleared"]
    notes_deleted: int


class ExportJsonResponse(BaseModel):
    exported_at: datetime
    version: str
    notes_count: int
    connections_count: int
    notes: list[NoteRead]
    connections: list[ConnectionRead]
