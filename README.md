# Mapa Mental Vivo

Sistema de memória viva e autoorganizável que transforma anotações soltas (texto livre, trechos de código e links externos) em um **grafo semântico interativo** — descobrindo conexões explicadas, detectando **contradições reais** ao longo do tempo e respondendo perguntas **exclusivamente** a partir da base do usuário (RAG fiel anti-alucinação).

---

## Principais Funcionalidades

- **Captura sem atrito (`F01–F05`):** registre texto, código ou URLs externas sem pastas nem tags obrigatórias; o conteúdo original nunca é alterado pela IA.
- **Pipeline econômico em 2 chamadas Gemini (`F06–F09`):**
  1. Vetorização (`gemini-embedding-001`) com cache em banco + busca por similaridade de cosseno em memória via `numpy` (< 2 ms).
  2. Chamada única unificada ao `gemini-3.5-flash-lite` com **JSON Schema (Structured Output)** e validação **Pydantic v2** gerando título, resumo, conceitos normalizados, tema principal e relações classificadas (`complement`, `thematic`, `evolution`, `contradiction`).
- **Controle rigoroso de ruído (`F10–F12`):** limiares de confiança (`>= 0.72` para ligações normais, `>= 0.80` para contradições), teto de 4 conexões automáticas por nota e tabela `rejected_pairs` garantindo que conexões descartadas nunca voltem.
- **Central de Contradições (`F08`, `F11`):** compara lado a lado as ideias conflitantes e permite resolver como *Mudei de ideia* (vira relação de Evolução), *Contextos diferentes* ou *Falso alerta*.
- **Consulta fiel à memória (`F15` — RAG com expansão de 1 salto):** trava anti-alucinação pré-chamada (`< 0.45` recusa sem chamar o LLM), expansão de 1 salto no grafo incluindo contradições abertas e validação estrita dos IDs citados.
- **Tempo real leve via SSE:** fila persistente no próprio banco (`processing_jobs`) consumida por um worker `asyncio` integrado ao FastAPI (sem Redis/Celery/Docker), com retry/backoff (`5s → 15s → 45s`) e atualizações ao vivo via `GET /api/events`.
- **Modo Demonstração instantâneo (`F16`) e Exportação (`F17`):** nasce populado com 15 notas curadas, embeddings pré-salvos, conexões e 2 contradições reais (0 chamadas de IA ao abrir), com exportação portátil em JSON e Markdown.

---

## Arquitetura e Decisões Técnicas

| Camada | Stack | Trade-off e Motivo |
| :--- | :--- | :--- |
| **Frontend** | React 19 + Vite + TypeScript + Tailwind CSS v4 + Liquid Glass UI + `react-force-graph-2d` + TanStack Query | Canvas 2D leve (roda fluido sem GPU dedicada), controles em vidro WebGL2 copiados verbatim e painéis laterais lisos. |
| **Backend** | Python 3.12+ + FastAPI + Pydantic v2 + `google-genai` + `numpy` + `httpx` + `trafilatura` | Assíncrono, OpenAPI/Swagger automático em `/docs` e filtro vetorial em RAM antes do LLM para economizar ~75% de cota. |
| **Banco** | SQLAlchemy 2.0 + Alembic (SQLite local / PostgreSQL na nuvem) | Zero instalação local; migração para Neon/Supabase apenas trocando `DATABASE_URL`. |
| **Fila & Tempo Real** | Tabela `processing_jobs` + Worker `asyncio` + SSE (`/api/events`) | Retoma jobs após restart e atualiza o grafo ao vivo sem Redis, Celery ou WebSockets. |
| **Segurança** | Defesa anti-SSRF, anti-Prompt Injection, Rate Limit por IP e BYOK em `sessionStorage` | Bloqueia IPs privados/metadados em links (`F03`), valida saídas por JSON Schema e impede estouro de cota pública. |

---

## Como Rodar Localmente

### Pré-requisitos
- **Python 3.12+** e **`uv`** (`pip install uv`)
- **Node.js 20+** e **`npm`**
- Chave gratuita da API Gemini criada no [Google AI Studio](https://aistudio.google.com/) **sem faturamento vinculado** (garantia de custo R\$ 0).

### 1. Configurar variáveis de ambiente do backend
Copie `backend/.env.example` para `backend/.env` e adicione sua chave:

```env
GEMINI_API_KEY=sua-chave-gratuita-aqui
```

### 2. Iniciar o Backend (Terminal 1)
```powershell
cd backend
uv sync
uv run alembic upgrade head
uv run uvicorn app.main:app --reload
```
- API ativa em `http://127.0.0.1:8000`
- Documentação Swagger: `http://127.0.0.1:8000/docs`
- Health check: `http://127.0.0.1:8000/api/health`

### 3. Iniciar o Frontend (Terminal 2)
```powershell
cd frontend
npm install
npm run dev
```
- Interface ativa em `http://localhost:5173` (o proxy do Vite encaminha `/api` para `127.0.0.1:8000` automaticamente).

---

## Como Rodar os Testes

### Suíte padrão do Backend (0 chamadas reais de IA)
```powershell
cd backend
uv run pytest -v
```
Cobre CRUD, cascata SQLite, migrações Alembic, Seed Demo, exportação, bloqueio anti-SSRF, similaridade `numpy`, filtros de ruído, worker `asyncio` com simulação `429`/backoff, RAG com `MockAiProvider`, SSE e rate limit/BYOK.

### Eval Suite real na API Gemini (sob demanda)
Usa a `GEMINI_API_KEY` de `backend/.env` para validar conexões reais, contradição vs. complemento e recusa anti-alucinação:
```powershell
cd backend
uv run pytest -m eval -v
```

### Testes e Build do Frontend
```powershell
cd frontend
npm run test
npm run build
```

---

## Deploy Gratuito (R\$ 0/mês)

1. **Banco PostgreSQL gratuito (Neon ou Supabase):** crie um banco gratuito e copie a `DATABASE_URL` (`postgresql+psycopg://...` ou `postgresql://...`).
2. **Backend no Render (Web Service Free):** importe o repositório usando o arquivo [render.yaml](render.yaml) na raiz e preencha no painel do Render:
   - `DATABASE_URL` (string do Neon/Supabase)
   - `FRONTEND_URL` (URL exata da Vercel, ex.: `https://seu-app.vercel.app`)
   - `GEMINI_API_KEY` (chave gratuita sem cartão)
3. **Frontend na Vercel (Hobby Free):** importe a pasta `frontend/` (com [frontend/vercel.json](frontend/vercel.json)) e configure a variável de ambiente:
   - `VITE_API_URL=https://seu-backend.onrender.com`
