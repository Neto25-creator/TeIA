# Plano 04 — Arquitetura de Software e Stack Tecnológica

> **Escopo deste documento:** definir as tecnologias, o desenho arquitetural, a modelagem do banco de dados, o sistema de fila em segundo plano, a estrutura de pastas e a estratégia de testes — combinando **React + Vite + TypeScript (frontend)** com **Python + FastAPI (backend de IA)**, otimizado para **rodar leve em computadores fracos**, com **custo zero** e alto impacto em portfólio. Visual/UX e deploy/segurança detalhada ficam nos próximos planos.

---

## 1. Escolha da Stack (Otimizada para PC Fraco e Portfólio de IA)

### Frontend (`frontend/`)
- **React + Vite + TypeScript:** build ultrarrápido, leve para PCs fracos e ideal para uma aplicação interativa focada em grafo em tempo real.
- **Tailwind CSS:** estilização limpa e rápida sem bibliotecas pesadas.
- **Motor de Grafo: `react-force-graph-2d`:** renderiza em **HTML5 Canvas 2D** (muito mais leve que WebGL 3D), rodando fluido mesmo sem placa de vídeo dedicada.
- **Estado de Servidor: TanStack Query:** cache inteligente, sincronização limpa e controle claro de estados de carregamento/erro.
- **Tempo Real: SSE (Server-Sent Events):** canal nativo do navegador para receber atualizações do backend assim que uma nota terminar de ser analisada — mais leve e simples que WebSockets.

### Backend de IA (`backend/`)
- **Python 3.12+ + FastAPI:**
  - **Por que Python + FastAPI?** É o padrão mais valorizado no mercado de Engenharia de IA, extremamente rápido, assíncrono por natureza e já gera documentação interativa automática (**Swagger / OpenAPI** em `/docs`).
  - **Gestão de dependências:** `pyproject.toml` com ambiente virtual (`uv` ou `venv` padrão).
- **Validação: Pydantic v2:** valida requisições HTTP, configurações (`.env`) e o JSON estruturado retornado pelo Gemini antes de gravar no banco.
- **SDK Oficial do Gemini (`google-genai`):** integração nativa com Structured Output (JSON Schema) e Embeddings, isolada atrás de uma interface (`AiProvider`) para permitir testes sem custo e futura troca de provedor.
- **Busca Vetorial Leve: `numpy`:** calcula similaridade de cosseno em memória em **menos de 2 milissegundos** para milhares de notas — sem exigir bancos vetoriais pesados ou Docker.
- **Leitura de Links (`F03`):** `httpx` (assíncrono) + `trafilatura` — extrai o texto principal de artigos de forma leve e limpa, sem abrir navegador oculto.

### Banco de Dados
- **SQLite + SQLAlchemy 2.0 + Alembic:**
  - **Local (PC fraco):** SQLite em arquivo único — zero instalação de servidor, sem Docker e consumo mínimo de RAM.
  - **Pronto para a nuvem:** por usar **SQLAlchemy**, migrar para **PostgreSQL (ex.: Supabase gratuito)** no deploy exige basicamente trocar a variável `DATABASE_URL`, sem reescrever as regras de negócio.

### Fila em Segundo Plano (Sem Redis / Sem Celery / Sem Docker)
- **Fila persistente no próprio banco (`processing_jobs`) + Worker `asyncio`:**
  - Um *worker* assíncrono inicia junto com o ciclo de vida (`lifespan`) do FastAPI e consome os jobs em segundo plano com cadência controlada (protege o limite por minuto do Gemini).
  - Em falhas temporárias (`429`/`503`), agenda nova tentativa com backoff exponencial; se o servidor reiniciar, retoma automaticamente de onde parou sem perder nenhuma nota.

---

## 2. Arquitetura em Camadas (Separação Limpa)

```text
[ Frontend: React + Vite + TS ]
       │                  ▲
   HTTP REST          SSE (/api/events)
       ▼                  │
[ Backend: FastAPI (Python) ] ──► [ Event Bus assíncrono ]
       │                                    ▲
       ▼                                    │
[ Camada de Serviços ] ───► [ Worker asyncio (em segundo plano) ]
  ├─ NoteService               ├─ LinkExtractor (httpx + trafilatura)
  ├─ GraphService              ├─ VectorSearch (numpy cosine)
  ├─ ConnectionService         ├─ GeminiProvider (google-genai)
  └─ QueryService (RAG)        └─ NoiseFilter & ConflictEngine
       │
       ▼
[ Repositórios (SQLAlchemy 2.0) ] ──► [ SQLite (local) / Postgres (nuvem) ]
```

**Fluxo não-bloqueante ao salvar uma nota:**
1. O frontend envia a nota (`POST /api/notes`).
2. Na **mesma transação**, o backend salva a nota com status `pending` e cria um job na tabela `processing_jobs`.
3. O backend responde imediatamente (`201 Created`) — a interface mostra a nota sem travar.
4. O *Worker* assíncrono recolhe o job, executa o pipeline do Plano 03 (embedding → filtro → chamada unificada ao Gemini Flash), grava resumo/conceitos/conexões/contradições e publica o evento SSE (`note.processed`).
5. O React recebe o evento e atualiza o grafo ao vivo sem recarregar a página.

---

## 3. Modelagem de Dados (Tabelas Principais)

### `notes` (Registros de conhecimento)
| Campo | Tipo | Finalidade |
| :--- | :--- | :--- |
| `id` | Texto (UUID) | Identificador único |
| `title` | Texto | Título informado ou gerado pela IA |
| `content` | Texto | Conteúdo original intacto (nunca destruído) |
| `summary` | Texto (opcional) | Resumo curto gerado pela IA |
| `source_type` | Enum (`text`, `code`, `link`) | Tipo de entrada |
| `source_url` | Texto (opcional) | URL original (quando `link`) |
| `code_language` | Texto (opcional) | Linguagem identificada (quando `code`) |
| `primary_theme` | Texto (opcional) | Tema principal para agrupamento |
| `concepts_json` | JSON (lista de strings) | Conceitos normalizados extraídos |
| `embedding_json` | JSON (lista de floats) | Vetor semântico em cache |
| `status` | Enum (`pending`, `processing`, `ready`, `short_content`, `failed`) | Estado transparente do processamento |
| `error_message` | Texto (opcional) | Último motivo de falha (se houver) |
| `is_demo` | Booleano | Marca se pertence à base de demonstração |
| `created_at` / `updated_at` | Data/Hora | Controle temporal e ordenação |

### `connections` (Ligações e Contradições)
| Campo | Tipo | Finalidade |
| :--- | :--- | :--- |
| `id` | Texto (UUID) | Identificador único |
| `source_note_id` | FK → `notes.id` | Nota de origem (com exclusão em cascata) |
| `target_note_id` | FK → `notes.id` | Nota de destino (com exclusão em cascata) |
| `type` | Enum (`complement`, `thematic`, `evolution`, `contradiction`) | Categoria da relação |
| `confidence` | Float (`0.0` a `1.0`) | Grau de confiança da análise |
| `justification` | Texto | Explicação obrigatória da ligação ou conflito |
| `origin` | Enum (`ai`, `user`) | Se foi sugerida pela IA ou confirmada/criada pelo usuário |
| `status` | Enum (`active`, `resolved_evolution`, `resolved_context`, `dismissed`) | Estado da ligação ou resolução de conflito (`F11`) |
| `created_at` | Data/Hora | Registro de criação |

### `rejected_pairs` (Memória de Rejeição Humana — `F10`)
| Campo | Tipo | Finalidade |
| :--- | :--- | :--- |
| `note_a_id` | FK → `notes.id` | Menor ID do par (ordem normalizada) |
| `note_b_id` | FK → `notes.id` | Maior ID do par (evita duplicar A-B e B-A) |
| `created_at` | Data/Hora | Quando o usuário rejeitou a ligação |

### `processing_jobs` (Fila Persistente)
| Campo | Tipo | Finalidade |
| :--- | :--- | :--- |
| `id` | Texto (UUID) | Identificador do job |
| `note_id` | FK → `notes.id` | Nota a processar |
| `status` | Enum (`pending`, `running`, `done`, `failed`) | Estado na fila |
| `attempts` | Inteiro | Número de tentativas já realizadas |
| `next_run_at` | Data/Hora | Controle de backoff (quando tentar de novo) |
| `last_error` | Texto (opcional) | Erro registrado para diagnóstico |
| `created_at` / `updated_at` | Data/Hora | Auditoria da fila |

---

## 4. Estrutura de Pastas

```text
mapa-mental-vivo/
├─ planos/                   # Documentação de planejamento (plano_*.md)
├─ backend/                  # Python + FastAPI + SQLAlchemy + Gemini
│  ├─ app/
│  │  ├─ config.py           # Variáveis de ambiente validadas com Pydantic Settings
│  │  ├─ db/                 # Engine SQLAlchemy, modelos ORM, migrações e seed Demo
│  │  ├─ schemas/            # Contratos Pydantic (entrada/saída da API e da IA)
│  │  ├─ ai/                 # AiProvider, GeminiProvider, prompts e busca vetorial (numpy)
│  │  ├─ worker/             # Fila persistente asyncio, cadência e retry/backoff
│  │  ├─ services/           # Regras de negócio (notas, grafo, conflitos, RAG, extrator)
│  │  └─ api/                # Rotas REST + endpoint SSE (/api/events)
│  ├─ tests/                 # Testes pytest (unitários, integração com mock e Eval Suite)
│  ├─ pyproject.toml         # Dependências Python isoladas
│  └─ .env.example           # Modelo de variáveis (sem chaves reais)
├─ frontend/                 # React + Vite + TypeScript + Tailwind
│  ├─ src/
│  │  ├─ api/                # Cliente HTTP tipado + hook de conexão SSE
│  │  ├─ types/              # Interfaces TS espelhadas do contrato OpenAPI
│  │  ├─ components/         # Componentes de interface e grafo Canvas 2D
│  │  ├─ hooks/              # Hooks customizados (grafo, filtros, consulta)
│  │  └─ pages/              # Composição principal da aplicação
│  ├─ package.json
│  └─ .env.example
└─ README.md                 # Documentação técnica e guia de execução
```

---

## 5. Contratos de API (Documentados Automaticamente via OpenAPI)

| Método e Rota | Função |
| :--- | :--- |
| `GET /api/graph` | Retorna nós (notas), arestas (conexões ativas), grupos temáticos e resumo de conflitos |
| `POST /api/notes` | Cria nota (texto, código ou link) e enfileira análise imediata |
| `GET /api/notes/{id}` | Detalhes completos de uma nota + conexões diretas |
| `PATCH /api/notes/{id}` | Edita nota e agenda reanálise automática |
| `DELETE /api/notes/{id}` | Exclui nota e remove ligações órfãs em cascata |
| `POST /api/notes/{id}/reprocess` | Reenfileira nota manualmente (`F12`) |
| `PATCH /api/connections/{id}` | Confirma ligação ou resolve contradição (`F10`, `F11`) |
| `DELETE /api/connections/{id}` | Remove ligação e grava o par em `rejected_pairs` |
| `POST /api/query` | Pergunta à própria memória (RAG fiel) retornando resposta + IDs citados (`F15`) |
| `GET /api/events` | Stream **SSE** enviando atualizações de status e novas conexões em tempo real |
| `POST /api/demo/reset` | Restaura a base de demonstração curada (`F16`) |
| `GET /api/export` | Exporta toda a base (notas + conexões) em JSON/Markdown portátil (`F17`) |

---

## 6. Estratégia de Testes e Qualidade de Código

- **Backend (`pytest` — 0 chamadas reais de IA na suíte padrão):**
  - **Unitários:** similaridade de cosseno (`numpy`), limiares de confiança (`0.72` / `0.80`), teto de 4 conexões, bloqueio de pares rejeitados, detecção de nota curta e duplicata (`>= 0.94`), normalização de conceitos.
  - **Integração (com `MockAiProvider`):** ciclo completo de criação → worker → conexões/contradição → rejeição → reprocessamento; simulação de erro `429` validando retry sem perda de dados; consulta RAG recusando resposta quando não há contexto.
  - **Eval Suite (execução manual sob demanda):** script dedicado `pytest -m eval` usando chave real do Gemini sobre a base de referência do Plano 03.
- **Frontend (`Vitest`):**
  - Testes focados nos hooks de estado do grafo, filtros e tratamento dos eventos SSE.
