import { BEARD_STYLES, BODY_TYPES, FACE_STYLES, GAME_MODES, MAP_SIZES, HAIR_COLORS, HAIR_STYLES, MAX_TEAMS, ROLE_IDS, SABOTAGE_IDS, SKIN_TONES, TOWN_EVENT_IDS, VIEW_MODES, ZOOM } from '@deadwood/shared';
import { z } from 'zod';

/**
 * Client -> server. Clients send *intentions* only. Every message is parsed with these schemas at the gateway.
 * `nonce` makes commands idempotent: a repeated nonce from the same session is answered from cache, never re-run.
 */
const id = z.string().min(1).max(64);
const nonce = z.string().min(6).max(40);
const text = (max: number) => z.string().trim().min(1).max(max);

export const MoveInput = z.object({
  /** Strictly increasing per match; older ones are dropped. */
  seq: z.number().int().nonnegative(),
  /** World-space direction, length <= 1 (normalised by the server). */
  dx: z.number().min(-1).max(1),
  dy: z.number().min(-1).max(1),
});
export type MoveInput = z.infer<typeof MoveInput>;

/** The gun, in the shootout modes. Sent while aiming, at most once per tick, and when the trigger is let go. */
export const AimInput = z.object({
  /** World-space direction of the pointer, in radians. */
  angle: z.number().min(-7).max(7),
  /** aim: the trigger is held. fire: let go, shoot. rest: lowered without shooting. */
  state: z.enum(['aim', 'fire', 'rest']),
  /** Server time of the picture the player was looking at. The server only believes it within a fraction of a second. */
  at: z.number().nonnegative(),
});
export type AimInput = z.infer<typeof AimInput>;

/** `option` on the job of a mission: 'done' once it is finished, 'stop' to walk away from it. */
export const InteractCmd = z.object({ nonce, targetId: id, option: z.enum(['done', 'stop']).optional() });
export type InteractCmd = z.infer<typeof InteractCmd>;

export const AbilityCmd = z.object({
  nonce,
  abilityId: id,
  target: z.object({
    playerId: id.optional(),
    secondPlayerId: id.optional(),
    bodyId: id.optional(),
    evidenceId: id.optional(),
    /** Building or area id. */
    placeId: id.optional(),
    text: text(140).optional(),
  }).default({}),
});
export type AbilityCmd = z.infer<typeof AbilityCmd>;

/** Somebody found a body and calls the whole town. */
export const ReportCmd = z.object({ nonce, bodyId: id });
export type ReportCmd = z.infer<typeof ReportCmd>;
export const SabotageCmd = z.object({ nonce, kind: z.enum(SABOTAGE_IDS) });
export type SabotageCmd = z.infer<typeof SabotageCmd>;
export const AccuseCmd = z.object({ nonce, targetId: id });
export type AccuseCmd = z.infer<typeof AccuseCmd>;
/** targetId null = abstain. */
export const VoteCmd = z.object({ nonce, targetId: id.nullable() });
export type VoteCmd = z.infer<typeof VoteCmd>;
export const ShareEvidenceCmd = z.object({ nonce, evidenceId: id });
export type ShareEvidenceCmd = z.infer<typeof ShareEvidenceCmd>;
export const EmoteCmd = z.object({ nonce, cosmeticId: id });
export type EmoteCmd = z.infer<typeof EmoteCmd>;

/** near: heard within a few tiles. trial: everyone alive during the trial. gang: allies. dead: ghosts. lobby: room. */
export const CHAT_CHANNELS = ['lobby', 'near', 'trial', 'gang', 'dead'] as const;
export type ChatChannel = (typeof CHAT_CHANNELS)[number];
export const ChatCmd = z.object({ nonce, channel: z.enum(CHAT_CHANNELS), text: text(240) });
export type ChatCmd = z.infer<typeof ChatCmd>;

const cosmetic = z.string().regex(/^[a-z]+_[a-z_]+$/).max(40);
export const AppearanceSchema = z.object({
  body: z.enum(BODY_TYPES),
  skin: z.number().int().min(0).max(SKIN_TONES.length - 1),
  hairColor: z.number().int().min(0).max(HAIR_COLORS.length - 1),
  hair: z.enum(HAIR_STYLES),
  beard: z.enum(BEARD_STYLES),
  face: z.enum(FACE_STYLES),
  hat: cosmetic, shirt: cosmetic, coat: cosmetic, pants: cosmetic, boots: cosmetic,
  bandana: cosmetic, glasses: cosmetic, accessory: cosmetic,
  effect: cosmetic.optional(), victory: cosmetic.optional(), horse: cosmetic.optional(),
});

const seconds = (min: number, max: number) => z.number().int().min(min).max(max);
export const MatchSettingsSchema = z.object({
  mode: z.enum(GAME_MODES),
  maxPlayers: z.number().int().min(2).max(12),
  durations: z.object({
    preparation: seconds(5, 60), day: seconds(20, 600), night: seconds(20, 400),
    discussion: seconds(10, 400), defense: seconds(5, 60), voting: seconds(10, 120), resolution: seconds(5, 40),
  }),
  voting: z.object({
    open: z.boolean(), allowAbstain: z.boolean(), absoluteMajority: z.boolean(),
    accusationsPerPlayer: z.number().int().min(1).max(5), mandatory: z.boolean(), revealRole: z.boolean(),
    lastWords: z.boolean(), tie: z.enum(['none', 'revote']),
  }),
  rules: z.object({
    revealRoleOnDeath: z.boolean(), ghosts: z.boolean(), gangKnowsAllies: z.boolean(),
    reconnectSeconds: seconds(15, 600), maxRounds: z.number().int().min(3).max(15), killCooldown: seconds(10, 120),
  }),
  missions: z.object({ perPlayer: z.number().int().min(1).max(12), reveal: z.boolean() }),
  sabotage: z.object({ enabled: z.array(z.enum(SABOTAGE_IDS)).max(SABOTAGE_IDS.length), cooldown: seconds(15, 180), seconds: seconds(40, 180) }),
  meetings: z.object({ bells: z.number().int().min(0).max(5), cooldown: seconds(5, 120) }),
  map: z.enum(MAP_SIZES),
  camera: z.object({ view: z.enum(VIEW_MODES), zoom: z.number().min(ZOOM.MIN).max(ZOOM.MAX).nullable() }),
  composition: z.object({
    town: z.number().int().min(1).max(11), gang: z.number().int().min(1).max(5), neutral: z.number().int().min(0).max(5),
  }).nullable(),
  enabledRoles: z.array(z.enum(ROLE_IDS)).min(1).max(ROLE_IDS.length),
  certainRoles: z.partialRecord(z.enum(ROLE_IDS), z.number().int().min(1).max(11)),
  events: z.object({ enabled: z.array(z.enum(TOWN_EVENT_IDS)).max(TOWN_EVENT_IDS.length), frequency: z.number().min(0).max(1) }),
  shootout: z.object({
    teams: z.number().int().min(0).max(MAX_TEAMS).refine((n) => n !== 1), lives: z.number().int().min(1).max(20),
    magazine: z.number().int().min(1).max(12), minutes: z.number().int().min(2).max(20),
  }),
});

export const CreateRoomCmd = z.object({
  nonce, name: text(32), isPublic: z.boolean(), password: z.string().max(32).optional(), mode: z.enum(GAME_MODES),
});
export type CreateRoomCmd = z.infer<typeof CreateRoomCmd>;
export const JoinRoomCmd = z.object({
  nonce, code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{5}$/), password: z.string().max(32).optional(),
});
export type JoinRoomCmd = z.infer<typeof JoinRoomCmd>;
export const RoomSettingsCmd = z.object({ nonce, settings: MatchSettingsSchema });
export type RoomSettingsCmd = z.infer<typeof RoomSettingsCmd>;
export const RoomTargetCmd = z.object({ nonce, playerId: id });
export type RoomTargetCmd = z.infer<typeof RoomTargetCmd>;
/** Which side somebody wants to fight on; null = wherever there is room. The host may move anybody. */
export const TeamCmd = z.object({ nonce, playerId: id, team: z.number().int().min(0).max(MAX_TEAMS - 1).nullable() });
export type TeamCmd = z.infer<typeof TeamCmd>;
export const AddBotsCmd = z.object({ nonce, count: z.number().int().min(1).max(11) });
export type AddBotsCmd = z.infer<typeof AddBotsCmd>;
export const ReadyCmd = z.object({ nonce, ready: z.boolean() });
export type ReadyCmd = z.infer<typeof ReadyCmd>;
export const AppearanceCmd = z.object({ nonce, appearance: AppearanceSchema });
export type AppearanceCmd = z.infer<typeof AppearanceCmd>;
export const EmptyCmd = z.object({ nonce });
export type EmptyCmd = z.infer<typeof EmptyCmd>;

/** Event name -> payload schema. All but player:move and gun:aim are acknowledged with an `Ack`. */
export const CLIENT_EVENTS = {
  'player:move': MoveInput,
  'gun:aim': AimInput,
  'gun:reload': EmptyCmd,
  'player:interact': InteractCmd,
  'player:emote': EmoteCmd,
  /** Ask for full state after a page load. The server answers with room:state and, if a match is on, game:start. */
  'player:reconnect': EmptyCmd,
  'ability:use': AbilityCmd,
  'body:report': ReportCmd,
  /** Gang only. */
  'sabotage:start': SabotageCmd,
  'evidence:share': ShareEvidenceCmd,
  'trial:accuse': AccuseCmd,
  /** The accused ends their defence early; during the discussion, asks to go straight to the vote. */
  'trial:rest': EmptyCmd,
  'vote:cast': VoteCmd,
  'chat:send': ChatCmd,
  'room:create': CreateRoomCmd,
  'room:join': JoinRoomCmd,
  'room:leave': EmptyCmd,
  'room:ready': ReadyCmd,
  'room:appearance': AppearanceCmd,
  'room:settings': RoomSettingsCmd,
  'room:kick': RoomTargetCmd,
  /** Host only, in the lobby: as many bots as fit, up to `count`. They leave with room:kick. */
  'room:add_bots': AddBotsCmd,
  'room:team': TeamCmd,
  'room:transfer': RoomTargetCmd,
  'room:start': EmptyCmd,
  'room:close': EmptyCmd,
  /** After FINISHED: bring everyone back to the lobby. */
  'room:rematch': EmptyCmd,
} as const;
export type ClientEvent = keyof typeof CLIENT_EVENTS;
export type ClientPayload<E extends ClientEvent> = z.input<(typeof CLIENT_EVENTS)[E]>;
