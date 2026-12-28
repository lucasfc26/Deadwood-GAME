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
| Porta do jogo no servidor | `8095` |
| Endereço para jogar | vazio: a loja monta `https://games.maselcorp.com.br/deadwood/` |
| Versão | `0.1.0` |
| Cor da luz | `#d98a32` |
| Multiplayer, Permite reconexão | ligados |

Guarde o `clientId` e o `clientSecret`, coloque o jogo no ar ([DEPLOY.md](DEPLOY.md)) e só então mude a situação para **Publicado**.

Conquistas, estatísticas, itens à venda e tamanho das partidas chegam à loja sozinhos: o servidor envia
`apps/server/src/platform/catalogue.ts`, montado a partir de `packages/game-data`, até 30 s depois de ligar. Conquista ou item
novo aparece lá no próximo deploy. `infrastructure/masel/catalog.sql` e `tools/store-catalog.mjs` faziam isso à mão e não são
mais necessários.

## Itens

Para contas da loja, quem diz o que o jogador tem é o inventário da loja. Lá ele vende, troca e dá itens de presente.

- Uma compra com dólares de Deadwood grava o item aqui com um `deliveryId` e entrega um exemplar em `/inventory/grant`. Com a loja
  fora do ar, o jogador já usa o item e a entrega é repetida depois, com o mesmo identificador: nunca sai em dobro.
- O servidor relê `/inventory/:userId` ao entrar, ao abrir perfil, loja ou personagem e ao entrar em uma sala, no máximo a cada
  5 s. Item vendido sai do jogo e do corpo do personagem; item comprado no mercado aparece.
- Durante uma partida a roupa não muda.
- Sem resposta da loja em 2,5 s, vale a última cópia. As entregas pendentes não somam esperas: a primeira sem resposta encerra a
  tentativa.
- Visitantes e contas próprias continuam só com o inventário local.
- Os itens grátis não vão para a loja: todos já os têm.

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
- As conquistas usam as chaves de `ACHIEVEMENTS` em `packages/game-data/src/progression.ts`.
- Contas de visitante e contas próprias do DEADWOOD nunca são enviadas.

## Ainda sem contrato na plataforma

Amigos e convites não têm rota em `/integration`. Convites funcionam pelo código da sala.

## Testes

`apps/server/test/auth.test.ts` cobre a troca do token, a ordem dos relatórios e a repetição após queda, com a plataforma
simulada. Em 28/12/2026 o caminho inteiro foi exercitado contra a API real da loja, em um banco descartável (`DEPLOY.md`,
"Estado").

**Limitação da loja:** ela responde 400 a `/sessions/reconnect`. A volta só vale para a sessão que ela cria com a partida, e o
identificador dessa sessão não é informado ao jogo. O jogador volta normalmente ao DEADWOOD; só o registro da loja fica como
desconectado até a janela expirar.
