# Plano 03 — Inteligência Artificial e Engenharia de Análise (Gemini API)

> **Escopo deste documento:** definir como a camada de inteligência funciona usando a **API do Gemini** — incluindo pipeline de processamento, economia de cota gratuita, controle de ruído, detecção real de contradições, fidelidade nas consultas e avaliação de qualidade. Arquitetura de software/banco e interface ficam nos próximos planos.

---

## 1. Princípios de Engenharia de IA Adotados

1. **Máximo resultado com o mínimo de chamadas:** projetado desde o início para rodar folgado na **camada gratuita da API do Gemini** (apenas **2 chamadas leves por nota nova**).
2. **Saída estruturada obrigatória (JSON Schema):** o Gemini sempre retorna dados estruturados validados por esquema rígido — nunca dependemos de "interpretar texto livre" no código.
3. **Filtro matemático antes do raciocínio:** primeiro buscamos notas parecidas por matemática (vetores); o modelo generativo só lê o pequeno grupo que realmente importa.
4. **Baixa temperatura em tarefas analíticas:** usamos temperatura baixa (`0.1` a `0.2`) para respostas consistentes, objetivas e previsíveis.
5. **Desacoplamento de versão do modelo:** os nomes dos modelos ficam em configuração (variáveis de ambiente), permitindo atualizar para versões mais novas do Gemini sem reescrever lógica.

---

## 2. Papéis dos Modelos na API do Gemini

Usaremos dois tipos de capacidade da API do Gemini, cada um para o que faz melhor:

| Papel | Família Gemini | O que faz | Por que usar |
| :--- | :--- | :--- | :--- |
| **Vetorização (Embeddings)** | Modelo de Embedding do Gemini (ex.: `gemini-embedding-001`) | Transforma cada nota ou pergunta em uma lista numérica (vetor) que representa seu significado | Extremamente rápido, leve e ideal para comparar significado entre centenas de notas localmente |
| **Análise e Síntese** | Família **Gemini Flash** (ex.: `gemini-2.5-flash` ou Flash estável mais recente) | Resume, extrai conceitos, classifica relações/contradições e responde consultas | Alta velocidade, excelente suporte a JSON estruturado e cota gratuita generosa |

---

## 3. Pipeline de Processamento de uma Nova Nota

Cada nova nota passa por 3 estágios — consumindo **no máximo 2 chamadas à API**:

### Estágio 1 — Pré-processamento Local (0 chamadas de IA)
Antes de gastar qualquer requisição na API:
- Limpa espaços excessivos e extrai texto principal (no caso de links).
- Verifica tamanho mínimo: notas muito curtas/vagas (ex.: menos de 20 caracteres úteis, como *"ver depois"*) são salvas normalmente, marcadas como `conteudo_curto` e **não chamam a análise de conexões** (economiza cota e evita lixo no mapa).

### Estágio 2 — Vetorização e Filtro de Candidatas (Chamada 1: Embedding)
- Envia o conteúdo normalizado para o modelo de **Embedding** do Gemini e salva o vetor gerado.
- Calcula localmente a **similaridade de cosseno** entre a nova nota e todas as notas já vetorizadas:
  - **Similaridade ≥ 0.94:** sinaliza possível **duplicata** para o usuário (evita poluir a base com cópias).
  - **Similaridade entre 0.55 e 0.93:** seleciona no máximo as **6 a 8 notas mais próximas** como candidatas.
  - **Filtro de memória humana:** remove das candidatas qualquer nota cujo par com a nota atual já tenha sido rejeitado manualmente pelo usuário (`F10`).

### Estágio 3 — Análise Unificada em 1 Única Chamada (Chamada 2: Gemini Flash)
Em vez de fazer 4 chamadas separadas (título, resumo, conceitos e conexões), enviamos **1 único prompt estruturado** contendo:
- A nota nova;
- O resumo + conteúdo relevante das candidatas filtradas (se houver).

O Gemini Flash retorna um **JSON validado** com a seguinte estrutura lógica:

```json
{
  "titulo_sugerido": "Título curto de até 8 palavras",
  "resumo": "Resumo objetivo da ideia central em 1 a 2 frases.",
  "conceitos": ["conceito-1", "conceito-2", "conceito-3"],
  "tema_principal": "categoria temática curta",
  "relacoes": [
    {
      "nota_alvo_id": "id-da-nota-candidata",
      "tipo": "complemento | relacao_tematica | evolucao | contradicao",
      "confianca": 0.86,
      "justificativa": "Explicação curta e objetiva do motivo da ligação ou conflito."
    }
  ]
}
```

> **Impacto dessa decisão:** reduzir de 4 chamadas para 1 chamada unificada economiza ~75% da cota da API e reduz drasticamente o tempo de espera.

---

## 4. Controle Rigoroso de Ruído (Evitando "Ligar Tudo com Tudo")

Para a rede de conhecimento continuar limpa e útil mesmo com centenas de notas, aplicamos **4 travas de qualidade**:

1. **Limiar mínimo de confiança (Threshold):**
   - `complemento`, `relacao_tematica` e `evolucao`: só são salvos se `confianca >= 0.72`.
   - `contradicao`: exige rigor maior — só é salva se `confianca >= 0.80` (reduz falsos alarmes).
2. **Teto de ligações por processamento:**
   - Cada nota nova pode criar no máximo **4 conexões automáticas** (ordenadas por maior confiança).
3. **Normalização de conceitos:**
   - Conceitos são padronizados (minúsculas, sem acentos duplicados ou variações triviais como `react` vs. `ReactJS`) para manter a busca e os grupos coesos.
4. **Respeito absoluto ao feedback humano:**
   - Conexões rejeitadas pelo usuário entram em uma lista de pares bloqueados e nunca mais são recriadas automaticamente.

---

## 5. Engenharia da Detecção de Contradições (Diferencial Central)

Detectar contradições sem gerar falsos alarmes é um dos pontos mais sofisticados do sistema. O prompt analítico recebe regras explícitas separando conflito real de simples diferença de foco:

- **É contradição real quando:**
  - Duas notas fazem afirmações, regras, conclusões ou decisões mutuamente incompatíveis sobre o mesmo assunto (ex.: *"Nunca devemos usar ORM em projetos críticos"* vs. *"Adotamos ORM como padrão em todos os serviços principais"*).
  - Há mudança direta de postura ou preferência sem reconciliação explícita.
- **NÃO é contradição quando:**
  - Uma nota apenas aprofunda ou traz uma exceção compatível com a outra (isso é `complemento` ou `evolucao`).
  - As notas falam do mesmo tema em contextos claramente diferentes (ex.: protótipo rápido vs. sistema bancário).
  - Uma nota apenas cita uma opinião de terceiros ou pergunta uma dúvida.

**Regra de explicação:** toda contradição deve citar de forma objetiva **o que a nota antiga afirma** vs. **o que a nota nova afirma** em até 2 frases diretas, facilitando a decisão humana (`F11`).

---

## 6. Agrupamento Temático Automático (`F09`)

Para criar ilhas temáticas sem gastar chamadas extras de IA:
- Cada nota já recebe um `tema_principal` e `conceitos` na Chamada 2.
- O agrupamento é calculado localmente combinando:
  1. Densidade de conexões reais entre notas (grupos fortemente ligados entre si);
  2. Tema principal mais frequente dentro daquele grupo para nomear a ilha automaticamente.
- Resultado: **custo zero de API** e atualização instantânea conforme novas notas entram.

---

## 7. Consulta Fiel à Própria Memória (`F15` — RAG com Contexto de Rede)

Quando o usuário faz uma pergunta sobre suas anotações, o fluxo evita alucinações em 4 passos:

1. **Vetorizar a pergunta** (1 chamada de Embedding).
2. **Busca inteligente + expansão de 1 salto:**
   - Busca as notas com maior similaridade de significado + correspondência de conceitos.
   - **Diferencial da rede:** inclui automaticamente notas diretamente conectadas às melhores candidatas (especialmente se houver uma **contradição aberta** ligada ao tema, para avisar o usuário!).
3. **Trava anti-alucinação pré-chamada:**
   - Se nenhuma nota atingir similaridade mínima (`< 0.45`), o sistema **nem chama o Gemini Flash** — responde diretamente que não encontrou anotações suficientes sobre o assunto (0 alucinação e economia de cota).
4. **Resposta fundamentada em JSON estruturado (1 chamada Gemini Flash):**
   - Instrução estrita: responder **exclusivamente** usando os trechos enviados, nunca inventando fatos externos.
   - Retorna:
     - `resposta`: síntese clara e direta;
     - `notas_citadas`: lista exata dos IDs das notas utilizadas;
     - `alertas_de_conflito`: sinaliza se o usuário tem ideias contraditórias sobre o assunto perguntado.

---

## 8. Proteção contra Limites e Falhas da API Gratuita

A camada gratuita do Gemini impõe limites de requisições por minuto (RPM) e por dia (RPD). A camada de IA lida com isso de forma resiliente:

- **Fila com cadência controlada:** processa notas em segundo plano respeitando um intervalo seguro entre chamadas (evita picos que disparam erro `429`).
- **Reenvio com espera progressiva (*backoff*):** se receber erro temporário (`429` ou `503`), aguarda e tenta novamente automaticamente (ex.: 5s → 15s → 45s, até 3 tentativas).
- **Pausa graciosa (proteção de cota):** se o limite diário esgotar, a fila pausa sem quebrar o app e mantém as notas com status `Aguardando análise` para retomada posterior.
- **Cache de vetorização:** o embedding de uma nota só é recalculado se o conteúdo original mudar — reprocessar conexões reaproveita o vetor salvo.

---

## 9. Avaliação Objetiva de Qualidade (Eval Suite para Portfólio)

Para provar tecnicamente (e não apenas "no olhômetro") que a inteligência funciona bem, manteremos um **conjunto pequeno de testes automatizados de qualidade** (~15 a 20 notas de referência):

- **Teste de precisão de conexões:** verificar se pares claramente ligados são conectados e se pares aleatórios permanecem desconectados.
- **Teste de contradições:** garantir que 3 contradições plantadas sejam detectadas e que 3 pares meramente complementares **não** sejam marcados como contradição.
- **Teste anti-alucinação:** fazer 2 perguntas com resposta na base (deve responder citando os IDs corretos) e 2 perguntas sobre assuntos ausentes (deve recusar e informar que não há registro).
- **Teste de formato:** garantir 100% de respostas válidas no JSON Schema.
