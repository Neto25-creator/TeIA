# Plano 01 — Objetivo e Funcionamento Central do Sistema

> **Escopo deste documento:** definir o propósito, o público, o ciclo de funcionamento lógico e os critérios de qualidade do sistema. Decisões de interface, arquitetura técnica e tecnologias serão tratadas em planos separados.

---

## 1. Problema que o Sistema Resolve

Pessoas que estudam, criam ou trabalham com conhecimento acumulam anotações, links, trechos técnicos e ideias faladas em lugares desconexos. Com o tempo, surgem três problemas recorrentes:

1. **Custo de organização:** criar pastas, tags e categorias manualmente cansa — o usuário abandona o hábito.
2. **Conhecimento morto:** ideias registradas há semanas ou meses ficam esquecidas e nunca se conectam com aprendizados novos.
3. **Pontos cegos e contradições:** a pessoa muda de opinião ou anota informações conflitantes sem perceber que contradisse algo registrado antes.

---

## 2. Objetivo Central da Aplicação

Construir um **sistema de memória viva e autoorganizável** onde o usuário apenas registra informações brutas, sem esforço de organização, e o sistema atua continuamente para:

- **Compreender** o significado de cada registro;
- **Conectar** ideias novas com registros antigos que tenham relação real;
- **Alertar contradições** ou mudanças de posicionamento ao longo do tempo;
- **Responder perguntas e sintetizar conhecimento** exclusivamente com base na memória acumulada do usuário.

Em resumo: transformar anotações soltas e caóticas em uma **rede viva de conhecimento**, com zero trabalho manual de categorização.

---

## 3. Quem Vai Utilizar (Público-Alvo e Casos de Uso)

| Perfil | O que registra | Valor obtido |
| :--- | :--- | :--- |
| **Profissionais de tecnologia / Devs** | Decisões técnicas, trechos de código, aprendizados de bugs, links de documentação | Enxerga padrões entre projetos, lembra por que tomou decisões antigas e evita repetir erros |
| **Estudantes e pesquisadores** | Resumos de aulas, trechos de artigos, dúvidas rápidas, gravações de estudo | Descobre como conceitos de matérias diferentes se conectam e revisa com sínteses precisas |
| **Criadores e estrategistas** | Insights soltos, anotações de reuniões, referências e hipóteses | Encontra ideias recorrentes, testa coerência do próprio raciocínio e combina conceitos antigos em projetos novos |

---

## 4. Principais Pilares de Uso da Aplicação

Elencados por ordem de importância para o valor do produto:

1. **Captura Livre e Sem Atrito**
   - O usuário registra o pensamento no formato em que ele nasce (texto curto, nota longa, trecho técnico, link externo ou áudio), sem precisar preencher formulários, títulos obrigatórios ou escolher pastas.

2. **Interpretação Automática de Conteúdo**
   - Cada entrada bruta é tratada automaticamente para extrair sua ideia central, temas principais e contexto — independentemente do formato original.

3. **Descoberta Autônoma de Conexões**
   - O sistema identifica relações por **significado** (não apenas por palavras idênticas). Duas notas que usam termos diferentes, mas falam do mesmo conceito ou problema, são conectadas automaticamente com uma justificativa clara.

4. **Detecção Ativa de Contradições e Evolução**
   - Quando um novo registro entra em conflito com uma afirmação ou decisão anterior, o sistema sinaliza o conflito explicitamente, mostrando as duas ideias e explicando onde está a divergência.

5. **Consulta e Síntese da Própria Memória**
   - O usuário pode perguntar ao sistema sobre qualquer assunto que já tenha registrado. As respostas são construídas **somente a partir da base do usuário**, apontando exatamente quais registros sustentam cada resposta.

6. **Autonomia com Controle Humano**
   - A inteligência propõe conexões, grupos temáticos e alertas de contradição, mas o usuário sempre tem a palavra final para confirmar, ajustar, resolver um conflito ou remover ligações que não façam sentido.

---

## 5. Como o Sistema Deve Funcionar (Ciclo de Vida de uma Ideia)

O funcionamento lógico do sistema segue um fluxo contínuo em 6 etapas:

### Etapa 1 — Entrada (Ingestão Imediata)
- O usuário envia um novo registro (texto, trecho técnico, link ou áudio).
- O registro é guardado imediatamente em estado bruto, garantindo que **nada seja perdido** e que o usuário possa continuar usando o sistema sem esperar análises demoradas.

### Etapa 2 — Preparação e Compreensão (Em Segundo Plano)
- Um processo independente recolhe o registro pendente e o normaliza:
  - Se for áudio, converte para texto.
  - Se for link, extrai o conteúdo principal relevante.
- O sistema gera um resumo objetivo da ideia central e identifica os conceitos-chave presentes no registro.

### Etapa 3 — Busca na Memória Existente
- Em vez de reler toda a base do zero a cada nova nota, o sistema localiza rapidamente apenas o pequeno grupo de registros antigos mais próximos em significado da nova entrada.

### Etapa 4 — Análise de Relações
- O sistema compara a nova nota com esse grupo selecionado e classifica cada relação encontrada em categorias claras:
  - **Complemento:** uma ideia reforça, detalha ou expande a outra.
  - **Relação temática:** abordam o mesmo assunto sob ângulos diferentes.
  - **Contradição:** afirmam coisas opostas ou incompatíveis.
  - **Evolução:** a nova nota atualiza ou supera uma conclusão antiga.
  - **Sem relação relevante:** descartada para não poluir a rede.

### Etapa 5 — Atualização da Rede de Conhecimento
- Apenas conexões acima de um nível mínimo de confiança são gravadas, sempre acompanhadas de uma **explicação curta** do motivo da ligação.
- Agrupamentos temáticos vão se formando e se reorganizando naturalmente conforme o volume de notas cresce.

### Etapa 6 — Recuperação e Uso Ativo
- O usuário explora suas ideias conectadas, revisa conflitos abertos ou faz perguntas diretas sobre sua base para sintetizar aprendizados antigos e novos.

---

## 6. Critérios de Funcionamento Pleno e Estável (Regras de Qualidade)

Para ser considerado estável e realmente útil (não apenas um experimento), o sistema deve obedecer a 6 regras inegociáveis:

1. **Zero perda de dados:** salvar o registro bruto é independente da análise inteligente. Se o processamento falhar temporariamente, o registro permanece íntegro e é reprocessado automaticamente depois.
2. **Controle rigoroso de ruído:** é melhor criar 2 conexões excelentes do que 15 conexões fracas. O sistema deve evitar transformar o conhecimento em uma teia confusa onde tudo se liga a tudo.
3. **Explicabilidade obrigatória:** nenhuma conexão ou contradição existe "porque sim". Toda ligação gerada precisa carregar uma justificativa legível para o usuário.
4. **Fidelidade estrita à memória do usuário:** ao responder consultas, o sistema não pode inventar anotações que o usuário nunca fez; se não houver informação suficiente na base, deve dizer claramente que não encontrou.
5. **Reversibilidade e auditoria:** o conteúdo original enviado pelo usuário nunca é destruído pela interpretação automática — ele sempre pode ser consultado na íntegra.
6. **Utilidade em diferentes escalas:** o sistema precisa entregar valor real desde as primeiras 10 notas até centenas ou milhares de registros, sem perder clareza ou velocidade perceptível.

---

## 7. O que o Sistema NÃO É (Fronteiras do Escopo)

Para manter foco e qualidade, o sistema **não** tem como objetivo:

- Substituir editores de documentos longos e formais (como processadores de texto ou wikis corporativas rígidas);
- Ser um chat genérico para responder perguntas sobre conhecimentos gerais da internet;
- Exigir manutenção manual constante de pastas, hierarquias e etiquetas pelo usuário.

---

## 8. Mapa dos Próximos Planos (Fragmentação)

Com este documento aprovado, os próximos planos podem ser construídos na seguinte ordem:

1. `plano_objetivo.md` *(este documento)* — Propósito, uso, fluxo lógico e regras de qualidade.
2. `plano_funcionalidades.md` — Detalhamento de cada funcionalidade do MVP e fases futuras.
3. `plano_inteligencia.md` — Regras de análise semântica, detecção de contradições, controle de ruído e fidelidade.
4. `plano_arquitetura_stack.md` — Escolha de tecnologias, estrutura do código, banco de dados e processamento em segundo plano.
5. `plano_interface.md` — Experiência do usuário, organização visual e interações.
6. `plano_seguranca_deploy.md` — Proteção de chaves, limites de uso, modo demonstração e publicação gratuita.
