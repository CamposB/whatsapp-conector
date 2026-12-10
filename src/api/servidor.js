// API HTTP local + stream de eventos (SSE) + interface de manutenção.
// Só escuta em 127.0.0.1. Proteções:
//   - Host precisa ser localhost/127.0.0.1 (bloqueia DNS rebinding);
//   - escritas exigem Content-Type: application/json (bloqueia formulários de outros sites, CSRF);
//   - API_TOKEN opcional (Authorization: Bearer);
//   - mídia servida com nosniff; só imagens comuns abrem no navegador, o resto é download.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';

const PUBLICA = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const ESTATICOS = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/estilo.css': ['estilo.css', 'text/css; charset=utf-8'],
};
const IMAGENS_SEGURAS = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const LIMITE_CORPO = 64 * 1024;
const CSP = "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

class ErroHttp extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

function json(res, status, dados) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(dados));
}

function lerCorpo(req) {
  return new Promise((resolver, rejeitar) => {
    let tamanho = 0;
    const partes = [];
    req.on('data', (p) => {
      tamanho += p.length;
      if (tamanho > LIMITE_CORPO) {
        rejeitar(new ErroHttp(413, 'Corpo da requisição grande demais.'));
        req.destroy();
      } else partes.push(p);
    });
    req.on('end', () => {
      const texto = Buffer.concat(partes).toString('utf8');
      if (!texto.trim()) return resolver({});
      try {
        const dados = JSON.parse(texto);
        if (!dados || typeof dados !== 'object' || Array.isArray(dados)) throw new Error();
        resolver(dados);
      } catch {
        rejeitar(new ErroHttp(400, 'JSON inválido: envie um objeto.'));
      }
    });
    req.on('error', rejeitar);
  });
}

function tokenConfere(req, token) {
  const recebido = /^Bearer (.+)$/i.exec(req.headers.authorization || '')?.[1] || '';
  const a = Buffer.from(recebido);
  const b = Buffer.from(token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * @param {object} p
 * @param {object} p.nucleo funções do conector (ver "nucleo" em src/index.js)
 * @param {string} [p.token]
 * @param {string} [p.versao] muda a cada execução; a interface recarrega quando muda
 */
export function criarServidorApi({ nucleo, token = '', versao = '' }) {
  async function tratar(req, res) {
    const host = String(req.headers.host || '').replace(/:\d+$/, '');
    if (host !== 'localhost' && host !== '127.0.0.1') return json(res, 403, { erro: 'Host não permitido.' });

    res.setHeader('X-Versao', versao);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');

    const url = new URL(req.url, 'http://localhost');
    const estatico = ESTATICOS[url.pathname];
    if (req.method === 'GET' && estatico) {
      res.writeHead(200, { 'Content-Type': estatico[1], 'Cache-Control': 'no-cache', 'Content-Security-Policy': CSP });
      return fs.createReadStream(path.join(PUBLICA, estatico[0])).pipe(res);
    }
    if (!url.pathname.startsWith('/api/')) return json(res, 404, { erro: 'Não encontrado.' });
    if (token && !tokenConfere(req, token)) return json(res, 401, { erro: 'Token ausente ou inválido (Authorization: Bearer ...).' });

    let corpo = {};
    if (req.method !== 'GET') {
      if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
        return json(res, 415, { erro: 'Use Content-Type: application/json.' });
      }
      corpo = await lerCorpo(req);
    }

    let partes;
    try {
      partes = url.pathname.split('/').filter(Boolean).slice(1).map(decodeURIComponent);
    } catch {
      throw new ErroHttp(400, 'Endereço inválido.');
    }
    const [recurso, id, acao] = partes;
    const rota = `${req.method} ${recurso}${id !== undefined ? (recurso === 'sistema' ? `/${id}` : '/:id') : ''}${acao ? `/${acao}` : ''}`;

    switch (rota) {
      case 'GET estado':
        return json(res, 200, nucleo.estado());

      case 'GET qr': {
        const qr = nucleo.qr();
        if (!qr) return json(res, 404, { erro: 'Não há QR code agora (já conectado ou ainda conectando).' });
        const svg = await QRCode.toString(qr, { type: 'svg', margin: 2, width: 280 });
        res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' });
        return res.end(svg);
      }

      case 'GET mensagens': {
        const q = url.searchParams;
        return json(res, 200, nucleo.mensagens({
          chat: q.get('chat') || undefined,
          situacao: q.get('situacao') || undefined,
          desde: q.get('desde') || undefined,
          limite: q.get('limite') || undefined,
        }));
      }

      case 'GET mensagens/:id': {
        const m = nucleo.mensagem(id);
        return m ? json(res, 200, m) : json(res, 404, { erro: 'Mensagem não encontrada.' });
      }

      case 'GET mensagens/:id/midia': {
        const { caminho, mimetype, nomeArquivo } = await nucleo.acoes.baixarMidia(id);
        const exibir = IMAGENS_SEGURAS.has(mimetype);
        res.writeHead(200, {
          'Content-Type': exibir ? mimetype : 'application/octet-stream',
          'Content-Disposition': `${exibir ? 'inline' : 'attachment'}; filename="arquivo"; filename*=UTF-8''${encodeURIComponent(nomeArquivo)}`,
          'Content-Security-Policy': 'sandbox',
          'Cache-Control': 'private, max-age=3600',
        });
        return fs.createReadStream(caminho).pipe(res);
      }

      case 'POST mensagens/:id/responder':
        return json(res, 200, await nucleo.acoes.responder(id, corpo.texto));

      case 'PATCH mensagens/:id':
        return json(res, 200, nucleo.acoes.marcarSituacao(id, corpo.situacao, corpo.extra));

      case 'POST enviar':
        return json(res, 200, await nucleo.acoes.enviar(corpo.chatId, corpo.texto));

      case 'POST recuperar':
        return json(res, 200, { pedidos: await nucleo.recuperar() });

      case 'POST sistema/reconectar':
        nucleo.reconectar();
        return json(res, 200, { ok: true });

      case 'POST sistema/reiniciar':
        nucleo.reiniciar();
        return json(res, 200, { ok: true });

      case 'POST sistema/desconectar':
        await nucleo.desconectar();
        return json(res, 200, { ok: true });

      case 'GET logs':
        return json(res, 200, nucleo.logs(Number(url.searchParams.get('desde')) || 0));

      case 'GET eventos':
        return abrirStream(req, res);

      default:
        return json(res, 404, { erro: 'Rota não encontrada.' });
    }
  }

  // Server-Sent Events: cada evento do barramento vira "event: <tipo>\ndata: <json>"
  function abrirStream(req, res) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
    });
    const enviar = (evento) => res.write(`id: ${evento.idEvento}\nevent: ${evento.tipo}\ndata: ${JSON.stringify(evento)}\n\n`);
    res.write('retry: 3000\n\n');
    enviar({ idEvento: crypto.randomUUID(), tipo: 'estado.inicial', em: new Date().toISOString(), dados: nucleo.estado() });
    const cancelar = nucleo.assinarEventos(enviar);
    const batida = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => {
      cancelar();
      clearInterval(batida);
    });
  }

  return http.createServer((req, res) => {
    tratar(req, res).catch((e) => {
      const status = e.status || 500;
      if (status >= 500 && status !== 502 && status !== 503) console.error('❌ Erro na API:', e);
      if (res.headersSent) return res.destroy();
      json(res, status, { erro: status === 500 ? `Erro interno: ${e.message}` : e.message });
    });
  });
}

export function iniciarApi({ porta, ...opcoes }) {
  const servidor = criarServidorApi(opcoes);
  return new Promise((resolver, rejeitar) => {
    servidor.once('error', rejeitar);
    servidor.listen(porta, '127.0.0.1', () => resolver(servidor));
  });
}
