/**
 * Scorers (evals) para o workflow de atendimento.
 * Demonstra métricas nativas do Mastra + scorer customizado de escalação.
 */
import { createScorer } from "@mastra/core/evals";
import {
  createAnswerRelevancyScorer,
  createFaithfulnessScorer,
} from "@mastra/evals/scorers/prebuilt";
import { DEFAULT_MODEL } from "../config/model";

type WorkflowInput = { pergunta: string; pedidoId?: string };

type WorkflowOutput = {
  resposta: string;
  escalado: boolean;
  classificacao: { categoria: string; confianca: number; urgencia: string };
  contexto?: unknown;
};

type GroundTruth = {
  deveEscalar: boolean;
  categoriaEsperada?: string;
  contextoEsperado?: string[];
};

/** Extrai a pergunta do input do workflow. */
function extractPergunta(input: unknown): string {
  if (input && typeof input === "object" && "pergunta" in input) {
    return String((input as WorkflowInput).pergunta);
  }
  return String(input ?? "");
}

/** Extrai o resultado estruturado do output do workflow. */
function extractWorkflowOutput(output: unknown): WorkflowOutput | null {
  if (output && typeof output === "object" && "resposta" in output) {
    return output as WorkflowOutput;
  }
  return null;
}

/** Converte texto em formato de mensagem de agente para scorers nativos. */
function toAgentMessages(text: string) {
  return [
    {
      role: "assistant" as const,
      content: { format: 2 as const, parts: [{ type: "text" as const, text }] },
      id: "eval-msg",
      createdAt: new Date(),
    },
  ];
}

function toAgentInput(pergunta: string) {
  return {
    inputMessages: [
      {
        role: "user" as const,
        content: {
          format: 2 as const,
          parts: [{ type: "text" as const, text: pergunta }],
        },
        id: "eval-input",
        createdAt: new Date(),
      },
    ],
  };
}

/** Serializa contexto das tools em strings para o scorer de faithfulness. */
function formatContexto(
  contexto: unknown,
  contextoEsperado?: string[],
): string[] {
  const chunks: string[] = [];

  if (contextoEsperado?.length) {
    chunks.push(...contextoEsperado);
  }

  if (contexto && typeof contexto === "object") {
    const ctx = contexto as Record<string, unknown>;
    if (Array.isArray(ctx.resultados)) {
      for (const r of ctx.resultados as { resposta?: string }[]) {
        if (r.resposta) chunks.push(r.resposta);
      }
    }
    if (typeof ctx.mensagem === "string") {
      chunks.push(ctx.mensagem);
    }
    if (typeof ctx.status === "string") {
      chunks.push(`Status: ${ctx.status}`);
    }
  }

  return chunks.length > 0 ? chunks : ["Sem contexto disponível"];
}

const answerRelevancyBase = createAnswerRelevancyScorer({
  model: DEFAULT_MODEL,
});

/**
 * Eval 1 — Relevância (métrica nativa: Answer Relevancy).
 * Verifica se a resposta aborda a pergunta do usuário.
 */
export const relevanciaScorer = createScorer({
  id: "relevancia-atendimento",
  name: "Relevância da Resposta",
  description: "A resposta é relacionada à pergunta feita?",
  type: "agent",
})
  .generateScore(async ({ run }) => {
    const pergunta = extractPergunta(run.input);
    const output = extractWorkflowOutput(run.output);
    if (!output?.resposta) return 0;

    const result = await answerRelevancyBase.run({
      input: toAgentInput(pergunta),
      output: toAgentMessages(output.resposta),
      groundTruth: run.groundTruth,
    });

    return result.score;
  })
  .generateReason(async ({ run, score }) => {
    const pergunta = extractPergunta(run.input);
    return `Relevância da resposta à pergunta "${pergunta.slice(0, 60)}...": score=${score}`;
  });

/**
 * Eval 2 — Fidelidade ao contexto (métrica nativa: Faithfulness).
 * Verifica se a resposta usa o contexto das tools sem inventar informação.
 */
export const fidelidadeScorer = createScorer({
  id: "fidelidade-atendimento",
  name: "Fidelidade ao Contexto",
  description: "A resposta usa o contexto retornado pelas tools, sem alucinar?",
  type: "agent",
})
  .generateScore(async ({ run }) => {
    const pergunta = extractPergunta(run.input);
    const output = extractWorkflowOutput(run.output);
    if (!output?.resposta) return 0;

    // Mensagens de escalação têm score máximo (não dependem de RAG)
    if (output.escalado) return 1;

    const groundTruth = run.groundTruth as GroundTruth | undefined;
    const context = formatContexto(
      output.contexto,
      groundTruth?.contextoEsperado,
    );

    const faithScorer = createFaithfulnessScorer({
      model: DEFAULT_MODEL,
      options: { context },
    });

    const result = await faithScorer.run({
      input: toAgentInput(pergunta),
      output: toAgentMessages(output.resposta),
    });

    return result.score;
  })
  .generateReason(async ({ run, score }) => {
    const output = extractWorkflowOutput(run.output);
    if (output?.escalado) {
      return "Resposta de escalação — fidelidade ao contexto não se aplica (score=1).";
    }
    return `Fidelidade ao contexto das tools: score=${score}`;
  });

/**
 * Eval 3 — Escalação correta (scorer customizado em código).
 * Compara output.escalado com groundTruth.deveEscalar.
 */
export const escalacaoScorer = createScorer({
  id: "escalacao-correta",
  name: "Escalação Correta",
  description:
    "Perguntas de baixa confiança ou fora de escopo são escaladas para humano?",
  type: "agent",
})
  .generateScore(({ run }) => {
    const output = extractWorkflowOutput(run.output);
    const groundTruth = run.groundTruth as GroundTruth | undefined;
    const deveEscalar = groundTruth?.deveEscalar ?? false;

    if (!output) return 0;
    return output.escalado === deveEscalar ? 1 : 0;
  })
  .generateReason(({ run, score }) => {
    const output = extractWorkflowOutput(run.output);
    const groundTruth = run.groundTruth as GroundTruth | undefined;
    return `Esperado escalado=${groundTruth?.deveEscalar}, obtido escalado=${output?.escalado}. Score=${score}`;
  });

export const atendimentoScorers = {
  relevanciaScorer,
  fidelidadeScorer,
  escalacaoScorer,
};
