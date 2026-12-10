// Registro das últimas mensagens dos grupos monitorados (mensagens.json), com a
// situação de cada uma. Fica em memória e é gravado de forma atômica.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { erro } from './util.js';

export const SITUACOES_PADRAO = ['recebida', 'mencao', 'propria', 'tratada', 'ignorada', 'erro'];
const SITUACAO_VALIDA = /^[a-z][a-z_]{0,39}$/;

/**
 * @param {object} [p]
 * @param {string} [p.arquivo]
 * @param {number} [p.max] quantas mensagens guardar
 */
export function criarRegistro({ arquivo = 'mensagens.json', max = 500 } = {}) {
  const caminho = path.resolve(arquivo);
  let itens = [];
  try {
    if (fs.existsSync(caminho)) itens = JSON.parse(fs.readFileSync(caminho, 'utf8'));
    if (!Array.isArray(itens)) itens = [];
  } catch (e) {
    console.error(`⚠️ ${arquivo} estava ilegível e foi ignorado: ${e.message}`);
    itens = [];
  }
  const indice = new Map(itens.map((m) => [m.id, m]));

  // Gravações em fila: nunca duas ao mesmo tempo; várias mudanças seguidas viram uma gravação.
  let cadeia = Promise.resolve();
  let agendada = false;
  function salvar() {
    if (agendada) return cadeia;
    agendada = true;
    cadeia = cadeia
      .then(async () => {
        agendada = false;
        const tmp = `${caminho}.tmp`;
        await fsp.writeFile(tmp, JSON.stringify(itens, null, 1));
        try {
          await fsp.rename(tmp, caminho);
        } catch {
          await new Promise((r) => setTimeout(r, 200)); // Windows: arquivo aberto por outro programa
          await fsp.rename(tmp, caminho);
        }
      })
      .catch((e) => console.error(`⚠️ Não consegui gravar ${arquivo}: ${e.message}`));
    return cadeia;
  }

  const semBruto = ({ bruto, ...resto }) => resto;

  return {
    SITUACOES: SITUACOES_PADRAO,
    tem: (id) => indice.has(id),
    /** Com a mensagem bruta (uso interno). */
    obterCompleto: (id) => indice.get(id),
    obter: (id) => (indice.has(id) ? semBruto(indice.get(id)) : undefined),

    /** Adiciona (ou substitui) uma mensagem. */
    adicionar(item) {
      const novo = { extra: {}, ...item, atualizadoEm: new Date().toISOString() };
      if (indice.has(novo.id)) itens = itens.filter((m) => m.id !== novo.id);
      itens.push(novo);
      itens.sort((a, b) => a.quando.localeCompare(b.quando));
      indice.set(novo.id, novo);
      while (itens.length > max) indice.delete(itens.shift().id);
      salvar();
      return semBruto(novo);
    },

    atualizar(id, { situacao, extra } = {}) {
      const item = indice.get(id);
      if (!item) throw erro(404, 'Mensagem não encontrada no registro.');
      if (situacao !== undefined) {
        if (typeof situacao !== 'string' || !SITUACAO_VALIDA.test(situacao)) {
          throw erro(400, 'Situação inválida: use letras minúsculas e "_" (ex.: tratada).');
        }
        item.situacao = situacao;
      }
      if (extra !== undefined) {
        if (!extra || typeof extra !== 'object' || Array.isArray(extra)) throw erro(400, '"extra" precisa ser um objeto.');
        if (JSON.stringify(extra).length > 8000) throw erro(400, '"extra" é grande demais.');
        item.extra = { ...item.extra, ...extra };
      }
      item.atualizadoEm = new Date().toISOString();
      salvar();
      return semBruto(item);
    },

    /** Mais recentes primeiro. */
    listar({ chat, situacao, desde, limite = 200 } = {}) {
      const lim = Math.min(Math.max(Number(limite) || 200, 1), 1000);
      const resultado = [];
      for (let i = itens.length - 1; i >= 0 && resultado.length < lim; i--) {
        const m = itens[i];
        if (chat && m.chatId !== chat) continue;
        if (situacao && m.situacao !== situacao) continue;
        if (desde && m.quando < desde) break;
        resultado.push(semBruto(m));
      }
      return resultado;
    },

    maisRecente(chatId) {
      for (let i = itens.length - 1; i >= 0; i--) if (itens[i].chatId === chatId) return itens[i];
      return undefined;
    },

    gravarAgora: () => salvar(),
  };
}
