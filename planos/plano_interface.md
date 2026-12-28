# Plano 05 — Interface, Experiência do Usuário e Frontend (Liquid Glass UI)

> **Escopo deste documento:** definir o mapa de telas, a arquitetura visual, o mapeamento exato de cada componente reaproveitado do repositório local `C:\Users\Cliente\Documents\componentes_liquid`, os poucos novos componentes necessários, a hierarquia visual, o contraste, os estados interativos e o uso disciplinado de Liquid Glass e animações. **Nenhuma linha de implementação foi iniciada — este plano aguarda sua aprovação.**

---

## 1. Inventário da Biblioteca Local e Pré-requisitos Técnicos

A inspeção de `C:\Users\Cliente\Documents\componentes_liquid` e da skill `liquid-glass` confirmou o kit completo `bilalgursen/liquid-glass` (motor WebGL2 unificado em `engine.ts` + `glass-layer.tsx` + `dom-snapshot.ts`, com fallback CSS e suporte a `prefers-reduced-motion` nativos).

### Pré-requisitos obrigatórios no `frontend/` (React + Vite + TypeScript)
- **React 19** (`19.2.x`) + **Tailwind CSS v4** (`@tailwindcss/vite`) + alias `@/` apontando para `src/`.
- **Dependências exatas do kit:** `@ui-sdk/core@0.1.0-beta.13`, `@ui-sdk/react@0.1.0-beta.13`, `class-variance-authority`, `cn`, `@hugeicons/react`, `@hugeicons/core-free-icons`.
- **Regra de cópia verbatim (inegociável):** copiar byte a byte os arquivos necessários de `C:\Users\Cliente\Documents\componentes_liquid\components\liquid-glass\` (junto com `lib/utils.ts` e os tokens base de `styles.css`) para `frontend/src/components/liquid-glass/`. **Nunca editar arquivos internos dessa pasta** — toda customização acontece via props documentadas, `className` e `--glass-tint`.

### Componentes disponíveis no repositório local (21 módulos)
- **Exportados pelo índice (`@/components/liquid-glass`):** `GlassButton`, `GlassActionButton`, `GlassTabs`, `GlassBadge`, `GlassSlideToConfirm`, `GlassCard`, `GlassButtonGroup` (`Item`, `Separator`, `Text`), `GlassCounter` (contador com tambor de dígitos), além dos blocos base `GlassLens`, `GlassPopup`, `GlassLayer`, `setGlassTempo`.
- **Importados de arquivos próprios (`@/components/liquid-glass/<arquivo>`):** `GlassSearch`, `GlassInput` (+ `GlassInputError`), `GlassSelect`, `GlassDropdownMenu`, `GlassPopover`, `GlassMenu`, `GlassDialog` (+ `createConfirm`, `createDialogController`), `GlassAccordion`, `GlassToaster` (+ `toast`, `GlassToast`), `GlassDateReel`, `GlassCarousel`, `sweepPage`, e os controles em `controls/`: `RangeSlider`, `Switch`, `Checkbox`.

---

## 2. Filosofia Visual: Limpo, Espacial e Sem Poluição

O coração do **Mapa Mental Vivo** é o **grafo vivo em movimento**. Para unir sofisticação visual com legibilidade de ferramenta profissional (referência: Apple + Linear), seguimos 5 regras rígidas da skill `liquid-glass`:

1. **Vidro apenas nos controles; painéis são superfícies planas:** botões, barra de ferramentas do grafo, abas, busca, menus, popovers, diálogos e toasts usam Liquid Glass. Painéis laterais (Inspetor, Captura, Contradições) são superfícies lisas (`--surface` + `--border`) — **nunca** envolver uma barra lateral ou painel inteiro em `GlassCard`.
2. **Dar textura real para o vidro `clear` refratar:**
   - Controles flutuantes **sobre o Canvas do grafo** usam `material="clear"` — o vidro refrata ao vivo os nós, halos e linhas coloridas passando por trás.
   - Controles posicionados **sobre painéis laterais lisos** usam `material="tinted"` com classes `bg-*` para não virarem pílulas cinzentas sem contraste.
3. **Altura única por linha (`One height per row`):**
   - Linha superior (contém `GlassSearch`, que tem altura fixa de `48px`) → todos os controles irmãos usam `size="lg"` (`48px`).
   - Dock flutuante do grafo e ações de formulário → linha padronizada de `40px` (`size="md"`).
   - Nunca sobrescrever altura (`h-*`) ou aplicar `scale-*` em componentes de vidro.
4. **Espaçamento e fusão óptica:**
   - Dois botões de vidro a menos de `6px` se fundem visualmente. Controles separados mantêm no mínimo `gap-2` (`8px`); ações relacionadas compartilham **um único `GlassButtonGroup`** (com `GlassButtonGroupItem`, jamais `GlassButton` dentro do grupo).
5. **Um único `GlassActionButton` por tela:** reservado exclusivamente para a ação principal de criação (**"Salvar e Conectar"**), exibindo a `Promise` real da API sem timers artificiais.

---

## 3. Mapa de Telas, Visões e Layout Espacial

A aplicação opera como um **Workspace de Tela Cheia (`h-dvh`)** — sem rolagem na janela externa (`grid-rows-[auto_minmax(0,1fr)]`), com cada painel rolando internamente (`min-h-0 overflow-y-auto`).

```text
┌────────────────────────────────────────────────────────────────────────────────┐
│ [BARRA SUPERIOR — linha única 48px]                                            │
│  Marca + GlassBadge("Demo") + GlassCounter  │  GlassSearch (3 camadas)  │ Tabs + "+ Nova Nota" + Ajustes │
├─────────────────────────────────────────────────────────────┬──────────────────┤
│                                                             │                  │
│  [PALCO PRINCIPAL — minmax(0, 1fr)]                         │ [PAINEL DIREITO] │
│                                                             │ (retrátil 380px, │
│  • Visão 1 (Padrão): Grafo Vivo 2D (Canvas)                 │  superfície lisa │
│    - Topo-esq: GlassCard (live) opcional para               │  --surface)      │
│      Aresta Selecionada OU Resposta RAG                     │                  │
│    - Fundo-esq: Dock flutuante GlassButtonGroup (clear)     │ Exibe APENAS 1   │
│      [Zoom+ | Zoom- | Enquadrar] [Filtros] [Visual]         │ contexto por vez:│
│                                                             │  1. Inspetor     │
│  • Visão 2 (Tab "Conflitos"): Central de Contradições       │  2. Nova Nota    │
│    - GlassAccordion comparando Nota A vs Nota B + ações F11 │  3. Síntese RAG  │
│                                                             │                  │
│  • Visão 3 (Tab "Lista"): Índice tabular/busca filtrável    │ (Recolhido por   │
│    - Alternativa acessível e rápida para explorar notas     │  padrão para o   │
│                                                             │  grafo respirar) │
└─────────────────────────────────────────────────────────────┴──────────────────┘
                                                  [GlassToaster — canto inf./sup.]
```

### Comportamento Responsivo (Telas Médias e Mobile)
- **Desktop (`>= 1024px`):** Palco + Painel Direito lado a lado (`380px`), painel recolhível para visualização em tela cheia do grafo.
- **Tablet / Mobile (`< 1024px`):** Palco ocupa 100% da largura; o Painel Direito vira uma gaveta sobreposta deslizante (`--ease-drawer`) e a barra superior compacta métricas secundárias mantendo `GlassSearch` + `+ Nova Nota` sempre acessíveis.

---

## 4. Mapeamento Detalhado: Onde Cada Componente do Repositório Será Usado

### A. Componentes Reaproveitados Verbatim do Kit (`components/liquid-glass/`)

| Área / Fluxo | Componente Local | Configuração e Motivo da Escolha |
| :--- | :--- | :--- |
| **Barra Superior — Busca & RAG** | `GlassSearch` (`glass-search.tsx`) | Controle central da barra (`48px`, `w-[min(460px,40vw)]`, `layersAfter={1800}`). Usa **3 camadas nativas**: `Notas` (`items` local instantâneo), `Temas` (`items` local) e `Perguntar` (`search(query, signal)` assíncrono chamando `POST /api/query`). Os droplets das camadas brotam naturalmente quando o campo aguarda em foco — sem criar lista de resultados paralela. |
| **Barra Superior — Modo Demo** | `GlassBadge` (index) | Exibe exatamente uma palavra: `"Demo"` quando a base de demonstração estiver ativa (respeitando o limite de 1 palavra / ~6 letras do componente). |
| **Barra Superior — Métricas Vivas** | `GlassCounter` (index) | Números com rolagem em tambor ao lado de rótulos planos discretos: total de **Notas**, **Conexões** e **Conflitos abertos** — rolam ao vivo quando o SSE traz resultados do backend. |
| **Barra Superior — Alternar Visões** | `GlassTabs` (index) | `size="lg"` (`48px`, alinhado ao `GlassSearch`). Opções curtas: `Grafo`, `Conflitos`, `Lista`. A lente deslizante dá feedback imediato de contexto. |
| **Barra Superior — Abrir Captura** | `GlassButton` (index) | `size="lg"`, `material="tinted"`, `className="bg-brand text-white"`, ícone `+` (Hugeicons) + rótulo `"Nova nota"`. |
| **Barra Superior — Menu de Base/App** | `GlassDropdownMenu` (`glass-dropdown-menu.tsx`) | Trigger em `GlassButton` ícone (`size="lg"`, `className="w-12 !px-0"`, `aria-label="Opções da base"`): `Exportar conhecimento (JSON/MD)`, `Alternar tema Claro/Escuro`, separador, `Restaurar Modo Demo`. |
| **Palco do Grafo — Controles de Câmera** | `GlassButtonGroup` (index) | Flutuante no canto inferior esquerdo, `size="md"` (`40px`), `material="clear"` (refrata os nós do grafo ao vivo!). `aria-label="Controles do grafo"`. Itens somente com ícones Hugeicons + `aria-label`: `Zoom +`, `Zoom -`, `Enquadrar tudo`, `GlassButtonGroupSeparator`, `Centralizar selecionada`. |
| **Palco do Grafo — Filtros Combinados** | `GlassMenu` (`glass-menu.tsx`) | Separado por `gap-2` do grupo de câmera (`size="md"`). Usa `GlassMenuCheckboxItem` para filtrar **Tipo de Nota** (`Texto`, `Código`, `Link`) e **Tipo de Ligação** (`Complemento`, `Temática`, `Evolução`, `Contradição`), mais `GlassMenuRadioGroup` para colorir nós por *Tema* ou *Tipo*. |
| **Palco do Grafo — Ajustes Visuais** | `GlassPopover` (`glass-popover.tsx`) + `RangeSlider` + `Switch` | Abre sobre o botão de ajuste do grafo mantendo o canvas interativo: `RangeSlider` (confiança mínima visível `0.50`–`1.00`, com `GlassCounter` exibindo `%`), `Switch` (`Mostrar rótulos`), `Switch` (`Destacar só contradições`). Contém `GlassPopoverClose`. |
| **Palco do Grafo — Aresta Selecionada** | `GlassCard` (index) com `live` | Card compacto (`max-w-sm`) flutuando no canto superior esquerdo **sobre o canvas em movimento** (uso exato previsto pela skill!). Exibe o tipo da relação, confiança (`GlassCounter`), justificativa da IA e botões de ação (`Confirmar` / `Remover`, ou atalho `Resolver conflito`). |
| **Painel de Captura — Tipo de Nota** | `GlassTabs` (index) | `size="md"` (`40px`) para alternar entre `Texto`, `Código` e `Link` sem mudar de tela. |
| **Painel de Captura — Campos Curtos** | `GlassInput` + `GlassInputError` (`glass-input.tsx`) | Dentro de `<Field>` / `<FieldLabel>` do `@ui-sdk/react/field`. Usado para **Título (opcional)** e **URL** (com `start="https://"`, validação real e efeito *shake* em URL inválida). `material="tinted"` sobre o painel liso. |
| **Painel de Captura — Linguagem de Código** | `GlassSelect` (`glass-select.tsx`) | Exibido apenas na aba `Código` em linha própria de `48px` (`w-full`) para selecionar linguagem (`Auto`, `TypeScript`, `Python`, `SQL`, `Bash`, etc.). |
| **Painel de Captura — Envio Principal** | `GlassActionButton` (index) | **Único `GlassActionButton` da tela.** `size="md"`, `material="tinted"`, `className="bg-brand text-white"`, `pendingLabel="Salvando"`, `successLabel="Na fila"`, `resetAfter={1800}`, `onAction={submitNote}` (retornando a `Promise` real de `POST /api/notes`). |
| **Visão de Conflitos — Lista Interativa** | `GlassAccordion` (`glass-accordion.tsx`) | Cada `GlassAccordionItem` representa uma contradição aberta (sobre o palco `--stage` com textura sutil, nunca em fundo vazio). Ao expandir, exibe os trechos conflitantes lado a lado, a explicação da IA e os 3 botões de resolução (`F11`): `Mudei de ideia`, `Contextos diferentes` e `Falso alerta`. |
| **Inspetor de Nota — Ações Secundárias** | `GlassDropdownMenu` (`glass-dropdown-menu.tsx`) | Menu `⋯` no cabeçalho do inspetor: `Editar nota`, `Reprocessar análise (F12)`, `Copiar conteúdo`, separador, `Excluir nota`. |
| **Confirmações Irreversíveis** | `GlassDialog` (`glass-dialog.tsx`) | Usando `alert` + `createConfirm()` seguindo **Apple HIG**: título claro (*"Excluir esta nota?"*), descrição curta (*"As conexões ligadas a ela também serão removidas."*), `Cancelar` primeiro e `Excluir nota` (`variant="solid"`) por último. |
| **Restaurar Base Demo (Ação Deliberada)** | `GlassSlideToConfirm` (index) | Dentro do diálogo/popover de gerenciamento do Modo Demo (`size="sm"`): *"Deslize para restaurar Demo"* → `Restaurando…` → `Restaurado ✓` (evita reset acidental com gesto tátil marcante). |
| **Notificações SSE e Desfazer** | `GlassToaster` + `toast` (`glass-toast.tsx`) | Montado uma vez na raiz (`side="bottom"`, `align="end"`, `labels={{ less: 'Recolher', clear: 'Limpar' }}`). Notifica eventos SSE em tempo real (*"Nota conectada a 3 ideias"*, *"Contradição detectada"* com ação *"Ver"*), erros de rede/limite e feedback com botão *"Desfazer"* onde aplicável. |

> **Componentes do kit que NÃO usaremos no MVP (evitando excesso):** `GlassDateReel` (não há agendamento), `GlassCarousel` (sem fluxo de slides no MVP) e `sweepPage` (reservado apenas caso criemos uma tela inicial/landing separada no futuro — no workspace direto, não há troca de página inteira).

---

### B. Novos Componentes a Criar (Apenas 4 — Seguindo o Mesmo Padrão Visual)

Criaremos novos componentes **somente** onde o kit não cobre a necessidade, respeitando exatamente os tokens de `styles.css` (`--surface`, `--border`, `--ring`, `--ease-out`, `.press`, `Geist`/`Cal Sans`/`Geist Mono`):

1. **`KnowledgeGraphCanvas`** (`components/graph/KnowledgeGraphCanvas.tsx`)
   - Encapsula `react-force-graph-2d` (Canvas 2D leve) em um container `relative h-full w-full overflow-hidden` sobre `--stage` com malha pontilhada sutil (`radial-gradient`) para dar profundidade e textura real à refração dos controles `material="clear"`.
   - **Desenho customizado dos nós (Canvas):**
     - Círculo limpo com cor derivada do `tema_principal` + borda luminosa quando selecionado ou citado pelo RAG.
     - Anel sutil giratório/pulsante (desativado em `prefers-reduced-motion`) quando `status === 'pending' | 'processing'`.
     - Indicador carmim (`--kind-removed`) no contorno se o nó participar de alguma contradição aberta.
     - Rótulo em `Geist` visível conforme nível de zoom ou hover (evita poluição quando há muitos nós).
   - **Desenho customizado das arestas (Canvas):**
     - Espessura proporcional à `confidence` (`0.72`–`1.00`).
     - Cores alinhadas aos tokens `--kind-*` de `styles.css`:
       - **Complemento:** verde (`--kind-new`) — linha contínua suave.
       - **Relação temática:** azul (`--kind-improved`) — linha contínua fina.
       - **Evolução:** âmbar (`--kind-fixed`) — linha contínua com seta direcional discreta (antiga → nova).
       - **Contradição:** carmim (`--kind-removed`) — **linha tracejada** destacada para reconhecimento imediato.
   - **Modo Foco (Hover, Seleção ou Resposta RAG):** reduz suavemente a opacidade de nós e arestas não relacionados (`0.18`), destacando a vizinhança imediata ou exatamente as notas citadas na resposta da IA.

2. **`NoteComposerArea`** (`components/capture/NoteComposerArea.tsx`)
   - Campo multilinha (`<textarea>`) para notas longas e trechos de código (já que `GlassInput` é de linha única).
   - Segue os mesmos tokens de superfície (`--code` no modo código com `font-mono`, `--surface` no modo texto), borda `--border-strong`, raio de borda coerente (`rounded-2xl`), foco `2px solid var(--ring)` e contador discreto de caracteres no rodapé (avisando suavemente se o texto ainda está abaixo dos 20 caracteres mínimos).

3. **`WorkspacePanel` (Superfícies Lisas de Inspetor, Captura e Síntese RAG)** (`components/panels/`)
   - Painéis laterais limpos (`bg-surface border border-border rounded-2xl p-4 min-h-0 overflow-y-auto`) com animações de entrada/troca usando `--ease-out` (`220ms`, respeitando `prefers-reduced-motion`) e micro-interação `.press` em itens clicáveis da lista.
   - Inclui o subcomponente **`RagAnswerView`**: exibe a resposta fiel da consulta, lista clicável de **Fontes Citadas** (clicar foca o nó no grafo) e um bloco de alerta dedicado se a consulta envolver contradições abertas.

4. **`StatusIndicator` & `ConceptChip`** (`components/common/`)
   - Elementos **planos (não-vidro)** em `--text-micro` (`11px`, `Geist Mono`) para estados textuais compostos (`Na fila`, `Analisando…`, `Conectada`, `Conteúdo curto`, `Falha`) e etiquetas de conceitos extraídos — obedecendo à regra do kit de nunca colocar textos longos dentro de `GlassBadge`.

---

## 5. Sistema Visual: Paleta, Tipografia, Contraste e Estados

### Tema Padrão e Alternância
- **Padrão inicial: Tema Escuro (`[data-theme="dark"]` de `styles.css`)** — faz o grafo vivo, os nós temáticos e a refração do Liquid Glass brilharem com estética moderna e menos fadiga visual; alternância instantânea para **Tema Claro (`:root`)** suportada nativamente por todas as variáveis CSS e pelo motor do kit (sem código duplicado).

### Tokens de Cor e Contraste (WCAG AA ≥ 4.5:1)
Herança direta de `C:\Users\Cliente\Documents\componentes_liquid\styles.css`:

| Papel | Modo Escuro (Padrão) | Modo Claro | Uso |
| :--- | :--- | :--- | :--- |
| `--background` | `#08090a` | `#fbfbfc` | Fundo estrutural da barra e moldura |
| `--stage` | `#121315` | `#ececee` | Palco do grafo (+ textura sutil para refração) |
| `--surface` | `#0d0e10` | `#ffffff` | Painéis laterais lisos (Inspetor / Captura / RAG) |
| `--foreground` | `#f4f4f5` | `#0b0b0c` | Texto principal |
| `--muted-foreground` | `#8e8f98` | `#66666e` | Metadados, timestamps, descrições secundárias |
| `--brand` / `--ring` | `#3291ff` | `#3291ff` / `#2788f5` | CTA principal, foco de teclado, seleção |
| `--kind-new` | `#4fd6a0` | `#007044` | Aresta *Complemento* e sucesso |
| `--kind-improved` | `#7cb0ff` | `#1b5bcc` | Aresta *Relação temática* |
| `--kind-fixed` | `#f2c27b` | `#954f00` | Aresta *Evolução* e status *Analisando* |
| `--kind-removed` | `#f58aa6` | `#b4234a` | Aresta/Alerta de *Contradição* |

### Tipografia e Escala (`styles.css`)
- **Identidade / Títulos de seção:** `Cal Sans` (`--font-display`, peso `400` sem `font-semibold`).
- **Interface e leitura:** `Geist` (`--font-sans`) com escala fixa `--text-title` (`22px`), `--text-body` (`15px`), `--text-body-sm` (`14px`), `--text-ui` (`13px`), `--text-caption` (`12px`), `--text-micro` (`11px`).
- **Código, métricas e tags técnicas:** `Geist Mono` (`--font-mono`, `tabular-nums`).

### Hierarquia de Espaçamento (Escala Consistente)
- `8px` (`gap-2`): entre controles de vidro em uma mesma linha (mínimo seguro anti-fusão).
- `12px` (`gap-3`): entre painéis estruturais e entre linhas de controles.
- `16px` (`p-4`): respiro interno dos painéis laterais e cards.
- `24px` (`gap-6`): separação entre grupos funcionais distintos na barra superior ou dentro do inspetor.

### Estados Interativos e Feedback Coerente
- **Carregamento inicial:** esqueleto limpo na barra/painel e entrada suave do grafo (sem spinners bloqueando a tela).
- **Criação em tempo real (SSE):**
  1. Usuário clica em `GlassActionButton` → gotícula se funde (`Salvando` → `Na fila`).
  2. Novo nó surge imediatamente no grafo com halo pulsante (`Analisando…`).
  3. Quando o SSE entrega `note.processed`, o halo se acalma, as novas arestas se desenham suavemente no canvas, o `GlassCounter` gira para os novos totais e um `GlassToaster` discreto informa o resultado (com ação *"Ver"* se houve contradição).
- **Estados vazios e erro:**
  - *Base vazia:* mensagem central limpa no palco com 2 ações claras: `Criar primeira nota` e `Carregar Modo Demo`.
  - *Erro na IA / Limite `429`:* nota permanece visível no grafo com `StatusIndicator` âmbar (`Aguardando nova tentativa`) + botão `Reprocessar` no inspetor; toast informa sem dramatizar.
  - *Consulta sem base:* `RagAnswerView` informa claramente que não há registros suficientes na memória do usuário (reforçando a proposta anti-alucinação).
- **Acessibilidade:** navegação completa por teclado (Tab na barra/grupos, setas dentro de `GlassButtonGroup` e `GlassTabs`, `Escape` fecha popovers/diálogos/painel direito, `aria-label` em todos os botões de ícone e aba `Lista` como alternativa acessível ao Canvas do grafo).

---

## 6. Checklist de Coerência Visual (Anti-Poluição)

Antes de considerar o frontend pronto na etapa de código, toda tela será validada contra esta lista:
- [ ] Nenhum arquivo dentro de `frontend/src/components/liquid-glass/` foi editado manualmente.
- [ ] Nenhum `GlassCard` foi usado como container de painel lateral ou layout principal.
- [ ] Todos os controles na mesma linha compartilham a mesma altura (`48px` na top bar; `40px` no dock do grafo e formulários).
- [ ] Nenhum `GlassButton` está dentro de `GlassButtonGroup` e nenhum par de botões de vidro tem menos de `8px` de distância.
- [ ] Existe apenas **1 `GlassActionButton`** na tela.
- [ ] `GlassBadge` contém apenas 1 palavra curta; status compostos usam `StatusIndicator` plano.
- [ ] Máximo de 1 painel lateral aberto por vez + máximo de 1 `GlassCard` flutuante sobre o grafo (zero sobreposição caótica).
- [ ] Todos os controles sobre painéis planos usam `material="tinted"`; controles sobre o grafo vivo usam `material="clear"`.
