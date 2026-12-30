"""MockAiProvider determinístico para testes sem custo de API Gemini."""

from __future__ import annotations

from collections.abc import Callable

from app.ai.provider import AiProvider
from app.ai.schemas import (
    CandidateNoteInput,
    ConflictAdviceOutput,
    ConflictOptionInput,
    NoteAnalysisOutput,
    NotePromptInput,
    ProjectContextNoteInput,
    RagAnswerOutput,
    RagConflictContext,
    RagContextNote,
    RelationSuggestion,
)


class MockAiProvider(AiProvider):
    """Simula embeddings, análise estruturada, RAG e falhas controladas (429/cota)."""

    def __init__(
        self,
        *,
        embed_fn: Callable[[str, str], list[float]] | None = None,
        analyze_fn: Callable[[NotePromptInput, list[CandidateNoteInput]], NoteAnalysisOutput] | None = None,
        answer_fn: Callable[[str, list[RagContextNote], list[RagConflictContext]], RagAnswerOutput] | None = None,
        embed_errors: list[Exception] | None = None,
        analyze_errors: list[Exception] | None = None,
    ) -> None:
        self._embed_fn = embed_fn
        self._analyze_fn = analyze_fn
        self._answer_fn = answer_fn
        self._embed_errors = list(embed_errors or [])
        self._analyze_errors = list(analyze_errors or [])

        self.embed_calls = 0
        self.analyze_calls = 0
        self.query_calls = 0
        self.last_api_key_override: str | None = None
        self.last_provider_override: str | None = None
        self.last_candidates_seen: list[CandidateNoteInput] = []
        self.last_rag_context_seen: list[RagContextNote] = []
        self.last_rag_conflicts_seen: list[RagConflictContext] = []

    async def embed_text(
        self,
        text: str,
        *,
        task_type: str = "RETRIEVAL_DOCUMENT",
        api_key_override: str | None = None,
        provider_override: str | None = None,
    ) -> list[float]:
        self.embed_calls += 1
        self.last_api_key_override = api_key_override
        self.last_provider_override = provider_override
        if self._embed_errors:
            raise self._embed_errors.pop(0)
        if self._embed_fn is not None:
            return self._embed_fn(text, task_type)
        return [1.0, 0.0, 0.0, 0.0]

    async def analyze_note(
        self,
        note: NotePromptInput,
        candidates: list[CandidateNoteInput],
        *,
        api_key_override: str | None = None,
        provider_override: str | None = None,
    ) -> NoteAnalysisOutput:
        self.analyze_calls += 1
        self.last_api_key_override = api_key_override
        self.last_provider_override = provider_override
        self.last_candidates_seen = list(candidates)
        if self._analyze_errors:
            raise self._analyze_errors.pop(0)
        if self._analyze_fn is not None:
            return self._analyze_fn(note, candidates)

        relacoes = [
            RelationSuggestion(
                nota_alvo_id=cand.id,
                tipo="complemento",
                confianca=0.85,
                justificativa=f"Complementa a nota '{cand.title}'.",
            )
            for cand in candidates[:2]
        ]
        return NoteAnalysisOutput(
            titulo_sugerido="Título gerado pelo mock",
            resumo="Resumo objetivo gerado pelo MockAiProvider.",
            conceitos=["Python", "FastAPI", "ReactJS", "react"],
            tema_principal="Engenharia de Software",
            relacoes=relacoes,
        )

    async def answer_query(
        self,
        question: str,
        context_notes: list[RagContextNote],
        conflicts: list[RagConflictContext],
        *,
        api_key_override: str | None = None,
        provider_override: str | None = None,
    ) -> RagAnswerOutput:
        self.query_calls += 1
        self.last_api_key_override = api_key_override
        self.last_provider_override = provider_override
        self.last_rag_context_seen = list(context_notes)
        self.last_rag_conflicts_seen = list(conflicts)
        if self._answer_fn is not None:
            return self._answer_fn(question, context_notes, conflicts)

        return RagAnswerOutput(
            resposta=f"Síntese baseada em {len(context_notes)} notas da sua memória.",
            notas_citadas=[n.id for n in context_notes[:2]],
            alertas_de_conflito=[c.justification for c in conflicts],
        )

    async def advise_conflict(
        self,
        option_a: ConflictOptionInput,
        option_b: ConflictOptionInput,
        conflict_justification: str,
        project_notes: list[ProjectContextNoteInput],
        *,
        api_key_override: str | None = None,
        provider_override: str | None = None,
    ) -> ConflictAdviceOutput:
        self.last_api_key_override = api_key_override
        self.last_provider_override = provider_override
        return ConflictAdviceOutput(
            opcao_recomendada="B",
            justificativa=(
                f"A Opção B ('{option_b.title}') está mais alinhada com as "
                f"{len(project_notes)} demais notas ativas do projeto."
            ),
            pontos_de_atencao=f"Ao descartar '{option_a.title}', revise eventuais dependências antigas.",
            notas_de_apoio=[n.id for n in project_notes[:2]],
        )
