#!/usr/bin/env node
/**
 * Writes infrastructure/masel/catalog.sql: the achievements and statistics that the store must know before it accepts
 * them, and the size of a match, without which it refuses the second player. The store has no screen for this, so the file runs once in its database. Run again after changing achievements.
 *   pnpm build:packages && node tools/store-catalog.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { ACHIEVEMENTS, CONTENT_PT_BR } from '../packages/game-data/dist/index.js';

const quote = (s) => `'${s.replaceAll("'", "''")}'`;
const text = (key) => {
  const value = CONTENT_PT_BR[key];
  if (!value) throw new Error(`missing text: ${key}`);
  return quote(value);
};
// Keys sent by apps/server/src/platform/maselcorp.platform.ts.
const STATISTICS = { deadwood_matches: 'Partidas', deadwood_wins: 'Vitórias', deadwood_days_survived: 'Dias sobrevividos' };

const achievements = ACHIEVEMENTS.map((a) => `  (${quote(a.id)}, ${text(a.nameKey)}, ${text(a.descKey)})`).join(',\n');
const statistics = Object.entries(STATISTICS).map(([key, label]) => `  (${quote(key)}, ${quote(label)})`).join(',\n');

const sql = `-- Gerado por tools/store-catalog.mjs. Não edite.
-- Tamanho das partidas, conquistas e estatísticas do DEADWOOD no banco da loja. Pode rodar mais de uma vez.
-- Rode depois de criar o jogo na loja com o endereço (slug) "deadwood": docs/PLATFORM_INTEGRATION.md.
BEGIN;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Game" WHERE slug = 'deadwood') THEN
    RAISE EXCEPTION 'Crie antes o jogo com o slug deadwood na loja';
  END IF;
END $$;

-- O cadastro da loja deixa o limite em 1, e ela recusaria o segundo jogador de cada partida.
UPDATE "Game" SET "minPlayers" = 4, "maxPlayers" = 12 WHERE slug = 'deadwood';

INSERT INTO "Achievement" (id, "gameId", key, name, description)
SELECT gen_random_uuid(), g.id, v.key, v.name, v.description
FROM "Game" g, (VALUES
${achievements}
) AS v(key, name, description)
WHERE g.slug = 'deadwood'
ON CONFLICT ("gameId", key) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description;

INSERT INTO "StatisticDefinition" (id, "gameId", key, label)
SELECT gen_random_uuid(), g.id, v.key, v.label
FROM "Game" g, (VALUES
${statistics}
) AS v(key, label)
WHERE g.slug = 'deadwood'
ON CONFLICT ("gameId", key) DO UPDATE SET label = EXCLUDED.label;
COMMIT;
`;
const dir = new URL('../infrastructure/masel/', import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL('catalog.sql', dir), sql);
console.log(`infrastructure/masel/catalog.sql: ${ACHIEVEMENTS.length} achievements, ${Object.keys(STATISTICS).length} statistics`);
