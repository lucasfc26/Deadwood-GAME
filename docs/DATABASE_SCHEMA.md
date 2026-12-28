# Banco de dados

PostgreSQL 17 com Prisma. Esquema em `apps/server/prisma/schema.prisma`, migrações em `apps/server/prisma/migrations`.

## O que fica onde

| Dado | Lugar |
|---|---|
| Contas, perfil, inventário, estatísticas, conquistas, histórico, auditoria | PostgreSQL |
| Sessões, tokens de socket, contadores de tentativas | Redis, com expiração |
| Salas e partidas em andamento | memória do processo |

Nada é gravado durante a partida, muito menos posições. O registro inteiro entra no fim, em uma transação.

## Modelos

- **Contas**: `User` (nome de usuário único sem diferenciar maiúsculas, por `usernameKey`; `platformId` liga à MaselCorp Games),
  `PlayerProfile` (xp total, dólares, aparência), `PlayerInventory` (itens comprados e preço pago).
- **Catálogo**, espelho de `packages/game-data`: `Cosmetic`, `Role`, `Faction`, `Achievement`. Itens retirados ficam com
  `active = false`, porque alguém pode tê-los.
- **Progressão**: `PlayerAchievement`, `PlayerChallenge` (por dia, no fuso de São Paulo), `PlayerStatistics` (por função; totais e
  números por facção são somas).
- **Partidas**: `Match`, `MatchPlayer`, `MatchRole`, `MatchStatistics`, `GameEvent` (momentos da tela "A Verdade"), `Evidence`,
  `MatchAudit` (trilha completa, só administradores; inclui o texto dos chats).

`PlayerAchievement`, `PlayerChallenge` e `MatchAudit` são acréscimos aos modelos do roadmap.

## Decisões

- **O nível não é gravado.** Deriva do xp por `levelForXp`, então a curva pode mudar sem migração.
- **Gravação idempotente.** O id da partida nasce no servidor quando ela começa. Uma nova tentativa encontra o `Match` e não paga
  de novo. Com o banco fora do ar, a fila tenta por cerca de duas horas; ela vive na memória, então um processo que caia nesse
  intervalo perde as partidas pendentes.
- **Prêmios na mesma transação.** Xp, dólares, conquistas e desafios saem de uma função pura (`progression.ts`) aplicada com as
  linhas de perfil travadas em ordem fixa, o que evita impasse entre partidas que terminam juntas.
- **Compra em um único comando SQL.** Débito condicional e entrega juntos: não há como gastar o mesmo dólar duas vezes.
- **Segredos à parte.** Funções ficam em `MatchRole`, seeds em `Match`, tudo escrito só depois do fim. Para um usuário de leitura
  (BI, por exemplo), não conceda `MatchRole`, `MatchAudit`, `User.passwordHash` nem `Match.secretSeed`.
- **Apagar uma conta** (`DELETE FROM "User"`) leva perfil, inventário e progresso; as partidas dos outros permanecem, com
  `MatchPlayer.userId` nulo.

## Índices

Além das chaves: partidas por data e por modo, `MatchPlayer (userId, matchId)` para o histórico, `GameEvent (matchId, t)`,
`MatchAudit (matchId, seq)` único para paginação e `(matchId, type)` para investigação, `PlayerProfile (xp)` para classificações.

## Comandos

```bash
pnpm docker:up                                        # PostgreSQL 5433 e Redis 6380
pnpm --filter @deadwood/server run prisma:deploy      # aplica as migrações
pnpm --filter @deadwood/server run prisma:seed        # catálogo (o servidor também sincroniza ao iniciar)
pnpm db:migrate                                       # cria uma migração depois de editar o esquema
```

`DATABASE_URL` vem do ambiente ou do `.env` da raiz. Sem ela, o servidor usa memória e avisa no log.
