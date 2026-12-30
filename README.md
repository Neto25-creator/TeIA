<div align="center">

# Trama

**Sua memória técnica viva — conectada, sem ruído e fiel às suas próprias decisões.**

Capture ideias, trechos de código e links. O **Trama** organiza tudo automaticamente em um mapa vivo em **Liquid Glass**, encontra contradições reais entre o que você decidiu antes e agora, e responde perguntas citando apenas as suas próprias notas.

<br />

![React 19](https://img.shields.io/badge/React_19-08090a?style=flat-square&logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-08090a?style=flat-square&logo=typescript&logoColor=3178C6)
![FastAPI](https://img.shields.io/badge/FastAPI-08090a?style=flat-square&logo=fastapi&logoColor=009688)
![Neon Postgres](https://img.shields.io/badge/Neon_Postgres-08090a?style=flat-square&logo=postgresql&logoColor=4169E1)
![Firebase Auth](https://img.shields.io/badge/Firebase_Auth-08090a?style=flat-square&logo=firebase&logoColor=FFCA28)
![Multi-IA BYOK](https://img.shields.io/badge/Multi--IA-Gemini_%7C_GPT_%7C_Claude_%7C_DeepSeek-08090a?style=flat-square)

<br />

<img src="docs/media/trama-hero.png" alt="Trama — Grafo Vivo em Liquid Glass" width="100%" />

</div>

---

## Por que o Trama existe?

Ferramentas comuns de anotações acumulam texto até virarem um arquivo morto: você anota uma decisão técnica hoje, muda de ideia semanas depois e, quando precisa lembrar qual caminho escolheu, encontra versões conflitantes espalhadas em pastas.

O **Trama** resolve isso tratando sua base como uma **rede viva de conhecimento**:

- **Zero organização manual:** cada nova nota (texto, código ou link público) é sintetizada, classificada por tema e conectada semanticamente às notas certas em segundo plano.
- **Memória que aponta contradições:** quando uma nova decisão contradiz algo que você definiu antes, o Trama destaca o conflito para você escolher qual caminho seguir — arquivando a opção descartada no histórico da escolhida.
- **Respostas 100% fundamentadas:** ao consultar sua memória, a IA só responde com base nas suas notas e mostra exatamente quais registros embasaram a resposta.

---

## Funcionalidades em ação

### 1. Grafo Vivo & Painel Editorial

<p align="center">
  <img src="docs/media/trama-01-grafo-vivo.gif" alt="Grafo Vivo e Painel Editorial em Liquid Glass" width="92%" />
</p>

- **O que faz:** exibe suas ideias em tela cheia, agrupadas por zonas temáticas atmosféricas (sem caixas pesadas) com cards em **Liquid Glass** hierarquizados por relevância. Ao passar o mouse ou clicar, o card e seus vizinhos acendem em azul translúcido enquanto o painel lateral editorial desliza à direita com o texto limpo, síntese e conexões.
- **Como faz:** o frontend usa **React Flow v13** com seletores booleanos de zoom (`useViewportStore`) e layout anti-sobreposição que permite arrastar grupos e cards livremente sem colisão. Novas conexões chegam em tempo real via **Server-Sent Events (SSE)** conforme o worker conclui a análise.

---

### 2. Contradições reais & Parecer da IA

<p align="center">
  <img src="docs/media/trama-02-conflitos-ia.gif" alt="Resolução de Contradições com Ajuda da IA" width="92%" />
</p>

- **O que faz:** detecta conflitos diretos entre decisões (ex.: *"PostgreSQL Serverless no Neon"* vs. *"Migrar banco principal para Supabase"*). Na aba **Conflitos**, você compara **Opção A** e **Opção B** lado a lado, pode clicar em **Pedir ajuda da IA** para receber um parecer considerando todo o restante do projeto, e escolhe qual caminho seguir. A opção descartada sai do grafo e fica registrada como histórico de decisão dentro do card escolhido.
- **Como faz:** o pipeline de análise aplica limiares rígidos de confiança (`>= 0.80` para contradições) e memória de pares rejeitados (`rejected_pairs`). Ao clicar em **Pedir ajuda da IA**, `POST /api/connections/{id}/advise` envia Opção A, Opção B e até 20 notas ativas do projeto com saída estruturada validada em **Pydantic v2**.

---

### 3. Spotlight `⌘K` & Consulta Fiel à Memória (RAG)

<p align="center">
  <img src="docs/media/trama-03-busca-rag.gif" alt="Busca Spotlight e Síntese RAG da Memória" width="92%" />
</p>

- **O que faz:** uma única barra flutuante central (`Ctrl/⌘ K`) unifica busca instantânea de notas, filtro por tema (com chip removível dentro do input) e perguntas em linguagem natural à sua base. As respostas listam as fontes citadas com relevância e iluminam diretamente os cards correspondentes no grafo.
- **Como faz:** `POST /api/query` vetoriza a pergunta, calcula similaridade de cosseno em memória com **NumPy**, aplica **trava anti-alucinação pré-chamada** (`< 0.45` recusa sem chamar o LLM), expande **1 salto no grafo** para incluir vizinhos relevantes e valida estritamente os IDs citados pela IA.

---

### 4. Lista Editorial & Multi-IA (BYOK)

<p align="center">
  <img src="docs/media/trama-04-lista-multi-ia.gif" alt="Lista Editorial estilo Linear/Raycast e Seletor Multi-IA" width="92%" />
</p>

- **O que faz:** além do grafo, a aba **Lista** organiza suas notas em coluna única centralizada (estilo Linear/Raycast) com abas *Por tema · Recentes · Mais conectadas* e leitura em drawer lateral com botão **Ver no grafo**. No menu `⋯`, você escolhe qual IA conectar (**Gemini, ChatGPT, Claude ou DeepSeek**) ou experimenta o **Modo Demo** gratuito sem criar conta.
- **Como faz:** o roteador multi-provedor (`MultiAiProvider`) aceita sua própria API key (**BYOK**) por cabeçalhos efêmeros (`X-AI-Provider` / `X-AI-Api-Key`), mantida apenas no `sessionStorage` do navegador e na RAM durante o job — nunca gravada em banco nem em logs.

---

## Como funciona por baixo dos panos

```mermaid
flowchart LR
  A["Captura<br/>Texto · Código · Link"] --> B["Extrator Anti-SSRF<br/>+ Fila persistente SQL"]
  B --> C["Worker asyncio<br/>(backoff exponencial)"]
  C --> D["Estágio 1–2<br/>Embeddings + Cosseno NumPy"]
  D --> E["Estágio 3<br/>JSON Schema + Pydantic v2"]
  E --> F["Banco isolado (owner_uid)<br/>Neon Postgres / SQLite"]
  F --> G["SSE ao vivo<br/>Grafo · Lista · Conflitos"]
```

1. **Captura instantânea:** salvar uma nota grava no banco e enfileira um `processing_job` na mesma transação — a interface nunca trava esperando a IA.
2. **Pré-filtro vetorial local (custo mínimo):** antes de acionar o modelo generativo, o backend filtra apenas as notas candidatas mais próximas com **NumPy** em memória.
3. **1 chamada estruturada por nota:** título sugerido, resumo, conceitos normalizados, tema principal e relações (complemento, afinidade, evolução ou contradição) vêm em um único JSON validado por **Pydantic v2**.
4. **Atualização em tempo real:** o worker publica eventos `note.processed` no barramento **SSE** (`/api/events`) e o grafo atualiza automaticamente.

---

## Arquitetura & Stack

| Camada | Tecnologias |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite 6, Tailwind CSS v4, React Flow v13, TanStack Query, Liquid Glass UI (WebGL2) |
| **Backend** | Python 3.12+, FastAPI, SQLAlchemy 2.0, Alembic, Pydantic v2, NumPy, Trafilatura, Worker `asyncio` + SSE |
| **Banco de Dados** | PostgreSQL serverless no **Neon** (`psycopg` v3) em produção · **SQLite** no desenvolvimento local |
| **Autenticação** | **Firebase Auth (Google Sign-In)** com validação pública RS256 no backend (sem chave privada em disco) |
| **IA (Multi-provedor)** | **Gemini** (`google-genai`), **OpenAI (ChatGPT)**, **Claude (Anthropic)** e **DeepSeek** via BYOK |

---

## Segurança & Privacidade

- **Isolamento por usuário (`owner_uid`):** cada conta Google acessa exclusivamente suas próprias notas, conexões, exportações e consultas RAG. Escritas fora do Modo Demo exigem token Firebase válido (`401 Unauthorized`).
- **BYOK efêmero:** chaves de IA ficam apenas no `sessionStorage` do navegador (com proteção anti-autofill) e são descartadas da memória do backend logo após o processamento.
- **Proteção anti-SSRF:** o extrator de links valida protocolo, resolve DNS e bloqueia IPs privados, loopback (`127.0.0.1`, `::1`) e endpoints de metadados (`169.254.169.254`) em todos os redirecionamentos.
- **Anti-Prompt Injection:** textos externos são isolados em delimitadores XML sanitizados e toda resposta da IA passa por validação rígida de JSON Schema.
- **Rate Limit & Headers:** controle de taxa por IP na cota gratuita + `X-Content-Type-Options`, `X-Frame-Options` e `Referrer-Policy`.

---

## Rodando localmente

### Pré-requisitos
- **Python 3.12+** com [`uv`](https://docs.astral.sh/uv/)
- **Node.js 20+** com `npm`

### 1. Backend (`FastAPI`)

```bash
cd backend
cp .env.example .env
# Preencha GEMINI_API_KEY (opcional para o Demo) e FIREBASE_PROJECT_ID no backend/.env
uv sync
uv run alembic upgrade head
uv run uvicorn app.main:app --reload
```

API disponível em `http://127.0.0.1:8000` (documentação interativa em `/docs`).

### 2. Frontend (`React + Vite`)

```bash
cd frontend
cp .env.example .env.local
# Preencha as variáveis VITE_FIREBASE_* no frontend/.env.local
npm install
npm run dev
```

Interface disponível em `http://localhost:5173`.

### 3. Testes automatizados

```bash
# Backend (64 testes: CRUD, anti-SSRF, multi-IA, RAG, Firebase JWT, isolamento e conflitos)
cd backend && uv run pytest -v

# Frontend (19 testes + build de produção TypeScript/Vite)
cd frontend && npm run test && npm run build
```

---

<div align="center">
  <sub>Construído com foco em clareza, velocidade e controle real sobre o próprio conhecimento.</sub>
</div>
