# Agente de Triagem e Resposta de Suporte Técnico

Projeto didático para workshop com [Mastra](https://mastra.ai/) (TypeScript). Demonstra na prática os quatro pilares do framework: **Tools**, **Agents**, **Workflows** e **Evals**.

---

## Objetivo do workshop

Simular um sistema de suporte técnico automatizado que:

1. Recebe uma pergunta do usuário
2. **Classifica** a intenção (billing, técnico, dúvida geral)
3. **Busca contexto** com a tool adequada (RAG mockado ou status de pedido)
4. **Responde** com um agente empático — ou **escala** para humano quando a confiança é baixa
5. **Avalia** a qualidade das respostas com métricas nativas + scorer customizado

---

## Stack técnica

| Item      | Detalhe                                                          |
| --------- | ---------------------------------------------------------------- |
| Framework | Mastra v1 (`@mastra/core` ^1.49)                                 |
| Linguagem | TypeScript (ES2022, `"module": "ES2022"`)                        |
| Validação | Zod v4                                                           |
| LLM       | OpenRouter → DeepSeek (`openrouter/deepseek/deepseek-chat-v3.1`) |
| Storage   | LibSQL (local) + DuckDB (observability)                          |
| Node.js   | >= 22.13.0                                                       |

---

## Arquitetura do sistema

```
Usuário
   │
   ▼
┌─────────────────────────────────────────────────────────┐
│  atendimentoWorkflow                                     │
│                                                          │
│  1. classificadorAgent  →  { categoria, confianca,       │
│       (structured output)     urgencia }                 │
│                                                          │
│  2. .branch() por categoria                              │
│       ├─ billing       → consultarStatusPedido           │
│       ├─ tecnico       → buscarNaBaseDeConhecimento      │
│       └─ duvida_geral  → buscarNaBaseDeConhecimento      │
│                                                          │
│  3. confianca < 0.6?                                     │
│       ├─ SIM → mensagem de escalação humana              │
│       └─ NÃO → respondedorAgent → resposta final         │
└─────────────────────────────────────────────────────────┘
```

### Fluxo detalhado (steps do workflow)

| Step                        | Tipo                      | O que faz                                                     |
| --------------------------- | ------------------------- | ------------------------------------------------------------- |
| `map`                       | Transformação             | Converte `{ pergunta }` em `{ prompt }` para o classificador  |
| `classificador-agent`       | Agent + structured output | Retorna JSON `{ categoria, confianca, urgencia }`             |
| `map`                       | Enriquecimento            | Reanexa `pergunta` e `pedidoId` originais via `getInitData()` |
| `buscar-billing-step`       | Tool (branch)             | Consulta status fake do pedido                                |
| `buscar-tecnico-step`       | Tool (branch)             | RAG mockado — FAQs técnicas                                   |
| `buscar-geral-step`         | Tool (branch)             | RAG mockado — FAQs gerais                                     |
| `responder-ou-escalar-step` | Agent / lógica            | Gera resposta ou escala para humano                           |

---

## Tools (3)

Tools são funções tipadas que agents e workflows podem chamar. Todas usam `createTool` + Zod.

| Tool                         | Arquivo                             | Input                      | Output                 | Papel didático                                         |
| ---------------------------- | ----------------------------------- | -------------------------- | ---------------------- | ------------------------------------------------------ |
| `buscarNaBaseDeConhecimento` | `tools/buscar-base-conhecimento.ts` | `{ pergunta, categoria? }` | Top 3 FAQs com score   | Simula RAG sem vector store — busca por palavras-chave |
| `consultarStatusPedido`      | `tools/consultar-status-pedido.ts`  | `{ pedidoId }`             | `{ status, mensagem }` | Simula API de billing — status fake determinístico     |
| `classificarUrgencia`        | `tools/classificar-urgencia.ts`     | `{ texto }`                | `{ urgencia, motivo }` | Classificação rule-based — demonstra agent + tool      |

### Base de conhecimento (RAG mockado)

Arquivo: `data/base-conhecimento.json` — **12 FAQs** com campos:

- `id`, `categoria`, `pergunta`, `resposta`, `palavrasChave`
- Categorias: `billing` (4), `tecnico` (4), `duvida_geral` (4)

### ID de pedido (`PED-123`)

Identificador **fictício** de pedido para a demo de billing. O workflow extrai da pergunta (regex) ou aceita via campo `pedidoId`. A tool aceita qualquer string e retorna status fake (`pago` / `pendente` / `cancelado`).

---

## Agents (2)

| Agent             | ID                    | Tools                 | Saída                  | Responsabilidade                                                          |
| ----------------- | --------------------- | --------------------- | ---------------------- | ------------------------------------------------------------------------- |
| **Classificador** | `classificador-agent` | `classificarUrgencia` | JSON estruturado (Zod) | Classifica categoria + confiança + urgência. **Não responde ao usuário.** |
| **Respondedor**   | `respondedor-agent`   | nenhuma               | Texto livre            | Gera resposta final empática usando **apenas** o contexto das tools       |

### Schema de classificação (structured output)

```typescript
{
  categoria: 'billing' | 'tecnico' | 'duvida_geral',
  confianca: number,  // 0 a 1
  urgencia: 'baixa' | 'media' | 'alta'
}
```

### Categorias

| Código         | Significado                      | Exemplos de pergunta                                  |
| -------------- | -------------------------------- | ----------------------------------------------------- |
| `billing`      | Pagamentos, pedidos, assinaturas | "Meu pagamento não caiu", "Como cancelar assinatura?" |
| `tecnico`      | Bugs, login, senha, app          | "App travando", "Como resetar senha?"                 |
| `duvida_geral` | Informações gerais               | "Horário de atendimento?", "Aceitam PIX?"             |

### Regra de escalação humana

Se `confianca < 0.6` → retorna mensagem padrão de escalação (`escalado: true`), **sem** chamar o respondedorAgent.

Casos típicos: perguntas ambíguas, fora de escopo, jurídicas, mistura de muitos assuntos.

---

## Workflow

| Propriedade    | Valor                                      |
| -------------- | ------------------------------------------ |
| ID (registro)  | `atendimentoWorkflow`                      |
| ID (workflow)  | `atendimento-workflow`                     |
| Arquivo        | `workflows/atendimento-workflow.ts`        |
| Recurso Mastra | `.branch()` — branching condicional nativo |

### Contrato de entrada

```json
{
  "pergunta": "Como resetar minha senha?",
  "pedidoId": "PED-456"
}
```

| Campo      | Obrigatório | Descrição                             |
| ---------- | ----------- | ------------------------------------- |
| `pergunta` | sim         | Texto da solicitação do usuário       |
| `pedidoId` | não         | ID do pedido (útil no branch billing) |

### Contrato de saída

```json
{
  "resposta": "Para resetar sua senha...",
  "escalado": false,
  "classificacao": {
    "categoria": "tecnico",
    "confianca": 0.9,
    "urgencia": "baixa"
  },
  "contexto": { "...dados retornados pela tool..." }
}
```

---

## Evals / Scorers (3)

Registrados em `index.ts` e implementados em `scorers/atendimento-scorers.ts`.

| Scorer     | ID                       | Tipo                      | O que mede                                           |
| ---------- | ------------------------ | ------------------------- | ---------------------------------------------------- |
| Relevância | `relevancia-atendimento` | Nativo (Answer Relevancy) | A resposta aborda a pergunta?                        |
| Fidelidade | `fidelidade-atendimento` | Nativo (Faithfulness)     | A resposta usa o contexto das tools sem inventar?    |
| Escalação  | `escalacao-correta`      | Customizado (código)      | Casos de baixa confiança são escalados corretamente? |

---

## Registro no Mastra (`index.ts`)

```typescript
workflows: {
  atendimentoWorkflow;
}
agents: {
  (classificadorAgent, respondedorAgent);
}
scorers: {
  (relevanciaScorer, fidelidadeScorer, escalacaoScorer);
}
```

Também configurados: storage (LibSQL + DuckDB), logger (Pino), observability (traces + redação de dados sensíveis).

---

## Como rodar

### Pré-requisitos

```bash
npm install
cp .env.example .env
# Adicione OPENROUTER_API_KEY no .env
```

### Desenvolvimento (Mastra Studio)

```bash
npm run dev
```

Abra [http://localhost:4111](http://localhost:4111) → workflow **`atendimento-workflow`**.

<!-- ### Demo via script

```bash
npx tsx exemplo-execucao.ts
``` -->

Executa 3 cenários:

1. **Billing** — pagamento não confirmado (`PED-456`)
2. **Técnico** — app travando no login
3. **Escalação** — questão jurídica fora de escopo

### Via API REST (dev ou produção)

Com o servidor rodando (`npm run dev` ou `npm run start` após build):

```bash
curl -X POST "http://localhost:4111/api/workflows/atendimentoWorkflow/start-async" \
  -H "Content-Type: application/json" \
  -d '{
    "inputData": {
      "pergunta": "Meu pagamento não caiu, pedido PED-123"
    }
  }'
```

| Endpoint                                         | Método | Uso                             |
| ------------------------------------------------ | ------ | ------------------------------- |
| `/api/workflows`                                 | GET    | Listar workflows                |
| `/api/workflows/atendimentoWorkflow/start-async` | POST   | Executar e aguardar resultado   |
| `/api/workflows/atendimentoWorkflow/create-run`  | POST   | Criar run (execução assíncrona) |
| `/api/openapi.json`                              | GET    | Spec OpenAPI (dev)              |

### Produção

```bash
npm run build    # gera .mastra/output/
npm run start    # sobe servidor HTTP
```

Mesma API, host/porta configuráveis via `PORT` e `MASTRA_HOST`.

---

## Perguntas de exemplo para testar

| Pergunta                                                  | Categoria esperada | Escalar? |
| --------------------------------------------------------- | ------------------ | -------- |
| "Meu pagamento não caiu, pedido PED-123"                  | billing            | não      |
| "Como resetar minha senha?"                               | tecnico            | não      |
| "O app está travando toda hora"                           | tecnico            | não      |
| "Qual o horário de atendimento?"                          | duvida_geral       | não      |
| "Como cancelar minha assinatura?"                         | billing            | não      |
| "Não consigo fazer login"                                 | tecnico            | não      |
| "Vocês aceitam PIX?"                                      | duvida_geral       | não      |
| "Preciso falar sobre contrato internacional e arbitragem" | —                  | **sim**  |

---

## Estrutura de arquivos

```
ai-agent-workshop/
├── src/mastra/
│   ├── index.ts                         # Entry point — registra tudo no Mastra
│   ├── config/
│   │   └── model.ts                     # DEFAULT_MODEL (OpenRouter/DeepSeek)
│   ├── data/
│   │   └── base-conhecimento.json       # 12 FAQs mockadas
│   ├── tools/
│   │   ├── buscar-base-conhecimento.ts  # RAG por keywords
│   │   ├── consultar-status-pedido.ts   # Status fake de pedido
│   │   └── classificar-urgencia.ts      # Urgência por keywords
│   ├── agents/
│   │   ├── classificador-agent.ts       # Classificação + structured output
│   │   └── respondedor-agent.ts         # Resposta final ao usuário
│   ├── workflows/
│   │   └── atendimento-workflow.ts      # Orquestração com .branch()
│   └── scorers/
│       └── atendimento-scorers.ts       # 3 evals (2 nativos + 1 custom)
├── exemplo-execucao.ts                  # Script de demo (3 cenários)
├── .env.example                         # Template OPENROUTER_API_KEY
├── package.json
└── tsconfig.json
```

---

## Conceitos Mastra demonstrados no workshop

| Conceito               | Onde aparece no projeto                                 |
| ---------------------- | ------------------------------------------------------- |
| **Tool**               | 3 tools mockadas em `tools/`                            |
| **Agent**              | Classificador + Respondedor                             |
| **Structured output**  | `classificacaoSchema` (Zod) no step do classificador    |
| **Agent + Tool**       | Classificador usa `classificarUrgencia`                 |
| **Workflow**           | `atendimentoWorkflow` orquestra todo o pipeline         |
| **Branching**          | `.branch()` por categoria                               |
| **Step from agent**    | `createStep(classificadorAgent, { structuredOutput })`  |
| **Map / data mapping** | `.map()` entre steps                                    |
| **Evals / Scorers**    | Answer Relevancy, Faithfulness + scorer customizado     |
| **Observability**      | Traces persistidos (LibSQL + DuckDB)                    |
| **API REST**           | Endpoints automáticos via `mastra dev` / `mastra start` |

---

## Modelo LLM

Configurado em `src/mastra/config/model.ts`:

```
openrouter/deepseek/deepseek-chat-v3.1
```

Formato Mastra: `"provider/model-name"`. Para trocar, edite `DEFAULT_MODEL` e reinicie o servidor.

---

## Referências

- [Documentação Mastra](https://mastra.ai/docs)
- [Workflows — Control Flow (branching)](https://mastra.ai/docs/workflows/control-flow)
- [Agents — Structured Output](https://mastra.ai/docs/agents/structured-output)
- [Evals Overview](https://mastra.ai/docs/evals/overview)
- [Mastra Server / API REST](https://mastra.ai/docs/server/mastra-server)
- [OpenRouter](https://openrouter.ai/)
