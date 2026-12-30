"""Pipeline de análise semântica de notas em 3 estágios (Plano 03)."""

from __future__ import annotations

from dataclasses import dataclass, field

from sqlalchemy import delete, or_, select
from sqlalchemy.orm import Session

from app.ai.noise_filter import extract_query_terms, filter_relations, normalize_concepts
from app.ai.provider import AiProvider
from app.ai.schemas import CandidateNoteInput, NotePromptInput
from app.ai.vector_search import IndexedVectorNote, select_candidate_notes
from app.config import Settings
from app.db.models import (
    Connection,
    ConnectionOrigin,
    ConnectionStatus,
    ConnectionType,
    Note,
    NoteStatus,
    RejectedPair,
    owner_filter,
    utc_now,
)
from app.services.note_service import _derive_provisional_title


@dataclass(slots=True)
class NoteProcessingResult:
    """Resumo objetivo do processamento concluído de uma nota."""

    note_id: str
    status: NoteStatus
    connections_created: int = 0
    contradictions_created: int = 0
    duplicate_note_ids: list[str] = field(default_factory=list)
    used_cached_embedding: bool = False


def _load_rejected_peer_ids(db: Session, note_id: str) -> set[str]:
    """Retorna todos os IDs de notas rejeitadas em par com note_id (F10)."""
    pairs = db.scalars(
        select(RejectedPair).where(
            or_(
                RejectedPair.note_a_id == note_id,
                RejectedPair.note_b_id == note_id,
            )
        )
    ).all()
    rejected: set[str] = set()
    for pair in pairs:
        rejected.add(pair.note_b_id if pair.note_a_id == note_id else pair.note_a_id)
    return rejected


def _build_embedding_input(note: Note) -> str:
    parts = [note.title.strip(), note.content.strip()]
    if note.code_language:
        parts.insert(1, f"linguagem: {note.code_language}")
    return "\n\n".join(p for p in parts if p)


async def process_note_pipeline(
    db: Session,
    note_id: str,
    *,
    ai_provider: AiProvider,
    settings: Settings,
    api_key_override: str | None = None,
    provider_override: str | None = None,
) -> NoteProcessingResult:
    """Executa o pipeline completo de 3 estágios (máx. 2 chamadas de IA)."""
    note = db.get(Note, note_id)
    if note is None:
        raise ValueError(f"Nota '{note_id}' não encontrada para processamento.")

    # --- Estágio 1: Pré-processamento local (0 chamadas de IA) ---
    content_clean = note.content.strip()
    if len(content_clean) < settings.min_meaningful_content_chars:
        note.status = NoteStatus.SHORT_CONTENT.value
        note.error_message = None
        note.updated_at = utc_now()
        db.commit()
        return NoteProcessingResult(note_id=note.id, status=NoteStatus.SHORT_CONTENT)

    # --- Estágio 2: Vetorização (com cache) + Filtro de candidatas via NumPy ---
    used_cached_embedding = False
    if note.embedding_json and len(note.embedding_json) > 0:
        embedding = [float(v) for v in note.embedding_json]
        used_cached_embedding = True
    else:
        embedding = await ai_provider.embed_text(
            _build_embedding_input(note),
            task_type="RETRIEVAL_DOCUMENT",
            api_key_override=api_key_override,
            provider_override=provider_override,
        )
        note.embedding_json = embedding
        db.flush()

    rejected_peer_ids = _load_rejected_peer_ids(db, note.id)

    other_notes = list(
        db.scalars(
            select(Note).where(
                Note.id != note.id,
                owner_filter(Note.owner_uid, note.owner_uid),
                Note.archived.is_(False),
                Note.embedding_json.is_not(None),
            )
        ).all()
    )
    other_by_id = {n.id: n for n in other_notes}
    indexed = [
        IndexedVectorNote(
            id=n.id,
            embedding=n.embedding_json or [],
            concepts=n.concepts_json or [],
            title_terms=frozenset(extract_query_terms(n.title)),
            searchable_terms=frozenset(
                extract_query_terms(f"{n.summary or ''} {n.primary_theme or ''} {n.content}")
            ),
        )
        for n in other_notes
        if n.embedding_json
    ]

    note_terms = extract_query_terms(f"{note.title} {note.content}")
    filter_result = select_candidate_notes(
        embedding,
        indexed,
        query_terms=note_terms,
        rejected_note_ids=rejected_peer_ids,
    )

    candidate_inputs: list[CandidateNoteInput] = []
    valid_candidate_ids: set[str] = set()
    for match in filter_result.candidates:
        target = other_by_id.get(match.note_id)
        if target is None:
            continue
        valid_candidate_ids.add(target.id)
        candidate_inputs.append(
            CandidateNoteInput(
                id=target.id,
                title=target.title,
                summary=target.summary,
                content_excerpt=target.content[:900],
                primary_theme=target.primary_theme,
                concepts=list(target.concepts_json or []),
                similarity=match.similarity,
            )
        )

    # --- Estágio 3: Análise unificada em 1 única chamada (Gemini Flash) ---
    prompt_note = NotePromptInput(
        id=note.id,
        title=note.title,
        content=note.content,
        source_type=note.source_type,
        source_url=note.source_url,
        code_language=note.code_language,
    )
    analysis = await ai_provider.analyze_note(
        prompt_note,
        candidate_inputs,
        api_key_override=api_key_override,
        provider_override=provider_override,
    )

    approved_relations = filter_relations(
        analysis.relacoes,
        source_note_id=note.id,
        valid_candidate_ids=valid_candidate_ids,
        rejected_note_ids=rejected_peer_ids,
    )

    # Atualiza metadados da nota preservando conteúdo original intacto
    provisional_title = _derive_provisional_title(note.content, note.source_url)[
        : settings.max_note_title_chars
    ]
    if analysis.titulo_sugerido.strip() and (
        note.title == provisional_title or note.title == "Nota sem título"
    ):
        note.title = analysis.titulo_sugerido.strip()[: settings.max_note_title_chars]

    note.summary = analysis.resumo.strip()
    note.concepts_json = normalize_concepts(analysis.conceitos)
    note.primary_theme = analysis.tema_principal.strip()[:100]
    note.status = NoteStatus.READY.value
    note.error_message = None
    note.updated_at = utc_now()

    # Remove conexões automáticas antigas (origin='ai' e status='active') da nota ao reanalisar,
    # preservando conexões confirmadas pelo usuário e resoluções de conflito humanas.
    db.execute(
        delete(Connection).where(
            or_(
                Connection.source_note_id == note.id,
                Connection.target_note_id == note.id,
            ),
            Connection.origin == ConnectionOrigin.AI.value,
            Connection.status == ConnectionStatus.ACTIVE.value,
        )
    )
    db.flush()

    # Evita duplicar relações já mantidas (ex.: confirmadas pelo usuário) em qualquer direção
    preserved_conns = db.scalars(
        select(Connection).where(
            or_(
                Connection.source_note_id == note.id,
                Connection.target_note_id == note.id,
            )
        )
    ).all()
    existing_undirected_keys: set[tuple[str, str, str]] = set()
    for existing in preserved_conns:
        a, b = (
            (existing.source_note_id, existing.target_note_id)
            if existing.source_note_id < existing.target_note_id
            else (existing.target_note_id, existing.source_note_id)
        )
        existing_undirected_keys.add((a, b, existing.type))

    connections_created = 0
    contradictions_created = 0
    now = utc_now()

    for rel in approved_relations:
        a, b = (
            (note.id, rel.target_note_id)
            if note.id < rel.target_note_id
            else (rel.target_note_id, note.id)
        )
        key = (a, b, rel.connection_type.value)
        if key in existing_undirected_keys:
            continue
        existing_undirected_keys.add(key)

        db.add(
            Connection(
                owner_uid=note.owner_uid,
                source_note_id=note.id,
                target_note_id=rel.target_note_id,
                type=rel.connection_type.value,
                confidence=rel.confidence,
                justification=rel.justification,
                origin=ConnectionOrigin.AI.value,
                status=ConnectionStatus.ACTIVE.value,
                created_at=now,
            )
        )
        connections_created += 1
        if rel.connection_type == ConnectionType.CONTRADICTION:
            contradictions_created += 1

    db.commit()

    return NoteProcessingResult(
        note_id=note.id,
        status=NoteStatus.READY,
        connections_created=connections_created,
        contradictions_created=contradictions_created,
        duplicate_note_ids=filter_result.duplicate_note_ids,
        used_cached_embedding=used_cached_embedding,
    )
