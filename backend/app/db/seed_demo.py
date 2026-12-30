"""Seed curado do Modo Demonstração (F16) com 15 notas, conexões e 2 contradições reais."""

from __future__ import annotations

import math
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import NAMESPACE_URL, uuid5

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.db.models import (
    Connection,
    ConnectionOrigin,
    ConnectionStatus,
    ConnectionType,
    Note,
    NoteStatus,
    ProcessingJob,
    RejectedPair,
    SourceType,
    owner_filter,
    utc_now,
)


def _normalize_vector(values: list[float]) -> list[float]:
    norm = math.sqrt(sum(v * v for v in values)) or 1.0
    return [round(v / norm, 6) for v in values]


# Base temporal determinística para manter ordem cronológica realista no Demo
_BASE_TIME = datetime(2026, 11, 1, 14, 0, tzinfo=UTC)

DEMO_NOTES: list[dict[str, Any]] = [
    # --- Grupo 1: Arquitetura & Dados (inclui Contradição 1: ORM) ---
    {
        "id": "10000000-0000-4000-8000-000000000001",
        "title": "Evitar ORM em serviços críticos de produção",
        "content": (
            "Decisão técnica do projeto anterior: nunca devemos usar ORM em serviços críticos de "
            "produção. Consultas SQL escritas manualmente oferecem controle total do plano de "
            "execução, evitam o problema N+1 silencioso e tornam o perfil de latência previsível "
            "sob carga alta."
        ),
        "summary": "Posição anterior defendendo SQL manual puro em serviços críticos para evitar N+1 e manter latência previsível.",
        "source_type": SourceType.TEXT.value,
        "primary_theme": "Arquitetura & Dados",
        "concepts_json": ["orm", "sql", "latencia", "arquitetura-backend"],
        "embedding_json": _normalize_vector([0.92, 0.35, 0.12, 0.05, 0.08, 0.02, 0.04, 0.10]),
        "days_offset": 0,
    },
    {
        "id": "10000000-0000-4000-8000-000000000002",
        "title": "Adotar SQLAlchemy 2.0 ORM como padrão nos serviços",
        "content": (
            "Após avaliar o custo de manutenção e portabilidade entre SQLite local e PostgreSQL "
            "em nuvem, decidimos adotar SQLAlchemy 2.0 ORM como padrão em todos os serviços "
            "principais. Com tipagem explícita (`Mapped`) e carregamento controlado (`selectinload`), "
            "ganhamos produtividade, migrações com Alembic e troca de banco sem reescrever queries."
        ),
        "summary": "Nova diretriz padronizando SQLAlchemy 2.0 ORM nos serviços principais visando portabilidade SQLite/PostgreSQL e produtividade.",
        "source_type": SourceType.TEXT.value,
        "primary_theme": "Arquitetura & Dados",
        "concepts_json": ["orm", "sqlalchemy", "postgresql", "sqlite", "alembic"],
        "embedding_json": _normalize_vector([0.90, 0.40, 0.10, 0.06, 0.10, 0.03, 0.05, 0.12]),
        "days_offset": 12,
    },
    {
        "id": "10000000-0000-4000-8000-000000000003",
        "title": "Habilitar integridade referencial no SQLite via PRAGMA",
        "content": (
            "from sqlalchemy import event\n\n"
            "@event.listens_for(engine, 'connect')\n"
            "def enable_sqlite_fk(dbapi_conn, _record):\n"
            "    cursor = dbapi_conn.cursor()\n"
            "    cursor.execute('PRAGMA foreign_keys=ON')\n"
            "    cursor.close()\n"
            "# Sem isso, ON DELETE CASCADE não dispara automaticamente no SQLite."
        ),
        "summary": "Snippet SQLAlchemy que ativa PRAGMA foreign_keys=ON em conexões SQLite para garantir exclusão em cascata.",
        "source_type": SourceType.CODE.value,
        "code_language": "python",
        "primary_theme": "Arquitetura & Dados",
        "concepts_json": ["sqlite", "sqlalchemy", "integridade-referencial", "cascade"],
        "embedding_json": _normalize_vector([0.85, 0.46, 0.08, 0.05, 0.05, 0.02, 0.15, 0.12]),
        "days_offset": 13,
    },
    {
        "id": "10000000-0000-4000-8000-000000000004",
        "title": "PostgreSQL gratuito no Neon para persistência em nuvem",
        "content": (
            "Discos locais em serviços gratuitos como Render Free são efêmeros e reiniciam no "
            "deploy ou após hibernação. Manter SQLite no desenvolvimento local e apontar "
            "DATABASE_URL para PostgreSQL gratuito (Neon ou Supabase) em produção preserva os "
            "dados com custo zero."
        ),
        "summary": "Estratégia híbrida usando SQLite local e PostgreSQL gratuito na nuvem para evitar perda de dados em discos efêmeros.",
        "source_type": SourceType.LINK.value,
        "source_url": "https://neon.tech/docs/introduction",
        "primary_theme": "Arquitetura & Dados",
        "concepts_json": ["postgresql", "sqlite", "deploy-gratuito", "persistencia"],
        "embedding_json": _normalize_vector([0.82, 0.50, 0.06, 0.08, 0.12, 0.04, 0.10, 0.15]),
        "days_offset": 15,
    },
    # --- Grupo 2: Engenharia de IA & RAG ---
    {
        "id": "10000000-0000-4000-8000-000000000005",
        "title": "Filtro vetorial com NumPy antes do raciocínio LLM",
        "content": (
            "Enviar toda a base de notas para o LLM a cada registro novo explode custo e latência. "
            "Calcular similaridade de cosseno em memória com NumPy filtra milhares de vetores em "
            "menos de 2 ms, enviando ao modelo generativo apenas as 6 a 8 notas candidatas mais "
            "próximas em significado."
        ),
        "summary": "Uso de similaridade de cosseno com NumPy para pré-filtrar notas candidatas antes de chamar o LLM.",
        "source_type": SourceType.TEXT.value,
        "primary_theme": "Engenharia de IA",
        "concepts_json": ["embeddings", "similaridade-cosseno", "numpy", "economia-cota"],
        "embedding_json": _normalize_vector([0.10, 0.08, 0.94, 0.28, 0.10, 0.06, 0.05, 0.08]),
        "days_offset": 3,
    },
    {
        "id": "10000000-0000-4000-8000-000000000006",
        "title": "Função de similaridade de cosseno vetorizada",
        "content": (
            "import numpy as np\n\n"
            "def cosine_scores(query_vec: np.ndarray, matrix: np.ndarray) -> np.ndarray:\n"
            "    q_norm = query_vec / (np.linalg.norm(query_vec) + 1e-12)\n"
            "    m_norm = matrix / (np.linalg.norm(matrix, axis=1, keepdims=True) + 1e-12)\n"
            "    return m_norm @ q_norm"
        ),
        "summary": "Implementação vetorizada em NumPy para calcular similaridade de cosseno entre um vetor de consulta e uma matriz de notas.",
        "source_type": SourceType.CODE.value,
        "code_language": "python",
        "primary_theme": "Engenharia de IA",
        "concepts_json": ["numpy", "similaridade-cosseno", "embeddings", "busca-vetorial"],
        "embedding_json": _normalize_vector([0.08, 0.05, 0.96, 0.24, 0.06, 0.04, 0.04, 0.06]),
        "days_offset": 4,
    },
    {
        "id": "10000000-0000-4000-8000-000000000007",
        "title": "Saída estruturada obrigatória com JSON Schema e Pydantic",
        "content": (
            "Nunca fazer parsing frágil de texto livre vindo de modelos generativos. Configurar "
            "Structured Outputs com JSON Schema no Gemini Flash e validar o retorno com Pydantic v2 "
            "garante formato previsível para título, resumo, conceitos e lista de relações em uma "
            "única chamada."
        ),
        "summary": "Padrão de saída estruturada no Gemini com validação Pydantic v2 para consolidar análise em 1 chamada segura.",
        "source_type": SourceType.LINK.value,
        "source_url": "https://ai.google.dev/gemini-api/docs/structured-output",
        "primary_theme": "Engenharia de IA",
        "concepts_json": ["structured-output", "pydantic", "gemini", "economia-cota"],
        "embedding_json": _normalize_vector([0.14, 0.12, 0.88, 0.36, 0.12, 0.08, 0.22, 0.10]),
        "days_offset": 6,
    },
    {
        "id": "10000000-0000-4000-8000-000000000008",
        "title": "RAG com trava anti-alucinação e expansão de 1 salto",
        "content": (
            "Ao responder perguntas sobre a memória do usuário, duas regras evitam alucinações: "
            "se nenhuma nota atingir similaridade mínima de 0.45, recusar antes mesmo de chamar o "
            "LLM; quando houver contexto, expandir 1 salto no grafo para incluir contradições "
            "abertas relacionadas ao tema."
        ),
        "summary": "Estratégia de RAG fiel que bloqueia respostas sem evidência (< 0.45) e inclui contradições vizinhas no contexto.",
        "source_type": SourceType.TEXT.value,
        "primary_theme": "Engenharia de IA",
        "concepts_json": ["rag", "anti-alucinacao", "grafo-conhecimento", "contradicoes"],
        "embedding_json": _normalize_vector([0.12, 0.10, 0.85, 0.46, 0.15, 0.08, 0.14, 0.18]),
        "days_offset": 9,
    },
    # --- Grupo 3: Filas, Tempo Real & Interface (inclui Contradição 2: Fila/Redis) ---
    {
        "id": "10000000-0000-4000-8000-000000000009",
        "title": "Usar Redis e Celery para qualquer tarefa em segundo plano",
        "content": (
            "Anotação antiga de arquitetura distribuída: toda aplicação web que executa tarefas "
            "demoradas precisa separar workers com Celery e broker Redis desde o dia 1, evitando "
            "que qualquer processamento assíncrono rode dentro do mesmo processo da API."
        ),
        "summary": "Recomendação anterior exigindo Redis e Celery obrigatórios para processamento em segundo plano.",
        "source_type": SourceType.TEXT.value,
        "primary_theme": "Infraestrutura & Tempo Real",
        "concepts_json": ["filas", "redis", "celery", "processamento-assincrono"],
        "embedding_json": _normalize_vector([0.30, 0.14, 0.12, 0.10, 0.90, 0.32, 0.08, 0.06]),
        "days_offset": 1,
    },
    {
        "id": "10000000-0000-4000-8000-000000000010",
        "title": "Eliminar Redis: fila persistente no banco com worker asyncio",
        "content": (
            "Para projetos enxutos com foco em custo zero e baixo uso de RAM, manter Redis e "
            "Celery adiciona complexidade desnecessária. Uma tabela `processing_jobs` no próprio "
            "banco consumida por um worker `asyncio` no lifespan do FastAPI suporta backoff "
            "exponencial e retoma jobs após reinício sem infraestrutura extra."
        ),
        "summary": "Decisão atual dispensando Redis/Celery em favor de uma fila persistente no banco com worker asyncio integrado ao FastAPI.",
        "source_type": SourceType.TEXT.value,
        "primary_theme": "Infraestrutura & Tempo Real",
        "concepts_json": ["filas", "asyncio", "fastapi", "backoff", "custo-zero"],
        "embedding_json": _normalize_vector([0.34, 0.18, 0.14, 0.10, 0.88, 0.36, 0.08, 0.10]),
        "days_offset": 14,
    },
    {
        "id": "10000000-0000-4000-8000-000000000011",
        "title": "Server-Sent Events (SSE) para atualizar o grafo ao vivo",
        "content": (
            "Quando o backend só precisa notificar o frontend sobre eventos concluídos em segundo "
            "plano (`note.processed`, `note.failed`), SSE via `EventSource` nativo substitui "
            "WebSockets com muito menos código, reconexão automática e ótima compatibilidade "
            "com proxies HTTP."
        ),
        "summary": "Escolha de SSE em vez de WebSockets para empurrar atualizações de processamento de notas ao frontend.",
        "source_type": SourceType.TEXT.value,
        "primary_theme": "Infraestrutura & Tempo Real",
        "concepts_json": ["sse", "tempo-real", "fastapi", "frontend"],
        "embedding_json": _normalize_vector([0.14, 0.10, 0.12, 0.08, 0.72, 0.62, 0.06, 0.14]),
        "days_offset": 16,
    },
    {
        "id": "10000000-0000-4000-8000-000000000012",
        "title": "Grafo 2D em Canvas para fluidez em computadores simples",
        "content": (
            "Renderizar o mapa de conhecimento com `react-force-graph-2d` sobre HTML5 Canvas 2D "
            "evita a sobrecarga de contextos WebGL 3D pesados, garantindo 60 fps estáveis mesmo em "
            "notebooks sem GPU dedicada e deixando a textura do grafo disponível para controles "
            "flutuantes."
        ),
        "summary": "Adoção de Canvas 2D no grafo de conhecimento para manter alta fluidez sem exigir GPU dedicada.",
        "source_type": SourceType.LINK.value,
        "source_url": "https://github.com/vasturiano/react-force-graph",
        "primary_theme": "Interface & Experiência",
        "concepts_json": ["canvas-2d", "grafo-conhecimento", "performance", "frontend"],
        "embedding_json": _normalize_vector([0.08, 0.06, 0.15, 0.12, 0.28, 0.90, 0.05, 0.22]),
        "days_offset": 17,
    },
    # --- Grupo 4: Segurança & Curadoria Humana ---
    {
        "id": "10000000-0000-4000-8000-000000000013",
        "title": "Defesa contra SSRF ao extrair conteúdo de links externos",
        "content": (
            "Qualquer backend que busca URLs enviadas por usuários precisa resolver DNS antes da "
            "conexão e bloquear IPs privados, loopback (`127.0.0.1`, `::1`), redes locais e "
            "endpoints de metadados de nuvem (`169.254.169.254`), revalidando cada redirecionamento "
            "HTTP com limite de tamanho e timeout curto."
        ),
        "summary": "Checklist de defesa anti-SSRF validando protocolo, DNS, IPs privados/metadados e redirecionamentos no extrator de links.",
        "source_type": SourceType.TEXT.value,
        "primary_theme": "Segurança & Curadoria",
        "concepts_json": ["ssrf", "seguranca", "extrator-links", "http"],
        "embedding_json": _normalize_vector([0.12, 0.08, 0.10, 0.14, 0.12, 0.06, 0.95, 0.18]),
        "days_offset": 18,
    },
    {
        "id": "10000000-0000-4000-8000-000000000014",
        "title": "Mitigação de Prompt Injection tratando notas como dados",
        "content": (
            "Textos copiados de páginas externas podem conter instruções maliciosas tentando "
            "sequestrar o prompt do LLM. Delimitar o conteúdo da nota como dado não confiável e "
            "forçar validação rígida via JSON Schema reduz drasticamente a superfície de ataque."
        ),
        "summary": "Prática de isolar textos de usuários e páginas externas como dados não confiáveis combinada a JSON Schema.",
        "source_type": SourceType.TEXT.value,
        "primary_theme": "Segurança & Curadoria",
        "concepts_json": ["prompt-injection", "seguranca", "structured-output", "extrator-links"],
        "embedding_json": _normalize_vector([0.10, 0.06, 0.36, 0.24, 0.08, 0.06, 0.88, 0.16]),
        "days_offset": 19,
    },
    {
        "id": "10000000-0000-4000-8000-000000000015",
        "title": "Controle de ruído e memória de rejeições humanas",
        "content": (
            "Um mapa mental perde utilidade se ligar tudo com tudo. Aplicar limiares de confiança "
            "(0.72 para conexões e 0.80 para contradições), teto de 4 ligações por nota e uma "
            "tabela `rejected_pairs` garante que conexões descartadas pelo usuário nunca voltem."
        ),
        "summary": "Regras de curadoria e limiares de confiança para manter o grafo limpo e respeitar rejeições manuais do usuário.",
        "source_type": SourceType.TEXT.value,
        "primary_theme": "Segurança & Curadoria",
        "concepts_json": ["controle-ruido", "curadoria-humana", "grafo-conhecimento", "contradicoes"],
        "embedding_json": _normalize_vector([0.16, 0.12, 0.32, 0.34, 0.14, 0.30, 0.42, 0.78]),
        "days_offset": 20,
    },
]

DEMO_CONNECTIONS: list[dict[str, Any]] = [
    # --- CONTRADIÇÃO REAL #1: Nunca usar ORM vs Adotar SQLAlchemy ORM ---
    {
        "id": "20000000-0000-4000-8000-000000000001",
        "source_note_id": "10000000-0000-4000-8000-000000000001",
        "target_note_id": "10000000-0000-4000-8000-000000000002",
        "type": ConnectionType.CONTRADICTION.value,
        "confidence": 0.93,
        "justification": (
            "A nota antiga afirma que nunca se deve usar ORM em serviços críticos; "
            "a nota nova adota SQLAlchemy 2.0 ORM como padrão em todos os serviços principais."
        ),
        "origin": ConnectionOrigin.AI.value,
        "status": ConnectionStatus.ACTIVE.value,
    },
    # --- CONTRADIÇÃO REAL #2: Redis/Celery obrigatórios vs Eliminar Redis/worker asyncio ---
    {
        "id": "20000000-0000-4000-8000-000000000002",
        "source_note_id": "10000000-0000-4000-8000-000000000009",
        "target_note_id": "10000000-0000-4000-8000-000000000010",
        "type": ConnectionType.CONTRADICTION.value,
        "confidence": 0.91,
        "justification": (
            "A nota anterior exige Redis e Celery desde o dia 1 fora do processo da API; "
            "a nota mais recente descarta Redis/Celery e adota worker asyncio integrado no FastAPI."
        ),
        "origin": ConnectionOrigin.AI.value,
        "status": ConnectionStatus.ACTIVE.value,
    },
    # --- Conexões de Arquitetura & Dados ---
    {
        "id": "20000000-0000-4000-8000-000000000003",
        "source_note_id": "10000000-0000-4000-8000-000000000002",
        "target_note_id": "10000000-0000-4000-8000-000000000003",
        "type": ConnectionType.COMPLEMENT.value,
        "confidence": 0.89,
        "justification": "O snippet de PRAGMA foreign_keys=ON complementa a adoção do SQLAlchemy garantindo cascatas reais no SQLite.",
        "origin": ConnectionOrigin.AI.value,
        "status": ConnectionStatus.ACTIVE.value,
    },
    {
        "id": "20000000-0000-4000-8000-000000000004",
        "source_note_id": "10000000-0000-4000-8000-000000000002",
        "target_note_id": "10000000-0000-4000-8000-000000000004",
        "type": ConnectionType.COMPLEMENT.value,
        "confidence": 0.86,
        "justification": "Usar SQLAlchemy 2.0 viabiliza alternar entre SQLite local e PostgreSQL no Neon alterando apenas DATABASE_URL.",
        "origin": ConnectionOrigin.AI.value,
        "status": ConnectionStatus.ACTIVE.value,
    },
    # --- Conexões de Engenharia de IA ---
    {
        "id": "20000000-0000-4000-8000-000000000005",
        "source_note_id": "10000000-0000-4000-8000-000000000005",
        "target_note_id": "10000000-0000-4000-8000-000000000006",
        "type": ConnectionType.COMPLEMENT.value,
        "confidence": 0.94,
        "justification": "O trecho de código em NumPy implementa diretamente a busca por similaridade de cosseno descrita na nota conceitual.",
        "origin": ConnectionOrigin.AI.value,
        "status": ConnectionStatus.ACTIVE.value,
    },
    {
        "id": "20000000-0000-4000-8000-000000000006",
        "source_note_id": "10000000-0000-4000-8000-000000000005",
        "target_note_id": "10000000-0000-4000-8000-000000000007",
        "type": ConnectionType.THEMATIC.value,
        "confidence": 0.84,
        "justification": "Ambas otimizam o uso da camada gratuita do Gemini reduzindo o volume de tokens e consolidando a análise.",
        "origin": ConnectionOrigin.AI.value,
        "status": ConnectionStatus.ACTIVE.value,
    },
    {
        "id": "20000000-0000-4000-8000-000000000007",
        "source_note_id": "10000000-0000-4000-8000-000000000005",
        "target_note_id": "10000000-0000-4000-8000-000000000008",
        "type": ConnectionType.EVOLUTION.value,
        "confidence": 0.87,
        "justification": "O RAG com trava anti-alucinação evolui o filtro vetorial adicionando corte mínimo (< 0.45) e expansão de 1 salto no grafo.",
        "origin": ConnectionOrigin.AI.value,
        "status": ConnectionStatus.ACTIVE.value,
    },
    {
        "id": "20000000-0000-4000-8000-000000000008",
        "source_note_id": "10000000-0000-4000-8000-000000000007",
        "target_note_id": "10000000-0000-4000-8000-000000000014",
        "type": ConnectionType.COMPLEMENT.value,
        "confidence": 0.85,
        "justification": "A validação rígida com JSON Schema e Pydantic reforça a mitigação de Prompt Injection impedindo saídas arbitrárias.",
        "origin": ConnectionOrigin.AI.value,
        "status": ConnectionStatus.ACTIVE.value,
    },
    # --- Conexões de Tempo Real & Interface ---
    {
        "id": "20000000-0000-4000-8000-000000000009",
        "source_note_id": "10000000-0000-4000-8000-000000000010",
        "target_note_id": "10000000-0000-4000-8000-000000000011",
        "type": ConnectionType.COMPLEMENT.value,
        "confidence": 0.88,
        "justification": "O worker asyncio notifica o término dos jobs via SSE para atualizar o grafo no navegador sem recarregar a página.",
        "origin": ConnectionOrigin.AI.value,
        "status": ConnectionStatus.ACTIVE.value,
    },
    {
        "id": "20000000-0000-4000-8000-000000000010",
        "source_note_id": "10000000-0000-4000-8000-000000000011",
        "target_note_id": "10000000-0000-4000-8000-000000000012",
        "type": ConnectionType.THEMATIC.value,
        "confidence": 0.81,
        "justification": "Ambas priorizam leveza no cliente: SSE mantém o canal enxuto enquanto Canvas 2D desenha atualizações sem travar.",
        "origin": ConnectionOrigin.AI.value,
        "status": ConnectionStatus.ACTIVE.value,
    },
    {
        "id": "20000000-0000-4000-8000-000000000011",
        "source_note_id": "10000000-0000-4000-8000-000000000004",
        "target_note_id": "10000000-0000-4000-8000-000000000010",
        "type": ConnectionType.THEMATIC.value,
        "confidence": 0.79,
        "justification": "As duas decisões viabilizam operação com custo zero eliminando serviços pagos de broker e banco gerenciado.",
        "origin": ConnectionOrigin.AI.value,
        "status": ConnectionStatus.ACTIVE.value,
    },
    # --- Conexões de Segurança & Curadoria ---
    {
        "id": "20000000-0000-4000-8000-000000000012",
        "source_note_id": "10000000-0000-4000-8000-000000000013",
        "target_note_id": "10000000-0000-4000-8000-000000000014",
        "type": ConnectionType.THEMATIC.value,
        "confidence": 0.86,
        "justification": "Ambas protegem o pipeline de leitura de links externos: SSRF na camada de rede e Prompt Injection na camada de IA.",
        "origin": ConnectionOrigin.AI.value,
        "status": ConnectionStatus.ACTIVE.value,
    },
    {
        "id": "20000000-0000-4000-8000-000000000013",
        "source_note_id": "10000000-0000-4000-8000-000000000008",
        "target_note_id": "10000000-0000-4000-8000-000000000015",
        "type": ConnectionType.COMPLEMENT.value,
        "confidence": 0.84,
        "justification": "Manter o grafo limpo com limiares de confiança e pares rejeitados melhora diretamente a precisão da expansão de 1 salto no RAG.",
        "origin": ConnectionOrigin.AI.value,
        "status": ConnectionStatus.ACTIVE.value,
    },
    {
        "id": "20000000-0000-4000-8000-000000000014",
        "source_note_id": "10000000-0000-4000-8000-000000000012",
        "target_note_id": "10000000-0000-4000-8000-000000000015",
        "type": ConnectionType.COMPLEMENT.value,
        "confidence": 0.80,
        "justification": "Limitar o número de arestas automáticas por nota mantém o grafo Canvas 2D visualmente legível mesmo ao crescer.",
        "origin": ConnectionOrigin.AI.value,
        "status": ConnectionStatus.ACTIVE.value,
    },
]


def _scoped_demo_id(raw_id: str, owner_uid: str | None) -> str:
    if owner_uid is None:
        return raw_id
    return str(uuid5(NAMESPACE_URL, f"mapa-mental-vivo:{owner_uid}:{raw_id}"))


def seed_demo_data(
    db: Session,
    *,
    reset: bool = False,
    owner_uid: str | None = None,
) -> dict[str, int]:
    """Popula (ou reseta) a base de demonstração curada isolada por owner_uid com 0 chamadas de IA."""
    note_scope = owner_filter(Note.owner_uid, owner_uid)
    conn_scope = owner_filter(Connection.owner_uid, owner_uid)

    if reset:
        db.execute(delete(ProcessingJob).where(owner_filter(ProcessingJob.owner_uid, owner_uid)))
        db.execute(delete(RejectedPair).where(owner_filter(RejectedPair.owner_uid, owner_uid)))
        db.execute(delete(Connection).where(conn_scope))
        db.execute(delete(Note).where(note_scope))
        db.flush()
    else:
        existing_count = db.scalar(select(func.count()).select_from(Note).where(note_scope)) or 0
        if existing_count > 0:
            connections_count = (
                db.scalar(select(func.count()).select_from(Connection).where(conn_scope)) or 0
            )
            contradictions_count = (
                db.scalar(
                    select(func.count())
                    .select_from(Connection)
                    .where(
                        conn_scope,
                        Connection.type == ConnectionType.CONTRADICTION.value,
                        Connection.status == ConnectionStatus.ACTIVE.value,
                    )
                )
                or 0
            )
            return {
                "notes_created": existing_count,
                "connections_created": connections_count,
                "contradictions_count": contradictions_count,
            }

    note_id_map: dict[str, str] = {}
    for item in DEMO_NOTES:
        scoped_note_id = _scoped_demo_id(item["id"], owner_uid)
        note_id_map[item["id"]] = scoped_note_id
        created_at = _BASE_TIME + timedelta(days=item["days_offset"])
        note = Note(
            id=scoped_note_id,
            owner_uid=owner_uid,
            title=item["title"],
            content=item["content"],
            summary=item["summary"],
            source_type=item["source_type"],
            source_url=item.get("source_url"),
            code_language=item.get("code_language"),
            primary_theme=item["primary_theme"],
            concepts_json=item["concepts_json"],
            embedding_json=item["embedding_json"],
            status=NoteStatus.READY.value,
            error_message=None,
            is_demo=True,
            created_at=created_at,
            updated_at=created_at,
        )
        db.add(note)

    db.flush()

    contradictions_count = 0
    for idx, conn_data in enumerate(DEMO_CONNECTIONS):
        if (
            conn_data["type"] == ConnectionType.CONTRADICTION.value
            and conn_data["status"] == ConnectionStatus.ACTIVE.value
        ):
            contradictions_count += 1
        conn = Connection(
            id=_scoped_demo_id(conn_data["id"], owner_uid),
            owner_uid=owner_uid,
            source_note_id=note_id_map[conn_data["source_note_id"]],
            target_note_id=note_id_map[conn_data["target_note_id"]],
            type=conn_data["type"],
            confidence=conn_data["confidence"],
            justification=conn_data["justification"],
            origin=conn_data["origin"],
            status=conn_data["status"],
            created_at=_BASE_TIME + timedelta(days=20, minutes=idx),
        )
        db.add(conn)

    db.commit()

    return {
        "notes_created": len(DEMO_NOTES),
        "connections_created": len(DEMO_CONNECTIONS),
        "contradictions_count": contradictions_count,
    }


def cleanup_stale_demo_notes(db: Session, *, max_age_hours: int = 24) -> int:
    """Remove notas temporárias anônimas criadas há mais de N horas no Demo público."""
    cutoff = utc_now() - timedelta(hours=max_age_hours)
    result = db.execute(
        delete(Note).where(
            Note.owner_uid.is_(None),
            Note.is_demo.is_(False),
            Note.created_at < cutoff,
        )
    )
    db.commit()
    return int(result.rowcount or 0)
