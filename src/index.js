import { EXECUCAO, lerLogs } from './logs.js'; // primeiro: captura os logs
import { BufferJSON } from '@whiskeysockets/baileys';
import pino from 'pino';
import { config } from './config.js';
import { barramento, publicar } from './eventos.js';
import { criarRegistro } from './registro.js';
import { criarConexao } from './whatsapp/conexao.js';
import { normalizarMensagem } from './whatsapp/normalizar.js';
import { baixarMidia } from './whatsapp/midia.js';
import { criarEnviador } from './whatsapp/enviar.js';
import { pedirPerdidas } from './whatsapp/recuperar.js';
import { carregarIntegracoes, ligarIntegracoes } from './integracoes/index.js';
import { iniciarApi } from './api/servidor.js';
import { erro } from './util.js';
import { VERSAO_CONTRATO } from './tipos.js';

const CODIGO_REINICIAR = 75; // o vigia (src/supervisor.js) reinicia ao ver este código
const SO_LISTAR_GRUPOS = process.argv.includes('--listar-grupos');

const logger = pino({ level: config.logBaileys });
const registro = criarRegistro({ max: config.registroMax });
const grupos = new Set(config.grupos);
const nomesGrupos = new Map();
const nomesAutores = new Map(); // mensagens recuperadas às vezes vêm sem nome
const processadas = new Set(); // armadilha 8: o mesmo id chega por mais de um caminho
const iniciadoEm = new Date().toISOString();
const contadores = { recebidas: 0, mencoes: 0, enviadas: 0, recuperadas: 0, erros: 0 };
let ultimaMensagemEm = null;
let gruposDisponiveis = [];
let integracoesLigadas = [];

const conexao = criarConexao({
  pastaSessao: config.pastaSessao,
  logger,
  diagnostico: config.diagnostico,
  publicar,
  aoAbrir,
  aoMensagens: (sock, messages, tipo) => processarLote(messages, tipo === 'append' ? 'offline' : 'ao_vivo'),
  aoHistorico: (sock, messages) => {
    const doGrupo = messages.filter((m) => grupos.has(m.key?.remoteJid));
    if (!doGrupo.length) return;
    const novas = processarLote(doGrupo, 'recuperada');
    console.log(`🔎 O celular devolveu ${doGrupo.length} mensagens dos grupos; ${novas} eram novas para o programa.`);
  },
});

const enviador = criarEnviador({
  obterSock: () => conexao.sock,
  podeEnviarPara: (chatId) => grupos.has(chatId),
  aoEnviar: (info) => {
    contadores.enviadas++;
    publicar('mensagem.enviada', info);
  },
});

// --- o que integrações e API podem pedir ---

/** @type {import('./tipos.js').Acoes} */
const acoes = {
  async responder(mensagemId, texto) {
    const m = registro.obterCompleto(mensagemId);
    if (!m) throw erro(404, 'Mensagem não encontrada no registro.');
    if (m.propria) throw erro(400, 'Não respondo mensagens da própria conta.');
    const horas = (Date.now() - new Date(m.quando).getTime()) / 3600000;
    if (horas > config.responderAteHoras) {
      throw erro(409, `A mensagem tem ${Math.floor(horas)} h; só respondo mensagens de até ${config.responderAteHoras} h.`);
    }
    const info = await enviador.enviar(m.chatId, texto, JSON.parse(m.bruto, BufferJSON.reviver));
    registro.atualizar(mensagemId, { extra: { respondidaEm: new Date().toISOString() } });
    return info;
  },
  enviar: (chatId, texto) => enviador.enviar(chatId, texto),
  async baixarMidia(mensagemId) {
    const m = registro.obterCompleto(mensagemId);
    if (!m) throw erro(404, 'Mensagem não encontrada no registro.');
    return baixarMidia({
      sock: conexao.sock,
      bruto: JSON.parse(m.bruto, BufferJSON.reviver),
      mensagem: m,
      limite: config.limiteMidia,
      logger,
    });
  },
  marcarSituacao: (mensagemId, situacao, extra) => registro.atualizar(mensagemId, { situacao, extra }),
};

// --- processamento ---

function processarLote(messages, origem) {
  const ordenadas = [...messages].sort((a, b) => Number(a.messageTimestamp ?? 0) - Number(b.messageTimestamp ?? 0));
  let novas = 0;
  for (const msg of ordenadas) {
    const chatId = msg.key?.remoteJid;
    if (config.diagnostico && grupos.has(chatId)) {
      console.log(`[diagnóstico] origem=${origem} id=${msg.key.id} minha=${msg.key.fromMe} campos=${Object.keys(msg.message || {}).join(',')}`);
    }
    if (!grupos.has(chatId) || !msg.message || !msg.key.id) continue;
    if (processadas.has(msg.key.id)) continue;
    const ja = registro.obter(msg.key.id);
    if (ja && ja.situacao !== 'erro') continue;
    processadas.add(msg.key.id);
    if (processadas.size > 5000) processadas.delete(processadas.values().next().value);
    novas++;
    processarMensagem(msg, origem);
  }
  return novas;
}

function processarMensagem(msg, origem) {
  let n = null;
  try {
    n = normalizarMensagem(msg, {
      meusIds: conexao.meusIds(),
      meuId: conexao.estado.numero,
      nomes: config.nomes,
      considerarRespostas: config.considerarRespostas,
      origem,
      chatNome: nomesGrupos.get(msg.key.remoteJid) ?? null,
      nomeConhecido: (id) => nomesAutores.get(id),
    });
    if (!n) return; // reação, aviso do sistema, mensagem que não deu para ler
    if (!n.propria && msg.pushName && n.autor.id) nomesAutores.set(n.autor.id, msg.pushName);

    const situacao = n.propria ? 'propria' : n.mencao ? 'mencao' : 'recebida';
    registro.adicionar({ ...n, situacao, bruto: JSON.stringify(msg, BufferJSON.replacer) });

    if (origem === 'recuperada') {
      // Armadilha 7: podem ser antigas. Não viram "mensagem.mencao" (que costuma
      // disparar respostas): a integração decide o que fazer.
      contadores.recuperadas++;
      publicar('mensagem.recuperada', n);
      return;
    }
    contadores.recebidas++;
    ultimaMensagemEm = n.quando;
    publicar('mensagem.recebida', n);
    if (n.mencao) {
      contadores.mencoes++;
      console.log(`📣 ${n.autor.nome} mencionou você (${n.mencao.detalhe}): ${n.texto || `[${n.midia?.tipo}]`}`);
      publicar('mensagem.mencao', n);
    }
  } catch (e) {
    contadores.erros++;
    console.error(`❌ Erro ao processar a mensagem ${msg.key.id} (o programa continua):`, e);
    publicar('erro', { onde: 'processarMensagem', mensagemId: msg.key.id, mensagem: e.message });
    if (n) {
      try {
        registro.adicionar({ ...n, situacao: 'erro', extra: { erro: e.message }, bruto: JSON.stringify(msg, BufferJSON.replacer) });
      } catch {
        /* nada mais a fazer */
      }
    }
  }
}

async function aoAbrir(sock) {
  for (const id of grupos) {
    sock
      .groupMetadata(id)
      .then((g) => nomesGrupos.set(id, g.subject))
      .catch(() => console.warn(`⚠️ Não encontrei o grupo ${id}. Confira WHATSAPP_GROUP_IDS (npm run listar-grupos).`));
  }

  // Armadilha 10: sem grupos configurados, mostra os disponíveis
  if (!grupos.size || SO_LISTAR_GRUPOS) {
    const todos = await sock.groupFetchAllParticipating();
    gruposDisponiveis = Object.values(todos)
      .map((g) => ({ id: g.id, nome: g.subject }))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    console.log('\nSeus grupos (copie o id para WHATSAPP_GROUP_IDS no .env):\n');
    for (const g of gruposDisponiveis) console.log(`  ${g.id}   ${g.nome}`);
    console.log('');
    if (SO_LISTAR_GRUPOS) process.exit(0);
    console.log('Nenhum grupo monitorado ainda. A lista também aparece na interface.');
    return;
  }
  console.log(`👀 Monitorando ${grupos.size} grupo(s).`);

  // Confere se alguma mensagem ficou para trás (a resposta chega em messaging-history.set)
  setTimeout(() => {
    if (conexao.sock !== sock) return;
    pedirPerdidas({ sock, registro, grupos: [...grupos] }).catch(() => {});
  }, 15000);
}

// --- para a API ---

const nucleo = {
  estado() {
    const { qr, ...conn } = conexao.estado;
    return {
      ...conn,
      temQr: Boolean(qr),
      grupos: [...grupos].map((id) => ({ id, nome: nomesGrupos.get(id) ?? null })),
      gruposDisponiveis,
      iniciadoEm,
      ultimaMensagemEm,
      contadores: { ...contadores },
      supervisionado: config.supervisionado,
      integracoes: integracoesLigadas,
      versaoContrato: VERSAO_CONTRATO,
    };
  },
  qr: () => conexao.estado.qr,
  mensagens: (filtros) => registro.listar(filtros),
  mensagem: (id) => registro.obter(id),
  acoes,
  async recuperar() {
    const sock = conexao.sock;
    if (!sock) throw erro(503, 'O WhatsApp está desconectado.');
    if (!grupos.size) throw erro(409, 'Nenhum grupo monitorado.');
    return pedirPerdidas({ sock, registro, grupos: [...grupos] });
  },
  reconectar: () => conexao.reconectar(),
  desconectar: () => conexao.desconectar(),
  reiniciar() {
    if (!config.supervisionado) throw erro(409, 'Para reiniciar pela interface, abra o programa com "npm start".');
    console.log('🔄 Reinício pedido pela interface.');
    setTimeout(async () => {
      await registro.gravarAgora();
      process.exit(CODIGO_REINICIAR);
    }, 300);
  },
  logs: (desde) => lerLogs(desde),
  assinarEventos: (fn) => barramento.assinar('*', fn),
};

// --- início ---

process.on('unhandledRejection', (e) => console.error('❌ Erro não tratado (o programa continua):', e));

if (!SO_LISTAR_GRUPOS) {
  integracoesLigadas = ligarIntegracoes(await carregarIntegracoes(config.integracoesDesativadas), acoes, {
    assinar: barramento.assinar,
  });
  if (integracoesLigadas.length) console.log(`🧩 Integrações ligadas: ${integracoesLigadas.join(', ')}`);
  try {
    await iniciarApi({ porta: config.porta, token: config.token, versao: EXECUCAO, nucleo });
    console.log(`🖥️  Interface e API em http://localhost:${config.porta}`);
  } catch (e) {
    console.error(`❌ Não consegui abrir a API na porta ${config.porta}: ${e.message}`);
    process.exit(1);
  }
}

conexao.iniciar().catch((e) => {
  console.error('❌ Falha ao conectar:', e);
  process.exit(1);
});
