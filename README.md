# Agente de Triagem e Resposta de Suporte Técnico

Projeto didático para workshop usando [Mastra](https://mastra.ai/) — cobre **Tools**, **Agents**, **Workflows** e **Evals**.

## O que este projeto faz

1. O usuário envia uma pergunta de suporte
2. O **Classificador** identifica categoria (`billing`, `tecnico`, `duvida_geral`) e confiança
3. O **Workflow** faz branching condicional e chama a tool adequada
4. Se confiança < 0.6 → escalação humana; senão → **Respondedor** gera a resposta final
5. **Evals** medem relevância, fidelidade ao contexto e escalação correta

## Pré-requisitos

- Node.js >= 22.13.0
- Chave de API do [OpenRouter](https://openrouter.ai/keys)

## Setup

```bash
# Instalar dependências
npm install

# Configurar variável de ambiente
cp .env.example .env
# Edite .env e adicione sua OPENROUTER_API_KEY
```

## Rodar o Studio (desenvolvimento)

```bash
npm run dev
```

Abra [http://localhost:4111](http://localhost:4111) e teste o workflow **`atendimento-workflow`** com perguntas como:

- `"Meu pagamento não caiu, pedido PED-123"`
- `"Como resetar minha senha?"`
- `"O app está travando"`

## Rodar a demo (script)

```bash
npm run demo
```

Executa 3 cenários: billing, técnico e escalação humana.

## Rodar os evals

```bash
npm run evals
```

Executa 8 casos de teste com 3 métricas:

| Eval       | Métrica                   | Descrição                            |
| ---------- | ------------------------- | ------------------------------------ |
| Relevância | Answer Relevancy (nativo) | A resposta aborda a pergunta?        |
| Fidelidade | Faithfulness (nativo)     | A resposta usa o contexto das tools? |
| Escalação  | Scorer customizado        | Casos ambíguos são escalados?        |

## Estrutura do projeto

```
src/mastra/
├── config/model.ts              # Modelo OpenRouter/DeepSeek compartilhado
├── data/base-conhecimento.json  # FAQs mockadas (RAG didático)
├── tools/
│   ├── buscar-base-conhecimento.ts   # RAG por palavras-chave
│   ├── consultar-status-pedido.ts    # Status fake de pedido
│   └── classificar-urgencia.ts       # Urgência por keywords
├── agents/
│   ├── classificador-agent.ts   # Classifica + structured output (Zod)
│   └── respondedor-agent.ts     # Gera resposta final
├── workflows/
│   └── atendimento-workflow.ts  # Orquestração com .branch()
├── scorers/
│   └── atendimento-scorers.ts   # Evals nativos + customizado
└── evals/
    ├── dataset.ts               # 8 casos de teste
    └── run-evals.ts             # Script de evals
exemplo-execucao.ts              # Demo para workshop
```

## Fluxo do workflow

```
Pergunta → Classificador → Branch por categoria
                              ├─ billing  → consultarStatusPedido
                              ├─ tecnico  → buscarNaBaseDeConhecimento
                              └─ duvida_geral → buscarNaBaseDeConhecimento
                                        ↓
                          confiança < 0.6? → Escalação humana
                          confiança >= 0.6? → respondedorAgent
```

## Modelo LLM

Configurado em `src/mastra/config/model.ts`:

```
openrouter/deepseek/deepseek-chat-v3.1
```

Para trocar o modelo, edite `DEFAULT_MODEL` e reinicie o dev server.

## Referências

- [Documentação Mastra](https://mastra.ai/docs)
- [Workflows — Control Flow](https://mastra.ai/docs/workflows/control-flow)
- [Evals Overview](https://mastra.ai/docs/evals/overview)
