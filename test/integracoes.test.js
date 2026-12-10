import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarBarramento } from '../src/eventos.js';
import { ligarIntegracoes } from '../src/integracoes/index.js';

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

test('uma integração que lança erro não afeta a outra', async () => {
  const { publicar, assinar } = criarBarramento();
  const recebidos = [];
  const ligadas = ligarIntegracoes(
    [
      { nome: 'quebrada', eventos: ['mensagem.mencao'], aoReceber: () => { throw new Error('falhei'); } },
      { nome: 'boa', eventos: ['mensagem.mencao'], aoReceber: (e) => recebidos.push(e.dados.id) },
    ],
    {},
    { assinar }
  );
  assert.deepEqual(ligadas, ['quebrada', 'boa']);
  publicar('mensagem.mencao', { id: '1' });
  publicar('mensagem.mencao', { id: '2' });
  await esperar(20);
  assert.deepEqual(recebidos, ['1', '2']);
});

test('uma integração lenta não atrasa a outra e é cortada pelo tempo limite', async () => {
  const { publicar, assinar } = criarBarramento();
  const lenta = [];
  const rapida = [];
  ligarIntegracoes(
    [
      { nome: 'lenta', eventos: ['*'], aoReceber: (e) => new Promise((r) => setTimeout(() => r(lenta.push(e.dados.n)), 1000)) },
      { nome: 'rapida', eventos: ['*'], aoReceber: (e) => rapida.push(e.dados.n) },
    ],
    {},
    { assinar, tempoLimiteMs: 50 }
  );
  publicar('erro', { n: 1 });
  publicar('erro', { n: 2 });
  await esperar(20);
  assert.deepEqual(rapida, [1, 2]); // não esperou a lenta
  await esperar(150);
  assert.deepEqual(lenta, []); // a lenta ainda não terminou, mas a fila dela andou (tempo limite)
});

test('só recebe os eventos assinados, na ordem', async () => {
  const { publicar, assinar } = criarBarramento();
  const tipos = [];
  ligarIntegracoes([{ nome: 'x', eventos: ['mensagem.recebida', 'conexao.estado'], aoReceber: (e) => tipos.push(e.tipo) }], {}, { assinar });
  publicar('mensagem.recebida', {});
  publicar('mensagem.mencao', {});
  publicar('conexao.estado', {});
  await esperar(10);
  assert.deepEqual(tipos, ['mensagem.recebida', 'conexao.estado']);
});

test('integração inválida ou inativa não é ligada', () => {
  const { assinar } = criarBarramento();
  const ligadas = ligarIntegracoes(
    [{ nome: 'sem-funcao', eventos: ['erro'] }, { nome: 'inativa', eventos: ['erro'], aoReceber() {}, ativo: () => false }, null],
    {},
    { assinar }
  );
  assert.deepEqual(ligadas, []);
});

test('evento tem idEvento, tipo, em e dados', () => {
  const { publicar } = criarBarramento();
  const e = publicar('erro', { a: 1 });
  assert.match(e.idEvento, /^[0-9a-f-]{36}$/);
  assert.equal(e.tipo, 'erro');
  assert.ok(!Number.isNaN(Date.parse(e.em)));
  assert.deepEqual(e.dados, { a: 1 });
});
