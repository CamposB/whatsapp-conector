// Envia os eventos por POST para as URLs de WEBHOOK_URLS.
// Corpo: o evento em JSON (formato em src/tipos.js). Cabeçalhos:
//   X-Evento: tipo do evento        X-Id-Evento: id único (para ignorar repetidos)
//   X-Assinatura: sha256=<HMAC-SHA256 do corpo com WEBHOOK_SEGREDO>, se houver segredo
// Falhou (erro de rede ou status fora de 2xx)? Tenta de novo após 1 s e 2 s.
import crypto from 'node:crypto';
import { config } from '../config.js';
import { dormir } from '../util.js';

const EVENTOS_PADRAO = ['conexao.estado', 'mensagem.recebida', 'mensagem.mencao', 'mensagem.enviada', 'mensagem.recuperada'];

export const assinarCorpo = (corpo, segredo) => `sha256=${crypto.createHmac('sha256', segredo).update(corpo).digest('hex')}`;

export function criarWebhook({ urls = [], segredo = '', eventos = EVENTOS_PADRAO, tentativas = 3, esperaBaseMs = 1000, tempoLimiteMs = 10000 } = {}) {
  async function entregar(url, corpo, cabecalhos) {
    let ultimoErro = '';
    for (let i = 0; i < tentativas; i++) {
      try {
        const r = await fetch(url, { method: 'POST', headers: cabecalhos, body: corpo, signal: AbortSignal.timeout(tempoLimiteMs) });
        if (r.ok) return true;
        ultimoErro = `status ${r.status}`;
      } catch (e) {
        ultimoErro = e.cause?.code || e.message;
      }
      if (i < tentativas - 1) await dormir(esperaBaseMs * 2 ** i);
    }
    console.error(`⚠️ Webhook ${new URL(url).origin} não recebeu o evento depois de ${tentativas} tentativas (${ultimoErro}).`);
    return false;
  }

  return {
    nome: 'webhook',
    eventos: eventos.length ? eventos : EVENTOS_PADRAO,
    ativo: () => urls.length > 0,
    async aoReceber(evento) {
      const corpo = JSON.stringify(evento);
      const cabecalhos = {
        'content-type': 'application/json',
        'user-agent': 'whatsapp-conector',
        'x-evento': evento.tipo,
        'x-id-evento': evento.idEvento,
      };
      if (segredo) cabecalhos['x-assinatura'] = assinarCorpo(corpo, segredo);
      await Promise.all(urls.map((url) => entregar(url, corpo, cabecalhos)));
    },
  };
}

export default criarWebhook({ urls: config.webhookUrls, segredo: config.webhookSegredo, eventos: config.webhookEventos });
