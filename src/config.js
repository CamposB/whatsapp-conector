// Configuração lida do .env (modelo em .env.example).
import 'dotenv/config';

const lista = (v) =>
  String(v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

const positivo = (v, padrao) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : padrao;
};

export const config = Object.freeze({
  grupos: lista(process.env.WHATSAPP_GROUP_IDS),
  nomes: lista(process.env.MEUS_NOMES),
  considerarRespostas: process.env.CONSIDERAR_RESPOSTAS !== 'false',
  porta: positivo(process.env.API_PORTA, 3210),
  token: String(process.env.API_TOKEN ?? '').trim(),
  webhookUrls: lista(process.env.WEBHOOK_URLS),
  webhookSegredo: process.env.WEBHOOK_SEGREDO ?? '',
  webhookEventos: lista(process.env.WEBHOOK_EVENTOS),
  integracoesDesativadas: lista(process.env.INTEGRACOES_DESATIVADAS),
  limiteMidia: positivo(process.env.LIMITE_MIDIA_MB, 25) * 1048576,
  registroMax: positivo(process.env.REGISTRO_MAX, 500),
  responderAteHoras: positivo(process.env.RESPONDER_ATE_HORAS, 12),
  diagnostico: process.env.DIAGNOSTICO === 'true',
  logBaileys: process.env.LOG_BAILEYS || 'silent',
  supervisionado: process.env.SUPERVISIONADO === '1',
  pastaSessao: 'auth_whatsapp',
});
