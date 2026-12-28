"""Schemas Pydantic v2 para consulta RAG à memória (POST /api/query — F15)."""

from __future__ import annotations

from pydantic import BaseModel, Field


class QueryRequest(BaseModel):
    """Pergunta em linguagem natural sobre a base de notas (máx. 500 chars, Plano 06)."""

    question: str = Field(..., min_length=2, max_length=500)


class CitedNoteRead(BaseModel):
    """Referência de uma nota que fundamentou a resposta RAG."""

    id: str
    title: str
    summary: str | None
    primary_theme: str | None
    similarity: float
    is_graph_neighbor: bool = False


class ConflictAlertRead(BaseModel):
    """Contradição aberta relacionada ao assunto perguntado."""

    connection_id: str
    source_note_id: str
    source_title: str
    target_note_id: str
    target_title: str
    justification: str


class QueryResponse(BaseModel):
    """Resposta fiel fundamentada apenas nas notas do usuário."""

    answer: str
    found_context: bool
    max_similarity: float
    cited_notes: list[CitedNoteRead] = Field(default_factory=list)
    conflict_alerts: list[str] = Field(default_factory=list)
    related_conflicts: list[ConflictAlertRead] = Field(default_factory=list)
