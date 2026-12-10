// Baixa a mídia de uma mensagem sob demanda e guarda em midias/<id>.<ext>.
// Downloads repetidos usam o arquivo já salvo.
import fs from 'node:fs/promises';
import path from 'node:path';
import { downloadMediaMessage } from '@whiskeysockets/baileys';
import { erro } from '../util.js';

const PASTA = path.resolve('midias');

const EXTENSOES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'audio/ogg': 'ogg',
  'audio/mpeg': 'mp3',
  'application/pdf': 'pdf',
};

export function extensao(mimetype = '', nomeArquivo = '') {
  const doNome = /\.([a-z0-9]{1,5})$/i.exec(nomeArquivo || '')?.[1];
  if (doNome) return doNome.toLowerCase();
  const base = String(mimetype || '').split(';')[0].trim().toLowerCase();
  return EXTENSOES[base] || base.split('/')[1]?.replace(/[^a-z0-9]/g, '').slice(0, 5) || 'bin';
}

const idSeguro = (id) => String(id).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80);

const existe = (p) =>
  fs.access(p).then(
    () => true,
    () => false
  );

/**
 * @param {object} p
 * @param {object|null} p.sock conexão atual (null se desconectado)
 * @param {object} p.bruto mensagem bruta do Baileys
 * @param {{id: string, midia: object}} p.mensagem mensagem registrada
 * @param {number} p.limite bytes
 * @param {object} p.logger
 */
export async function baixarMidia({ sock, bruto, mensagem, limite, logger }) {
  const { midia } = mensagem;
  if (!midia) throw erro(404, 'Esta mensagem não tem mídia.');
  if (midia.tamanho && midia.tamanho > limite) {
    throw erro(413, `A mídia tem ${Math.round(midia.tamanho / 1048576)} MB, acima do limite de ${Math.round(limite / 1048576)} MB.`);
  }
  const mimetype = midia.mimetype || 'application/octet-stream';
  const nomeArquivo = midia.nomeArquivo || `${midia.tipo}.${extensao(mimetype)}`;
  const caminho = path.join(PASTA, `${idSeguro(mensagem.id)}.${extensao(mimetype, midia.nomeArquivo)}`);
  if (await existe(caminho)) return { caminho, mimetype, nomeArquivo };

  if (!sock) throw erro(503, 'O WhatsApp está desconectado; a mídia ainda não foi baixada.');
  let dados;
  try {
    dados = await downloadMediaMessage(bruto, 'buffer', {}, { logger, reuploadRequest: sock.updateMediaMessage });
  } catch (e) {
    throw erro(502, `Não consegui baixar a mídia do WhatsApp: ${e.message}`);
  }
  if (dados.length > limite) throw erro(413, 'A mídia passou do limite de tamanho.');

  await fs.mkdir(PASTA, { recursive: true });
  const tmp = `${caminho}.tmp`;
  await fs.writeFile(tmp, dados);
  await fs.rename(tmp, caminho);
  return { caminho, mimetype, nomeArquivo };
}
