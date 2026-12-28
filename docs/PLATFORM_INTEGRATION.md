# Integração com a MaselCorp Games

Opcional e isolada em `apps/server/src/platform`. O resto do servidor só conhece a interface `Platform` (`platform.ts`); sem
credenciais, vale a implementação vazia e o jogo funciona sozinho.

Contrato conferido em `MaselGames/docs/integration.md`, `packages/sdk-server` e `apps/api/src/integration`. O cliente HTTP é
próprio porque o SDK não tem tempo limite, e aqui nenhuma chamada pode prender uma partida.

## Configuração

1. Na plataforma, em `/admin`, cadastre o jogo com `launchUrl` = `https://deadwood.maselcorp.com.br/`.
2. No `.env` do DEADWOOD, as três juntas (o servidor recusa configuração pela metade):

```
MASELCORP_API_URL=https://games.maselcorp.com.br/api/v1
MASELCORP_CLIENT_ID=
MASELCORP_CLIENT_SECRET=
```

## Entrada

1. A plataforma abre `https://deadwood.maselcorp.com.br/?launchToken=...`.
2. A página envia o token a `POST /api/auth/platform` e o remove da barra de endereço.
3. O servidor valida em `POST /integration/auth/validate`, com as credenciais nos cabeçalhos `x-masel-client-*`.
4. O `userId` da plataforma vira `User.platformId`: a mesma pessoa cai sempre na mesma conta. O nome acompanha o da plataforma.

O token vale 5 min na plataforma; aqui deixa de valer 20 s após o primeiro uso, já que viaja em uma URL. Os logs do Nginx e do
servidor não registram a query string. Falhas: `auth.invalid_launch_token`, `auth.launch_token_used`,
`auth.platform_unavailable`, `auth.platform_disabled`.

## O que é enviado

| Momento | Chamada |
|---|---|
| Início da partida | `/matches`, depois `/matches/players` para os demais jogadores da plataforma |
| Fim, abandono ou falha | `/matches/finish` |
| Queda e volta de um jogador | `/sessions/disconnect`, `/sessions/reconnect` |
| Partida gravada | `/statistics` (`deadwood_matches`, `deadwood_wins`, `deadwood_days_survived`) e `/achievements` |
| A cada 30 s | `/heartbeat` com o número de pessoas online |

- Tudo em uma fila em segundo plano: em ordem, 5 s de limite, até 4 tentativas com espera crescente. Erros 4xx não são repetidos.
  A fila guarda no máximo 1000 itens e se perde se o processo reiniciar.
- As estatísticas vão com `mode: "set"` e o total acumulado, então repetir um envio não duplica nada.
- As conquistas usam as chaves de `ACHIEVEMENTS` em `packages/game-data/src/progression.ts`. **Cadastre as mesmas chaves na
  plataforma**; enquanto não existirem lá, a resposta é 404, registrada no log e ignorada.
- Contas de visitante e contas próprias do DEADWOOD nunca são enviadas.

## Ainda sem contrato na plataforma

Amigos, convites e compartilhamento de cosméticos não têm rota em `/integration`. Convites funcionam pelo código da sala.

## Testes

`apps/server/test/auth.test.ts` cobre a troca do token, a ordem dos relatórios e a repetição após queda, com a plataforma
simulada. Falta validar contra uma instância real, com credenciais do painel.
