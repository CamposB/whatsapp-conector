// Converte a mensagem bruta do Baileys no formato padrão (src/tipos.js).
// Funções puras: testadas em test/normalizar.test.js.
import { detectarMencao, usuarioDoJid } from './mencoes.js';

const EMBRULHOS = [
  'ephemeralMessage',
  'viewOnceMessage',
  'viewOnceMessageV2',
  'viewOnceMessageV2Extension',
  'documentWithCaptionMessage',
];

const TIPOS_MIDIA = {
  imageMessage: 'imagem',
  videoMessage: 'video',
  audioMessage: 'audio',
  documentMessage: 'documento',
  stickerMessage: 'figurinha',
};

/** Tira os "envelopes" de mensagens temporárias, de visualização única e documento com legenda. */
export function desembrulhar(m) {
  for (let i = 0; i < 5 && m; i++) {
    const chave = EMBRULHOS.find((k) => m[k]?.message);
    if (!chave) break;
    m = m[chave].message;
  }
  return m || {};
}

export function extrairTexto(m) {
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    ''
  );
}

export function extrairContextInfo(m) {
  for (const chave of ['extendedTextMessage', ...Object.keys(TIPOS_MIDIA)]) {
    if (m[chave]?.contextInfo) return m[chave].contextInfo;
  }
  return {};
}

const numero = (v) => {
  const n = Number(v?.toString?.() ?? v);
  return Number.isFinite(n) ? n : 0;
};

/** Mídia contida na mensagem (já desembrulhada), sem baixar nada. */
export function midiaDe(m) {
  const chave = Object.keys(TIPOS_MIDIA).find((k) => m[k]);
  if (!chave) return null;
  const info = m[chave];
  return {
    tipo: TIPOS_MIDIA[chave],
    mimetype: info.mimetype || null,
    nomeArquivo: info.fileName || null,
    tamanho: numero(info.fileLength) || null,
  };
}

/** messageTimestamp (segundos; número, string ou Long) -> ISO 8601. */
export function dataDe(ts) {
  const s = numero(ts);
  return new Date(s ? s * 1000 : Date.now()).toISOString();
}

/**
 * @param {object} msg mensagem bruta do Baileys (WAMessage)
 * @param {object} ctx
 * @param {Iterable<string>} ctx.meusIds número e LID da conta
 * @param {string} [ctx.meuId] id da conta, usado como autor das mensagens próprias
 * @param {string[]} [ctx.nomes] como as pessoas chamam o dono da conta
 * @param {boolean} [ctx.considerarRespostas]
 * @param {'ao_vivo'|'offline'|'recuperada'} [ctx.origem]
 * @param {string|null} [ctx.chatNome]
 * @param {(id: string) => string|undefined} [ctx.nomeConhecido] nome já visto para um autor
 * @returns {import('../tipos.js').MensagemNormalizada | null} null quando não há texto nem mídia
 *   (reações, avisos do sistema, mensagens que não deu para descriptografar)
 */
export function normalizarMensagem(msg, ctx = {}) {
  const key = msg?.key;
  if (!key?.remoteJid || !key.id || !msg.message) return null;

  const m = desembrulhar(msg.message);
  const texto = extrairTexto(m);
  const midia = midiaDe(m);
  if (!texto && !midia) return null;

  const ehGrupo = key.remoteJid.endsWith('@g.us');
  const propria = Boolean(key.fromMe);
  let autor;
  if (propria) {
    autor = { id: ctx.meuId || '', nome: 'Você' };
  } else {
    const id = usuarioDoJid(ehGrupo ? key.participant : key.remoteJid) || usuarioDoJid(key.participantPn);
    const nome = msg.pushName || ctx.nomeConhecido?.(id) || usuarioDoJid(key.participantPn) || id || 'Desconhecido';
    autor = { id, nome };
  }

  const ci = extrairContextInfo(m);
  const citada = ci.stanzaId
    ? {
        id: ci.stanzaId,
        autorId: usuarioDoJid(ci.participant) || null,
        texto: ci.quotedMessage ? extrairTexto(desembrulhar(ci.quotedMessage)) || null : null,
      }
    : null;

  const mencao = propria
    ? null
    : detectarMencao({
        texto,
        mencionados: ci.mentionedJid || [],
        citadoAutorId: ci.participant || null,
        meusIds: ctx.meusIds ?? [],
        nomes: ctx.nomes ?? [],
        considerarRespostas: ctx.considerarRespostas ?? true,
      });

  return {
    id: key.id,
    chatId: key.remoteJid,
    chatNome: ctx.chatNome ?? null,
    ehGrupo,
    autor,
    propria,
    texto,
    quando: dataDe(msg.messageTimestamp),
    origem: ctx.origem || 'ao_vivo',
    mencao,
    citada,
    midia,
  };
}
