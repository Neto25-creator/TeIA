"""Serviço de consulta fiel à memória (RAG com expansão de 1 salto no grafo — F15)."""

from __future__ import annotations

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.ai.noise_filter import extract_query_terms
from app.ai.provider import AiProvider
from app.ai.schemas import RagConflictContext, RagContextNote
from app.ai.vector_search import (
    RAG_MIN_SIMILARITY,
    IndexedVectorNote,
    search_rag_notes,
)
from app.db.models import Connection, ConnectionStatus, ConnectionType, Note, owner_filter
from app.schemas.query import CitedNoteRead, ConflictAlertRead, QueryResponse

_NO_CONTEXT_MESSAGE = (
    "Não encontrei registros suficientes na sua base de notas para responder a essa pergunta "
    "com segurança. Adicione novas notas sobre o assunto e tente novamente."
)
_MAX_NEIGHBOR_NOTES = 4


async def answer_memory_query(
    db: Session,
    question: str,
    *,
    ai_provider: AiProvider,
    owner_uid: str | None = None,
    api_key_override: str | None = None,
    provider_override: str | None = None,
    min_similarity: float = RAG_MIN_SIMILARITY,
) -> QueryResponse:
    """Responde exclusivamente com base nas notas do usuário (Plano 03 Seção 7)."""
    clean_question = question.strip()
    vectorized_notes = list(
        db.scalars(
            select(Note).where(
                owner_filter(Note.owner_uid, owner_uid),
                Note.archived.is_(False),
                Note.embedding_json.is_not(None),
            )
        ).all()
    )

    if not vectorized_notes:
        return QueryResponse(
            answer=_NO_CONTEXT_MESSAGE,
            found_context=False,
            max_similarity=0.0,
            cited_notes=[],
            conflict_alerts=[],
            related_conflicts=[],
        )

    # Passo 1: Vetorizar a pergunta (1 chamada de Embedding)
    query_vec = await ai_provider.embed_text(
        clean_question,
        task_type="RETRIEVAL_QUERY",
        api_key_override=api_key_override,
        provider_override=provider_override,
    )

    # Passo 2: Busca vetorial + correspondência de conceitos (com fallback lexical para Demo 8d)
    notes_by_id = {n.id: n for n in vectorized_notes}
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
        for n in vectorized_notes
        if n.embedding_json
    ]
    query_terms = extract_query_terms(clean_question)
    matches, max_similarity = search_rag_notes(
        query_vec,
        query_terms,
        indexed,
        min_similarity=min_similarity,
        top_k=6,
    )

    # Passo 3: Trava anti-alucinação pré-chamada (< 0.45 não chama o Gemini Flash!)
    if not matches:
        return QueryResponse(
            answer=_NO_CONTEXT_MESSAGE,
            found_context=False,
            max_similarity=round(max_similarity, 4),
            cited_notes=[],
            conflict_alerts=[],
            related_conflicts=[],
        )

    similarity_by_id: dict[str, float] = {m.note_id: m.similarity for m in matches}
    seed_ids = [m.note_id for m in matches]
    seed_id_set = set(seed_ids)

    # Expansão de 1 salto no grafo (priorizando contradições abertas ligadas ao tema)
    incident_conns = list(
        db.scalars(
            select(Connection).where(
                owner_filter(Connection.owner_uid, owner_uid),
                or_(
                    Connection.source_note_id.in_(seed_ids),
                    Connection.target_note_id.in_(seed_ids),
                ),
                Connection.status.in_(
                    [
                        ConnectionStatus.ACTIVE.value,
                        ConnectionStatus.RESOLVED_EVOLUTION.value,
                    ]
                ),
            )
        ).all()
    )

    # Ordena priorizando contradições abertas e depois maior confiança
    incident_conns.sort(
        key=lambda c: (
            1
            if (
                c.type == ConnectionType.CONTRADICTION.value
                and c.status == ConnectionStatus.ACTIVE.value
            )
            else 0,
            c.confidence,
        ),
        reverse=True,
    )

    neighbor_ids: list[str] = []
    for conn in incident_conns:
        peer_id = (
            conn.target_note_id
            if conn.source_note_id in seed_id_set
            else conn.source_note_id
        )
        if peer_id not in seed_id_set and peer_id not in neighbor_ids:
            neighbor_ids.append(peer_id)
            if len(neighbor_ids) >= _MAX_NEIGHBOR_NOTES:
                break

    # Garante que notas vizinhas (mesmo sem embedding ainda) estejam carregadas
    missing_neighbor_ids = [nid for nid in neighbor_ids if nid not in notes_by_id]
    if missing_neighbor_ids:
        extra_notes = db.scalars(
            select(Note).where(
                Note.id.in_(missing_neighbor_ids),
                owner_filter(Note.owner_uid, owner_uid),
                Note.archived.is_(False),
            )
        ).all()
        for extra in extra_notes:
            notes_by_id[extra.id] = extra

    context_notes: list[RagContextNote] = []
    for nid in seed_ids:
        n = notes_by_id[nid]
        context_notes.append(
            RagContextNote(
                id=n.id,
                title=n.title,
                summary=n.summary,
                content=n.content,
                primary_theme=n.primary_theme,
                concepts=list(n.concepts_json or []),
                similarity=similarity_by_id[nid],
                is_graph_neighbor=False,
            )
        )
    for nid in neighbor_ids:
        n = notes_by_id.get(nid)
        if n is None:
            continue
        context_notes.append(
            RagContextNote(
                id=n.id,
                title=n.title,
                summary=n.summary,
                content=n.content,
                primary_theme=n.primary_theme,
                concepts=list(n.concepts_json or []),
                similarity=0.0,
                is_graph_neighbor=True,
            )
        )

    context_id_set = {c.id for c in context_notes}
    context_map = {c.id: c for c in context_notes}

    # Extrai contradições abertas cujas duas pontas estão no subgrafo recuperado
    conflict_contexts: list[RagConflictContext] = []
    seen_conflict_ids: set[str] = set()
    for conn in incident_conns:
        if (
            conn.type == ConnectionType.CONTRADICTION.value
            and conn.status == ConnectionStatus.ACTIVE.value
            and conn.id not in seen_conflict_ids
            and conn.source_note_id in context_id_set
            and conn.target_note_id in context_id_set
        ):
            seen_conflict_ids.add(conn.id)
            src = notes_by_id[conn.source_note_id]
            tgt = notes_by_id[conn.target_note_id]
            conflict_contexts.append(
                RagConflictContext(
                    connection_id=conn.id,
                    source_note_id=src.id,
                    source_title=src.title,
                    target_note_id=tgt.id,
                    target_title=tgt.title,
                    justification=conn.justification,
                )
            )

    # Passo 4: Resposta fundamentada em JSON estruturado (1 chamada Gemini Flash, com 1 retry curto em 503/429 transitório)
    import asyncio
    from app.ai.provider import AiRateLimitError

    try:
        llm_output = await ai_provider.answer_query(
            clean_question,
            context_notes,
            conflict_contexts,
            api_key_override=api_key_override,
            provider_override=provider_override,
        )
    except AiRateLimitError:
        await asyncio.sleep(1.5)
        llm_output = await ai_provider.answer_query(
            clean_question,
            context_notes,
            conflict_contexts,
            api_key_override=api_key_override,
            provider_override=provider_override,
        )

    # Validação estrita: aceita apenas IDs citados que realmente pertenciam ao contexto enviado
    cited_notes: list[CitedNoteRead] = []
    seen_cited: set[str] = set()
    for raw_id in llm_output.notas_citadas:
        cid = raw_id.strip()
        if cid in context_map and cid not in seen_cited:
            seen_cited.add(cid)
            ctx = context_map[cid]
            cited_notes.append(
                CitedNoteRead(
                    id=ctx.id,
                    title=ctx.title,
                    summary=ctx.summary,
                    primary_theme=ctx.primary_theme,
                    similarity=round(ctx.similarity, 4),
                    is_graph_neighbor=ctx.is_graph_neighbor,
                )
            )

    related_conflicts = [
        ConflictAlertRead(
            connection_id=c.connection_id,
            source_note_id=c.source_note_id,
            source_title=c.source_title,
            target_note_id=c.target_note_id,
            target_title=c.target_title,
            justification=c.justification,
        )
        for c in conflict_contexts
    ]

    # Só exibe alertas de conflito quando houver contradição aberta real no banco (evita alertas fantasmas da LLM)
    if conflict_contexts:
        conflict_alerts = [a.strip() for a in llm_output.alertas_de_conflito if a.strip()]
        if not conflict_alerts:
            conflict_alerts = [
                f"Conflito aberto entre '{c.source_title}' e '{c.target_title}': {c.justification}"
                for c in conflict_contexts
            ]
    else:
        conflict_alerts = []

    has_grounded_evidence = len(cited_notes) > 0
    return QueryResponse(
        answer=llm_output.resposta.strip(),
        found_context=has_grounded_evidence,
        max_similarity=round(max_similarity, 4),
        cited_notes=cited_notes,
        conflict_alerts=conflict_alerts if has_grounded_evidence else [],
        related_conflicts=related_conflicts if has_grounded_evidence else [],
    )
