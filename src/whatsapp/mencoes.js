// Decide se o dono da conta foi mencionado numa mensagem, e por quê.
// Funções puras: não dependem da conexão (testadas em test/mencoes.test.js).

/** Minúsculas e sem acentos: "Bruno Cámpos" -> "bruno campos". */
export const semAcento = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/**
 * Parte do usuário de um JID, sem servidor nem dispositivo.
 * "5511999999999:12@s.whatsapp.net" -> "5511999999999"; "1234...@lid" -> "1234...".
 * Aceita null/undefined (devolve "").
 */
export const usuarioDoJid = (jid) => String(jid ?? '').split('@')[0].split(':')[0];

const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Primeiro nome da lista citado no texto como palavra inteira (ou null). */
export function nomeCitado(texto, nomes = []) {
  const t = semAcento(texto);
  if (!t) return null;
  // nomes mais longos primeiro: "Maria Silva" ganha de "Maria"
  const ordenados = [...nomes].filter((n) => String(n).trim()).sort((a, b) => b.length - a.length);
  for (const nome of ordenados) {
    const n = escapar(semAcento(nome).trim());
    if (new RegExp(`(^|[^\\p{L}\\p{N}])${n}($|[^\\p{L}\\p{N}])`, 'u').test(t)) return nome;
  }
  return null;
}

/**
 * @param {object} p
 * @param {string} [p.texto]
 * @param {string[]} [p.mencionados] JIDs do contextInfo.mentionedJid
 * @param {string|null} [p.citadoAutorId] JID do autor da mensagem respondida (contextInfo.participant)
 * @param {Iterable<string>} p.meusIds ids da conta (número e LID, sem servidor)
 * @param {string[]} [p.nomes] como as pessoas chamam o dono da conta
 * @param {boolean} [p.considerarRespostas]
 * @returns {{motivo: 'arroba'|'resposta'|'nome', detalhe: string} | null}
 */
export function detectarMencao({ texto = '', mencionados = [], citadoAutorId = null, meusIds, nomes = [], considerarRespostas = true }) {
  const ids = new Set([...(meusIds ?? [])].map(usuarioDoJid).filter(Boolean));

  if (mencionados.some((jid) => ids.has(usuarioDoJid(jid)))) {
    return { motivo: 'arroba', detalhe: 'marcado com @' };
  }
  if (considerarRespostas && citadoAutorId && ids.has(usuarioDoJid(citadoAutorId))) {
    return { motivo: 'resposta', detalhe: 'resposta a uma mensagem sua' };
  }
  const nome = nomeCitado(texto, nomes);
  if (nome) return { motivo: 'nome', detalhe: `nome citado ("${nome}")` };
  return null;
}
