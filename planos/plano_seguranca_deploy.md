# Plano 06 — Segurança, Modo Demo e Deploy Gratuito

> **Escopo deste documento:** definir como proteger chaves de API, evitar abusos na camada gratuita do Gemini, blindar o backend contra vulnerabilidades reais (como SSRF e Prompt Injection), operar o Modo Demonstração público sem atrito e publicar a aplicação com **custo R\$ 0/mês**.

---

## 1. Gestão de Chaves e Garantia de Custo Zero

1. **Chave apenas no servidor:** `GEMINI_API_KEY` vive exclusivamente no backend via `.env` (local) e nas variáveis de ambiente do provedor de hospedagem (produção). Jamais expor no bundle do React nem commitar no GitHub.
2. **Garantia real de R\$ 0:** a chave da API Gemini deve ser criada no Google AI Studio **sem vincular cartão/faturamento (billing)**. Se a cota gratuita esgotar, a API apenas retorna `429` e **nunca gera cobrança**.
3. **`.gitignore` blindado desde o início:** bloqueia `.env`, `.env.*` (mantendo apenas `.env.example` vazio), bancos SQLite locais (`*.db`, `*.sqlite*`) e `.agents/skills.json`.
4. **Modo BYOK opcional (*Bring Your Own Key*):**
   - Caso um visitante ou recrutador atinja o limite diário do demo público e queira continuar testando sem limites, pode informar a própria chave gratuita do Gemini nas configurações.
   - A chave é mantida **apenas em `sessionStorage`** no navegador (apaga ao fechar a aba), enviada via HTTPS no cabeçalho `X-Gemini-Api-Key` e **nunca salva no banco nem escrita em logs do servidor**.

---

## 2. Proteção contra Abuso e Estouro de Cota (Rate Limit & Validação)

Para impedir que bots ou testes repetitivos consumam a cota gratuita da sua chave:

- **Limites por IP no FastAPI** (controle leve em memória, sem exigir Redis):
  - **Criação e reprocessamento de notas (`POST /api/notes`, `/reprocess`) usando chave do servidor:** máximo de **5 notas por IP por dia** (e 2 por minuto).
  - **Consultas RAG (`POST /api/query`) usando chave do servidor:** máximo de **10 perguntas por IP por dia**.
  - **Visitante com chave própria (BYOK):** sem trava diária do servidor; aplica apenas proteção anti-flood leve (20 req/min).
  - **Rotas de leitura (`GET /api/graph`, `GET /api/notes/{id}`):** limite folgado (120 req/min por IP) para exploração fluida.
  - **Reset do Demo (`POST /api/demo/reset`):** máximo de 2 vezes por hora por IP.
- **Limites estritos de payload (Pydantic):**
  - Conteúdo de nota: máximo de `10.000` caracteres (impede ataques de estouro de tokens no Gemini).
  - Pergunta RAG: máximo de `500` caracteres.
  - Título: máximo de `160` caracteres.

---

## 3. Blindagem de Segurança (Nível Sênior de Portfólio)

### A. Proteção contra SSRF na Leitura de Links (`F03`)
Como o backend busca páginas externas enviadas pelo usuário (`httpx`), aplicamos defesa completa contra **SSRF** (*Server-Side Request Forgery*):
- Aceitar apenas protocolos `http://` e `https://`.
- Resolver o DNS antes da conexão e **bloquear qualquer IP privado, local ou de metadados de nuvem** (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.169.254`, `::1`, `fc00::/7`).
- Timeout curto (`8s`), limite máximo de download (`2 MB`) e máximo de `3` redirecionamentos (revalidando cada destino).

### B. Defesa contra Prompt Injection e XSS
- **Prompt Injection:** o texto da nota e o conteúdo extraído de links entram no prompt claramente delimitados como **dados não confiáveis** (com instrução explícita ao Gemini para ignorar quaisquer comandos presentes no texto da nota). Além disso, a resposta obrigatoriamente passa pelo **JSON Schema + validação Pydantic** antes de ser gravada.
- **XSS:** todo conteúdo de notas, resumos, justificativas e links é renderizado como texto seguro pelo React (nunca usar `dangerouslySetInnerHTML`) e links externos abrem com `rel="noopener noreferrer"` validando protocolo `http/https`.

### C. Hardening HTTP e Logs
- **CORS restrito:** em produção, liberar apenas a URL exata do frontend (`FRONTEND_URL`).
- **Cabeçalhos de segurança:** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`.
- **Logs sanitizados:** nunca registrar chaves de API, cabeçalhos sensíveis ou dumps completos de conteúdo nos logs do servidor.

---

## 4. Estratégia do Modo Demo Público (Portfólio Sem Atrito)

Para que recrutadores vejam o valor do projeto em menos de 10 segundos:

1. **Zero chamadas de IA ao abrir:** o ambiente já nasce populado com ~15 notas curadas (misturando texto, código e referências técnicas), com **embeddings, conexões explicadas e 2 contradições reais já salvas no banco**.
2. **Teste real imediato:** sem cadastro nem login, o visitante já pode clicar nos nós, inspecionar contradições, resolver conflitos, fazer consultas RAG e criar até 5 notas novas reais.
3. **Auto-manutenção do Demo:**
   - Botão `Restaurar Demo` (`GlassSlideToConfirm`) repõe o conjunto inicial limpo.
   - Rotina leve no backend limpa notas temporárias criadas há mais de 24h no ambiente de demo público, evitando que a vitrine acumule testes aleatórios de visitantes antigos.

---

## 5. Arquitetura de Deploy 100% Gratuito (R\$ 0/mês)

| Camada | Local (PC Fraco) | Produção (Portfólio Online Grátis) |
| :--- | :--- | :--- |
| **Frontend** (`React + Vite + TS`) | `npm run dev` | **Vercel** (plano Hobby gratuito, HTTPS + deploy automático via GitHub) |
| **Backend** (`Python + FastAPI + Worker`) | `uvicorn app.main:app` | **Render** (Web Service Free) ou **Koyeb Free** |
| **Banco de Dados** | **SQLite** (arquivo local `data.db`) | **Neon** ou **Supabase** (PostgreSQL gratuito via `DATABASE_URL` no SQLAlchemy) |
| **Inteligência** | **Gemini API** (camada gratuita) | **Gemini API** (camada gratuita, sem cartão cadastrado) |

> **Por que Postgres gratuito na nuvem em vez de SQLite no Render Free?** O disco do plano gratuito do Render é efêmero (reinicia quando o serviço dorme ou recebe novo deploy). Usando SQLAlchemy + Postgres gratuito (Neon/Supabase), o banco persiste sem custo, enquanto no seu PC continua usando SQLite local sem instalar nada.

### Tratamento Elegante do *Cold Start* (Render Free)
No plano gratuito do Render, o backend hiberna após ~15 min sem acessos e leva ~30–50s para acordar na primeira visita:
- O frontend faz um *health check* (`GET /api/health`) ao abrir; se demorar mais de 3 segundos, exibe uma mensagem transparente e polida (*"Acordando o servidor gratuito de demonstração… aguarde alguns segundos"*) com tentativa automática, evitando tela de erro assustadora para quem visita o portfólio.

---

## 6. Checklist de Prontidão Antes de Publicar

- [ ] Nenhuma chave real no código, histórico Git ou `.env.example`.
- [ ] Chave Gemini criada no Google AI Studio **sem faturamento ativo**.
- [ ] Rate limit por IP testado (retornando `429` claro + opção BYOK na UI).
- [ ] Proteção anti-SSRF testada (bloqueando `http://127.0.0.1` e IPs privados em `F03`).
- [ ] CORS travado apenas na URL do frontend em produção.
- [ ] Modo Demo carrega instantaneamente com 0 chamadas de API e botão de restauração funcional.
- [ ] `README.md` técnico completo explicando objetivo, arquitetura, trade-offs (busca vetorial antes do LLM, fila persistente sem Redis, SSRF, Eval Suite) e instruções para rodar localmente.

---

## 7. Roteiro Consolidado de Construção (Próxima Fase — Após Aprovação)

Com todos os 6 planos aprovados, a implementação seguirá 5 marcos incrementais e testáveis:

- **Marco 1 — Base do Backend + Banco + Demo Seed:** estrutura FastAPI, SQLAlchemy (SQLite/Postgres), migrações, CRUD de notas, proteção anti-SSRF no extrator de links e seed do Modo Demo.
- **Marco 2 — Camada de IA (Gemini) + Fila Assíncrona + SSE:** `GeminiProvider`, busca vetorial `numpy`, chamada unificada com JSON Schema, controle de ruído, detecção de contradições, RAG fiel, worker `asyncio` + testes `pytest` (com `MockAiProvider`).
- **Marco 3 — Base do Frontend + Kit Liquid Glass:** setup React 19 + Vite + Tailwind v4 + cópia verbatim de `componentes_liquid`, tokens de `styles.css`, tema escuro/claro e `WorkspaceShell`.
- **Marco 4 — Grafo Vivo + Fluxos Completos:** `KnowledgeGraphCanvas`, barra superior com `GlassSearch` em 3 camadas, captura rápida com `GlassActionButton`, inspetor, central de contradições (`GlassAccordion`), eventos SSE ao vivo e `GlassToaster`.
- **Marco 5 — Segurança, Eval Suite, Polimento e Deploy:** rate limit, opção BYOK, Eval Suite com chave real, checklist visual anti-poluição, `README.md` técnico e configuração de deploy (Vercel + Render + Neon/Supabase).
