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


class DemoResetResponse(BaseModel):
    status: Literal["reset"]
    notes_created: int
    connections_created: int
    contradictions_count: int


class ExportJsonResponse(BaseModel):
    exported_at: datetime
    version: str
    notes_count: int
    connections_count: int
    notes: list[NoteRead]
    connections: list[ConnectionRead]
