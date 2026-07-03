import { createTool } from "@mastra/core/tools";
import { z } from "zod";

type StatusPedido = "pago" | "pendente" | "cancelado";

const MENSAGENS: Record<StatusPedido, string> = {
  pago: "Pagamento confirmado. O pedido foi processado com sucesso.",
  pendente:
    "Pagamento em processamento. Aguarde até 2 dias úteis para confirmação.",
  cancelado: "Pedido cancelado. Nenhuma cobrança foi realizada.",
};

/**
 * Hash simples do ID para gerar status determinístico (mock).
 */
function statusDoPedido(pedidoId: string): StatusPedido {
  let hash = 0;
  for (let i = 0; i < pedidoId.length; i++) {
    hash = (hash + pedidoId.charCodeAt(i) * (i + 1)) % 3;
  }
  const statuses: StatusPedido[] = ["pago", "pendente", "cancelado"];
  return statuses[hash]!;
}

/**
 * Tool de consulta de status de pedido (mock).
 * Usada no branch "billing" do workflow de atendimento.
 */
export const consultarStatusPedido = createTool({
  id: "consultar-status-pedido",
  description: "Consulta o status de pagamento de um pedido pelo ID",
  inputSchema: z.object({
    pedidoId: z.string().describe("Identificador do pedido (ex: PED-123)"),
  }),
  outputSchema: z.object({
    pedidoId: z.string(),
    status: z.enum(["pago", "pendente", "cancelado"]),
    mensagem: z.string(),
    dataConsulta: z.string(),
  }),
  execute: async (inputData) => {
    const status = statusDoPedido(inputData.pedidoId);
    return {
      pedidoId: inputData.pedidoId,
      status,
      mensagem: MENSAGENS[status],
      dataConsulta: new Date().toISOString(),
    };
  },
});
