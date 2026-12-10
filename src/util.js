/** Erro com status HTTP, mostrado ao usuário como está. */
export function erro(status, mensagem) {
  return Object.assign(new Error(mensagem), { status });
}

export const dormir = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
