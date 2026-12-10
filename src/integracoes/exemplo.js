// Integração de exemplo: só escreve no log quando você é mencionado.
// Copie este arquivo para criar a sua (ex.: src/integracoes/minha.js).
// Para desligar: INTEGRACOES_DESATIVADAS=exemplo no .env.

/** @type {import('../tipos.js').Integracao} */
export default {
  nome: 'exemplo',
  eventos: ['mensagem.mencao'],

  async aoReceber(evento, acoes) {
    const m = evento.dados;
    console.log(`🔔 [exemplo] ${m.autor.nome} mencionou você em ${m.chatNome || m.chatId} (${m.mencao.detalhe}): ${m.texto || `[${m.midia?.tipo}]`}`);

    // Exemplos do que dá para fazer com "acoes":
    //   await acoes.responder(m.id, `Olá ${m.autor.nome.split(' ')[0]}, recebi!`);
    //   if (m.midia) { const { caminho } = await acoes.baixarMidia(m.id); ... }
    //   acoes.marcarSituacao(m.id, 'tratada', { por: 'exemplo' });
    void acoes;
  },
};
