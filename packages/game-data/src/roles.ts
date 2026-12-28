import type { AbilityDef, AbilityPhase, AnimId, EffectSpec, FactionId, RoleDef, RoleId, TargetKind } from '@deadwood/shared';

/**
 * Roles are pure data. `effects[].type` names a handler of game-core's registry; every number that matters for
 * balance lives here.
 *
 * Priorities: 10 protections, 20 manipulations, 40 attacks, 45 delayed deaths, 60 information.
 */
interface AbilityInput {
  id: string;
  icon: string;
  phases: AbilityPhase[];
  target: TargetKind;
  range?: number | null;
  allowSelf?: boolean;
  allowAllies?: boolean;
  los?: boolean;
  castMs: number;
  cooldownMs?: number;
  perPhase?: number | null;
  perMatch?: number | null;
  resolution?: 'instant' | 'dawn';
  priority: number;
  anim: AnimId;
  noise?: number;
  effects: EffectSpec[];
}

const ability = (a: AbilityInput): AbilityDef => ({
  id: a.id,
  nameKey: `ability.${a.id}.name`,
  descKey: `ability.${a.id}.desc`,
  icon: a.icon,
  phases: a.phases,
  target: a.target,
  targetRules: {
    range: a.range ?? null,
    allowSelf: a.allowSelf ?? false,
    allowAllies: a.allowAllies ?? true,
    requiresLineOfSight: a.los ?? (a.range !== undefined && a.range !== null && a.target !== 'place'),
  },
  castMs: a.castMs,
  cooldownMs: a.cooldownMs ?? 0,
  usesPerPhase: a.perPhase === undefined ? 1 : a.perPhase,
  usesPerMatch: a.perMatch ?? null,
  resolution: a.resolution ?? 'instant',
  priority: a.priority,
  anim: a.anim,
  noise: a.noise ?? 0,
  effects: a.effects,
});

interface RoleInput {
  id: RoleId;
  faction: FactionId;
  icon: string;
  color: string;
  abilities: AbilityDef[];
  win: RoleDef['win'];
  unique?: boolean;
  weight?: number;
  tags?: string[];
}
const role = (r: RoleInput): RoleDef => ({
  id: r.id,
  faction: r.faction,
  nameKey: `role.${r.id}.name`,
  descKey: `role.${r.id}.desc`,
  tipKey: `role.${r.id}.tip`,
  icon: r.icon,
  color: r.color,
  abilities: r.abilities,
  win: r.win,
  unique: r.unique ?? true,
  weight: r.weight ?? 10,
  tags: r.tags ?? [],
});

const TOWN_WIN = { type: 'faction' };
const GANG_WIN = { type: 'faction' };
const BOTH: AbilityPhase[] = ['DAY', 'NIGHT'];
const NIGHT: AbilityPhase[] = ['NIGHT'];

/**
 * Tags read by the engine (never role ids):
 * - killing: can attack; the gang always gets at least one.
 * - lockpick: opens the vault and slips handcuffs sooner.
 * - tracker: sees older footprints than anybody else.
 * - shady: neutral whose behaviour looks suspicious to a reading.
 */
export const ROLES: readonly RoleDef[] = [
  // ------------------------------------------------------------------ town
  role({
    id: 'sheriff', faction: 'TOWN', icon: 'star', color: '#d4ad71', weight: 16, win: TOWN_WIN, tags: ['info'],
    abilities: [ability({
      id: 'read_suspect', icon: 'eye', phases: NIGHT, target: 'player', range: 3.5, castMs: 2500, resolution: 'dawn', priority: 60,
      anim: 'inspect', effects: [{ type: 'read_behaviour', params: { outlaw: 0.6, shady: 0.42, neutral: 0.25, town: 0.18, noise: 0.3, suspicious: 0.55, calm: 0.33 } }],
    })],
  }),
  role({
    id: 'deputy', faction: 'TOWN', icon: 'handcuffs', color: '#8fa6c4', win: TOWN_WIN, tags: ['control'],
    abilities: [ability({
      id: 'handcuff', icon: 'handcuffs', phases: NIGHT, target: 'player', range: 2, castMs: 1400, perPhase: 1, perMatch: 4, priority: 20,
      anim: 'hit', noise: 4, effects: [{ type: 'detain', params: { ms: 35000, lockpickFactor: 0.5 } }],
    })],
  }),
  role({
    id: 'doctor', faction: 'TOWN', icon: 'medkit', color: '#c9ddd2', weight: 16, unique: false, win: TOWN_WIN, tags: ['protect'],
    abilities: [
      ability({
        id: 'night_watch', icon: 'shield', phases: NIGHT, target: 'player', range: 2.5, allowSelf: true, castMs: 2000, priority: 10,
        anim: 'interact', effects: [{ type: 'protect', params: { charges: 1, selfUses: 1, noRepeat: true, status: 'none' } }],
      }),
      ability({
        id: 'antidote', icon: 'bottle', phases: BOTH, target: 'player', range: 2, allowSelf: true, castMs: 2500, perMatch: 2, priority: 10,
        anim: 'interact', effects: [{ type: 'cure' }],
      }),
    ],
  }),
  role({
    id: 'detective', faction: 'TOWN', icon: 'magnifier', color: '#a98f6b', weight: 14, unique: false, win: TOWN_WIN, tags: ['info'],
    abilities: [
      ability({
        id: 'inspect_scene', icon: 'magnifier', phases: BOTH, target: 'body', range: 2.2, castMs: 4000, perPhase: 2, priority: 60,
        anim: 'inspect', effects: [{ type: 'investigate_scene', params: { clues: 2 } }],
      }),
      ability({
        id: 'authenticate', icon: 'paper', phases: BOTH, target: 'evidence', castMs: 3000, perPhase: 1, priority: 60,
        anim: 'inspect', effects: [{ type: 'authenticate', params: { accuracy: 0.85 } }],
      }),
    ],
  }),
  role({
    id: 'undertaker', faction: 'TOWN', icon: 'coffin', color: '#6f665f', win: TOWN_WIN, tags: ['info'],
    abilities: [ability({
      id: 'autopsy', icon: 'bone', phases: BOTH, target: 'body', range: 2.2, castMs: 4500, perPhase: 2, priority: 60,
      anim: 'inspect', effects: [{ type: 'autopsy' }],
    })],
  }),
  role({
    id: 'watchman', faction: 'TOWN', icon: 'lantern', color: '#d99a4e', unique: false, win: TOWN_WIN, tags: ['info'],
    abilities: [ability({
      id: 'stakeout', icon: 'lantern', phases: NIGHT, target: 'place', range: 12, castMs: 1000, resolution: 'dawn', priority: 60,
      anim: 'inspect', effects: [{ type: 'stakeout', params: { entries: 4, mistake: 0.15 } }],
    })],
  }),
  role({
    id: 'hunter', faction: 'TOWN', icon: 'boot', color: '#71836b', unique: false, win: TOWN_WIN, tags: ['info', 'tracker'],
    abilities: [
      ability({
        id: 'read_tracks', icon: 'boot', phases: BOTH, target: 'none', castMs: 2500, cooldownMs: 15000, perPhase: 3, priority: 60,
        anim: 'inspect', effects: [{ type: 'read_tracks', params: { radius: 6 } }],
      }),
      ability({
        id: 'measure_boots', icon: 'ruler', phases: BOTH, target: 'player', range: 2.2, castMs: 1500, cooldownMs: 10000, perPhase: 2, priority: 60,
        anim: 'inspect', effects: [{ type: 'measure_boots' }],
      }),
    ],
  }),
  role({
    id: 'bartender', faction: 'TOWN', icon: 'mug', color: '#b0652b', unique: false, win: TOWN_WIN, tags: ['info'],
    abilities: [ability({
      id: 'house_rumors', icon: 'mug', phases: BOTH, target: 'place', range: null, castMs: 1500, resolution: 'dawn', priority: 60,
      anim: 'talk', effects: [{ type: 'house_rumors', params: { names: 3, mistake: 0.25 } }],
    })],
  }),
  role({
    id: 'priest', faction: 'TOWN', icon: 'cross', color: '#e8d8b8', win: TOWN_WIN, tags: ['protect'],
    abilities: [ability({
      id: 'blessing', icon: 'cross', phases: BOTH, target: 'player', range: 3, allowSelf: true, castMs: 2000, priority: 10,
      anim: 'talk', effects: [{ type: 'bless' }],
    })],
  }),
  role({
    id: 'postman', faction: 'TOWN', icon: 'letter', color: '#6c7f9b', unique: false, win: TOWN_WIN, tags: ['info'],
    abilities: [
      ability({
        id: 'anonymous_letter', icon: 'letter', phases: BOTH, target: 'player_text', range: null, castMs: 1200, perPhase: 1, priority: 30,
        anim: 'interact', effects: [{ type: 'deliver_letter' }],
      }),
      ability({
        id: 'doorstep_check', icon: 'door', phases: NIGHT, target: 'place', range: 4, castMs: 1500, cooldownMs: 12000, perPhase: 2, priority: 60,
        anim: 'open_door', effects: [{ type: 'count_inside' }],
      }),
    ],
  }),

  // ------------------------------------------------------------------ gang
  role({
    id: 'bandit', faction: 'GANG', icon: 'knife', color: '#8d3832', weight: 18, win: GANG_WIN, tags: ['killing'],
    abilities: [ability({
      id: 'murder', icon: 'knife', phases: NIGHT, target: 'player', range: 1.6, allowAllies: false, castMs: 1100, perPhase: 1, priority: 40,
      anim: 'hit', noise: 6, effects: [{ type: 'attack', params: { weapon: 'knife', graceMs: 10000 } }],
    })],
  }),
  role({
    id: 'forger', faction: 'GANG', icon: 'quill', color: '#6b3f7a', weight: 14, win: GANG_WIN, tags: ['deceive'],
    abilities: [
      ability({
        id: 'tamper', icon: 'quill', phases: BOTH, target: 'evidence', castMs: 3500, perPhase: 1, priority: 20,
        anim: 'inspect', effects: [{ type: 'tamper_evidence' }],
      }),
      ability({
        id: 'frame', icon: 'mask', phases: NIGHT, target: 'player', range: 3, allowAllies: false, castMs: 2000, priority: 20,
        anim: 'suspicious', effects: [{ type: 'frame', params: { manipulation: true, suspicion: 0.6 } }],
      }),
    ],
  }),
  role({
    id: 'thief', faction: 'GANG', icon: 'sack', color: '#5a5049', unique: false, win: GANG_WIN, tags: ['lockpick', 'deceive'],
    abilities: [
      ability({
        id: 'pickpocket', icon: 'hand', phases: BOTH, target: 'player', range: 1.6, allowAllies: false, castMs: 1300, priority: 20,
        anim: 'suspicious', effects: [{ type: 'steal', params: { manipulation: true, noticeMs: 20000 } }],
      }),
      ability({
        id: 'burgle', icon: 'sack', phases: NIGHT, target: 'place', range: 1.5, castMs: 4000, perPhase: 1, priority: 20,
        anim: 'interact', noise: 5, effects: [{ type: 'burgle', params: { dollars: 12 } }],
      }),
    ],
  }),
  role({
    id: 'spy', faction: 'GANG', icon: 'spyglass', color: '#46597a', win: GANG_WIN, tags: ['info'],
    abilities: [ability({
      id: 'tail', icon: 'spyglass', phases: NIGHT, target: 'player', range: 9, allowAllies: false, castMs: 900, priority: 20,
      anim: 'suspicious', effects: [{ type: 'tail', params: { manipulation: true, radius: 14 } }],
    })],
  }),
  role({
    id: 'poisoner', faction: 'GANG', icon: 'vial', color: '#7c8a3c', win: GANG_WIN, tags: ['killing'],
    abilities: [ability({
      id: 'poison', icon: 'vial', phases: BOTH, target: 'player', range: 1.7, allowAllies: false, castMs: 1300, cooldownMs: 60000, perPhase: 1,
      perMatch: 2, resolution: 'dawn', priority: 45, anim: 'interact', effects: [{ type: 'poison', params: { dawnsToDeath: 1 } }],
    })],
  }),
  role({
    id: 'gunslinger', faction: 'GANG', icon: 'revolver', color: '#3b4356', win: GANG_WIN, tags: ['killing'],
    abilities: [ability({
      id: 'long_shot', icon: 'revolver', phases: NIGHT, target: 'player', range: 6.5, allowAllies: false, castMs: 1700, perPhase: 1, perMatch: 2,
      priority: 40, anim: 'suspicious', noise: 45, effects: [{ type: 'attack', params: { weapon: 'gun', graceMs: 12000, minRound: 2 } }],
    })],
  }),
  role({
    id: 'smuggler', faction: 'GANG', icon: 'crate', color: '#8a583b', unique: false, win: GANG_WIN, tags: ['lockpick', 'deceive'],
    abilities: [
      ability({
        id: 'haul_body', icon: 'crate', phases: BOTH, target: 'body', range: 1.8, castMs: 1500, perPhase: 3, priority: 20,
        anim: 'carry', effects: [{ type: 'carry_body', params: { ms: 40000 } }],
      }),
      ability({
        id: 'drop_body', icon: 'drop', phases: BOTH, target: 'none', castMs: 0, perPhase: null, priority: 20,
        anim: 'interact', effects: [{ type: 'drop_body' }],
      }),
      ability({
        id: 'clean_scene', icon: 'broom', phases: BOTH, target: 'none', castMs: 3000, perPhase: 1, priority: 20,
        anim: 'interact', effects: [{ type: 'clean_scene', params: { radius: 5 } }],
      }),
    ],
  }),

  // ------------------------------------------------------------------ neutral
  role({
    id: 'gambler', faction: 'NEUTRAL', icon: 'dice', color: '#2f6b4f', unique: false, win: { type: 'survive_to_end' }, tags: [],
    abilities: [ability({
      id: 'ace_sleeve', icon: 'cards', phases: NIGHT, target: 'none', castMs: 1000, perPhase: 1, perMatch: 3, priority: 10,
      anim: 'interact', effects: [{ type: 'protect', params: { charges: 1, chance: 0.6, status: 'none' } }],
    })],
  }),
  role({
    id: 'hired_gun', faction: 'NEUTRAL', icon: 'crosshair', color: '#29231f', win: { type: 'kill_target' }, tags: ['shady', 'killing'],
    abilities: [ability({
      id: 'contract', icon: 'crosshair', phases: NIGHT, target: 'player', range: 1.8, castMs: 1500, perPhase: 1, perMatch: 2, priority: 40,
      anim: 'hit', noise: 8, effects: [{ type: 'attack', params: { weapon: 'gun', onlyObjective: true, graceMs: 10000, minRound: 2 } }],
    })],
  }),
  role({
    id: 'bounty_hunter', faction: 'NEUTRAL', icon: 'poster', color: '#c58b55', win: { type: 'capture_target' }, tags: ['info'],
    abilities: [ability({
      id: 'capture', icon: 'lasso', phases: BOTH, target: 'player', range: 1.8, castMs: 2500, cooldownMs: 30000, perPhase: 1, perMatch: 3, priority: 30,
      anim: 'hit', noise: 5, effects: [{ type: 'capture', params: { ms: 20000 } }],
    })],
  }),
  role({
    id: 'con_artist', faction: 'NEUTRAL', icon: 'mask', color: '#a33a22', win: { type: 'fool_voters', params: { votes: 2 } }, tags: ['shady', 'deceive'],
    abilities: [ability({
      id: 'whisper', icon: 'whisper', phases: BOTH, target: 'two_players', range: 3, castMs: 2000, perPhase: 1, priority: 20,
      anim: 'talk', effects: [{ type: 'spread_rumor', params: { manipulation: true } }],
    })],
  }),
  role({
    id: 'survivor', faction: 'NEUTRAL', icon: 'cactus', color: '#71836b', unique: false, win: { type: 'survive_rounds', params: { rounds: 4, roundsSmall: 3 } }, tags: [],
    abilities: [ability({
      id: 'hunker_down', icon: 'vest', phases: NIGHT, target: 'none', castMs: 1200, perPhase: 1, perMatch: 2, priority: 10,
      anim: 'interact', effects: [{ type: 'protect', params: { charges: 1, status: 'protected' } }],
    })],
  }),
  role({
    id: 'grave_robber', faction: 'NEUTRAL', icon: 'shovel', color: '#4a2f1f', win: { type: 'collect_relics', params: { count: 2, minPlayers: 6 } }, tags: ['shady'],
    abilities: [ability({
      id: 'plunder', icon: 'shovel', phases: BOTH, target: 'body', range: 2, castMs: 3500, perPhase: 2, priority: 30,
      anim: 'interact', effects: [{ type: 'take_relic' }],
    })],
  }),
];

export const ROLES_BY_ID: Readonly<Record<RoleId, RoleDef>> = Object.fromEntries(ROLES.map((r) => [r.id, r])) as Record<RoleId, RoleDef>;

export const ABILITIES_BY_ID: ReadonlyMap<string, AbilityDef> = new Map(ROLES.flatMap((r) => r.abilities.map((a) => [a.id, a] as const)));

export const rolesOf = (faction: FactionId): RoleDef[] => ROLES.filter((r) => r.faction === faction);
