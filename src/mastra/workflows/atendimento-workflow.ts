import { createStep, createWorkflow } from "@mastra/core/workflows";
import { z } from "zod";
import {
  classificadorAgent,
  classificacaoSchema,
} from "../agents/classificador-agent";
import { buscarNaBaseDeConhecimento } from "../tools/buscar-base-conhecimento";
import { consultarStatusPedido } from "../tools/consultar-status-pedido";

const MENSAGEM_ESCALACAO = `Obrigado pelo contato! Sua solicitação foi encaminhada para nossa equipe de atendimento humano, que continuará o atendimento em breve.

Horário de atendimento: segunda a sexta, das 9h às 18h (horário de Brasília).

Você receberá uma resposta por e-mail assim que um especialista analisar seu caso.`;

/** Extrai ID de pedido da pergunta (ex: PED-123, pedido 456). */
function extrairPedidoId(texto: string): string | undefined {
  const match = texto.match(/\b(PED-?\d+|\d{4,})\b/i);
  return match?.[1]?.toUpperCase().replace(/^PED(\d)/, "PED-$1");
}

/** Schema compartilhado entre os steps de branch (requisito do .branch()). */
const contextoStepInputSchema = z.object({
  pergunta: z.string(),
  pedidoId: z.string().optional(),
  categoria: z.enum(["billing", "tecnico", "duvida_geral"]),
  confianca: z.number(),
  urgencia: z.enum(["baixa", "media", "alta"]),
});

const contextoStepOutputSchema = contextoStepInputSchema.extend({
  contexto: z.unknown(),
  tipoContexto: z.string(),
});

/**
 * Step 1: Classificação via agente com structured output (Zod).
 * O agente retorna { categoria, confianca, urgencia }.
 */
const classificarStep = createStep(classificadorAgent, {
  structuredOutput: { schema: classificacaoSchema },
});

/**
 * Step 2a (branch billing): consulta status do pedido via tool mockada.
 */
const buscarBillingStep = createStep({
  id: "buscar-billing-step",
  description: "Consulta status de pagamento do pedido",
  inputSchema: contextoStepInputSchema,
  outputSchema: contextoStepOutputSchema,
  execute: async ({ inputData, requestContext }) => {
    const pedidoId =
      inputData.pedidoId ?? extrairPedidoId(inputData.pergunta) ?? "DEMO-001";

    const contexto = await consultarStatusPedido.execute(
      { pedidoId },
      { requestContext },
    );

    return {
      ...inputData,
      contexto,
      tipoContexto: "status_pedido",
    };
  },
});

/**
 * Step 2b (branch tecnico): busca na base de conhecimento técnica (RAG mockado).
 */
const buscarTecnicoStep = createStep({
  id: "buscar-tecnico-step",
  description: "Busca FAQs técnicas na base de conhecimento",
  inputSchema: contextoStepInputSchema,
  outputSchema: contextoStepOutputSchema,
  execute: async ({ inputData, requestContext }) => {
    const contexto = await buscarNaBaseDeConhecimento.execute(
      { pergunta: inputData.pergunta, categoria: "tecnico" },
      { requestContext },
    );

    return {
      ...inputData,
      contexto,
      tipoContexto: "base_conhecimento_tecnico",
    };
  },
});

/**
 * Step 2c (branch duvida_geral): busca na base de conhecimento geral.
 */
const buscarGeralStep = createStep({
  id: "buscar-geral-step",
  description: "Busca FAQs gerais na base de conhecimento",
  inputSchema: contextoStepInputSchema,
  outputSchema: contextoStepOutputSchema,
  execute: async ({ inputData, requestContext }) => {
    const contexto = await buscarNaBaseDeConhecimento.execute(
      { pergunta: inputData.pergunta, categoria: "duvida_geral" },
      { requestContext },
    );

    return {
      ...inputData,
      contexto,
      tipoContexto: "base_conhecimento_geral",
    };
  },
});

const workflowOutputSchema = z.object({
  resposta: z.string(),
  escalado: z.boolean(),
  classificacao: classificacaoSchema,
  contexto: z.unknown().optional(),
});

/**
 * Step 3: Decisão final — escalação humana ou resposta via respondedorAgent.
 * Se confianca < 0.6, retorna mensagem padrão sem chamar o LLM respondedor.
 */
const responderOuEscalarStep = createStep({
  id: "responder-ou-escalar-step",
  description: "Gera resposta final ou escala para atendimento humano",
  inputSchema: z.object({
    "buscar-billing-step": contextoStepOutputSchema.optional(),
    "buscar-tecnico-step": contextoStepOutputSchema.optional(),
    "buscar-geral-step": contextoStepOutputSchema.optional(),
  }),
  outputSchema: workflowOutputSchema,
  execute: async ({ inputData, mastra }) => {
    const dadosBranch =
      inputData["buscar-billing-step"] ??
      inputData["buscar-tecnico-step"] ??
      inputData["buscar-geral-step"];

    if (!dadosBranch) {
      throw new Error("Nenhum branch de contexto foi executado");
    }

    const classificacao = {
      categoria: dadosBranch.categoria,
      confianca: dadosBranch.confianca,
      urgencia: dadosBranch.urgencia,
    };

    if (dadosBranch.confianca < 0.6) {
      return {
        resposta: MENSAGEM_ESCALACAO,
        escalado: true,
        classificacao,
        contexto: dadosBranch.contexto,
      };
    }

    const agent = mastra?.getAgent("respondedorAgent");
    if (!agent) {
      throw new Error("Agente respondedorAgent não encontrado");
    }

    const prompt = `Pergunta do usuário:
"${dadosBranch.pergunta}"

Contexto recuperado (${dadosBranch.tipoContexto}):
${JSON.stringify(dadosBranch.contexto, null, 2)}

Urgência: ${dadosBranch.urgencia}

Gere uma resposta de suporte profissional e empática usando APENAS o contexto acima.`;

    const response = await agent.generate(prompt);

    return {
      resposta: response.text,
      escalado: false,
      classificacao,
      contexto: dadosBranch.contexto,
    };
  },
});

/**
 * Workflow principal de atendimento.
 * Orquestra: classificação → branch por categoria → resposta ou escalação.
 */
export const atendimentoWorkflow = createWorkflow({
  id: "atendimento-workflow",
  inputSchema: z.object({
    pergunta: z.string().describe("Pergunta ou solicitação do usuário"),
    pedidoId: z.string().optional().describe("ID do pedido, se aplicável"),
  }),
  outputSchema: workflowOutputSchema,
})
  .map(async ({ inputData }) => ({
    prompt: `Classifique esta pergunta de suporte:\n\n"${inputData.pergunta}"`,
  }))
  .then(classificarStep)
  .map(async ({ inputData, getInitData }) => {
    const init = getInitData() as { pergunta: string; pedidoId?: string };
    return {
      ...inputData,
      pergunta: init.pergunta,
      pedidoId: init.pedidoId,
    };
  })
  .branch([
    [
      async ({ inputData }) => inputData.categoria === "billing",
      buscarBillingStep,
    ],
    [
      async ({ inputData }) => inputData.categoria === "tecnico",
      buscarTecnicoStep,
    ],
    [
      async ({ inputData }) => inputData.categoria === "duvida_geral",
      buscarGeralStep,
    ],
  ])
  .then(responderOuEscalarStep);

atendimentoWorkflow.commit();

export { MENSAGEM_ESCALACAO };
