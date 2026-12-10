import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { criarServidorApi } from '../src/api/servidor.js';
import { criarBarramento } from '../src/eventos.js';
import { erro } from '../src/util.js';

const barramento = criarBarramento();
const chamadas = [];
const nucleo = {
  estado: () => ({ conexao: 'aberta', grupos: [] }),
  qr: () => 'qr-de-teste',
  mensagens: (f) => [{ id: 'm1', filtros: f }],
  mensagem: (id) => (id === 'm1' ? { id } : undefined),
  acoes: {
    responder: async (id, texto) => {
      chamadas.push(['responder', id, texto]);
      return { id: 'r1', chatId: 'g' };
    },
    enviar: async () => {
      throw erro(403, 'Só é permitido enviar para os grupos monitorados.');
    },
    marcarSituacao: (id, situacao) => ({ id, situacao }),
    baixarMidia: async () => {
      throw erro(404, 'Esta mensagem não tem mídia.');
    },
  },
  recuperar: async () => [],
  reconectar: () => chamadas.push(['reconectar']),
  desconectar: async () => {},
  reiniciar: () => {
    throw erro(409, 'Abra com npm start.');
  },
  logs: () => [],
  assinarEventos: (fn) => barramento.assinar('*', fn),
};

let servidor;
let base;
before(async () => {
  servidor = criarServidorApi({ nucleo, versao: 'v1' });
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${servidor.address().port}`;
});
after(() => servidor.close());

const post = (caminho, corpo, cabecalhos = { 'Content-Type': 'application/json' }) =>
  fetch(base + caminho, { method: 'POST', headers: cabecalhos, body: JSON.stringify(corpo) });

test('estado, com X-Versao e nosniff', async () => {
  const r = await fetch(`${base}/api/estado`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-versao'), 'v1');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await r.json()).conexao, 'aberta');
});

test('Host diferente de localhost é recusado', async () => {
  const http = await import('node:http');
  const status = await new Promise((r) =>
    http.get({ host: '127.0.0.1', port: servidor.address().port, path: '/api/estado', headers: { Host: 'malicioso.com' } }, (res) => r(res.statusCode))
  );
  assert.equal(status, 403);
});

test('escrita sem JSON é recusada (CSRF)', async () => {
  const r = await post('/api/sistema/reconectar', {}, { 'Content-Type': 'text/plain' });
  assert.equal(r.status, 415);
});

test('responder chama a ação com id e texto', async () => {
  const r = await post('/api/mensagens/m1/responder', { texto: 'ok!' });
  assert.equal(r.status, 200);
  assert.deepEqual(chamadas.at(-1), ['responder', 'm1', 'ok!']);
});

test('erros das ações viram o status certo', async () => {
  assert.equal((await post('/api/enviar', { chatId: 'x', texto: 'y' })).status, 403);
  assert.equal((await post('/api/sistema/reiniciar', {})).status, 409);
  assert.equal((await fetch(`${base}/api/mensagens/m1/midia`)).status, 404);
  assert.equal((await fetch(`${base}/api/mensagens/nao-existe`)).status, 404);
  assert.equal((await fetch(`${base}/api/rota-inexistente`)).status, 404);
});

test('JSON inválido dá 400', async () => {
  const r = await fetch(`${base}/api/enviar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{quebrado' });
  assert.equal(r.status, 400);
});

test('filtros de mensagens chegam ao núcleo', async () => {
  const [m] = await (await fetch(`${base}/api/mensagens?situacao=mencao&limite=5`)).json();
  assert.equal(m.filtros.situacao, 'mencao');
  assert.equal(m.filtros.limite, '5');
});

test('PATCH marca a situação', async () => {
  const r = await fetch(`${base}/api/mensagens/m1`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ situacao: 'tratada' }),
  });
  assert.deepEqual(await r.json(), { id: 'm1', situacao: 'tratada' });
});

test('QR em SVG', async () => {
  const r = await fetch(`${base}/api/qr`);
  assert.equal(r.headers.get('content-type'), 'image/svg+xml');
  assert.match(await r.text(), /^<svg/);
});

test('SSE entrega os eventos publicados', async () => {
  const controle = new AbortController();
  const r = await fetch(`${base}/api/eventos`, { signal: controle.signal });
  assert.equal(r.headers.get('content-type'), 'text/event-stream; charset=utf-8');
  const leitor = r.body.pipeThrough(new TextDecoderStream()).getReader();
  setTimeout(() => barramento.publicar('mensagem.mencao', { texto: 'ei' }), 50);
  let texto = '';
  while (!texto.includes('event: mensagem.mencao')) texto += (await leitor.read()).value;
  controle.abort();
  assert.match(texto, /event: estado\.inicial/);
  assert.match(texto, /"texto":"ei"/);
});

test('com token: sem ele dá 401, com ele passa', async () => {
  const s = criarServidorApi({ nucleo, token: 'abc' });
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${s.address().port}/api/estado`;
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(url, { headers: { Authorization: 'Bearer errado' } })).status, 401);
  assert.equal((await fetch(url, { headers: { Authorization: 'Bearer abc' } })).status, 200);
  // a interface (/) continua aberta para pedir o token
  assert.equal((await fetch(url.replace('/api/estado', '/'))).status, 200);
  s.close();
});
