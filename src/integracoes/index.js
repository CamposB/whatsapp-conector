// Carrega as integrações (todo .js desta pasta, menos este) e liga cada uma ao
// barramento. Cada integração tem a sua própria fila: um evento por vez, na ordem.
// Se uma lançar erro ou demorar, só ela é afetada.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PASTA = path.dirname(fileURLToPath(import.meta.url));

function comTempoLimite(promessa, ms, nome) {
  let timer;
  const limite = new Promise((_, rejeitar) => {
    timer = setTimeout(() => rejeitar(new Error(`passou de ${ms / 1000} s sem terminar`)), ms);
  });
  return Promise.race([promessa, limite]).finally(() => clearTimeout(timer));
}

function validar(c, origem) {
  if (!c || typeof c !== 'object') throw new Error(`${origem}: exporte um objeto como "export default"`);
  if (!c.nome || typeof c.nome !== 'string') throw new Error(`${origem}: falta "nome"`);
  if (!Array.isArray(c.eventos) || !c.eventos.length) throw new Error(`${origem}: "eventos" precisa ser uma lista`);
  if (typeof c.aoReceber !== 'function') throw new Error(`${origem}: falta a função "aoReceber"`);
}

/**
 * @param {import('../tipos.js').Integracao[]} integracoes
 * @param {import('../tipos.js').Acoes} acoes
 * @param {{assinar: Function, tempoLimiteMs?: number}} opcoes
 * @returns {string[]} nomes das integrações ligadas
 */
export function ligarIntegracoes(integracoes, acoes, { assinar, tempoLimiteMs = 60000 }) {
  const ligadas = [];
  for (const c of integracoes) {
    try {
      validar(c, c?.nome || 'integração');
      if (c.ativo && !c.ativo()) {
        console.log(`🧩 Integração "${c.nome}" desligada (falta configuração).`);
        continue;
      }
    } catch (e) {
      console.error(`⚠️ ${e.message}`);
      continue;
    }
    const tipos = new Set(c.eventos);
    let fila = Promise.resolve();
    assinar('*', (evento) => {
      if (!tipos.has('*') && !tipos.has(evento.tipo)) return;
      fila = fila
        .then(() => comTempoLimite(Promise.resolve().then(() => c.aoReceber(evento, acoes)), tempoLimiteMs, c.nome))
        .catch((e) => console.error(`⚠️ Integração "${c.nome}" falhou no evento ${evento.tipo}: ${e.message}`));
    });
    ligadas.push(c.nome);
  }
  return ligadas;
}

/** Importa os arquivos da pasta, menos os desativados no .env. */
export async function carregarIntegracoes(desativadas = []) {
  const lista = [];
  const arquivos = (await fs.readdir(PASTA)).filter((a) => a.endsWith('.js') && a !== 'index.js').sort();
  for (const arquivo of arquivos) {
    try {
      const modulo = await import(pathToFileURL(path.join(PASTA, arquivo)).href);
      const c = modulo.default;
      if (desativadas.includes(c?.nome)) {
        console.log(`🧩 Integração "${c.nome}" desativada no .env.`);
        continue;
      }
      lista.push(c ?? { nome: arquivo });
    } catch (e) {
      console.error(`⚠️ Não consegui carregar a integração ${arquivo}: ${e.message}`);
    }
  }
  return lista;
}
