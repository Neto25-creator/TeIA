"""Interface AiProvider e implementação oficial com SDK google-genai."""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any, Literal

from google import genai
from google.genai import errors as genai_errors
from google.genai import types as genai_types

from app.ai.prompts import (
    ANALYSIS_SYSTEM_INSTRUCTION,
    CONFLICT_ADVICE_SYSTEM_INSTRUCTION,
    RAG_SYSTEM_INSTRUCTION,
    build_conflict_advice_prompt,
    build_note_analysis_prompt,
    build_rag_query_prompt,
)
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
)
from app.config import Settings, get_settings


class AiProviderError(Exception):
    """Erro genérico na camada de IA."""


class AiConfigurationError(AiProviderError):
    """Erro quando a chave de API não está configurada."""


class AiRateLimitError(AiProviderError):
    """Erro temporário de limite (429) ou indisponibilidade (503) — elegível a retry/backoff."""


class AiQuotaExhaustedError(AiProviderError):
    """Erro quando a cota diária foi esgotada — requer pausa graciosa."""


SupportedAiProvider = Literal["gemini", "openai", "claude", "deepseek"]
SUPPORTED_AI_PROVIDERS: tuple[SupportedAiProvider, ...] = (
    "gemini",
    "openai",
    "claude",
    "deepseek",
)


def normalize_provider_name(raw: str | None) -> SupportedAiProvider:
    """Valida e normaliza o identificador do provedor BYOK (padrão: gemini)."""
    clean = (raw or "").strip().lower()
    if not clean:
        return "gemini"
    if clean in SUPPORTED_AI_PROVIDERS:
        return clean  # type: ignore[return-value]
    raise AiConfigurationError(
        f"Provedor de IA '{raw}' não suportado. Use: {', '.join(SUPPORTED_AI_PROVIDERS)}."
    )


class AiProvider(ABC):
    """Abstração desacoplada para provedores de IA (multi-provedor real ou Mock em testes)."""

    @abstractmethod
    async def embed_text(
        self,
        text: str,
        *,
        task_type: str = "RETRIEVAL_DOCUMENT",
        api_key_override: str | None = None,
        provider_override: str | None = None,
    ) -> list[float]:
        """Gera vetor numérico de significado (embedding) para um texto."""

    @abstractmethod
    async def analyze_note(
        self,
        note: NotePromptInput,
        candidates: list[CandidateNoteInput],
        *,
        api_key_override: str | None = None,
        provider_override: str | None = None,
    ) -> NoteAnalysisOutput:
        """Executa análise unificada (título, resumo, conceitos, tema e relações) em 1 chamada."""

    @abstractmethod
    async def answer_query(
        self,
        question: str,
        context_notes: list[RagContextNote],
        conflicts: list[RagConflictContext],
        *,
        api_key_override: str | None = None,
        provider_override: str | None = None,
    ) -> RagAnswerOutput:
        """Responde consulta RAG usando exclusivamente as notas enviadas."""

    @abstractmethod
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
        """Analisa Opção A vs Opção B diante do restante do projeto e recomenda o melhor caminho."""


def _classify_genai_error(exc: Exception) -> AiProviderError:
    """Classifica exceções do SDK google-genai sem vazar segredos."""
    status_code = getattr(exc, "code", None) or getattr(exc, "status_code", None)
    message = str(exc)
    lowered = message.lower()

    if status_code == 429 or "resource_exhausted" in lowered or "429" in lowered:
        if "per day" in lowered or "daily" in lowered or "quota exceeded" in lowered:
            return AiQuotaExhaustedError("Cota diária da API Gemini temporariamente esgotada.")
        return AiRateLimitError("Limite temporário de requisições da API Gemini (429).")

    if status_code in (500, 502, 503, 504) or "unavailable" in lowered or "503" in lowered:
        return AiRateLimitError("Serviço da API Gemini temporariamente indisponível (503).")

    if status_code in (401, 403) or "api key" in lowered or "permission_denied" in lowered:
        return AiConfigurationError("Chave da API Gemini ausente ou inválida.")

    if status_code == 404 or "not_found" in lowered:
        return AiProviderError(
            "Modelo Gemini configurado não encontrado ou descontinuado (404). "
            "Verifique GEMINI_GENERATION_MODEL / GEMINI_EMBEDDING_MODEL no .env."
        )

    return AiProviderError(f"Erro ao consultar o provedor Gemini: {type(exc).__name__}")


class GeminiProvider(AiProvider):
    """Implementação oficial usando o SDK google-genai (Structured Output + Embeddings)."""

    def __init__(self, settings: Settings | None = None) -> None:
        self.settings = settings or get_settings()

    def _build_client(self, api_key_override: str | None = None) -> genai.Client:
        api_key = (api_key_override or self.settings.gemini_api_key or "").strip()
        if not api_key:
            raise AiConfigurationError(
                "GEMINI_API_KEY não configurada no servidor. Configure no .env ou informe uma chave BYOK."
            )
        return genai.Client(api_key=api_key)

    async def embed_text(
        self,
        text: str,
        *,
        task_type: str = "RETRIEVAL_DOCUMENT",
        api_key_override: str | None = None,
        provider_override: str | None = None,
    ) -> list[float]:
        client = self._build_client(api_key_override)
        try:
            response = await client.aio.models.embed_content(
                model=self.settings.gemini_embedding_model,
                contents=text[:8000],
                config=genai_types.EmbedContentConfig(task_type=task_type),
            )
        except genai_errors.APIError as exc:
            raise _classify_genai_error(exc) from exc
        except Exception as exc:
            raise _classify_genai_error(exc) from exc

        embeddings = getattr(response, "embeddings", None)
        if not embeddings or not getattr(embeddings[0], "values", None):
            raise AiProviderError("Resposta de embedding do Gemini veio vazia.")

        return [float(v) for v in embeddings[0].values]

    async def analyze_note(
        self,
        note: NotePromptInput,
        candidates: list[CandidateNoteInput],
        *,
        api_key_override: str | None = None,
        provider_override: str | None = None,
    ) -> NoteAnalysisOutput:
        client = self._build_client(api_key_override)
        prompt = build_note_analysis_prompt(note, candidates)

        try:
            response = await client.aio.models.generate_content(
                model=self.settings.gemini_generation_model,
                contents=prompt,
                config=genai_types.GenerateContentConfig(
                    system_instruction=ANALYSIS_SYSTEM_INSTRUCTION,
                    temperature=0.15,
                    response_mime_type="application/json",
                    response_schema=NoteAnalysisOutput,
                ),
            )
        except genai_errors.APIError as exc:
            raise _classify_genai_error(exc) from exc
        except Exception as exc:
            raise _classify_genai_error(exc) from exc

        return _parse_structured_response(response, NoteAnalysisOutput)

    async def answer_query(
        self,
        question: str,
        context_notes: list[RagContextNote],
        conflicts: list[RagConflictContext],
        *,
        api_key_override: str | None = None,
        provider_override: str | None = None,
    ) -> RagAnswerOutput:
        client = self._build_client(api_key_override)
        prompt = build_rag_query_prompt(question, context_notes, conflicts)

        try:
            response = await client.aio.models.generate_content(
                model=self.settings.gemini_generation_model,
                contents=prompt,
                config=genai_types.GenerateContentConfig(
                    system_instruction=RAG_SYSTEM_INSTRUCTION,
                    temperature=0.15,
                    response_mime_type="application/json",
                    response_schema=RagAnswerOutput,
                ),
            )
        except genai_errors.APIError as exc:
            raise _classify_genai_error(exc) from exc
        except Exception as exc:
            raise _classify_genai_error(exc) from exc

        return _parse_structured_response(response, RagAnswerOutput)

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
        client = self._build_client(api_key_override)
        prompt = build_conflict_advice_prompt(
            option_a, option_b, conflict_justification, project_notes
        )

        try:
            response = await client.aio.models.generate_content(
                model=self.settings.gemini_generation_model,
                contents=prompt,
                config=genai_types.GenerateContentConfig(
                    system_instruction=CONFLICT_ADVICE_SYSTEM_INSTRUCTION,
                    temperature=0.2,
                    response_mime_type="application/json",
                    response_schema=ConflictAdviceOutput,
                ),
            )
        except genai_errors.APIError as exc:
            raise _classify_genai_error(exc) from exc
        except Exception as exc:
            raise _classify_genai_error(exc) from exc

        return _parse_structured_response(response, ConflictAdviceOutput)


def _parse_structured_response(response: Any, schema_cls: type[Any]) -> Any:
    """Valida a resposta JSON do Gemini com Pydantic v2 antes de retornar."""
    parsed = getattr(response, "parsed", None)
    if isinstance(parsed, schema_cls):
        return parsed
    if isinstance(parsed, dict):
        return schema_cls.model_validate(parsed)

    raw_text = getattr(response, "text", None)
    if not raw_text:
        raise AiProviderError("Resposta estruturada do Gemini veio vazia.")

    try:
        return schema_cls.model_validate_json(raw_text)
    except Exception as exc:
        raise AiProviderError(f"JSON retornado pelo Gemini falhou na validação Pydantic: {exc}") from exc
