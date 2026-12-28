-- Gerado por tools/store-catalog.mjs. Não edite.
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
  ('newcomer', 'Recém-chegado', 'Termine a sua primeira partida. A cidade já sabe o seu nome.'),
  ('regular', 'Freguês da Casa', 'Jogue 25 partidas. O banco do canto agora é seu.'),
  ('old_timer', 'Mais Velho que o Trilho', 'Jogue 100 partidas e comece frases com "no meu tempo".'),
  ('first_win', 'Primeira Estrela', 'Vença uma partida, por mérito ou por distração alheia.'),
  ('pillar', 'Pilar da Comunidade', 'Vença 15 vezes com a Cidade.'),
  ('most_wanted', 'Procurado Vivo ou Morto', 'Vença 15 vezes com os Fora da Lei.'),
  ('lone_wolf', 'Lobo Solitário', 'Vença 10 vezes como neutro, sem dividir o mérito.'),
  ('cockroach', 'Vaso Ruim', 'Chegue com vida ao fim de 20 partidas.'),
  ('alive_and_paid', 'Vivo e Pago', 'Vença 10 partidas sem precisar de caixão.'),
  ('errand_boy', 'Pau para Toda Obra', 'Conclua 30 afazeres. Alguém precisa manter esta cidade funcionando.'),
  ('good_eye', 'Bom de Mira, Bom de Voto', 'Vote 25 vezes na condenação de um fora da lei.'),
  ('bloodhound', 'Faro Fino', 'Acuse formalmente 10 foras da lei que acabaram condenados.'),
  ('craftsman', 'Mestre do Ofício', 'Use habilidades com sucesso 60 vezes.'),
  ('professional', 'Serviço Completo', 'Cumpra 20 objetivos de função.'),
  ('crowded', 'Casa Cheia', 'Jogue 5 partidas com doze pessoas.'),
  ('thousand_faces', 'Mil Caras', 'Jogue com todas as 23 funções.'),
  ('local_legend', 'Lenda Local', 'Alcance o nível 20. Já existe uma canção sobre você; é péssima.'),
  ('tycoon', 'Barão da Prata', 'Junte 2000 dólares em partidas.')
) AS v(key, name, description)
WHERE g.slug = 'deadwood'
ON CONFLICT ("gameId", key) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description;

INSERT INTO "StatisticDefinition" (id, "gameId", key, label)
SELECT gen_random_uuid(), g.id, v.key, v.label
FROM "Game" g, (VALUES
  ('deadwood_matches', 'Partidas'),
  ('deadwood_wins', 'Vitórias'),
  ('deadwood_days_survived', 'Dias sobrevividos')
) AS v(key, label)
WHERE g.slug = 'deadwood'
ON CONFLICT ("gameId", key) DO UPDATE SET label = EXCLUDED.label;
COMMIT;
