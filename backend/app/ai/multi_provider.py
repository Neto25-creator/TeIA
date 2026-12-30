"""Roteador Multi-IA (BYOK) suportando Gemini, OpenAI (GPT), Claude (Anthropic) e DeepSeek."""

from __future__ import annotations

import hashlib
import json
import math
import re
from typing import Any, TypeVar

import httpx
from pydantic import BaseModel

from app.ai.noise_filter import extract_query_terms
from app.ai.prompts import (
    ANALYSIS_SYSTEM_INSTRUCTION,
    CONFLICT_ADVICE_SYSTEM_INSTRUCTION,
    RAG_SYSTEM_INSTRUCTION,
    build_conflict_advice_prompt,
    build_note_analysis_prompt,
    build_rag_query_prompt,
)
from app.ai.provider import (
    AiConfigurationError,
    AiProvider,
    AiProviderError,
    AiQuotaExhaustedError,
    AiRateLimitError,
    GeminiProvider,
    SupportedAiProvider,
    normalize_provider_name,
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

TModel = TypeVar("TModel", bound=BaseModel)

_OPENAI_BASE_URL = "https://api.openai.com/v1"
_DEEPSEEK_BASE_URL = "https://api.deepseek.com/v1"
_ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages"
_ANTHROPIC_VERSION = "2023-06-01"

_PROVIDER_LABELS: dict[SupportedAiProvider, str] = {
    "gemini": "Gemini",
    "openai": "OpenAI (GPT)",
    "claude": "Claude (Anthropic)",
    "deepseek": "DeepSeek",
}

_JSON_FENCE_RE = re.compile(r"^```(?:json)?\s*|\s*```$", re.IGNORECASE)


def _schema_json_instruction(schema_cls: type[BaseModel]) -> str:
    """Anexa o JSON Schema exato para provedores que não usam Pydantic nativo no SDK."""
    schema_text = json.dumps(schema_cls.model_json_schema(), ensure_ascii=False)
    return (
        "\n\nFORMATO OBRIGATÓRIO DE SAÍDA:\n"
        "Responda EXCLUSIVAMENTE com um objeto JSON válido (sem texto antes/depois e sem markdown) "
        f"seguindo estritamente este JSON Schema:\n{schema_text}"
    )


def _parse_json_text(raw_text: str, schema_cls: type[TModel], provider_label: str) -> TModel:
    cleaned = _JSON_FENCE_RE.sub("", (raw_text or "").strip()).strip()
    if not cleaned:
        raise AiProviderError(f"Resposta vazia recebida do provedor {provider_label}.")

    # Caso o modelo tenha escrito texto curto antes/depois do objeto JSON, recorta o bloco raiz
    if not cleaned.startswith("{"):
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start != -1 and end != -1 and end > start:
            cleaned = cleaned[start : end + 1]

    try:
        return schema_cls.model_validate_json(cleaned)
    except Exception as exc:
        raise AiProviderError(
            f"JSON retornado por {provider_label} não seguiu o esquema esperado: {exc}"
        ) from exc


def _classify_http_error(provider_label: str, status_code: int, body_text: str) -> AiProviderError:
    """Classifica falhas HTTP sem nunca expor chaves ou cabeçalhos sensíveis."""
    lowered = (body_text or "").lower()

    if status_code in (401, 403):
        return AiConfigurationError(
            f"Chave da API {provider_label} inválida, expirada ou sem permissão ({status_code})."
        )

    if status_code == 429:
        if any(
            token in lowered
            for token in (
                "insufficient_quota",
                "credit balance",
                "quota exceeded",
                "billing",
                "per day",
                "daily",
            )
        ):
            return AiQuotaExhaustedError(f"Cota ou créditos da API {provider_label} esgotados.")
        return AiRateLimitError(f"Limite temporário de requisições da API {provider_label} (429).")

    if status_code in (500, 502, 503, 504, 529):
        return AiRateLimitError(
            f"Serviço da API {provider_label} temporariamente indisponível ({status_code})."
        )

    if status_code == 404:
        return AiProviderError(
            f"Modelo configurado para {provider_label} não encontrado (404)."
        )

    return AiProviderError(f"Erro HTTP {status_code} ao consultar {provider_label}.")


def _build_local_hash_embedding(text: str, dims: int = 64) -> list[float]:
    """Vetor determinístico normalizado (fallback para provedores sem endpoint de embeddings)."""
    vec = [0.0] * dims
    terms = extract_query_terms(text)
    if not terms:
        vec[0] = 1.0
        return vec
    for term in terms:
        digest = hashlib.sha256(term.encode("utf-8")).digest()
        idx = digest[0] % dims
        sign = 1.0 if (digest[1] & 1) == 0 else -1.0
        vec[idx] += sign
    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [round(v / norm, 6) for v in vec]


class MultiAiProvider(AiProvider):
    """
    Roteia chamadas de IA por requisição entre:
    - gemini (padrão do servidor ou chave BYOK Gemini)
    - openai (ChatGPT / GPT via REST v1)
    - claude (Anthropic Messages API via REST v1)
    - deepseek (DeepSeek Chat API compatível OpenAI via REST v1)
    """

    def __init__(
        self,
        settings: Settings | None = None,
        *,
        gemini_provider: GeminiProvider | None = None,
        http_client: httpx.AsyncClient | None = None,
    ) -> None:
        self.settings = settings or get_settings()
        self.gemini = gemini_provider or GeminiProvider(settings=self.settings)
        self._injected_http_client = http_client

    def _resolve_provider(
        self,
        provider_override: str | None,
        api_key_override: str | None,
    ) -> tuple[SupportedAiProvider, str | None]:
        clean_key = (api_key_override or "").strip() or None
        provider = normalize_provider_name(provider_override)
        if provider != "gemini" and not clean_key:
            label = _PROVIDER_LABELS[provider]
            raise AiConfigurationError(
                f"Informe sua chave da API {label} para usar este provedor."
            )
        return provider, clean_key

    async def _post_json(
        self,
        url: str,
        *,
        headers: dict[str, str],
        payload: dict[str, Any],
        provider_label: str,
    ) -> dict[str, Any]:
        try:
            if self._injected_http_client is not None:
                response = await self._injected_http_client.post(
                    url, headers=headers, json=payload
                )
            else:
                async with httpx.AsyncClient(timeout=45.0) as client:
                    response = await client.post(url, headers=headers, json=payload)
        except httpx.TimeoutException as exc:
            raise AiRateLimitError(
                f"Tempo esgotado ao aguardar resposta de {provider_label}."
            ) from exc
        except httpx.HTTPError as exc:
            raise AiProviderError(
                f"Falha de rede ao consultar {provider_label}: {type(exc).__name__}"
            ) from exc

        if response.status_code >= 400:
            raise _classify_http_error(provider_label, response.status_code, response.text)

        try:
            data = response.json()
        except Exception as exc:
            raise AiProviderError(f"Resposta inválida de {provider_label}.") from exc
        if not isinstance(data, dict):
            raise AiProviderError(f"Formato inesperado na resposta de {provider_label}.")
        return data

    async def _embed_openai(self, text: str, api_key: str) -> list[float]:
        data = await self._post_json(
            f"{_OPENAI_BASE_URL}/embeddings",
            headers={"Authorization": f"Bearer {api_key}"},
            payload={
                "model": self.settings.openai_embedding_model,
                "input": text[:8000],
            },
            provider_label=_PROVIDER_LABELS["openai"],
        )
        items = data.get("data")
        if not isinstance(items, list) or not items:
            raise AiProviderError("Resposta de embedding da OpenAI veio vazia.")
        embedding = items[0].get("embedding")
        if not isinstance(embedding, list) or not embedding:
            raise AiProviderError("Vetor de embedding da OpenAI veio vazio.")
        return [float(v) for v in embedding]

    async def _generate_openai_compatible(
        self,
        *,
        base_url: str,
        model: str,
        api_key: str,
        provider_label: str,
        system_instruction: str,
        prompt: str,
        schema_cls: type[TModel],
    ) -> TModel:
        data = await self._post_json(
            f"{base_url}/chat/completions",
            headers={"Authorization": f"Bearer {api_key}"},
            payload={
                "model": model,
                "temperature": 0.15,
                "response_format": {"type": "json_object"},
                "messages": [
                    {
                        "role": "system",
                        "content": system_instruction + _schema_json_instruction(schema_cls),
                    },
                    {"role": "user", "content": prompt},
                ],
            },
            provider_label=provider_label,
        )
        choices = data.get("choices")
        if not isinstance(choices, list) or not choices:
            raise AiProviderError(f"Resposta sem escolhas retornada por {provider_label}.")
        message = choices[0].get("message") if isinstance(choices[0], dict) else None
        raw_text = message.get("content", "") if isinstance(message, dict) else ""
        return _parse_json_text(str(raw_text), schema_cls, provider_label)

    async def _generate_claude(
        self,
        *,
        api_key: str,
        system_instruction: str,
        prompt: str,
        schema_cls: type[TModel],
    ) -> TModel:
        data = await self._post_json(
            _ANTHROPIC_MESSAGES_URL,
            headers={
                "x-api-key": api_key,
                "anthropic-version": _ANTHROPIC_VERSION,
                "content-type": "application/json",
            },
            payload={
                "model": self.settings.claude_generation_model,
                "max_tokens": 2048,
                "temperature": 0.15,
                "system": system_instruction + _schema_json_instruction(schema_cls),
                "messages": [{"role": "user", "content": prompt}],
            },
            provider_label=_PROVIDER_LABELS["claude"],
        )
        blocks = data.get("content")
        if not isinstance(blocks, list) or not blocks:
            raise AiProviderError("Resposta do Claude veio vazia.")
        text_parts = [
            str(b.get("text", ""))
            for b in blocks
            if isinstance(b, dict) and b.get("type") == "text"
        ]
        return _parse_json_text("\n".join(text_parts), schema_cls, _PROVIDER_LABELS["claude"])

    async def embed_text(
        self,
        text: str,
        *,
        task_type: str = "RETRIEVAL_DOCUMENT",
        api_key_override: str | None = None,
        provider_override: str | None = None,
    ) -> list[float]:
        provider, api_key = self._resolve_provider(provider_override, api_key_override)

        if provider == "gemini":
            return await self.gemini.embed_text(
                text,
                task_type=task_type,
                api_key_override=api_key,
            )

        if provider == "openai":
            assert api_key is not None
            return await self._embed_openai(text, api_key)

        # Claude e DeepSeek não oferecem API nativa de embedding: usa Gemini do servidor se configurado,
        # ou fallback determinístico normalizado que trabalha em conjunto com a busca lexical híbrida.
        if (self.settings.gemini_api_key or "").strip():
            try:
                return await self.gemini.embed_text(text, task_type=task_type)
            except AiProviderError:
                pass
        return _build_local_hash_embedding(text)

    async def analyze_note(
        self,
        note: NotePromptInput,
        candidates: list[CandidateNoteInput],
        *,
        api_key_override: str | None = None,
        provider_override: str | None = None,
    ) -> NoteAnalysisOutput:
        provider, api_key = self._resolve_provider(provider_override, api_key_override)

        if provider == "gemini":
            return await self.gemini.analyze_note(
                note,
                candidates,
                api_key_override=api_key,
            )

        assert api_key is not None
        prompt = build_note_analysis_prompt(note, candidates)

        if provider == "openai":
            return await self._generate_openai_compatible(
                base_url=_OPENAI_BASE_URL,
                model=self.settings.openai_generation_model,
                api_key=api_key,
                provider_label=_PROVIDER_LABELS["openai"],
                system_instruction=ANALYSIS_SYSTEM_INSTRUCTION,
                prompt=prompt,
                schema_cls=NoteAnalysisOutput,
            )

        if provider == "deepseek":
            return await self._generate_openai_compatible(
                base_url=_DEEPSEEK_BASE_URL,
                model=self.settings.deepseek_generation_model,
                api_key=api_key,
                provider_label=_PROVIDER_LABELS["deepseek"],
                system_instruction=ANALYSIS_SYSTEM_INSTRUCTION,
                prompt=prompt,
                schema_cls=NoteAnalysisOutput,
            )

        return await self._generate_claude(
            api_key=api_key,
            system_instruction=ANALYSIS_SYSTEM_INSTRUCTION,
            prompt=prompt,
            schema_cls=NoteAnalysisOutput,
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
        provider, api_key = self._resolve_provider(provider_override, api_key_override)

        if provider == "gemini":
            return await self.gemini.answer_query(
                question,
                context_notes,
                conflicts,
                api_key_override=api_key,
            )

        assert api_key is not None
        prompt = build_rag_query_prompt(question, context_notes, conflicts)

        if provider == "openai":
            return await self._generate_openai_compatible(
                base_url=_OPENAI_BASE_URL,
                model=self.settings.openai_generation_model,
                api_key=api_key,
                provider_label=_PROVIDER_LABELS["openai"],
                system_instruction=RAG_SYSTEM_INSTRUCTION,
                prompt=prompt,
                schema_cls=RagAnswerOutput,
            )

        if provider == "deepseek":
            return await self._generate_openai_compatible(
                base_url=_DEEPSEEK_BASE_URL,
                model=self.settings.deepseek_generation_model,
                api_key=api_key,
                provider_label=_PROVIDER_LABELS["deepseek"],
                system_instruction=RAG_SYSTEM_INSTRUCTION,
                prompt=prompt,
                schema_cls=RagAnswerOutput,
            )

        return await self._generate_claude(
            api_key=api_key,
            system_instruction=RAG_SYSTEM_INSTRUCTION,
            prompt=prompt,
            schema_cls=RagAnswerOutput,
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
        provider, api_key = self._resolve_provider(provider_override, api_key_override)

        if provider == "gemini":
            return await self.gemini.advise_conflict(
                option_a,
                option_b,
                conflict_justification,
                project_notes,
                api_key_override=api_key,
            )

        assert api_key is not None
        prompt = build_conflict_advice_prompt(
            option_a, option_b, conflict_justification, project_notes
        )

        if provider == "openai":
            return await self._generate_openai_compatible(
                base_url=_OPENAI_BASE_URL,
                model=self.settings.openai_generation_model,
                api_key=api_key,
                provider_label=_PROVIDER_LABELS["openai"],
                system_instruction=CONFLICT_ADVICE_SYSTEM_INSTRUCTION,
                prompt=prompt,
                schema_cls=ConflictAdviceOutput,
            )

        if provider == "deepseek":
            return await self._generate_openai_compatible(
                base_url=_DEEPSEEK_BASE_URL,
                model=self.settings.deepseek_generation_model,
                api_key=api_key,
                provider_label=_PROVIDER_LABELS["deepseek"],
                system_instruction=CONFLICT_ADVICE_SYSTEM_INSTRUCTION,
                prompt=prompt,
                schema_cls=ConflictAdviceOutput,
            )

        return await self._generate_claude(
            api_key=api_key,
            system_instruction=CONFLICT_ADVICE_SYSTEM_INSTRUCTION,
            prompt=prompt,
            schema_cls=ConflictAdviceOutput,
        )
