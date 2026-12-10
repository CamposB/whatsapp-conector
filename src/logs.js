// Guarda tudo o que o programa escreve no terminal: na memória (para a interface
// de manutenção) e em logs/AAAA-MM-DD.log. Precisa ser importado antes de tudo.
import fs from 'node:fs';
import path from 'node:path';
import util from 'node:util';

const PASTA = path.resolve('logs');
const MAX_MEMORIA = 2000; // linhas guardadas para a interface
const DIAS_GUARDADOS = 14;

// Armadilha 6: avisos de criptografia do libsignal ("Bad MAC" etc.) aparecem o tempo todo e
// quase nunca afetam nada. Vão para o arquivo numa linha só e ficam fora do terminal.
const RUIDO = /^(Failed to decrypt message|Session error|Closing (open )?session|Closing stale|Decrypted message with closed session|Removing old closed session|Migrating session|SessionEntry|Bad MAC|Error: Bad MAC)/;

// Identifica esta execução: quando muda, a interface sabe que o programa reiniciou
export const EXECUCAO = String(Date.now());

const linhas = [];
let seq = 0;

const pad = (n) => String(n).padStart(2, '0');
function arquivoDoDia(d = new Date()) {
  return path.join(PASTA, `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.log`);
}

function guardar(nivel, texto, hora = new Date().toISOString()) {
  linhas.push({ seq: ++seq, hora, nivel, texto });
  if (linhas.length > MAX_MEMORIA) linhas.shift();
}

function capturar(nivel, original) {
  return (...args) => {
    const texto = util.format(...args);
    const ruido = RUIDO.test(texto);
    const registro = ruido ? texto.split('\n')[0] : texto;
    const hora = new Date().toISOString();
    guardar(ruido ? 'ruido' : nivel, registro, hora);
    try {
      fs.appendFileSync(arquivoDoDia(), `${hora} [${ruido ? 'ruido' : nivel}] ${registro}\n`);
    } catch {
      /* sem log em arquivo não impede o programa de rodar */
    }
    if (!ruido || process.env.DIAGNOSTICO === 'true') original(...args);
  };
}

/** Linhas registradas depois de `desde` (número de sequência). */
export function lerLogs(desde = 0) {
  return linhas.filter((l) => l.seq > desde);
}

export const caminhoLogDeHoje = () => arquivoDoDia();

// Ao iniciar: apaga logs antigos e traz o fim do log de hoje (o que aconteceu antes de reiniciar)
try {
  fs.mkdirSync(PASTA, { recursive: true });
  const limite = Date.now() - DIAS_GUARDADOS * 86400000;
  for (const nome of fs.readdirSync(PASTA)) {
    const caminho = path.join(PASTA, nome);
    if (nome.endsWith('.log') && fs.statSync(caminho).mtimeMs < limite) fs.rmSync(caminho, { force: true });
  }
  if (fs.existsSync(arquivoDoDia())) {
    const anteriores = fs.readFileSync(arquivoDoDia(), 'utf8').split('\n').slice(-400);
    for (const linha of anteriores) {
      const m = /^(\S+) \[(\w+)\] (.*)$/.exec(linha);
      if (m) guardar(m[2], m[3], m[1]);
      else if (linha && linhas.length) linhas.at(-1).texto += `\n${linha}`; // continuação de mensagem com várias linhas
    }
  }
} catch {
  /* idem */
}

console.log = capturar('info', console.log.bind(console));
console.info = capturar('info', console.info.bind(console));
console.warn = capturar('aviso', console.warn.bind(console));
console.error = capturar('erro', console.error.bind(console));
