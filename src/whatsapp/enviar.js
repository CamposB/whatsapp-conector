// Envio de mensagens com cara de gente: pausa de 2 a 5 s antes de cada envio e
// no máximo um envio a cada 3 s por conversa. Respostas instantâneas e rajadas
// chamam a atenção do WhatsApp e aumentam o risco de bloqueio do número.
import { erro, dormir } from '../util.js';

const MAX_TEXTO = 4096;

/**
 * @param {object} p
 * @param {() => object|null} p.obterSock conexão atual
 * @param {(chatId: string) => boolean} p.podeEnviarPara
 * @param {(info: {id: string, chatId: string, texto: string, respondendoA: string|null}) => void} [p.aoEnviar]
 */
export function criarEnviador({ obterSock, podeEnviarPara, aoEnviar, intervaloMs = 3000, atrasoMinMs = 2000, atrasoMaxMs = 5000 }) {
  const filas = new Map(); // chatId -> { cadeia, ultimo }

  function agendar(chatId, tarefa) {
    const fila = filas.get(chatId) ?? { cadeia: Promise.resolve(), ultimo: 0 };
    filas.set(chatId, fila);
    const resultado = fila.cadeia.then(async () => {
      const atraso = atrasoMinMs + Math.random() * (atrasoMaxMs - atrasoMinMs);
      await dormir(Math.max(atraso, fila.ultimo + intervaloMs - Date.now()));
      try {
        return await tarefa();
      } finally {
        fila.ultimo = Date.now();
      }
    });
    fila.cadeia = resultado.catch(() => {}); // uma falha não trava os próximos envios
    return resultado;
  }

  /**
   * @param {string} chatId
   * @param {string} texto
   * @param {object} [citada] mensagem bruta a citar
   */
  function enviar(chatId, texto, citada) {
    if (typeof texto !== 'string' || !texto.trim()) return Promise.reject(erro(400, 'Informe o texto.'));
    if (texto.length > MAX_TEXTO) return Promise.reject(erro(400, `Texto longo demais (máximo ${MAX_TEXTO} caracteres).`));
    if (typeof chatId !== 'string' || !podeEnviarPara(chatId)) {
      return Promise.reject(erro(403, 'Só é permitido enviar para os grupos monitorados (WHATSAPP_GROUP_IDS).'));
    }
    return agendar(chatId, async () => {
      const sock = obterSock();
      if (!sock?.user) throw erro(503, 'O WhatsApp está desconectado.');
      const r = await sock.sendMessage(chatId, { text: texto }, citada ? { quoted: citada } : undefined);
      const info = { id: r?.key?.id ?? null, chatId, texto, respondendoA: citada?.key?.id ?? null };
      aoEnviar?.(info);
      return info;
    });
  }

  return { enviar };
}
