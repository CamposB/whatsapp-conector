// Mantém o programa rodando: reinicia quando ele cai ou quando a interface pede
// (botão "Reiniciar"). É o que o "npm start" executa.
import 'dotenv/config';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROGRAMA = path.join(path.dirname(fileURLToPath(import.meta.url)), 'index.js');
const TRAVA = path.resolve('conector.lock'); // guarda o PID da cópia que está rodando

// Só uma cópia por vez: duas conexões com a mesma conta do WhatsApp derrubam uma à outra
function processoVivo(pid) {
  try {
    process.kill(pid, 0); // não mata: só confere se existe
    return true;
  } catch {
    return false;
  }
}
const pidAnterior = Number(fs.existsSync(TRAVA) && fs.readFileSync(TRAVA, 'utf8'));
if (pidAnterior && pidAnterior !== process.pid && processoVivo(pidAnterior)) {
  console.log(`O programa já está rodando (processo ${pidAnterior}). Veja em http://localhost:${process.env.API_PORTA || 3210} (interface de manutenção).`);
  process.exit(0);
}
fs.writeFileSync(TRAVA, String(process.pid));
process.on('exit', () => {
  try {
    if (fs.readFileSync(TRAVA, 'utf8') === String(process.pid)) fs.rmSync(TRAVA);
  } catch {
    /* já removida */
  }
});
const CODIGO_REINICIAR = 75; // o mesmo usado em src/index.js
const MAX_QUEDAS_POR_MINUTO = 5;

let filho = null;
let parando = false;
const quedas = [];

function rodar() {
  filho = spawn(process.execPath, [PROGRAMA], { stdio: 'inherit', env: { ...process.env, SUPERVISIONADO: '1' } });
  filho.on('exit', (codigo, sinal) => {
    filho = null;
    if (parando) return process.exit(0);
    if (codigo === CODIGO_REINICIAR) {
      console.log('\n🔄 Reiniciando o programa...\n');
      return rodar();
    }
    if (codigo === 0) return process.exit(0); // terminou normalmente (ex.: listou os grupos)

    const agora = Date.now();
    quedas.push(agora);
    while (quedas.length && agora - quedas[0] > 60000) quedas.shift();
    if (quedas.length >= MAX_QUEDAS_POR_MINUTO) {
      console.error(`\n❌ O programa caiu ${MAX_QUEDAS_POR_MINUTO} vezes em 1 minuto. Parei de reiniciar: veja o erro acima.`);
      return process.exit(1);
    }
    console.error(`\n⚠️ O programa parou (código ${codigo ?? sinal}). Reiniciando em 5 segundos...\n`);
    setTimeout(rodar, 5000);
  });
}

// Ctrl+C: encerra o programa e o vigia, sem reiniciar
for (const sinal of ['SIGINT', 'SIGTERM']) {
  process.on(sinal, () => {
    parando = true;
    if (filho) filho.kill(sinal);
    else process.exit(0);
  });
}

rodar();
