"""Busca vetorial leve em memória com NumPy (Plano 03 e Plano 04)."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np

DUPLICATE_SIMILARITY_THRESHOLD = 0.94
CANDIDATE_MIN_SIMILARITY = 0.55
CANDIDATE_MAX_COUNT = 8
RAG_MIN_SIMILARITY = 0.45


@dataclass(slots=True)
class IndexedVectorNote:
    """Nota já vetorizada pronta para comparação de similaridade."""

    id: str
    embedding: Sequence[float]
    concepts: Sequence[str] = ()
    searchable_terms: frozenset[str] = frozenset()
    title_terms: frozenset[str] = frozenset()


@dataclass(slots=True)
class VectorMatch:
    """Resultado de comparação vetorial."""

    note_id: str
    similarity: float
    score: float


@dataclass(slots=True)
class CandidateFilterResult:
    """Resultado do Estágio 2: candidatas válidas + possíveis duplicatas."""

    candidates: list[VectorMatch]
    duplicate_note_ids: list[str]


def cosine_similarities(
    query_vec: Sequence[float],
    matrix: Sequence[Sequence[float]],
) -> np.ndarray:
    """Calcula similaridade de cosseno entre 1 vetor de consulta e N vetores em NumPy."""
    if not matrix or not query_vec:
        return np.array([], dtype=np.float64)

    q = np.asarray(query_vec, dtype=np.float64)
    q_norm = float(np.linalg.norm(q))
    if q_norm == 0.0:
        return np.zeros(len(matrix), dtype=np.float64)

    m = np.asarray(matrix, dtype=np.float64)
    m_norms = np.linalg.norm(m, axis=1)
    denom = m_norms * q_norm

    scores = np.zeros(len(matrix), dtype=np.float64)
    valid = denom > 0.0
    if np.any(valid):
        dots = m[valid] @ q
        scores[valid] = np.clip(dots / denom[valid], -1.0, 1.0)
    return scores


def _filter_compatible_vectors(
    query_vec: Sequence[float],
    items: Sequence[IndexedVectorNote],
) -> list[IndexedVectorNote]:
    """Mantém apenas notas com vetor não vazio e mesma dimensionalidade da consulta."""
    q_dim = len(query_vec)
    if q_dim == 0:
        return []
    return [item for item in items if len(item.embedding) == q_dim]


def _lexical_fallback_similarity(query_terms: set[str], item: IndexedVectorNote) -> float:
    """Calcula relevância lexical [0..0.90] quando dimensões de vetor diferem (ex.: Demo 8d vs Gemini 3072d)."""
    if not query_terms:
        return 0.0

    concept_tokens: set[str] = set()
    for concept in item.concepts:
        concept_tokens.add(concept)
        concept_tokens.update(part for part in concept.split("-") if len(part) >= 3)

    title_hits = len(query_terms & item.title_terms)
    concept_hits = len(query_terms & concept_tokens)
    body_hits = len(query_terms & item.searchable_terms)

    total_distinct_hits = len(query_terms & (item.title_terms | concept_tokens | item.searchable_terms))
    if total_distinct_hits == 0:
        return 0.0

    # Cobertura ponderada: casar termo exato no título/conceito tem peso alto
    coverage = total_distinct_hits / len(query_terms)
    weighted_bonus = min(0.32, title_hits * 0.14 + concept_hits * 0.14 + body_hits * 0.05)
    return round(min(0.90, 0.34 + coverage * 0.32 + weighted_bonus), 4)


def select_candidate_notes(
    query_vec: Sequence[float],
    existing_notes: Sequence[IndexedVectorNote],
    *,
    query_terms: set[str] | None = None,
    rejected_note_ids: set[str] | None = None,
    min_similarity: float = CANDIDATE_MIN_SIMILARITY,
    duplicate_threshold: float = DUPLICATE_SIMILARITY_THRESHOLD,
    max_candidates: int = CANDIDATE_MAX_COUNT,
) -> CandidateFilterResult:
    """Seleciona candidatas (0.55..0.93), detecta duplicatas (>= 0.94) e respeita pares rejeitados."""
    rejected = rejected_note_ids or set()
    q_dim = len(query_vec)
    compatible = _filter_compatible_vectors(query_vec, existing_notes)
    incompatible = [item for item in existing_notes if len(item.embedding) != q_dim]

    duplicates: list[tuple[float, str]] = []
    candidates: list[VectorMatch] = []

    if compatible:
        sims = cosine_similarities(query_vec, [item.embedding for item in compatible])
        for item, sim_raw in zip(compatible, sims, strict=True):
            sim = float(sim_raw)
            if sim >= duplicate_threshold:
                duplicates.append((sim, item.id))
                continue
            if item.id in rejected:
                continue
            if sim >= min_similarity:
                candidates.append(VectorMatch(note_id=item.id, similarity=sim, score=sim))

    # Fallback híbrido apenas para notas com vetor de dimensão diferente (ex.: Demo Seed 8d vs Gemini 3072d)
    if incompatible and query_terms:
        for item in incompatible:
            if item.id in rejected:
                continue
            lex_sim = _lexical_fallback_similarity(query_terms, item)
            if lex_sim >= min_similarity:
                candidates.append(VectorMatch(note_id=item.id, similarity=lex_sim, score=lex_sim))

    duplicates.sort(key=lambda pair: pair[0], reverse=True)
    candidates.sort(key=lambda match: match.similarity, reverse=True)

    return CandidateFilterResult(
        candidates=candidates[:max_candidates],
        duplicate_note_ids=[note_id for _, note_id in duplicates],
    )


def search_rag_notes(
    query_vec: Sequence[float],
    query_terms: set[str],
    indexed_notes: Sequence[IndexedVectorNote],
    *,
    min_similarity: float = RAG_MIN_SIMILARITY,
    top_k: int = 6,
) -> tuple[list[VectorMatch], float]:
    """Busca notas relevantes para RAG combinando similaridade de cosseno + conceitos.

    A trava anti-alucinação usa estritamente a similaridade semântica (>= min_similarity).
    Para notas legadas/Demo cuja dimensão do vetor difere do modelo ativo, usa fallback lexical estrito.
    """
    q_dim = len(query_vec)
    compatible = _filter_compatible_vectors(query_vec, indexed_notes)
    incompatible = [item for item in indexed_notes if len(item.embedding) != q_dim]

    max_similarity = 0.0
    matches: list[VectorMatch] = []

    if compatible:
        sims = cosine_similarities(query_vec, [item.embedding for item in compatible])
        if len(sims) > 0:
            max_similarity = max(max_similarity, float(np.max(sims)))
        for item, sim_raw in zip(compatible, sims, strict=True):
            sim = float(sim_raw)
            if sim < min_similarity:
                continue
            concept_overlap = len(query_terms.intersection(set(item.concepts))) if query_terms else 0
            boost = min(0.08, concept_overlap * 0.03)
            matches.append(
                VectorMatch(
                    note_id=item.id,
                    similarity=sim,
                    score=min(1.0, sim + boost),
                )
            )

    if incompatible and query_terms:
        for item in incompatible:
            lex_sim = _lexical_fallback_similarity(query_terms, item)
            max_similarity = max(max_similarity, lex_sim)
            if lex_sim >= min_similarity:
                matches.append(
                    VectorMatch(
                        note_id=item.id,
                        similarity=lex_sim,
                        score=lex_sim,
                    )
                )

    matches.sort(key=lambda m: (m.score, m.similarity), reverse=True)
    return matches[:top_k], max_similarity
