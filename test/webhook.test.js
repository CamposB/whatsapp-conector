import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { criarWebhook, assinarCorpo } from '../src/integracoes/webhook.js';

function servidorDeTeste(responder) {
  const recebidos = [];
  const s = http.createServer((req, res) => {
    let corpo = '';
    req.on('data', (p) => (corpo += p));
    req.on('end', () => {
      recebidos.push({ cabecalhos: req.headers, corpo });
      res.statusCode = responder(recebidos.length);
      res.end();
    });
  });
  return new Promise((r) => s.listen(0, '127.0.0.1', () => r({ s, recebidos, url: `http://127.0.0.1:${s.address().port}/gancho` })));
}

const evento = { idEvento: 'e1', tipo: 'mensagem.mencao', em: '2026-01-01T00:00:00.000Z', dados: { texto: 'oi' } };

test('envia o evento assinado com HMAC', async () => {
  const { s, recebidos, url } = await servidorDeTeste(() => 200);
  const wh = criarWebhook({ urls: [url], segredo: 'segredo' });
  assert.equal(wh.ativo(), true);
  await wh.aoReceber(evento);
  s.close();
  assert.equal(recebidos.length, 1);
  const { cabecalhos, corpo } = recebidos[0];
  assert.deepEqual(JSON.parse(corpo), evento);
  assert.equal(cabecalhos['x-evento'], 'mensagem.mencao');
  assert.equal(cabecalhos['x-id-evento'], 'e1');
  assert.equal(cabecalhos['x-assinatura'], assinarCorpo(corpo, 'segredo'));
});

test('tenta de novo depois de erro 500', async () => {
  const { s, recebidos, url } = await servidorDeTeste((n) => (n < 3 ? 500 : 204));
  await criarWebhook({ urls: [url], esperaBaseMs: 10 }).aoReceber(evento);
  s.close();
  assert.equal(recebidos.length, 3);
  assert.equal(recebidos[0].cabecalhos['x-assinatura'], undefined); // sem segredo, sem assinatura
});

test('desiste depois de 3 tentativas sem lançar erro', async () => {
  const { s, recebidos, url } = await servidorDeTeste(() => 503);
  await criarWebhook({ urls: [url], esperaBaseMs: 5 }).aoReceber(evento);
  s.close();
  assert.equal(recebidos.length, 3);
});

test('sem URLs fica inativo', () => {
  assert.equal(criarWebhook({ urls: [] }).ativo(), false);
});
