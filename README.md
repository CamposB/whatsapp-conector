# WhatsApp Conector

Conector **local** de WhatsApp, sem API oficial e sem serviço pago. Ele entra na sua conta como um "aparelho conectado" (igual ao WhatsApp Web), lê os grupos que você escolher, detecta quando **você** é mencionado e consegue responder.

O conector **não decide o que fazer** com as mensagens. Ele normaliza, registra e publica **eventos**, e outras funcionalidades se ligam a ele de três jeitos:

| Jeito | Para quê |
|---|---|
| **Integrações** (arquivos em `src/integracoes/`) | código que roda junto, recebe os eventos e pode responder |
| **Webhooks** (`WEBHOOK_URLS`) | outro sistema recebe os eventos por POST, assinados com HMAC |
| **API local** (`http://localhost:3210/api`) | outro programa consulta mensagens, envia respostas e ouve os eventos ao vivo (SSE) |

Também vem com uma **interface de manutenção** em `http://localhost:3210`: estado da conexão, QR code, mensagens, eventos ao vivo, logs e botões para reconectar, reiniciar e gerar um QR novo.

> ⚠️ **Riscos.** Usa a biblioteca [Baileys](https://github.com/WhiskeySockets/Baileys), que **não é oficial**. O WhatsApp pode bloquear números que usam automação. Prefira um número secundário, não mande mensagens em massa e mantenha as respostas automáticas raras. Use por sua conta e risco.

---

## Instalação

Requisitos: Windows, macOS ou Linux com **Node.js 20 ou mais novo**.

```powershell
git clone https://github.com/CamposB/whatsapp-conector.git
cd whatsapp-conector
npm install
copy .env.example .env
```

Abra o `.env` e preencha pelo menos `MEUS_NOMES` (como as pessoas chamam você no grupo).

## Primeiro uso

1. `npm start`
2. Abra `http://localhost:3210` (ou olhe o terminal) e escaneie o QR code em **WhatsApp › Dispositivos conectados › Conectar dispositivo**.
3. Sem `WHATSAPP_GROUP_IDS`, o programa lista seus grupos (no terminal e na interface). Copie o id do grupo (termina em `@g.us`) para o `.env`. Para vários grupos, separe com vírgula.
4. Reinicie (`Ctrl+C` e `npm start`, ou o botão **Reiniciar** da interface).

Para só listar os grupos e sair: `npm run listar-grupos`.

### Deixar rodando sempre

- `npm start` roda com um **vigia**: se o programa cair, ele volta em 5 s (com 5 quedas em 1 minuto, desiste e mostra o erro). Só uma cópia roda por vez.
- `npm run instalar-inicializacao` faz o programa abrir sozinho, minimizado, quando você entra no Windows. Para desfazer: `npm run remover-inicializacao`.
- Para rodar sem o vigia (depuração): `npm run sem-vigia`.

## Como funciona

- O programa mantém uma conexão aberta com o WhatsApp e **recebe as mensagens na hora**: não há consulta periódica.
- Só os grupos de `WHATSAPP_GROUP_IDS` são lidos. Conversas privadas e outros grupos são ignorados.
- Cada mensagem é convertida para o [formato padrão](#formato-da-mensagem), gravada em `mensagens.json` (as últimas `REGISTRO_MAX`) e publicada como evento.
- **Menção** é qualquer um destes casos:
  - **arroba:** alguém marcou você com @. Vale tanto o seu número quanto o seu id interno (LID), que o WhatsApp usa cada vez mais.
  - **resposta:** alguém respondeu a uma mensagem sua. Desligue com `CONSIDERAR_RESPOSTAS=false`.
  - **nome:** o texto cita um dos `MEUS_NOMES` como palavra inteira, sem diferenciar acentos nem maiúsculas.
- Mensagens enviadas com o programa desligado chegam ao reconectar, com `origem: "offline"`.
- Ao conectar, o programa também pede ao celular as mensagens anteriores à última registrada, para preencher buracos. Elas chegam com `origem: "recuperada"` e geram só `mensagem.recuperada` (nunca `mensagem.mencao`), para que nada responda a pedidos antigos sem querer.

## Eventos

Todos têm este formato:

```json
{
  "idEvento": "6f1c…",
  "tipo": "mensagem.mencao",
  "em": "2026-01-01T12:00:00.000Z",
  "dados": { }
}
```

| Tipo | Quando | `dados` |
|---|---|---|
| `conexao.estado` | a conexão muda (`conectando`, `qr`, `aberta`, `fechada`, `deslogada`) | estado da conexão |
| `conexao.qr` | um QR novo foi gerado | `{ geradoEm }` |
| `mensagem.recebida` | qualquer mensagem nova num grupo monitorado (inclusive as suas) | mensagem |
| `mensagem.mencao` | mensagem nova que menciona você (vem logo depois da `recebida`) | mensagem |
| `mensagem.enviada` | o conector enviou uma mensagem | `{ id, chatId, texto, respondendoA }` |
| `mensagem.recuperada` | mensagem antiga devolvida pelo celular | mensagem |
| `erro` | falha ao processar uma mensagem | `{ onde, mensagemId, mensagem }` |

Use o `idEvento` para ignorar repetidos.

### Formato da mensagem

```jsonc
{
  "id": "3EB0…",
  "chatId": "1203…@g.us",
  "chatNome": "Equipe",
  "ehGrupo": true,
  "autor": { "id": "1234…", "nome": "João" },   // id = número ou LID, sem "@..."
  "propria": false,                              // enviada pela sua conta
  "texto": "@1234… revisar o contrato",          // ou a legenda da mídia
  "quando": "2026-01-01T12:00:00.000Z",
  "origem": "ao_vivo",                           // ao_vivo | offline | recuperada
  "mencao": { "motivo": "arroba", "detalhe": "marcado com @" },   // ou null
  "citada": { "id": "…", "autorId": "…", "texto": "…" },          // ou null
  "midia": { "tipo": "imagem", "mimetype": "image/jpeg", "nomeArquivo": null, "tamanho": 139718 } // ou null
}
```

No registro e na API ela ganha também `situacao`, `extra` e `atualizadoEm`. As situações padrão são `recebida`, `mencao`, `propria`, `tratada`, `ignorada` e `erro`. Uma integração pode usar outras (letras minúsculas e `_`) e guardar o que quiser em `extra`.

A definição completa, com JSDoc, está em [`src/tipos.js`](src/tipos.js).

## Escrevendo uma integração

Crie um arquivo em `src/integracoes/`. Todo `.js` dessa pasta é carregado ao iniciar ([exemplo](src/integracoes/exemplo.js)):

```js
// src/integracoes/minha.js
export default {
  nome: 'minha',
  eventos: ['mensagem.mencao'],          // ou ['*'] para todos
  ativo: () => Boolean(process.env.MINHA_CHAVE), // opcional

  async aoReceber(evento, acoes) {
    const m = evento.dados;
    // ...faça o que quiser: chamar outro sistema, salvar, classificar...
    await acoes.responder(m.id, `Olá ${m.autor.nome.split(' ')[0]}, recebi!`);
    acoes.marcarSituacao(m.id, 'tratada', { por: 'minha' });
  },
};
```

O que `acoes` oferece:

| Ação | O que faz |
|---|---|
| `responder(mensagemId, texto)` | responde citando a mensagem. Recusa mensagens com mais de `RESPONDER_ATE_HORAS`. |
| `enviar(chatId, texto)` | envia mensagem, só para os grupos monitorados |
| `baixarMidia(mensagemId)` | baixa a mídia e devolve `{ caminho, mimetype, nomeArquivo }` (fica em `midias/`) |
| `marcarSituacao(mensagemId, situacao, extra?)` | muda a situação no registro |

Garantias:
- Cada integração recebe um evento por vez, na ordem em que aconteceram.
- Se uma integração lançar erro ou passar de 60 s, só ela é afetada: o erro vai para o log e as outras seguem normalmente.
- Todo envio espera de 2 a 5 s e respeita no máximo um envio a cada 3 s por grupo, para parecer uma pessoa e reduzir o risco de bloqueio.

Para desligar uma integração sem apagar o arquivo: `INTEGRACOES_DESATIVADAS=exemplo`.

## Webhooks

Com `WEBHOOK_URLS=https://meu-sistema/whatsapp`, cada evento vai por `POST` com o corpo em JSON e estes cabeçalhos:

- `X-Evento`: o tipo do evento
- `X-Id-Evento`: o id único do evento
- `X-Assinatura: sha256=<hex>`: HMAC-SHA256 do corpo com `WEBHOOK_SEGREDO`, quando o segredo estiver definido

Se a entrega falhar (erro de rede ou status fora de 2xx), o conector tenta mais 2 vezes, depois de 1 s e de 2 s. Para escolher quais eventos enviar, use `WEBHOOK_EVENTOS=mensagem.mencao,conexao.estado`.

Para conferir a assinatura no seu sistema (Node):

```js
const esperado = 'sha256=' + crypto.createHmac('sha256', SEGREDO).update(corpoBruto).digest('hex');
const valido = crypto.timingSafeEqual(Buffer.from(esperado), Buffer.from(req.headers['x-assinatura']));
```

## API local

O servidor escuta só em `127.0.0.1`, na porta `API_PORTA` (padrão 3210). Com `API_TOKEN` definido, toda rota `/api` exige `Authorization: Bearer <token>`. Escritas exigem `Content-Type: application/json`.

| Método e rota | Descrição |
|---|---|
| `GET /api/estado` | conexão, conta, grupos, contadores, integrações |
| `GET /api/qr` | QR code atual em SVG (404 se não houver) |
| `GET /api/mensagens?chat=&situacao=&desde=&limite=` | mensagens registradas, das mais recentes para as mais antigas |
| `GET /api/mensagens/:id` | uma mensagem |
| `GET /api/mensagens/:id/midia` | baixa a mídia |
| `POST /api/mensagens/:id/responder` `{ "texto": "..." }` | responde citando |
| `PATCH /api/mensagens/:id` `{ "situacao": "tratada", "extra": {} }` | marca como tratada (ou outra situação) |
| `POST /api/enviar` `{ "chatId": "...@g.us", "texto": "..." }` | envia para um grupo monitorado |
| `POST /api/recuperar` | pede ao celular as mensagens perdidas |
| `POST /api/sistema/reconectar` | refaz a conexão |
| `POST /api/sistema/reiniciar` | reinicia o programa (precisa do `npm start`) |
| `POST /api/sistema/desconectar` | sai dos aparelhos conectados e gera um QR novo |
| `GET /api/logs?desde=<seq>` | linhas de log |
| `GET /api/eventos` | Server-Sent Events com todos os eventos |

Exemplos (PowerShell):

```powershell
curl.exe -N http://127.0.0.1:3210/api/eventos
```

```powershell
curl.exe -X POST http://127.0.0.1:3210/api/mensagens/3EB0ABC/responder -H "Content-Type: application/json" -d '{\"texto\":\"Recebido!\"}'
```

## Configuração (`.env`)

| Variável | Padrão | Descrição |
|---|---|---|
| `WHATSAPP_GROUP_IDS` | — | grupos monitorados, separados por vírgula |
| `MEUS_NOMES` | — | como chamam você (para detectar menção sem @) |
| `CONSIDERAR_RESPOSTAS` | `true` | responder a uma mensagem sua conta como menção |
| `API_PORTA` | `3210` | porta da API e da interface |
| `API_TOKEN` | — | token obrigatório na API (opcional) |
| `WEBHOOK_URLS` | — | URLs que recebem os eventos |
| `WEBHOOK_SEGREDO` | — | segredo do HMAC |
| `WEBHOOK_EVENTOS` | mensagens e conexão | quais eventos enviar |
| `INTEGRACOES_DESATIVADAS` | — | nomes de integrações que não devem ser carregadas |
| `LIMITE_MIDIA_MB` | `25` | tamanho máximo de mídia baixada |
| `REGISTRO_MAX` | `500` | quantas mensagens guardar em `mensagens.json` |
| `RESPONDER_ATE_HORAS` | `12` | não responde mensagens mais antigas que isso |
| `DIAGNOSTICO` | `false` | mostra cada mensagem e os avisos de criptografia |
| `LOG_BAILEYS` | `silent` | log interno do Baileys |

## Problemas comuns

| Sintoma | Causa e solução |
|---|---|
| Conectou, mas nenhuma mensagem chega | O Baileys às vezes "segura" as mensagens durante a sincronização e nunca as solta. O conector não baixa histórico ao conectar e libera esse buffer à força depois de 5 s. Se ainda acontecer, clique em **Reconectar**. |
| Mensagens enviadas com o programa desligado não aparecem | Elas chegam como `append` ao reconectar e são tratadas com `origem: "offline"`. Se faltar alguma, use **Buscar mensagens perdidas**. |
| A menção com @ não é detectada | O WhatsApp passou a usar ids internos (`…@lid`) em vez do número. O conector compara os dois. Confira em `/api/estado` se `numero` e `lid` aparecem. |
| O programa caiu depois de uma mensagem estranha | Todos os eventos são tratados com `try/catch` e o vigia reinicia em 5 s. Veja o erro em **Logs**. |
| QR code não aparece / "deslogado" | O aparelho foi removido pelo celular. O conector apaga a sessão e gera um QR novo sozinho. Escaneie na interface. |
| Muitos "Bad MAC" / "Failed to decrypt" no log | São avisos de criptografia comuns e normalmente inofensivos; ficam fora do terminal. Se a busca de mensagens perdidas falhar sempre com Bad MAC, use **Desconectar e gerar QR novo** e escaneie de novo. |
| **Buscar mensagens perdidas** não traz nada | O celular precisa estar online, e o WhatsApp só devolve mensagens **anteriores** à última registrada. |
| A mesma mensagem aparece duas vezes | Não deve: cada id é processado uma vez só, mesmo chegando ao vivo, por `append` e pelo histórico. |
| Erro ao responder: "só respondo mensagens de até 12 h" | Proteção contra respostas atrasadas. Ajuste em `RESPONDER_ATE_HORAS`. |
| "O programa já está rodando" | Há outra cópia aberta (duas conexões da mesma conta derrubam uma à outra). Use a que está aberta ou feche-a. |
| `npm` não roda no PowerShell ("execução de scripts desabilitada") | Use `npm.cmd start` ou `node src/supervisor.js`. |

## Privacidade

Tudo fica no seu computador:
- `auth_whatsapp/`: a sessão. **Quem tiver essa pasta acessa a sua conta.**
- `mensagens.json`: o registro de mensagens.
- `midias/`: as mídias baixadas.
- `logs/`: os logs, mantidos por 14 dias.

Nada disso vai para o Git (veja `.gitignore`). Os dados só saem do computador para os webhooks que **você** configurar.

## Estrutura

```
src/
  whatsapp/
    conexao.js      socket, QR, reconexão, estado
    normalizar.js   mensagem do Baileys -> formato padrão
    mencoes.js      detecta menção (@, resposta, nome)
    midia.js        download de mídia sob demanda
    enviar.js       envio com atraso e limite por grupo
    recuperar.js    pedido de histórico ao celular
  eventos.js        barramento de eventos
  registro.js       mensagens.json
  integracoes/      index.js (carregador), webhook.js, exemplo.js
  api/servidor.js   API, SSE e interface (api/public)
  logs.js           captura dos logs
  supervisor.js     vigia (npm start)
  config.js         leitura do .env
  tipos.js          contrato público (JSDoc)
  index.js          liga tudo
test/               npm test
```

## Testes

```powershell
npm test
```

Os testes cobrem a detecção de menções, a normalização das mensagens, o isolamento entre integrações, os webhooks (assinatura e novas tentativas) e a API (segurança, rotas e SSE). Eles não precisam de WhatsApp conectado.

## Licença

MIT
