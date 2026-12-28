# Plano 02 — Funcionalidades do Sistema

> **Escopo deste documento:** definir exatamente **o que** o sistema faz, dividindo entre o núcleo obrigatório (**Fase 1 — MVP**) e evoluções futuras (**Fases 2 e 3**), além dos cenários de borda. Detalhes internos da inteligência, tecnologias e visual ficam nos próximos planos.

---

## 1. Estratégia de Entrega

Para garantir um sistema estável e de alto nível sem travar em excesso de escopo, o desenvolvimento será dividido em fases:

- **Fase 1 (MVP):** entrega completa do valor principal — captura de múltiplos formatos, conexões automáticas explicadas, detecção de contradições, consulta à memória e base de demonstração pronta.
- **Fase 2 (Expansão):** entrada por áudio, evolução temporal e insights proativos.
- **Fase 3 (Escala):** múltiplas contas, múltiplos espaços de trabalho e importação em lote.

---

## 2. Fase 1 — MVP (Núcleo Completo e Estável)

### Módulo A — Captura e Gestão de Registros

- **F01 — Registro de texto livre**
  - Criar uma nota digitando ou colando texto sem campos obrigatórios além do conteúdo.
  - Se o usuário não informar um título, o sistema gera um título curto automaticamente após a análise.
- **F02 — Registro de trecho técnico / código**
  - Registrar trechos de código (com ou sem comentário do usuário).
  - O sistema identifica o contexto técnico e gera um resumo em linguagem clara do que aquele trecho resolve, permitindo conectá-lo a outras notas conceituais.
- **F03 — Registro por link externo**
  - Informar uma URL (artigo, documentação, post).
  - O sistema extrai o conteúdo principal da página e salva junto com o link original.
  - Se a página bloquear leitura automática, o registro ainda é salvo com o link e um aviso para o usuário complementar manualmente, se desejar.
- **F04 — Edição e exclusão com integridade**
  - Editar o conteúdo original dispara uma reavaliação das conexões daquela nota.
  - Excluir uma nota remove automaticamente todas as ligações e alertas associados a ela, sem deixar referências quebradas.
- **F05 — Acompanhamento de status do processamento**
  - Todo registro possui um estado claro: `Salva (na fila)` → `Analisando` → `Conectada` (ou `Falha — aguardando nova tentativa`).
  - O usuário nunca fica bloqueado esperando a análise terminar.

---

### Módulo B — Inteligência e Conexões Automáticas

- **F06 — Resumo e extração de conceitos-chave**
  - Para cada nota, o sistema produz um resumo curto (1 a 2 frases) e identifica os conceitos centrais envolvidos, preservando o conteúdo original intacto.
- **F07 — Descoberta automática de conexões classificadas**
  - Ao processar uma nova nota, o sistema a compara com registros relevantes já existentes e cria ligações apenas quando há relação forte, classificando cada uma em:
    - **Complemento** (reforça ou detalha outra nota);
    - **Relação temática** (trata do mesmo assunto por outro ângulo);
    - **Evolução** (atualiza ou amadurece uma ideia antiga).
  - Toda ligação armazena uma **justificativa curta** e um **grau de relevância**.
- **F08 — Detecção ativa de contradições**
  - Quando o novo registro entra em conflito direto com uma afirmação ou decisão anterior, o sistema cria um **alerta de contradição** ligando as duas notas e explicando objetivamente onde está a divergência.
- **F09 — Agrupamento temático automático**
  - Conforme as notas se conectam, o sistema organiza automaticamente grupos temáticos naturais (ilhas de conhecimento) para facilitar a leitura geral da base.

---

### Módulo C — Controle Humano (Curadoria)

- **F10 — Validação e remoção de conexões**
  - O usuário pode confirmar uma ligação sugerida pelo sistema ou removê-la se julgar irrelevante.
  - Ligações removidas manualmente não devem ser recriadas automaticamente em reprocessamentos futuros da mesma dupla de notas.
- **F11 — Resolução de contradições**
  - Para cada contradição detectada, o usuário pode encerrar o alerta escolhendo uma resolução:
    - *Mudei de ideia* (a nota mais nova substitui a antiga — converte o conflito em relação de **Evolução**);
    - *Contextos diferentes* (ambas continuam válidas em situações distintas);
    - *Falso alerta* (descarta o conflito).
- **F12 — Reprocessamento sob demanda**
  - Permite solicitar manualmente que uma nota seja reanalisada (útil após novas notas entrarem na base ou em caso de falha temporária).

---

### Módulo D — Exploração e Consulta à Memória

- **F13 — Exploração da rede de conhecimento**
  - Navegar entre todas as notas, inspecionar o conteúdo original, ver todas as conexões de uma nota específica, filtrar por grupo temático e acessar uma lista dedicada de contradições em aberto.
- **F14 — Busca por significado e filtros**
  - Encontrar notas mesmo sem lembrar as palavras exatas usadas ao escrever.
  - Filtrar por tipo de entrada (texto, código, link), tema, data ou presença de contradição.
- **F15 — Consulta direta à própria memória (Perguntas e Sínteses)**
  - O usuário faz uma pergunta em linguagem natural sobre sua própria base (ex.: *"O que eu já anotei sobre decisões de banco de dados?"*).
  - O sistema responde usando **apenas** os registros do usuário e lista explicitamente quais notas fundamentaram a resposta.
  - Se não houver base suficiente nas notas, o sistema informa claramente que não há registros sobre o assunto.

---

### Módulo E — Demonstração e Portabilidade

- **F16 — Modo Demonstração pré-carregado**
  - O sistema oferece um conjunto pronto e realista de notas (ex.: ~15 registros misturando texto, código e links, com conexões e pelo menos 2 contradições reais) para exploração imediata.
  - Inclui opção para limpar/restaurar o ambiente de demonstração.
- **F17 — Exportação do conhecimento**
  - O usuário pode exportar todas as suas notas, resumos e conexões em formato legível e portátil, garantindo autonomia sobre os próprios dados.

---

## 3. Fase 2 — Expansão (Pós-MVP)

Funcionalidades de alto valor que entram assim que a Fase 1 estiver 100% estável:

- **F18 — Captura por áudio:** gravar ou enviar áudio curto, com transcrição automática integrada ao mesmo fluxo de análise e conexões.
- **F19 — Linha do tempo da evolução:** visualizar como a rede de ideias cresceu ao longo do tempo e o histórico de mudanças de opinião.
- **F20 — Conexões manuais:** permitir que o usuário conecte duas notas por conta própria escrevendo o motivo.
- **F21 — Radar de insights:** síntese periódica apontando os temas mais recorrentes, notas isoladas (sem conexão) e contradições ainda sem decisão.

---

## 4. Fase 3 — Escala (Futuro Opcional)

- **F22 — Múltiplos espaços (workspaces) e contas de usuário:** separar bases distintas (ex.: *Estudos*, *Trabalho*, *Projetos Pessoais*).
- **F23 — Importação em lote:** importar várias notas externas de uma vez (arquivos de texto ou anotações existentes).
- **F24 — Modo 100% offline/local:** alternar para processamento local sem depender da nuvem.

---

## 5. Cenários de Borda (Regras de Comportamento)

Para garantir estabilidade real no dia a dia, o sistema deve tratar explicitamente os seguintes casos:

| Cenário | Comportamento esperado |
| :--- | :--- |
| **Nota muito curta ou vaga** (ex.: *"lembrar de ver isso"*) | É salva normalmente, mas marcada como conteúdo insuficiente para conexões profundas (evita ligações sem sentido). |
| **Nota duplicada ou quase idêntica** | O sistema evita criar redundância silenciosa e avisa que já existe um registro muito semelhante, permitindo mesclar ou manter separado. |
| **Link quebrado ou bloqueado** | A nota não falha ao salvar; grava a URL, sinaliza que o conteúdo não pôde ser lido e permite edição manual. |
| **Serviço de inteligência indisponível ou no limite** | A nota permanece salva em estado `Aguardando análise` e entra em fila de reprocessamento automático sem perder dados. |
| **Edição de nota envolvida em contradição** | O sistema reavalia o conflito automaticamente; se a contradição deixar de existir após a edição, o alerta é atualizado. |
| **Base vazia ou com poucas notas (1 a 3)** | O sistema gera resumo e conceitos normalmente e informa de forma clara que conexões surgirão conforme novas notas relacionadas forem adicionadas. |

---

## 6. Critérios de Conclusão do MVP

A Fase 1 será considerada pronta e estável quando:

1. Um usuário conseguir registrar texto, código e link sem travar a aplicação.
2. Em poucos segundos, as notas forem resumidas e conectadas automaticamente com justificativas coerentes.
3. Ao inserir uma nota que contradiz uma anterior, o alerta de contradição aparecer corretamente e puder ser resolvido pelo usuário.
4. Uma pergunta sobre a base retornar resposta fiel citando exatamente as notas de origem (e admitir quando não souber).
5. O Modo Demonstração funcionar de imediato, mesmo sem o usuário criar nenhuma nota.
6. Falhas simuladas no serviço de inteligência não causarem perda de dados nem quebrarem o fluxo principal.
