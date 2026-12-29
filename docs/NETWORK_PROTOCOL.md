# Protocolo de rede

Fonte da verdade: `packages/protocol/src`. Este documento explica o comportamento; os tipos e esquemas Zod estão lá.

O servidor decide tudo. O cliente envia intenções (`packages/protocol/src/client-messages.ts`) e recebe apenas o que o
seu jogador pode saber: o motor informa o destinatário de cada mensagem (`Outbound.to`) e monta um `Snapshot` por jogador.

## REST (`/api`)

| Rota | Corpo | Resposta |
|---|---|---|
| `POST /auth/register` | `RegisterBody` | `AuthResponse`. Com sessão de visitante ativa, converte o visitante e mantém o progresso |
| `POST /auth/login` | `LoginBody` | `AuthResponse` |
| `POST /auth/guest` | `GuestBody` | `AuthResponse` |
| `POST /auth/platform` | `PlatformLoginBody` | `AuthResponse` (ver `PLATFORM_INTEGRATION.md`) |
| `POST /auth/logout` | - | `{ ok: true }`; fecha também os sockets da sessão |
| `GET /auth/session` | - | `AuthResponse` com um `socketToken` novo; renova a sessão |
| `GET /profile` | - | `ProfileResponse` |
| `PUT /profile/appearance` | `Appearance` | `Me`; só aceita peças gratuitas ou compradas |
| `POST /shop/buy` | `BuyBody` | `Me`; cobrança e entrega em uma única operação |
| `GET /rooms` | - | `RoomSummary[]` (só salas públicas, até 100) |
| `GET /health`, `GET /health/ready` | - | processo vivo; dependências vivas (503 se alguma falhar) |

- Sessão: cookie `dw_session` (httpOnly, SameSite=Lax, Secure em produção), 30 dias renováveis. O mesmo valor é aceito como
  `Authorization: Bearer`. No Redis fica só o hash do token.
- Erros sempre como `{ error: Msg }`. Escritas vindas de outra origem recebem 403.
- `Me.xp` e `Me.xpForNext` são relativos ao nível atual, prontos para uma barra de progresso.
- Limites por endereço: visitante 30/min, login 20/min (e 10 por conta a cada 5 min), registro 10 a cada 10 min.

### Administração (`/api/admin`)

Só existe com `ADMIN_TOKEN` definido; exige `Authorization: Bearer <ADMIN_TOKEN>`. O Nginx não a expõe na internet.

`GET /metrics` (online, salas, partidas em andamento e tempos do loop) · `GET /rooms` · `GET /matches?limit&before` ·
`GET /matches/:id` · `GET /matches/:id/audit?after&limit`. De uma partida em andamento só saem dados públicos; funções, provas
e auditoria só existem aqui depois que ela termina.

## Socket.IO

Caminho padrão `/socket.io`, mesma origem da página.

1. **Handshake.** `auth.token` = `socketToken` (vale 5 min). Sem ele, ou vencido, vale o cookie de sessão, o que cobre as
   reconexões automáticas. Recusa: `connect_error` com `message` = `error.unauthorized`.
2. **`player:reconnect` logo após cada `connect`.** Obrigatório: até lá o socket não recebe eventos da partida. A resposta é
   `room:state` (ou `null`) e, com partida em andamento, `game:start` completo; com a partida encerrada, `game:result`.
3. **Um socket por usuário.** O novo substitui o antigo, que recebe `server:error` `session.replaced` e é fechado pelo servidor.

### Caminho de um comando

evento conhecido → limite de frequência → esquema Zod → `nonce` → handler → `Ack`

- Todo comando, exceto `player:move`, leva `nonce` e recebe `Ack`: `{ ok: true, data? }` ou `{ ok: false, error: Msg }`.
- **Repetição.** O mesmo `nonce` recebe a resposta original sem executar de novo, inclusive após reconectar (256 por usuário,
  2 min). Se o `Ack` não chegar, reenvie com o mesmo `nonce`.
- **Limites** por usuário e por evento em `apps/server/src/websocket/limits.ts`; não zeram ao reconectar. Quem insiste em
  mensagens recusadas (200 acima do tolerado) é desconectado.
- Mensagens de até 16 KB. `player:move` tem `seq` crescente; os antigos são ignorados. Leva só a direção: a velocidade é uma só.
- `PublicPlayer.cell` existe só em quem foi condenado e diz em que ponto da cela o personagem está.
- `gun:aim { angle, state: aim|fire|rest, at }` também não leva `nonce` nem recebe `Ack`. O cliente diz só para onde aponta: o tempo de mira,
  o espalhamento, o intervalo e o acerto são do servidor. `gun:reload` é um comando comum.
- O chat perde caracteres de controle, invisíveis e de inversão de direção.

### Do servidor

- `you.rest` e `ActorView.rest` dizem em que assento ou esconderijo alguém está. `ObjectiveState.at` diz onde fica o próximo
  passo da missão, só para o dono.
- **Missões:** `player:interact { targetId }` abre o trabalho (`SelfState.task { itemId, kind, title, readyAt }`) e `{ targetId, option: 'done' }` o
  entrega. O servidor recusa antes de `readyAt` (2,5 s) e exige que a pessoa não tenha saído do lugar; o minijogo em si é só do cliente.
- **Reuniões:** `body:report { bodyId }`. `trial:rest` durante a discussão quer dizer "pronto para votar" (`TrialState.ready`).
- **Sabotagem:** `sabotage:start { kind }`, só para o Bando. `SelfState.sabotage` traz a espera e o impedimento de cada uma. A crise é pública
  em `PhaseInfo.crisis`: prazo, prédios e pontos de conserto. Quem a começou não é informado.
- `PhaseInfo.clock` dá a hora da cidade no começo e no fim da etapa; `missions`, a barra da Cidade. `game:news` traz o jornal de cada reunião.
- `Snapshot.traps` lista só as armadilhas que aquele jogador pode ver. `you.carrying` diz o que ele tem nas mãos.
- `player:state`: 20 Hz, por jogador, volátil (se o cliente não acompanha, o quadro é descartado, não enfileirado).
- Os demais são confiáveis e ordenados. Acima de 2 KB são comprimidos.
- `game:start` e `game:result` são os únicos grandes.

- Tiroteios: `shootout:state` (placar e reféns) e `shootout:fall` (quem derrubou quem). `Snapshot.gun` traz a arma do próprio jogador. Quem está
  escondido não vai no quadro dos adversários.

### Salas

- Código de 5 caracteres sem `0 O 1 I L`. Senha guardada com argon2id.
- `room:create` e `room:join` devolvem `data: { code }`. Entrar em outra sala sai da atual.
- `room:team { playerId, team }` escolhe o time nos tiroteios; o líder pode mudar o de qualquer um. `room:start` recusa um time vazio.
- Só o líder: `settings`, `kick`, `transfer`, `start`, `close`, `rematch`. Expulsar só fora de partida; o expulso espera 2 min.
- `room:start` exige 4 presentes (2 nos tiroteios), todos prontos (menos o líder) e `validateSettings` sem erros. Ausentes perdem a vaga.
- `room:add_bots { count }` (1 a 11): só o líder, só no lobby. `RoomMember.isBot` os identifica; rodam no servidor, sem conexão.
- Liderança migra para o membro mais antigo conectado quando o líder sai ou fica 12 s sem conexão.
- No lobby, 45 s sem conexão liberam a vaga. Durante a partida a vaga fica guardada; o motor aplica `rules.reconnectSeconds`.
- `room:leave` durante a partida deixa o personagem na cidade; o participante volta com o código, sem senha.
- Partida sem ninguém conectado por `reconnectSeconds` é descartada, sem registro nem prêmio.
- Durante a partida o canal `lobby` fica fechado: toda conversa passa pelo motor, que sabe quem ouve quem.

### Chaves de erro emitidas pelo servidor

As do motor e de `validateSettings` estão no dicionário de `game-data`. Estas são do servidor e precisam existir na interface:

| Grupo | Chaves |
|---|---|
| Gerais | `error.internal` `error.invalid_payload {field}` `error.bad_request` `error.not_found` `error.payload_too_large` `error.origin` `error.rate_limited` `error.unauthorized` `error.empty_text` `error.chat_channel` |
| Conta | `auth.invalid_name` `auth.username_taken` `auth.invalid_credentials` `auth.launch_token_used` `auth.invalid_launch_token` `auth.platform_disabled` `auth.platform_unavailable` `auth.platform_only` |
| Loja | `shop.unknown_item` `shop.already_owned` `shop.not_enough_dollars {price}` `shop.level_too_low {level}` `shop.not_owned {item}` |
| Sala | `room.invalid_name` `room.server_full` `room.not_found` `room.password_required` `room.wrong_password` `room.kicked` `room.in_progress` `room.full` `room.not_in_room` `room.host_only` `room.not_in_lobby` `room.too_many_players {players}` `room.unknown_player` `room.player_offline` `room.not_enough_players {min}` `room.not_ready {count, names}` `room.not_finished` |
| `room:closed` | `room.kicked` `room.closed_by_host` `room.abandoned` `room.idle` |
| Partida | `match.not_running` `match.start_failed` `match.crashed` |
| `server:error` | `session.replaced` `server.restarting` `match.crashed` `error.rate_limited` |

## Medições

Partidas completas de 12 bots (`--create --count 12 --fast --observe`), bots e servidor na mesma máquina (Windows 11), em 27/12/2026.

| Medida | Memória, máquina livre | Postgres e Redis, máquina ocupada |
|---|---|---|
| Duração, rodadas | 310 s, 3 | 253 s, 3 |
| Tick do servidor: média / p95 / p99 / máx. | 1,06 / 1,41 / 1,80 / 19,4 ms | 3,56 / 8,97 / 19,7 / 142 ms |
| Recebido por cliente, média da partida | 18 KB/s | 19 KB/s |
| Noite / discussão (médias de janelas de 10 s) | 7 a 18 / 15 a 31 KB/s | 8 a 18 / 17 a 30 KB/s |
| Cliente mais pesado em uma janela | 41 KB/s | 40 KB/s |
| Intervalo entre estados: p50 / p95 | 47,5 / 63,7 ms | 47 a 49 / 63 a 98 ms |
| Estados descartados, somando os 12 clientes | 2 em 310 s | 97 em 253 s |
| Confirmação de comando, p95 | até 6 ms | até 43 ms |

O orçamento do tick é 50 ms. Os intervalos alternam entre cerca de 47 e 63 ms porque o relógio do Windows tem passos de 15,6 ms;
a média continua em 20 por segundo. "Máquina ocupada" quer dizer que outras compilações rodavam ao mesmo tempo.

O estado de cada tick sai antes dos eventos do mesmo tick. Uma mensagem volátil é descartada quando o socket ainda está
escrevendo a anterior, e na ordem inversa cada evento custava a posição daquele tick (centenas de descartes por partida).
