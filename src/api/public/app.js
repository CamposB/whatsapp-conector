// Interface de manutenção. Textos sempre com textContent (nunca innerHTML).
const $ = (id) => document.getElementById(id);
let versao = null;
let estado = null;
let seqLogs = 0;
let qrUrl = null;
const eventos = [];

// --- chamadas à API ---

const token = () => localStorage.getItem('conector-token') || '';

async function api(caminho, opcoes = {}) {
  const cabecalhos = { ...(opcoes.headers || {}) };
  if (token()) cabecalhos.Authorization = `Bearer ${token()}`;
  if (opcoes.corpo !== undefined) cabecalhos['Content-Type'] = 'application/json';
  const r = await fetch(caminho, {
    method: opcoes.metodo || 'GET',
    headers: cabecalhos,
    body: opcoes.corpo !== undefined ? JSON.stringify(opcoes.corpo) : undefined,
  });
  conferirVersao(r);
  if (r.status === 401) {
    const novo = prompt('Esta API exige um token (API_TOKEN do .env). Digite o token:');
    if (novo) {
      localStorage.setItem('conector-token', novo);
      return api(caminho, opcoes);
    }
  }
  if (!r.ok) {
    const dados = await r.json().catch(() => ({}));
    throw new Error(dados.erro || `Erro ${r.status}`);
  }
  return opcoes.bruto ? r : r.json();
}

// O programa reiniciou: recarrega a página para pegar a versão nova da interface
function conferirVersao(r) {
  const v = r.headers.get('X-Versao');
  if (!v) return;
  if (versao && v !== versao) location.reload();
  versao = v;
}

function avisar(texto, ok = false) {
  const el = $('aviso');
  el.textContent = texto;
  el.className = ok ? 'aviso ok' : 'aviso';
  el.hidden = false;
  clearTimeout(avisar.timer);
  avisar.timer = setTimeout(() => (el.hidden = true), 8000);
}

const hora = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR') : '—');
const NOMES_ESTADO = { conectando: 'conectando', qr: 'aguardando QR', aberta: 'conectado', fechada: 'reconectando', deslogada: 'desconectado' };

function el(tag, classe, texto) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
}

// --- estado e QR ---

async function atualizarEstado() {
  try {
    estado = await api('/api/estado');
  } catch {
    $('pilula').textContent = 'programa fora do ar';
    $('pilula').className = 'pilula offline';
    return;
  }
  $('pilula').textContent = NOMES_ESTADO[estado.conexao] || estado.conexao;
  $('pilula').className = `pilula ${estado.conexao}`;

  const dl = $('dados-conexao');
  dl.replaceChildren();
  const linhas = [
    ['Conta', estado.nome ? `${estado.nome} (${estado.numero})` : estado.numero || '—'],
    ['Grupos', estado.grupos.map((g) => g.nome || g.id).join(', ') || 'nenhum'],
    ['Conectado desde', hora(estado.conectadoEm)],
    ['Última mensagem', hora(estado.ultimaMensagemEm)],
    ['Programa aberto em', hora(estado.iniciadoEm)],
    ['Contadores', Object.entries(estado.contadores).map(([k, v]) => `${k}: ${v}`).join(' · ')],
    ['Integrações', estado.integracoes.join(', ') || 'nenhuma'],
    ['Última queda', estado.ultimaQueda ? `${hora(estado.ultimaQueda.em)} (${estado.ultimaQueda.motivo})` : '—'],
    ['Reinício automático', estado.supervisionado ? 'sim (npm start)' : 'não (aberto sem o vigia)'],
  ];
  for (const [rotulo, valor] of linhas) dl.append(el('dt', '', rotulo), el('dd', '', valor));

  $('b-reiniciar').disabled = !estado.supervisionado;
  $('b-recuperar').disabled = estado.conexao !== 'aberta' || !estado.grupos.length;

  // QR: busca como blob (a API pode exigir token, que <img src> não envia)
  $('area-qr').hidden = !estado.temQr;
  if (estado.temQr) {
    try {
      const r = await api('/api/qr', { bruto: true });
      if (qrUrl) URL.revokeObjectURL(qrUrl);
      qrUrl = URL.createObjectURL(await r.blob());
      $('qr').src = qrUrl;
    } catch {
      $('area-qr').hidden = true;
    }
  }

  const semGrupos = !estado.grupos.length && estado.gruposDisponiveis.length;
  $('area-grupos').hidden = !semGrupos;
  if (semGrupos) {
    $('lista-grupos').replaceChildren(
      ...estado.gruposDisponiveis.map((g) => {
        const li = el('li');
        li.append(el('code', '', g.id), document.createTextNode(`  ${g.nome}`));
        return li;
      })
    );
  }

  const filtro = $('f-chat');
  if (filtro.options.length !== estado.grupos.length + 1) {
    filtro.replaceChildren(el('option', '', 'todos'), ...estado.grupos.map((g) => Object.assign(el('option', '', g.nome || g.id), { value: g.id })));
    filtro.options[0].value = '';
  }
}

// --- mensagens ---

async function atualizarMensagens() {
  const q = new URLSearchParams({ limite: '200' });
  if ($('f-situacao').value) q.set('situacao', $('f-situacao').value);
  if ($('f-chat').value) q.set('chat', $('f-chat').value);
  let lista;
  try {
    lista = await api(`/api/mensagens?${q}`);
  } catch {
    return;
  }
  const ul = $('lista-mensagens');
  ul.replaceChildren(...(lista.length ? lista.map(itemMensagem) : [el('li', '', 'Nenhuma mensagem.')]));
}

function itemMensagem(m) {
  const li = el('li');
  const topo = el('div', 'topo');
  topo.append(el('span', 'autor', m.autor.nome), el('span', '', hora(m.quando)), el('span', `selo ${m.situacao}`, m.situacao));
  if (m.origem !== 'ao_vivo') topo.append(el('span', 'selo', m.origem));
  if (m.mencao) topo.append(el('span', '', m.mencao.detalhe));
  li.append(topo);
  if (m.citada?.texto) li.append(el('div', 'topo', `↪ respondendo: ${m.citada.texto.slice(0, 120)}`));
  li.append(el('div', 'texto', m.texto || (m.midia ? `[${m.midia.tipo}]` : '')));

  const acoes = el('div', 'acoes');
  if (m.midia) acoes.append(botao(`Ver ${m.midia.tipo}`, () => abrirMidia(m)));
  if (!m.propria) {
    acoes.append(
      botao('Responder', async () => {
        const texto = prompt(`Resposta para ${m.autor.nome}:`);
        if (!texto) return;
        avisar('Enviando (espera de 2 a 5 s)...', true);
        await api(`/api/mensagens/${encodeURIComponent(m.id)}/responder`, { metodo: 'POST', corpo: { texto } });
        avisar('Resposta enviada.', true);
      })
    );
    if (m.situacao !== 'tratada') acoes.append(botao('Marcar como tratada', () => marcar(m, 'tratada')));
    if (m.situacao !== 'ignorada') acoes.append(botao('Ignorar', () => marcar(m, 'ignorada')));
  }
  if (acoes.children.length) li.append(acoes);
  return li;
}

function botao(texto, acao) {
  const b = el('button', '', texto);
  b.addEventListener('click', async () => {
    b.disabled = true;
    try {
      await acao();
    } catch (e) {
      avisar(e.message);
    } finally {
      b.disabled = false;
    }
  });
  return b;
}

async function marcar(m, situacao) {
  await api(`/api/mensagens/${encodeURIComponent(m.id)}`, { metodo: 'PATCH', corpo: { situacao, extra: { marcadaPor: 'interface' } } });
  atualizarMensagens();
}

async function abrirMidia(m) {
  const r = await api(`/api/mensagens/${encodeURIComponent(m.id)}/midia`, { bruto: true });
  const url = URL.createObjectURL(await r.blob());
  const a = el('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener';
  if (r.headers.get('Content-Type') === 'application/octet-stream') a.download = m.midia.nomeArquivo || 'arquivo';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// --- eventos ao vivo (SSE lido com fetch, para poder mandar o token) ---

async function ouvirEventos() {
  try {
    const r = await api('/api/eventos', { bruto: true });
    const leitor = r.body.pipeThrough(new TextDecoderStream()).getReader();
    let resto = '';
    for (;;) {
      const { value, done } = await leitor.read();
      if (done) break;
      resto += value;
      const blocos = resto.split('\n\n');
      resto = blocos.pop();
      for (const bloco of blocos) {
        const dados = bloco.split('\n').find((l) => l.startsWith('data: '));
        if (dados) aoEvento(JSON.parse(dados.slice(6)));
      }
    }
  } catch {
    /* programa reiniciando: tenta de novo */
  }
  setTimeout(ouvirEventos, 3000);
}

let recarregar = null;
function aoEvento(evento) {
  if (evento.tipo !== 'estado.inicial') {
    eventos.unshift(evento);
    eventos.length = Math.min(eventos.length, 50);
    $('lista-eventos').replaceChildren(
      ...eventos.map((e) => {
        const li = el('li');
        const resumo = e.dados?.texto !== undefined ? `${e.dados.autor?.nome ?? ''}: ${e.dados.texto}` : JSON.stringify(e.dados);
        li.append(el('span', '', `${new Date(e.em).toLocaleTimeString('pt-BR')} `), el('span', 'tipo', e.tipo), el('span', '', ` ${resumo.slice(0, 200)}`));
        return li;
      })
    );
  }
  clearTimeout(recarregar);
  recarregar = setTimeout(() => {
    atualizarEstado();
    if (evento.tipo.startsWith('mensagem.')) atualizarMensagens();
  }, 300);
}

// --- logs ---

async function atualizarLogs() {
  let linhas;
  try {
    linhas = await api(`/api/logs?desde=${seqLogs}`);
  } catch {
    return;
  }
  // (quando o programa reinicia, a página recarrega sozinha pelo X-Versao)
  const pre = $('logs');
  const noFim = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 20;
  for (const l of linhas) {
    seqLogs = l.seq;
    const span = el('span', l.nivel, `${new Date(l.hora).toLocaleTimeString('pt-BR')} ${l.texto}\n`);
    span.hidden = l.nivel === 'ruido' && !$('f-ruido').checked;
    pre.append(span);
  }
  while (pre.childElementCount > 2000) pre.firstChild.remove();
  if (noFim) pre.scrollTop = pre.scrollHeight;
}

// --- botões ---

function ligarBotao(id, acao) {
  $(id).addEventListener('click', async () => {
    $(id).disabled = true;
    try {
      await acao();
    } catch (e) {
      avisar(e.message);
    } finally {
      $(id).disabled = false;
      setTimeout(atualizarEstado, 1000);
    }
  });
}

ligarBotao('b-reconectar', async () => {
  await api('/api/sistema/reconectar', { metodo: 'POST', corpo: {} });
  avisar('Reconectando...', true);
});
ligarBotao('b-reiniciar', async () => {
  await api('/api/sistema/reiniciar', { metodo: 'POST', corpo: {} });
  avisar('Reiniciando: a página recarrega sozinha em alguns segundos.', true);
});
ligarBotao('b-desconectar', async () => {
  if (!confirm('Este PC sai dos dispositivos conectados do WhatsApp e será preciso escanear um QR code novo. Continuar?')) return;
  await api('/api/sistema/desconectar', { metodo: 'POST', corpo: {} });
  avisar('Desconectado. O QR code novo aparece aqui em instantes.', true);
});
ligarBotao('b-recuperar', async () => {
  const { pedidos } = await api('/api/recuperar', { metodo: 'POST', corpo: {} });
  const falhas = pedidos.filter((p) => !p.ok);
  avisar(falhas.length ? falhas.map((f) => f.motivo).join(' ') : 'Pedido enviado ao celular. As mensagens que faltavam aparecem na lista quando ele responder.', !falhas.length);
});

$('f-situacao').addEventListener('change', atualizarMensagens);
$('f-chat').addEventListener('change', atualizarMensagens);
$('f-ruido').addEventListener('change', () => {
  for (const s of $('logs').querySelectorAll('.ruido')) s.hidden = !$('f-ruido').checked;
});

atualizarEstado().then(atualizarMensagens);
ouvirEventos();
atualizarLogs();
setInterval(atualizarLogs, 2000);
setInterval(atualizarEstado, 15000);
