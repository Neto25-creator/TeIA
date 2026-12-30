"""Testes unitários do roteador MultiAiProvider (Gemini, OpenAI, Claude e DeepSeek) e headers BYOK."""

from __future__ import annotations

import json

import httpx
import pytest

from app.ai.multi_provider import MultiAiProvider
from app.ai.provider import AiConfigurationError, AiRateLimitError
from app.ai.schemas import NotePromptInput, RagContextNote
from app.config import Settings


def _sample_note() -> NotePromptInput:
    return NotePromptInput(
        id="note-1",
        title="Cache local",
        content="Usar cache em memória para reduzir chamadas repetidas de API.",
        source_type="text",
    )


def _sample_analysis_json() -> str:
    return json.dumps(
        {
            "titulo_sugerido": "Cache em memória",
            "resumo": "Estratégia para reduzir chamadas repetidas de API.",
            "conceitos": ["cache", "latencia"],
            "tema_principal": "Performance",
            "relacoes": [],
        }
    )


def _sample_rag_json() -> str:
    return json.dumps(
        {
            "resposta": "Você anotou sobre cache em memória para reduzir latência.",
            "notas_citadas": ["note-1"],
            "alertas_de_conflito": [],
        }
    )


@pytest.mark.asyncio
async def test_multi_provider_routes_openai_embeddings_and_chat() -> None:
    captured: list[tuple[str, dict[str, str]]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append((str(request.url), dict(request.headers)))
        if request.url.path.endswith("/embeddings"):
            return httpx.Response(200, json={"data": [{"embedding": [0.25, 0.75, 0.5]}]})
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": _sample_analysis_json()}}]},
        )

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = MultiAiProvider(settings=Settings(gemini_api_key=""), http_client=client)

    vec = await provider.embed_text(
        "cache em memória",
        provider_override="openai",
        api_key_override="sk-test-openai",
    )
    assert vec == [0.25, 0.75, 0.5]

    analysis = await provider.analyze_note(
        _sample_note(),
        [],
        provider_override="openai",
        api_key_override="sk-test-openai",
    )
    assert analysis.tema_principal == "Performance"
    assert captured[0][0] == "https://api.openai.com/v1/embeddings"
    assert captured[0][1]["authorization"] == "Bearer sk-test-openai"
    assert captured[1][0] == "https://api.openai.com/v1/chat/completions"

    await client.aclose()


@pytest.mark.asyncio
async def test_multi_provider_routes_claude_with_fallback_embedding_and_fenced_json() -> None:
    captured_headers: dict[str, str] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured_headers.update(dict(request.headers))
        return httpx.Response(
            200,
            json={
                "content": [
                    {
                        "type": "text",
                        "text": f"```json\n{_sample_rag_json()}\n```",
                    }
                ]
            },
        )

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = MultiAiProvider(settings=Settings(gemini_api_key=""), http_client=client)

    # Claude usa fallback determinístico de embedding quando servidor não tem chave Gemini
    vec = await provider.embed_text(
        "cache em memória e latência",
        provider_override="claude",
        api_key_override="sk-ant-test",
    )
    assert len(vec) == 64

    rag = await provider.answer_query(
        "O que anotei sobre cache?",
        [
            RagContextNote(
                id="note-1",
                title="Cache local",
                summary="Cache em memória",
                content="Usar cache em memória.",
                primary_theme="Performance",
                concepts=["cache"],
                similarity=0.9,
            )
        ],
        [],
        provider_override="claude",
        api_key_override="sk-ant-test",
    )
    assert rag.notas_citadas == ["note-1"]
    assert captured_headers["x-api-key"] == "sk-ant-test"
    assert captured_headers["anthropic-version"] == "2023-06-01"

    await client.aclose()


@pytest.mark.asyncio
async def test_multi_provider_routes_deepseek_and_classifies_errors() -> None:
    urls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        urls.append(str(request.url))
        auth = request.headers.get("authorization", "")
        if "bad-key" in auth:
            return httpx.Response(401, text="invalid api key")
        if "rate-limit" in auth:
            return httpx.Response(429, text="too many requests")
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": _sample_analysis_json()}}]},
        )

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = MultiAiProvider(settings=Settings(gemini_api_key=""), http_client=client)

    ok = await provider.analyze_note(
        _sample_note(),
        [],
        provider_override="deepseek",
        api_key_override="sk-deepseek-ok",
    )
    assert ok.titulo_sugerido == "Cache em memória"
    assert urls[0] == "https://api.deepseek.com/v1/chat/completions"

    with pytest.raises(AiConfigurationError):
        await provider.analyze_note(
            _sample_note(),
            [],
            provider_override="deepseek",
            api_key_override="bad-key",
        )

    with pytest.raises(AiRateLimitError):
        await provider.analyze_note(
            _sample_note(),
            [],
            provider_override="deepseek",
            api_key_override="rate-limit",
        )

    with pytest.raises(AiConfigurationError):
        await provider.analyze_note(
            _sample_note(),
            [],
            provider_override="desconhecido",
            api_key_override="sk-x",
        )

    await client.aclose()
