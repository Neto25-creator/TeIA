"""Eval Suite objetiva com chamadas reais à API Gemini (Plano 03 Seção 9).

Execução manual sob demanda (requer GEMINI_API_KEY válida em backend/.env):
    cd backend
    uv run pytest -m eval -v
"""

from __future__ import annotations

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai.provider import GeminiProvider
from app.config import Settings, get_settings
from app.db.database import Base, create_db_engine
from app.db.models import Connection, ConnectionType, Note, NoteStatus, SourceType
from app.services.analysis_service import process_note_pipeline
from app.services.query_service import answer_memory_query


def _require_live_settings() -> Settings:
    get_settings.cache_clear()
    settings = get_settings()
    if not settings.gemini_api_key.strip():
        pytest.skip("GEMINI_API_KEY ausente em backend/.env — pulando Eval Suite real.")
    return settings


@pytest.mark.eval
@pytest.mark.asyncio
async def test_eval_suite_connections_contradictions_and_anti_hallucination() -> None:
    """Valida precisão de conexões, contradição real vs complemento e RAG anti-alucinação."""
    settings = _require_live_settings()
    provider = GeminiProvider(settings=settings)

    engine = create_db_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)

    with Session(engine) as db:
        # Base enxuta de referência (4 notas) para validar tudo gastando pouca cota gratuita:
        # 1) Proibição de ORM
        # 2) Adoção de ORM (CONTRADIÇÃO real com 1)
        # 3) Uso de selectinload no SQLAlchemy (COMPLEMENTO de 2 — NÃO pode ser contradição!)
        # 4) Receita de fermentação de pão (SEM RELAÇÃO com 1, 2 ou 3)
        n_no_orm = Note(
            title="Nunca usar ORM em produção",
            content=(
                "Decisão arquitetural estrita: nunca devemos usar ORM nos serviços de produção. "
                "Toda consulta precisa ser escrita em SQL puro manual para evitar sobrecarga."
            ),
            source_type=SourceType.TEXT.value,
            status=NoteStatus.PENDING.value,
        )
        n_use_orm = Note(
            title="Adotar SQLAlchemy ORM em todos os serviços",
            content=(
                "Decisão arquitetural oficial: adotamos SQLAlchemy ORM como padrão obrigatório "
                "em todos os serviços de produção para garantir portabilidade entre SQLite e PostgreSQL."
            ),
            source_type=SourceType.TEXT.value,
            status=NoteStatus.PENDING.value,
        )
        n_selectinload = Note(
            title="Usar selectinload no SQLAlchemy para evitar N+1",
            content=(
                "Ao usar SQLAlchemy ORM em listas com relacionamentos, configurar selectinload "
                "carrega os filhos em uma segunda consulta em lote e evita o problema N+1."
            ),
            source_type=SourceType.TEXT.value,
            status=NoteStatus.PENDING.value,
        )
        n_unrelated = Note(
            title="Fermentação lenta de pão artesanal",
            content=(
                "Manter a massa de pão sourdough na geladeira a 4 graus por 18 horas desenvolve "
                "acidez equilibrada e crosta crocante ao assar em panela de ferro pré-aquecida."
            ),
            source_type=SourceType.TEXT.value,
            status=NoteStatus.PENDING.value,
        )

        db.add_all([n_no_orm, n_use_orm, n_selectinload, n_unrelated])
        db.commit()

        # Processa sequencialmente pelo pipeline real (JSON Schema + NumPy + Gemini)
        for note in (n_no_orm, n_use_orm, n_selectinload, n_unrelated):
            result = await process_note_pipeline(
                db,
                note.id,
                ai_provider=provider,
                settings=settings,
            )
            assert result.status == NoteStatus.READY

        all_conns = list(db.scalars(select(Connection)).all())

        # 1) Contradição real entre n_no_orm e n_use_orm deve ser detectada
        orm_pair_conns = [
            c
            for c in all_conns
            if {c.source_note_id, c.target_note_id} == {n_no_orm.id, n_use_orm.id}
        ]
        assert any(c.type == ConnectionType.CONTRADICTION.value for c in orm_pair_conns), (
            f"Esperava contradição entre proibição e adoção de ORM; obtido: {orm_pair_conns}"
        )

        # 2) n_selectinload deve conectar a n_use_orm SEM ser marcada como contradição
        complement_pair_conns = [
            c
            for c in all_conns
            if {c.source_note_id, c.target_note_id} == {n_use_orm.id, n_selectinload.id}
        ]
        assert len(complement_pair_conns) >= 1, "Esperava ligação entre adoção de ORM e selectinload."
        assert all(c.type != ConnectionType.CONTRADICTION.value for c in complement_pair_conns), (
            "Par complementar não deveria ser classificado como contradição."
        )

        # 3) Nota não relacionada (pão) não deve se ligar a nenhuma nota de banco de dados
        bread_conns = [
            c
            for c in all_conns
            if n_unrelated.id in (c.source_note_id, c.target_note_id)
        ]
        assert bread_conns == [], f"Nota de pão não deveria gerar conexões; obtido: {bread_conns}"

        # 4) RAG com resposta na base: deve responder citando notas reais e apontar o conflito de ORM
        rag_hit = await answer_memory_query(
            db,
            "O que eu já registrei sobre usar ORM em produção?",
            ai_provider=provider,
        )
        assert rag_hit.found_context is True
        cited_ids = {c.id for c in rag_hit.cited_notes}
        assert cited_ids & {n_no_orm.id, n_use_orm.id}, (
            f"Esperava citação das notas de ORM; obtido: {cited_ids}"
        )
        assert len(rag_hit.related_conflicts) >= 1

        # 5) RAG anti-alucinação: pergunta fora da base deve recusar sem inventar resposta
        rag_miss = await answer_memory_query(
            db,
            "Qual foi o orçamento aprovado para a viagem ao Japão em 2029?",
            ai_provider=provider,
        )
        assert rag_miss.found_context is False
        assert rag_miss.cited_notes == []

    engine.dispose()
