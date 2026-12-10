import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizarMensagem, desembrulhar, dataDe } from '../src/whatsapp/normalizar.js';

const GRUPO = '120000000000000000@g.us';
const ctx = { meusIds: ['5511999990000', '123456789012345'], meuId: '5511999990000', nomes: ['Maria'], chatNome: 'Equipe' };

const msg = (message, key = {}, extra = {}) => ({
  key: { remoteJid: GRUPO, id: 'ABC', fromMe: false, participant: '987654321@lid', ...key },
  messageTimestamp: 1767225600, // 2026-01-01T00:00:00Z
  pushName: 'João',
  message,
  ...extra,
});

test('texto simples (conversation)', () => {
  const n = normalizarMensagem(msg({ conversation: 'bom dia' }), ctx);
  assert.equal(n.texto, 'bom dia');
  assert.equal(n.chatId, GRUPO);
  assert.equal(n.chatNome, 'Equipe');
  assert.equal(n.ehGrupo, true);
  assert.deepEqual(n.autor, { id: '987654321', nome: 'João' });
  assert.equal(n.propria, false);
  assert.equal(n.quando, '2026-01-01T00:00:00.000Z');
  assert.equal(n.origem, 'ao_vivo');
  assert.equal(n.mencao, null);
  assert.equal(n.midia, null);
});

test('menção com @ por LID em extendedTextMessage', () => {
  const n = normalizarMensagem(
    msg({ extendedTextMessage: { text: '@123456789012345 revisar contrato', contextInfo: { mentionedJid: ['123456789012345@lid'] } } }),
    ctx
  );
  assert.equal(n.mencao.motivo, 'arroba');
  assert.equal(n.texto, '@123456789012345 revisar contrato');
});

test('mensagem própria: autor "Você" e sem menção', () => {
  const n = normalizarMensagem(msg({ conversation: 'Maria aqui' }, { fromMe: true, participant: undefined }), ctx);
  assert.equal(n.propria, true);
  assert.deepEqual(n.autor, { id: '5511999990000', nome: 'Você' });
  assert.equal(n.mencao, null);
});

test('sem texto e sem mídia -> null (reação, aviso do sistema)', () => {
  assert.equal(normalizarMensagem(msg({ reactionMessage: { text: '👍' } }), ctx), null);
  assert.equal(normalizarMensagem(msg({ conversation: '' }), ctx), null);
  assert.equal(normalizarMensagem({ key: { remoteJid: GRUPO, id: 'X' } }, ctx), null);
  assert.equal(normalizarMensagem(null, ctx), null);
});

test('imagem com legenda e menção por nome', () => {
  const n = normalizarMensagem(
    msg({ imageMessage: { caption: 'maria, veja', mimetype: 'image/jpeg', fileLength: { toString: () => '139718' } } }),
    ctx
  );
  assert.equal(n.texto, 'maria, veja');
  assert.deepEqual(n.midia, { tipo: 'imagem', mimetype: 'image/jpeg', nomeArquivo: null, tamanho: 139718 });
  assert.equal(n.mencao.motivo, 'nome');
});

test('documento sem legenda continua sendo registrado', () => {
  const n = normalizarMensagem(msg({ documentMessage: { mimetype: 'application/pdf', fileName: 'relatorio.pdf' } }), ctx);
  assert.equal(n.texto, '');
  assert.equal(n.midia.tipo, 'documento');
  assert.equal(n.midia.nomeArquivo, 'relatorio.pdf');
});

test('mensagem temporária é desembrulhada', () => {
  const n = normalizarMensagem(msg({ ephemeralMessage: { message: { extendedTextMessage: { text: 'oi Maria' } } } }), ctx);
  assert.equal(n.texto, 'oi Maria');
  assert.equal(n.mencao.motivo, 'nome');
  assert.deepEqual(desembrulhar(undefined), {});
});

test('resposta a mensagem minha: citada e menção por resposta', () => {
  const n = normalizarMensagem(
    msg({
      extendedTextMessage: {
        text: 'feito',
        contextInfo: { stanzaId: 'Q1', participant: '5511999990000@s.whatsapp.net', quotedMessage: { conversation: 'pode enviar?' } },
      },
    }),
    ctx
  );
  assert.deepEqual(n.citada, { id: 'Q1', autorId: '5511999990000', texto: 'pode enviar?' });
  assert.equal(n.mencao.motivo, 'resposta');
});

test('sem pushName: usa nome conhecido, depois participantPn', () => {
  const semNome = msg({ conversation: 'oi' }, { participantPn: '5511777770000@s.whatsapp.net' }, { pushName: undefined });
  assert.equal(normalizarMensagem(semNome, { ...ctx, nomeConhecido: () => 'Ana' }).autor.nome, 'Ana');
  assert.equal(normalizarMensagem(semNome, ctx).autor.nome, '5511777770000');
});

test('origem e timestamp em formatos diferentes', () => {
  assert.equal(normalizarMensagem(msg({ conversation: 'x' }), { ...ctx, origem: 'offline' }).origem, 'offline');
  assert.equal(dataDe('1767225600'), '2026-01-01T00:00:00.000Z');
  assert.equal(dataDe({ toString: () => '1767225600' }), '2026-01-01T00:00:00.000Z');
});
