// Barramento interno de eventos. O núcleo do WhatsApp só publica aqui; quem quer
// reagir (integrações, webhooks, SSE da API) assina. Formato em src/tipos.js.
import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';

export const TIPOS_EVENTO = [
  'conexao.estado',
  'conexao.qr',
  'mensagem.recebida',
  'mensagem.mencao',
  'mensagem.enviada',
  'mensagem.recuperada',
  'erro',
];

export function criarBarramento() {
  const emissor = new EventEmitter();
  emissor.setMaxListeners(100);

  /** @returns {import('./tipos.js').Evento} */
  function publicar(tipo, dados = {}) {
    const evento = { idEvento: crypto.randomUUID(), tipo, em: new Date().toISOString(), dados };
    emissor.emit('*', evento);
    return evento;
  }

  /**
   * @param {string|'*'} tipo
   * @param {(evento: import('./tipos.js').Evento) => void} fn
   * @returns {() => void} cancela a assinatura
   */
  function assinar(tipo, fn) {
    const ouvinte = (evento) => {
      if (tipo !== '*' && evento.tipo !== tipo) return;
      try {
        fn(evento);
      } catch (e) {
        // quem assina não derruba quem publica
        console.error(`⚠️ Erro num ouvinte do evento ${evento.tipo}: ${e.message}`);
      }
    };
    emissor.on('*', ouvinte);
    return () => emissor.off('*', ouvinte);
  }

  return { publicar, assinar };
}

export const barramento = criarBarramento();
export const { publicar, assinar } = barramento;
