# Integração com a MaselCorp Games

Opcional e isolada em `apps/server/src/platform`. O resto do servidor só conhece a interface `Platform` (`platform.ts`); sem
credenciais, vale a implementação vazia e o jogo funciona sozinho.

Contrato conferido em `MaselGames/docs/integration.md`, `packages/sdk-server` e `apps/api/src/integration`. O cliente HTTP é
próprio porque o SDK não tem tempo limite, e aqui nenhuma chamada pode prender uma partida.

## Configuração

No `.env` do DEADWOOD, as três juntas (o servidor recusa configuração pela metade):

```
MASEL_API_URL=https://games.maselcorp.com.br/api/v1
MASEL_CLIENT_ID=
MASEL_CLIENT_SECRET=
```

`docker-compose.masel.yml` liga também `MASEL_REQUIRED=1`: visitantes e contas próprias ficam desligados, e quem abre o endereço
sem vir da loja vê um botão que leva a ela.

## Cadastro na loja

Em **Administração > Novo jogo**:

| Campo | Valor |
|---|---|
| Nome | DEADWOOD |
| Endereço (slug) | `deadwood` |
| Chamada | Uma cidade pequena. Doze pessoas. Ninguém conta tudo. |
| Descrição | Dedução social no Velho Oeste para 4 a 12 jogadores. Cada um recebe um ofício secreto: a Cidade quer justiça, o Bando quer silêncio e os Neutros têm planos próprios. De dia, siga pistas, converse e confira álibis. À noite, cuidado com quem anda ao seu lado. Na delegacia, a cidade vota, e quem for condenado vai para a cela. A cidade é diferente a cada partida, e bots completam a sala. |
| Gênero | Dedução social |
| Preço | 0 |
| Capa vertical | `build/deadwood-capa.png` |
| Cenário | `build/deadwood-cenario.png` |
| Jogo para Windows | vazio: joga-se no navegador |
| Endereço para jogar | `https://games.maselcorp.com.br/deadwood/` (com a barra no fim) |
| Versão | `0.1.0` |
| Cor da luz | `#d98a32` |
| Multiplayer, Permite reconexão | ligados |

Guarde o `clientId` e o `clientSecret`, coloque o jogo no ar ([DEPLOY.md](DEPLOY.md)) e só então mude a situação para **Publicado**.

A loja recusa conquistas que não conhece e deixa o limite do jogo em 1 pessoa; não há tela para mudar isso. Rode uma vez, na
pasta da loja, depois de criar o jogo:

```bash
docker compose -f docker-compose.prod.yml exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1' \
  < /apps/Deadwood/infrastructure/masel/catalog.sql
```

O arquivo sai de `tools/store-catalog.mjs`; gere-o de novo se mudar as conquistas.

## Entrada

1. A plataforma abre `https://games.maselcorp.com.br/deadwood/?launchToken=...`.
2. A página envia o token a `POST /api/auth/platform` e o remove da barra de endereço.
3. O servidor valida em `POST /integration/auth/validate`, com as credenciais nos cabeçalhos `x-masel-client-*`.
4. O `userId` da plataforma vira `User.platformId`: a mesma pessoa cai sempre na mesma conta. O nome acompanha o da plataforma.

O token vale 5 min na plataforma; aqui deixa de valer 20 s após o primeiro uso, já que viaja em uma URL. Os logs do Nginx e do
servidor não registram a query string. Falhas: `auth.invalid_launch_token`, `auth.launch_token_used`,
`auth.platform_unavailable`, `auth.platform_disabled`, `auth.platform_only` (tentativa de entrar sem a loja).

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
- As conquistas usam as chaves de `ACHIEVEMENTS` em `packages/game-data/src/progression.ts`. Enquanto não existirem na loja, a
  resposta é 404, registrada no log e ignorada.
- Contas de visitante e contas próprias do DEADWOOD nunca são enviadas.

## Ainda sem contrato na plataforma

Amigos, convites e compartilhamento de cosméticos não têm rota em `/integration`. Convites funcionam pelo código da sala.

## Testes

`apps/server/test/auth.test.ts` cobre a troca do token, a ordem dos relatórios e a repetição após queda, com a plataforma
simulada. Em 28/12/2026 o caminho inteiro foi exercitado contra a API real da loja, em um banco descartável (`DEPLOY.md`,
"Estado").

**Limitação da loja:** ela responde 400 a `/sessions/reconnect`. A volta só vale para a sessão que ela cria com a partida, e o
identificador dessa sessão não é informado ao jogo. O jogador volta normalmente ao DEADWOOD; só o registro da loja fica como
desconectado até a janela expirar.
