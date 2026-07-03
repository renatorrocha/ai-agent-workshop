import { createTool } from '@mastra/core/tools';
import { z } from 'zod';

type NivelUrgencia = 'baixa' | 'media' | 'alta';

const KEYWORDS_ALTA = [
  'urgente',
  'emergencia',
  'critico',
  'nao consigo',
  'bloqueado',
  'perdi acesso',
  'travando',
  'nao funciona',
  'impossivel',
];

const KEYWORDS_MEDIA = [
  'problema',
  'erro',
  'lento',
  'demora',
  'falha',
  'nao consigo',
  'ajuda',
  'pagamento',
];

/**
 * Classifica urgência por palavras-chave simples.
 * Anexada ao classificadorAgent para demonstrar agent + tool.
 */
export const classificarUrgencia = createTool({
  id: 'classificar-urgencia',
  description: 'Classifica o nível de urgência de uma mensagem de suporte',
  inputSchema: z.object({
    texto: z.string().describe('Texto da mensagem do usuário'),
  }),
  outputSchema: z.object({
    urgencia: z.enum(['baixa', 'media', 'alta']),
    motivo: z.string(),
  }),
  execute: async (inputData) => {
    const normalizado = inputData.texto
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

    const temAlta = KEYWORDS_ALTA.some((k) => normalizado.includes(k));
    if (temAlta) {
      return {
        urgencia: 'alta' as NivelUrgencia,
        motivo: 'Detectadas palavras-chave de alta urgência',
      };
    }

    const temMedia = KEYWORDS_MEDIA.some((k) => normalizado.includes(k));
    if (temMedia) {
      return {
        urgencia: 'media' as NivelUrgencia,
        motivo: 'Detectadas palavras-chave de urgência moderada',
      };
    }

    return {
      urgencia: 'baixa' as NivelUrgencia,
      motivo: 'Nenhuma palavra-chave de urgência detectada',
    };
  },
});
