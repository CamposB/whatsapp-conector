// Contrato público do conector. Integrações (src/integracoes), webhooks e a API
// recebem estes formatos. Mudanças aqui quebram quem consome: aumente a versão.

/**
 * Mensagem já convertida do formato do Baileys.
 * @typedef {object} MensagemNormalizada
 * @property {string} id id da mensagem no WhatsApp
 * @property {string} chatId JID do grupo ("...@g.us") ou da conversa
 * @property {string|null} chatNome nome do grupo, quando conhecido
 * @property {boolean} ehGrupo
 * @property {{id: string, nome: string}} autor id sem servidor (número ou LID) e nome exibido
 * @property {boolean} propria enviada pela própria conta conectada
 * @property {string} texto texto, ou legenda da imagem/vídeo/documento ("" se não houver)
 * @property {string} quando data de envio, ISO 8601
 * @property {'ao_vivo'|'offline'|'recuperada'} origem
 *   ao_vivo: chegou com o programa rodando; offline: enviada enquanto ele estava
 *   desligado; recuperada: veio do pedido de histórico ao celular
 * @property {{motivo: 'arroba'|'resposta'|'nome', detalhe: string} | null} mencao
 * @property {{id: string, autorId: string|null, texto: string|null} | null} citada mensagem respondida
 * @property {{tipo: 'imagem'|'video'|'audio'|'documento'|'figurinha', mimetype: string|null,
 *   nomeArquivo: string|null, tamanho: number|null} | null} midia
 */

/**
 * Mensagem como fica no registro (mensagens.json) e na API.
 * @typedef {MensagemNormalizada & {
 *   situacao: string,
 *   extra: object,
 *   atualizadoEm: string,
 * }} MensagemRegistrada
 * situacao: recebida | mencao | propria | tratada | ignorada | erro, ou outra
 * definida por uma integração (letras minúsculas e "_").
 */

/**
 * Evento publicado no barramento, no SSE (/api/eventos) e nos webhooks.
 * @typedef {object} Evento
 * @property {string} idEvento UUID: use para ignorar duplicatas
 * @property {TipoEvento} tipo
 * @property {string} em ISO 8601
 * @property {object} dados MensagemNormalizada nos eventos de mensagem
 */

/**
 * @typedef {'conexao.estado'|'conexao.qr'|'mensagem.recebida'|'mensagem.mencao'|
 *   'mensagem.enviada'|'mensagem.recuperada'|'erro'} TipoEvento
 */

/**
 * O que uma integração pode pedir ao conector.
 * @typedef {object} Acoes
 * @property {(mensagemId: string, texto: string) => Promise<{id: string, chatId: string}>} responder
 *   responde citando a mensagem (recusa mensagens com mais de RESPONDER_ATE_HORAS)
 * @property {(chatId: string, texto: string) => Promise<{id: string, chatId: string}>} enviar
 *   só para os grupos monitorados
 * @property {(mensagemId: string) => Promise<{caminho: string, mimetype: string, nomeArquivo: string}>} baixarMidia
 * @property {(mensagemId: string, situacao: string, extra?: object) => object} marcarSituacao
 */

/**
 * Formato de um arquivo em src/integracoes.
 * @typedef {object} Integracao
 * @property {string} nome
 * @property {Array<TipoEvento|'*'>} eventos
 * @property {(evento: Evento, acoes: Acoes) => Promise<void>|void} aoReceber
 * @property {() => boolean} [ativo] devolva false para não carregar (ex.: falta configuração)
 */

export const VERSAO_CONTRATO = 1;
