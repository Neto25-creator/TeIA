"""Contratos Pydantic v2 para entrada e saída estruturada (JSON Schema) da IA."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from pydantic import BaseModel, Field

RelationTypePt = Literal["complemento", "relacao_tematica", "evolucao", "contradicao"]


class RelationSuggestion(BaseModel):
    """Relação sugerida pelo Gemini entre a nota nova e uma candidata."""

    nota_alvo_id: str = Field(..., description="ID exato de uma das notas candidatas fornecidas.")
    tipo: RelationTypePt = Field(..., description="Categoria semântica da relação.")
    confianca: float = Field(..., ge=0.0, le=1.0, description="Grau de confiança entre 0.0 e 1.0.")
    justificativa: str = Field(
        ...,
        min_length=5,
        max_length=400,
        description="Explicação curta e objetiva do motivo da ligação ou conflito.",
    )


class NoteAnalysisOutput(BaseModel):
    """Saída estruturada unificada (Chamada 2 — Gemini Flash, Plano 03 Seção 3)."""

    titulo_sugerido: str = Field(..., min_length=2, max_length=160)
    resumo: str = Field(..., min_length=5, max_length=600)
    conceitos: list[str] = Field(default_factory=list, max_length=8)
    tema_principal: str = Field(..., min_length=2, max_length=100)
    relacoes: list[RelationSuggestion] = Field(default_factory=list, max_length=8)


class RagAnswerOutput(BaseModel):
    """Saída estruturada da consulta fiel à memória (F15, Plano 03 Seção 7)."""

    resposta: str = Field(..., min_length=5, max_length=2500)
    notas_citadas: list[str] = Field(default_factory=list, max_length=12)
    alertas_de_conflito: list[str] = Field(default_factory=list, max_length=6)


class ConflictAdviceOutput(BaseModel):
    """Saída estruturada da recomendação da IA para resolver uma contradição."""

    opcao_recomendada: Literal["A", "B", "both"]
    justificativa: str = Field(..., min_length=10, max_length=1500)
    pontos_de_atencao: str = Field(default="", max_length=600)
    notas_de_apoio: list[str] = Field(default_factory=list, max_length=8)


@dataclass(slots=True)
class NotePromptInput:
    """Dados da nota em análise enviados ao provedor de IA."""

    id: str
    title: str
    content: str
    source_type: str
    source_url: str | None = None
    code_language: str | None = None


@dataclass(slots=True)
class CandidateNoteInput:
    """Resumo de uma nota candidata selecionada via busca vetorial."""

    id: str
    title: str
    summary: str | None
    content_excerpt: str
    primary_theme: str | None
    concepts: list[str]
    similarity: float


@dataclass(slots=True)
class RagContextNote:
    """Nota enviada como evidência para consulta RAG."""

    id: str
    title: str
    summary: str | None
    content: str
    primary_theme: str | None
    concepts: list[str]
    similarity: float
    is_graph_neighbor: bool = False


@dataclass(slots=True)
class RagConflictContext:
    """Contradição aberta relacionada às notas recuperadas pelo RAG."""

    connection_id: str
    source_note_id: str
    source_title: str
    target_note_id: str
    target_title: str
    justification: str


@dataclass(slots=True)
class ConflictOptionInput:
    """Uma das duas notas (Opção A ou B) em conflito enviadas para parecer da IA."""

    id: str
    title: str
    summary: str | None
    content: str
    primary_theme: str | None
    concepts: list[str]
    created_at_iso: str


@dataclass(slots=True)
class ProjectContextNoteInput:
    """Resumo de outra nota ativa do projeto usada como contexto para a decisão."""

    id: str
    title: str
    summary: str | None
    content_excerpt: str
    primary_theme: str | None
    concepts: list[str]
