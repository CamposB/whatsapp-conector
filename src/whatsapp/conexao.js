// Conexão com o WhatsApp (Baileys): QR code, reconexão e estado.
// Não sabe o que fazer com as mensagens: entrega para quem criou a conexão.
import fs from 'node:fs/promises';
import makeWASocket, { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, proto } from '@whiskeysockets/baileys';
import qrcode from 'qrcode-terminal';
import { usuarioDoJid } from './mencoes.js';

/**
 * @param {object} p
 * @param {string} p.pastaSessao
 * @param {object} p.logger pino
 * @param {boolean} [p.diagnostico]
 * @param {(tipo: string, dados: object) => void} p.publicar
 * @param {(sock, messages: object[], tipo: 'notify'|'append') => void} p.aoMensagens
 * @param {(sock, messages: object[]) => void} p.aoHistorico
 * @param {(sock) => void} [p.aoAbrir]
 */
export function criarConexao({ pastaSessao, logger, diagnostico = false, publicar, aoMensagens, aoHistorico, aoAbrir }) {
  const estado = {
    conexao: 'conectando', // conectando | qr | aberta | fechada | deslogada
    qr: null,
    qrGeradoEm: null,
    numero: null,
    lid: null,
    nome: null,
    conectadoEm: null,
    ultimaQueda: null, // { em, motivo }
  };
  let sockAtual = null;
  let reconexaoAgendada = null;

  function mudarEstado(conexao, extra = {}) {
    Object.assign(estado, { conexao }, extra);
    const { qr, ...publico } = estado;
    publicar('conexao.estado', { ...publico, temQr: Boolean(qr) });
  }

  function agendarReconexao(ms) {
    clearTimeout(reconexaoAgendada);
    reconexaoAgendada = setTimeout(() => iniciar().catch((e) => console.error('❌ Falha ao conectar:', e)), ms);
  }

  async function iniciar() {
    mudarEstado('conectando');
    const { state, saveCreds } = await useMultiFileAuthState(pastaSessao);
    const { version } = await fetchLatestBaileysVersion();

    const sock = makeWASocket({
      version,
      auth: state,
      logger,
      markOnlineOnConnect: false, // não aparece "online" para os contatos
      syncFullHistory: false,
      // Armadilha 1: enquanto sincroniza o histórico, o Baileys segura as mensagens
      // novas (às vezes para sempre). Só aceita o histórico pedido explicitamente.
      shouldSyncHistoryMessage: (n) => n.syncType === proto.Message.HistorySyncNotification.HistorySyncType.ON_DEMAND,
    });
    sockAtual = sock;

    // Armadilha 1 (cont.): se o buffer ficar ligado por 5 s, libera à força.
    let segurandoDesde = null;
    const vigiaBuffer = setInterval(() => {
      if (!sock.ev.isBuffering()) return void (segurandoDesde = null);
      segurandoDesde ??= Date.now();
      if (Date.now() - segurandoDesde >= 5000) {
        sock.ev.flush();
        segurandoDesde = null;
        if (diagnostico) console.log('[diagnóstico] mensagens retidas pelo Baileys foram liberadas');
      }
    }, 1000);

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
      try {
        if (qr) {
          mudarEstado('qr', { qr, qrGeradoEm: new Date().toISOString() });
          publicar('conexao.qr', { geradoEm: estado.qrGeradoEm });
          console.log('\nEscaneie o QR code (aqui ou na interface) em WhatsApp > Dispositivos conectados > Conectar dispositivo:\n');
          // direto no terminal: o desenho do QR não precisa ir para os logs
          qrcode.generate(qr, { small: true }, (desenho) => process.stdout.write(`${desenho}\n`));
        }

        if (connection === 'open') {
          mudarEstado('aberta', {
            qr: null,
            qrGeradoEm: null,
            numero: usuarioDoJid(sock.user?.id) || null,
            lid: usuarioDoJid(sock.user?.lid) || null,
            nome: sock.user?.name || null,
            conectadoEm: new Date().toISOString(),
          });
          console.log(`✅ Conectado como ${estado.nome || estado.numero}`);
          await aoAbrir?.(sock);
        }

        if (connection === 'close') {
          clearInterval(vigiaBuffer);
          if (sockAtual === sock) sockAtual = null;
          const codigo = lastDisconnect?.error?.output?.statusCode;
          const motivo = lastDisconnect?.error?.message || 'desconhecido';
          estado.ultimaQueda = { em: new Date().toISOString(), motivo };
          // Armadilha 5: deslogado (pelo celular ou pelo botão "Desconectar") ->
          // a sessão velha não serve mais: apaga e gera um QR novo.
          if (codigo === DisconnectReason.loggedOut) {
            console.log('🔌 Sessão do WhatsApp encerrada. Gerando um QR code novo...');
            await fs.rm(pastaSessao, { recursive: true, force: true });
            mudarEstado('deslogada', { numero: null, lid: null, nome: null, conectadoEm: null });
            return agendarReconexao(1000);
          }
          mudarEstado('fechada');
          console.log(`Conexão caiu (${motivo}). Reconectando em 3 s...`);
          agendarReconexao(3000);
        }
      } catch (e) {
        console.error('❌ Erro ao tratar a conexão (o programa continua):', e);
      }
    });

    sock.ev.on('messages.upsert', ({ messages, type }) => {
      // Armadilha 2: "append" = mensagens que chegaram com o programa desligado
      if (type !== 'notify' && type !== 'append') return;
      try {
        aoMensagens(sock, messages, type);
      } catch (e) {
        console.error('❌ Erro ao ler mensagens (o programa continua):', e);
      }
    });

    sock.ev.on('messaging-history.set', ({ messages = [] }) => {
      try {
        aoHistorico(sock, messages);
      } catch (e) {
        console.error('❌ Erro ao ler o histórico (o programa continua):', e);
      }
    });
  }

  return {
    estado,
    iniciar,
    /** Conexão atual, só quando autenticada. */
    get sock() {
      return sockAtual?.user ? sockAtual : null;
    },
    /** Número e LID da conta: as menções podem vir em qualquer um dos dois (armadilha 3). */
    meusIds() {
      return [estado.numero, estado.lid].filter(Boolean);
    },
    reconectar() {
      console.log('🔁 Reconexão pedida.');
      if (sockAtual) sockAtual.end(new Error('Reconexão pedida'));
      else agendarReconexao(0);
    },
    async desconectar() {
      console.log('🔌 Desconexão pedida: este PC sai dos dispositivos conectados e um QR novo será gerado.');
      try {
        if (!sockAtual?.user) throw new Error('sem conexão');
        await sockAtual.logout(); // dispara o "loggedOut" acima
      } catch {
        await fs.rm(pastaSessao, { recursive: true, force: true });
        if (sockAtual) sockAtual.end(new Error('Sessão apagada'));
        else agendarReconexao(0);
      }
    },
  };
}
