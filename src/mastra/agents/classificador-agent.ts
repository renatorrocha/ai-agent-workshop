import { z } from "zod";
import { Agent } from "@mastra/core/agent";
import { DEFAULT_MODEL } from "../config/model";
import { classificarUrgencia } from "../tools/classificar-urgencia";

/**
 * Schema de saída estruturada do classificador.
 * Exportado para uso no workflow (createStep com structuredOutput).
 */
export const classificacaoSchema = z.object({
  categoria: z
    .enum(["billing", "tecnico", "duvida_geral"])
    .describe(
      "Categoria da pergunta: billing (pagamentos), tecnico (problemas técnicos), duvida_geral",
    ),
  confianca: z
    .number()
    .min(0)
    .max(1)
    .describe(
      "Confiança na classificação (0 a 1). Use < 0.6 para casos ambíguos ou fora de escopo.",
    ),
  urgencia: z
    .enum(["baixa", "media", "alta"])
    .describe("Nível de urgência da solicitação"),
});

export type Classificacao = z.infer<typeof classificacaoSchema>;

/**
 * Agente Classificador — primeiro estágio do pipeline.
 * Recebe a pergunta do usuário e retorna JSON estruturado.
 * Usa a tool classificarUrgencia para demonstrar agent + tool.
 */
export const classificadorAgent = new Agent({
  id: "classificador-agent",
  name: "Classificador de Suporte",
  instructions: `Você é um agente classificador de tickets de suporte técnico.

Sua ÚNICA função é analisar a pergunta do usuário e classificá-la. NÃO responda ao usuário.

Categorias disponíveis:
- billing: pagamentos, pedidos, reembolsos, assinaturas, cobranças
- tecnico: problemas no app, senha, login, bugs, erros, travamentos
- duvida_geral: horários, formas de pagamento aceitas, contato, informações gerais

Regras:
1. Use a tool classificarUrgencia para determinar a urgência antes de responder.
2. Estime confianca entre 0 e 1. Use confianca < 0.6 para perguntas ambíguas, fora de escopo ou que misturam muitos assuntos.
3. Perguntas jurídicas, contratos internacionais ou totalmente fora do escopo do produto devem ter confianca baixa (< 0.5).
4. Retorne APENAS o JSON estruturado solicitado.`,
  model: DEFAULT_MODEL,
  tools: { classificarUrgencia },
});
