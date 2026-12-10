import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectarMencao, nomeCitado, usuarioDoJid, semAcento } from '../src/whatsapp/mencoes.js';

const meusIds = ['5511999990000', '123456789012345']; // número e LID (fictícios)
const base = { meusIds, nomes: ['Maria', 'Maria Silva', 'Zé'] };

test('usuarioDoJid tira servidor e dispositivo, e aceita null', () => {
  assert.equal(usuarioDoJid('5511999990000:12@s.whatsapp.net'), '5511999990000');
  assert.equal(usuarioDoJid('123456789012345@lid'), '123456789012345');
  assert.equal(usuarioDoJid(null), '');
  assert.equal(usuarioDoJid(undefined), '');
});

test('semAcento', () => {
  assert.equal(semAcento('Zé CÁSSIO'), 'ze cassio');
});

test('menção com @ pelo número', () => {
  const r = detectarMencao({ ...base, mencionados: ['5511999990000@s.whatsapp.net'] });
  assert.equal(r.motivo, 'arroba');
});

test('menção com @ pelo LID', () => {
  const r = detectarMencao({ ...base, mencionados: ['123456789012345@lid'] });
  assert.equal(r.motivo, 'arroba');
});

test('@ de outra pessoa não conta', () => {
  assert.equal(detectarMencao({ ...base, mencionados: ['5511888880000@s.whatsapp.net'] }), null);
});

test('resposta a uma mensagem minha', () => {
  const r = detectarMencao({ ...base, citadoAutorId: '123456789012345@lid' });
  assert.equal(r.motivo, 'resposta');
});

test('resposta não conta quando considerarRespostas=false', () => {
  assert.equal(detectarMencao({ ...base, citadoAutorId: '123456789012345@lid', considerarRespostas: false }), null);
});

test('nome citado, sem acento e sem diferenciar maiúsculas', () => {
  const r = detectarMencao({ ...base, texto: 'ZE, pode ver isso?' });
  assert.equal(r.motivo, 'nome');
  assert.match(r.detalhe, /Zé/);
});

test('nome só como palavra inteira', () => {
  assert.equal(nomeCitado('Mariana mandou o arquivo', base.nomes), null);
  assert.equal(nomeCitado('zelador chegou', base.nomes), null);
  assert.equal(nomeCitado('obrigado, maria!', base.nomes), 'Maria');
});

test('nome mais longo tem preferência', () => {
  assert.equal(nomeCitado('Maria Silva, tudo certo?', base.nomes), 'Maria Silva');
});

test('texto vazio e nada mencionado', () => {
  assert.equal(detectarMencao({ ...base, texto: '' }), null);
  assert.equal(detectarMencao({ ...base }), null);
});

test('meusIds vazios nunca casam com ids vazios', () => {
  assert.equal(detectarMencao({ meusIds: [], mencionados: ['@s.whatsapp.net'], citadoAutorId: '' }), null);
});
