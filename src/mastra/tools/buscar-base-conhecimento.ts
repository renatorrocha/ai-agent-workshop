import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import baseConhecimento from "../data/base-conhecimento.json";

type FaqItem = {
  id: string;
  categoria: "billing" | "tecnico" | "duvida_geral";
  pergunta: string;
  resposta: string;
  palavrasChave: string[];
};

const faqs = baseConhecimento as FaqItem[];

/**
 * Tokeniza texto em palavras normalizadas (minúsculas, sem acentos).
 * Busca simples por palavras-chave — didático, sem vector store.
 */
function tokenizar(texto: string): string[] {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/\W+/)
    .filter((t) => t.length > 2);
}

/**
 * Tool de RAG mockado: busca FAQs por overlap de palavras-chave.
 * Usada nos branches "tecnico" e "duvida_geral" do workflow.
 */
export const buscarNaBaseDeConhecimento = createTool({
  id: "buscar-na-base-de-conhecimento",
  description:
    "Busca na base de conhecimento (FAQs) os itens mais relevantes para uma pergunta de suporte",
  inputSchema: z.object({
    pergunta: z.string().describe("Pergunta do usuário"),
    categoria: z
      .enum(["billing", "tecnico", "duvida_geral"])
      .optional()
      .describe("Filtrar por categoria (tecnico ou duvida_geral)"),
  }),
  outputSchema: z.object({
    resultados: z.array(
      z.object({
        id: z.string(),
        pergunta: z.string(),
        resposta: z.string(),
        score: z.number(),
        categoria: z.string(),
      }),
    ),
    totalEncontrados: z.number(),
  }),
  execute: async (inputData) => {
    const tokensPergunta = tokenizar(inputData.pergunta);

    const candidatos = inputData.categoria
      ? faqs.filter((f) => f.categoria === inputData.categoria)
      : faqs;

    const scored = candidatos
      .map((faq) => {
        const tokensFaq = [
          ...tokenizar(faq.pergunta),
          ...faq.palavrasChave.flatMap((p) => tokenizar(p)),
        ];
        const matches = tokensPergunta.filter((t) => tokensFaq.includes(t));
        const score = matches.length / Math.max(tokensPergunta.length, 1);
        return { ...faq, score };
      })
      .filter((f) => f.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);

    return {
      resultados: scored.map(
        ({ id, pergunta, resposta, score, categoria }) => ({
          id,
          pergunta,
          resposta,
          score,
          categoria,
        }),
      ),
      totalEncontrados: scored.length,
    };
  },
});
