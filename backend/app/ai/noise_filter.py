"""Controle rigoroso de ruído, normalização de conceitos e filtros de confiança (Plano 03 Seção 4)."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

from app.ai.schemas import RelationSuggestion
from app.db.models import ConnectionType

STANDARD_CONFIDENCE_THRESHOLD = 0.72
CONTRADICTION_CONFIDENCE_THRESHOLD = 0.80
MAX_AUTO_CONNECTIONS = 4

_RELATION_TYPE_MAP: dict[str, ConnectionType] = {
    "complemento": ConnectionType.COMPLEMENT,
    "relacao_tematica": ConnectionType.THEMATIC,
    "evolucao": ConnectionType.EVOLUTION,
    "contradicao": ConnectionType.CONTRADICTION,
}

_CONCEPT_SYNONYMS: dict[str, str] = {
    "reactjs": "react",
    "react-js": "react",
    "nodejs": "node",
    "node-js": "node",
    "postgres": "postgresql",
    "pg": "postgresql",
    "ts": "typescript",
    "js": "javascript",
    "py": "python",
    "llms": "llm",
    "embeddings-vetoriais": "embeddings",
}

_NON_ALNUM_RE = re.compile(r"[^a-z0-9]+")

_PT_STOPWORDS = frozenset(
    {
        "que",
        "para",
        "com",
        "como",
        "sobre",
        "uma",
        "uns",
        "umas",
        "por",
        "pelo",
        "pela",
        "dos",
        "das",
        "nos",
        "nas",
        "seu",
        "sua",
        "seus",
        "suas",
        "meu",
        "minha",
        "meus",
        "minhas",
        "isso",
        "isto",
        "esse",
        "essa",
        "este",
        "esta",
        "estao",
        "esta",
        "quais",
        "qual",
        "quando",
        "onde",
        "porque",
        "nao",
        "sim",
        "mas",
        "mais",
        "menos",
        "muito",
        "muitos",
        "tudo",
        "todas",
        "todos",
        "entre",
        "depois",
        "antes",
        "aqui",
        "ainda",
        "tambem",
        "ja",
        "tem",
        "ter",
        "foi",
        "sao",
        "ser",
        "voce",
        "anotei",
        "anotado",
        "registrei",
        "nota",
        "notas",
        "falei",
        "disse",
    }
)


@dataclass(slots=True)
class ApprovedRelation:
    """Relação aprovada por todas as travas de qualidade pronta para persistência."""

    target_note_id: str
    connection_type: ConnectionType
    confidence: float
    justification: str


def normalize_concept(raw: str) -> str:
    """Padroniza um conceito: minúsculas, sem acentos, slug com hífen e sinônimos triviais."""
    text = raw.strip().lower()
    if not text:
        return ""
    decomposed = unicodedata.normalize("NFKD", text)
    ascii_text = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    slug = _NON_ALNUM_RE.sub("-", ascii_text).strip("-")
    if not slug:
        return ""
    return _CONCEPT_SYNONYMS.get(slug, slug)


def normalize_concepts(concepts: list[str], *, max_items: int = 8) -> list[str]:
    """Normaliza lista de conceitos removendo duplicatas e preservando ordem."""
    seen: set[str] = set()
    result: list[str] = []
    for raw in concepts:
        norm = normalize_concept(raw)
        if norm and norm not in seen:
            seen.add(norm)
            result.append(norm)
            if len(result) >= max_items:
                break
    return result


def extract_query_terms(question: str) -> set[str]:
    """Extrai termos significativos normalizados (sem stopwords) para busca híbrida."""
    tokens = _NON_ALNUM_RE.split(
        "".join(
            ch
            for ch in unicodedata.normalize("NFKD", question.lower())
            if not unicodedata.combining(ch)
        )
    )
    terms: set[str] = set()
    for tok in tokens:
        if len(tok) < 3 or tok in _PT_STOPWORDS:
            continue
        terms.add(_CONCEPT_SYNONYMS.get(tok, tok))
    return terms


def filter_relations(
    suggestions: list[RelationSuggestion],
    *,
    source_note_id: str,
    valid_candidate_ids: set[str],
    rejected_note_ids: set[str],
    standard_threshold: float = STANDARD_CONFIDENCE_THRESHOLD,
    contradiction_threshold: float = CONTRADICTION_CONFIDENCE_THRESHOLD,
    max_connections: int = MAX_AUTO_CONNECTIONS,
) -> list[ApprovedRelation]:
    """Aplica as 4 travas de qualidade do Plano 03 Seção 4 sobre as relações sugeridas."""
    best_by_pair_type: dict[tuple[str, ConnectionType], ApprovedRelation] = {}

    for item in suggestions:
        target_id = item.nota_alvo_id.strip()
        if not target_id or target_id == source_note_id:
            continue
        if target_id not in valid_candidate_ids:
            continue
        if target_id in rejected_note_ids:
            continue

        conn_type = _RELATION_TYPE_MAP.get(item.tipo)
        if conn_type is None:
            continue

        threshold = (
            contradiction_threshold
            if conn_type == ConnectionType.CONTRADICTION
            else standard_threshold
        )
        if item.confianca < threshold:
            continue

        justification = item.justificativa.strip()
        if not justification:
            continue

        key = (target_id, conn_type)
        candidate = ApprovedRelation(
            target_note_id=target_id,
            connection_type=conn_type,
            confidence=round(float(item.confianca), 4),
            justification=justification,
        )
        existing = best_by_pair_type.get(key)
        if existing is None or candidate.confidence > existing.confidence:
            best_by_pair_type[key] = candidate

    approved = sorted(
        best_by_pair_type.values(),
        key=lambda rel: rel.confidence,
        reverse=True,
    )
    return approved[:max_connections]
