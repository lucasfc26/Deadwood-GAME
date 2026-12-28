# Guia da equipe

O roadmap original está em `Roadmad.md.txt`; as referências de arte, em `Arte/`. Ambos são somente leitura.

## Donos de cada pasta

| Frente | Pastas (só esta frente escreve nelas) | Documentos |
|---|---|---|
| Mundo | `packages/game-core/src/world` | `docs/WORLD_GENERATION.md` |
| Regras | `packages/game-core/src/match`, `packages/game-data` (exceto `cosmetics.ts`) | `docs/GAME_RULES.md`, `docs/ROLES_AND_ABILITIES.md`, `docs/GAME_DESIGN.md` |
| Servidor | `apps/server`, `infrastructure`, `docker-compose*.yml`, `.env.example`, `tools/bots` | `docs/DATABASE_SCHEMA.md`, `docs/NETWORK_PROTOCOL.md`, `docs/DEPLOY.md`, `docs/PLATFORM_INTEGRATION.md` |
| Arte | `apps/client/src/art` | `docs/ART_DIRECTION.md` |
| Render | `apps/client/src/game` | - |
| Interface | `apps/client/src/{ui,net,state,i18n}`, `apps/client/src/main.tsx` | - |
| Áudio | `apps/client/src/audio` | - |

Contratos compartilhados: `packages/shared`, `packages/protocol`, `packages/game-core/src/contracts.ts`,
`packages/game-data/src/cosmetics.ts`, `apps/client/src/contracts.ts`. Acréscimos opcionais são permitidos quando
indispensáveis e devem constar no relatório final; não renomeie nem remova nada.

## Regras

1. O servidor é a única fonte da verdade. O cliente envia intenções.
2. Nenhum segredo sai do motor para quem não pode saber: `Outbound.to` e `Snapshot` são filtrados por jogador.
3. Aleatoriedade só por `Rng` nos pacotes. Mesma seed, mesma partida.
4. Textos: o servidor envia `Msg { key, params }`. Dicionários de conteúdo ficam em `game-data`; os de interface, em `apps/client/src/i18n`.
5. TypeScript estrito, sem `any`, imports com extensão `.js` nos pacotes e no servidor. Comentários explicam o porquê.
6. Sistemas críticos têm testes (`pnpm vitest run <caminho>`).

## Portas de desenvolvimento

Cliente 5180, servidor 4100, PostgreSQL 5433, Redis 6380 (a MaselCorp Games usa 3000, 4000, 5432 e 6379).
