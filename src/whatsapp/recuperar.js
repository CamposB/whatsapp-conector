// Pede ao celular as mensagens de um grupo que o programa pode ter perdido.
// O WhatsApp devolve as mensagens ANTERIORES à mensagem de referência; a resposta
// chega depois, pelo evento "messaging-history.set" (tratado em src/index.js).
// As mensagens enviadas enquanto o programa estava desligado normalmente já
// chegam sozinhas ao reconectar (origem "offline").

/**
 * @param {object} p
 * @param {object} p.sock
 * @param {{maisRecente: (chatId: string) => object|undefined}} p.registro
 * @param {string[]} p.grupos
 * @param {number} [p.quantidade]
 * @returns {Promise<Array<{chatId: string, ok: boolean, motivo?: string}>>}
 */
export async function pedirPerdidas({ sock, registro, grupos, quantidade = 50 }) {
  const resultado = [];
  for (const chatId of grupos) {
    const ref = registro.maisRecente(chatId);
    if (!ref) {
      resultado.push({ chatId, ok: false, motivo: 'Ainda não há mensagens deste grupo registradas para servir de referência.' });
      continue;
    }
    try {
      await sock.fetchMessageHistory(quantidade, { remoteJid: chatId, id: ref.id, fromMe: ref.propria }, new Date(ref.quando).getTime());
      resultado.push({ chatId, ok: true });
      console.log(`🔎 Pedi ao celular as ${quantidade} mensagens de ${ref.chatNome || chatId} anteriores a ${new Date(ref.quando).toLocaleString('pt-BR')}.`);
    } catch (e) {
      resultado.push({ chatId, ok: false, motivo: e.message });
    }
  }
  return resultado;
}
