#!/usr/bin/env node
/**
 * DEADWOOD bots: a DEVELOPMENT AND LOAD-TESTING TOOL.
 *
 * The bots offered to players are others: they live in the server (packages/game-core/src/match/bot.ts) and are added in
 * the lobby. These ones exercise the network, and must never be presented as people: every one is called "Bot ...".
 * Each bot is an ordinary client. It signs in as a guest through the public API, holds its own socket, and knows only
 * what the server sends to that one player; it regenerates the town from `townSeed` exactly as the browser does.
 *
 *   node tools/bots/bots.mjs --room ABCDE --count 5        join your room, so that one person can test the game
 *   node tools/bots/bots.mjs --create --count 12 --fast    a whole match by themselves, with short phases
 *   node tools/bots/bots.mjs --help
 *
 * Needs the packages built (`pnpm build:packages`; `pnpm dev` does it).
 */
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { io } from 'socket.io-client';
import { createWorld, generateTown } from '../../packages/game-core/dist/index.js';
import { ABILITIES_BY_ID, defaultSettings, ROLES_BY_ID } from '../../packages/game-data/dist/index.js';

const HELP = `DEADWOOD bots (development and load testing only)

  --url <http://localhost:4100>  server
  --room <CODE>                  join this room and stay for every match
  --password <text>              password of that room
  --create                       create a room instead, and start it when everyone is in
  --count <n>                    number of bots (default: 5, or 12 with --create)
  --humans <n>                   with --create: wait for n people before starting (default 0)
  --mode <story|hunt|chaos>      with --create (default story)
  --fast                         with --create: phases of a few seconds and at most 3 rounds
  --games <n>                    with --create: matches to play before leaving (default 1)
  --observe                      print bytes/s, snapshot rhythm, latency and refused commands every 10 s
  --quiet                        do not narrate the match`;

const { values: args } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:4100' },
    room: { type: 'string' },
    password: { type: 'string' },
    create: { type: 'boolean', default: false },
    count: { type: 'string' },
    humans: { type: 'string', default: '0' },
    mode: { type: 'string', default: 'story' },
    fast: { type: 'boolean', default: false },
    games: { type: 'string', default: '1' },
    observe: { type: 'boolean', default: false },
    quiet: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});
if (args.help || (!args.create && !args.room)) {
  console.log(HELP);
  process.exit(args.help ? 0 : 1);
}
if (['bang', 'rescue'].includes(args.mode)) {
  console.error('Estes bots só jogam os modos de história. No Bang Bang e no Rescue, use "Adicionar bot" dentro da sala.');
  process.exit(1);
}
const COUNT = Math.min(12, Math.max(1, Number(args.count ?? (args.create ? 12 : 5))));
const HUMANS = Number(args.humans);
const GAMES = Number(args.games);
const FAST_DURATIONS = { preparation: 5, day: 28, night: 28, discussion: 12, defense: 5, voting: 10, resolution: 5 };

const NAMES = ['Zeca', 'Dita', 'Tião', 'Rosa', 'Chico', 'Nena', 'Juca', 'Lola', 'Bento', 'Cida', 'Nico', 'Vera'];
const TALK = {
  day: ['Bom dia, povo.', 'Alguém viu alguma coisa ontem à noite?', 'Tô indo no saloon.', 'Esse vento não traz coisa boa.', 'Vou fazer minha entrega e já volto.'],
  night: ['Quem tá aí?', 'Fica longe de mim.', 'Ouvi passos.'],
  trial: ['Eu estava trabalhando, tenho recibo.', 'Não fui eu, juro pela minha mula.', 'Tem gente quieta demais aqui.', 'Quem estava perto do banco?', 'Vamos com calma antes de enforcar alguém.'],
  accuse: ['Acho que foi {name}.', '{name} está muito estranho hoje.', 'Eu voto em {name}.', '{name}, onde você estava?'],
  defense: ['Sou inocente! Estava cumprindo minha tarefa.', 'Vocês vão se arrepender disso.', 'Olhem as provas antes de votar.'],
  letter: ['Cuidado com quem anda sozinho à noite.', 'Eu sei o que você fez.', 'Confie no xerife.'],
};

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const chance = (p) => Math.random() < p;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const say = (...parts) => { if (!args.quiet) console.log(new Date().toISOString().slice(11, 19), ...parts); };

/** Every bot derives the same town from the same seed; one copy per process is enough. */
const towns = new Map();
function townOf(seed) {
  let town = towns.get(seed);
  if (!town) {
    const map = generateTown(seed);
    town = { map, world: createWorld(map) };
    towns.clear();
    towns.set(seed, town);
  }
  return town;
}

class Bot {
  constructor(index) {
    this.name = `Bot ${NAMES[index % NAMES.length]}`;
    this.metrics = { bytes: 0, base: 0, gaps: [], last: 0, lastTick: 0, missed: 0, rtt: [], refused: new Map(), drops: 0 };
    this.resetMatch();
  }
  resetMatch() {
    this.game = null;
    this.phase = null;
    this.self = null;
    this.players = [];
    this.trial = null;
    this.evidence = [];
    this.snap = null;
    this.path = null;
    this.goal = null;
    this.seq = 0;
    this.moving = false;
    this.busyUntil = 0;
    this.nextThought = 0;
    this.tried = new Set();
    this.lastPos = null;
    this.stuckSince = 0;
    this.trialPlan = null;
    this.suspicion = new Map();
  }

  // ------------------------------------------------------------ connection

  async login() {
    const res = await fetch(`${args.url}/api/auth/guest`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ displayName: this.name }),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(`login of ${this.name} refused: ${JSON.stringify(body.error)}`);
    this.id = body.user.id;
    // As in a browser: the token opens the first connection, the cookie the later ones.
    const cookie = res.headers.get('set-cookie')?.split(';')[0] ?? '';
    this.socket = io(args.url, { auth: { token: body.socketToken }, extraHeaders: { cookie }, transports: ['websocket'], forceNew: true });
    this.listen();
    await new Promise((resolve, reject) => {
      this.socket.once('connect', resolve);
      this.socket.once('connect_error', reject);
    });
  }
  async send(event, payload = {}) {
    const started = performance.now();
    try {
      const ack = await this.socket.timeout(5000).emitWithAck(event, { nonce: randomUUID(), ...payload });
      this.metrics.rtt.push(performance.now() - started);
      if (!ack.ok) this.refuse(`${event}: ${ack.error.key}`);
      return ack;
    } catch {
      this.refuse(`${event}: timeout`);
      return { ok: false, error: { key: 'timeout' } };
    }
  }
  refuse(what) {
    this.metrics.refused.set(what, (this.metrics.refused.get(what) ?? 0) + 1);
  }

  listen() {
    const s = this.socket;
    s.on('connect', () => {
      this.metrics.base = 0; // a new TCP connection counts from zero
      void this.send('player:reconnect');
    });
    s.on('disconnect', (reason) => {
      this.metrics.drops += 1;
      say(`${this.name} disconnected: ${reason}`);
    });
    s.on('server:error', ({ error }) => say(`${this.name} server:error ${error.key}`));
    s.on('room:closed', ({ reason }) => {
      say(`room closed: ${reason.key}`);
      this.onClosed?.();
    });
    s.on('room:state', (room) => {
      this.room = room;
      if (room?.status !== 'lobby') return;
      if (this.game) this.resetMatch();
      const me = room.members.find((m) => m.id === this.id);
      if (me && !me.ready && !me.isHost && !this.readying) {
        this.readying = true;
        setTimeout(() => void this.send('room:ready', { ready: true }).finally(() => { this.readying = false; }), 200 + Math.random() * 800);
      }
    });
    s.on('game:start', (start) => {
      this.resetMatch();
      Object.assign(this, { game: start, self: start.self, players: start.players, trial: start.trial, evidence: start.evidence });
      this.town = townOf(start.townSeed);
      this.onPhase(start.phase);
    });
    s.on('game:phase', (phase) => this.onPhase(phase));
    s.on('game:self', (self) => { this.self = self; });
    s.on('game:players', (players) => { this.players = players; });
    s.on('evidence:found', (view) => { this.evidence.push(view); });
    s.on('trial:state', (trial) => { this.trial = trial; });
    s.on('game:result', (result) => {
      this.game = null;
      this.onResult?.(result);
    });
    s.on('player:state', (snap) => this.onSnapshot(snap));
  }

  onPhase(phase) {
    const changed = this.phase?.phase !== phase.phase || this.phase?.round !== phase.round;
    this.phase = phase;
    if (!changed) return;
    this.path = null;
    this.goal = null;
    this.trialPlan = null;
    this.tried.clear();
    if (this.lead) say(`round ${phase.round}: ${phase.phase}`);
  }

  // ------------------------------------------------------------ body: 20 Hz

  onSnapshot(snap) {
    const m = this.metrics;
    const at = performance.now();
    if (m.last) m.gaps.push(at - m.last);
    if (m.lastTick && snap.tick > m.lastTick + 1) m.missed += snap.tick - m.lastTick - 1;
    m.last = at;
    m.lastTick = snap.tick;
    this.snap = snap;
    if (!this.game) return;
    this.walk(at);
    if (at < this.nextThought) return;
    this.nextThought = at + 250 + Math.random() * 250;
    this.think(at);
  }
  steer(dx, dy) {
    if (dx === 0 && dy === 0 && !this.moving) return;
    this.moving = dx !== 0 || dy !== 0;
    this.seq += 1;
    this.socket.volatile.emit('player:move', { seq: this.seq, dx, dy });
  }
  walk(at) {
    const me = this.snap.you;
    if (!this.path || me.frozen || at < this.busyUntil || me.busyUntil > this.snap.t) return this.steer(0, 0);
    let next = this.path[0];
    while (next && next.level === me.level && distance(me, next) < 0.25) {
      this.path.shift();
      next = this.path[0];
    }
    if (!next) {
      this.path = null;
      return this.steer(0, 0);
    }
    if (next.level !== me.level) {
      // Walking into the steps climbs them, a little before the end of the leg.
      const resume = this.path.findIndex((q) => q.level === me.level);
      if (resume > 0 && distance(me, this.path[resume]) < 1.5) {
        this.path.splice(0, resume);
        return this.steer(0, 0);
      }
      this.useStairs(next.level, at);
      return this.steer(0, 0);
    }
    const d = distance(me, next);
    this.steer((next.x - me.x) / Math.max(d, 1e-6), (next.y - me.y) / Math.max(d, 1e-6));
    this.unstick(me, at);
  }
  useStairs(level, at) {
    const me = this.snap.you;
    const stairs = this.town.map.interactables.filter((i) => i.kind === 'stairs' && i.level === me.level)
      .sort((a, b) => distance(a, me) - distance(b, me))[0];
    if (!stairs || distance(stairs, me) > stairs.radius + 0.5) {
      this.path = null;
      return;
    }
    this.busyUntil = at + 600;
    void this.send('player:interact', { targetId: stairs.id });
    this.stairsTries = (this.stairsTries ?? 0) + 1;
    if (this.stairsTries < 4) return;
    this.stairsTries = 0;
    this.path = null; // the way does not work from here: choose something else
  }
  /** Walking into something usually means a closed door; otherwise step aside or give up on this goal. */
  unstick(me, at) {
    if (!this.lastPos || distance(me, this.lastPos) > 0.2 || me.level !== this.lastPos.level) {
      this.lastPos = { ...me };
      this.stuckSince = at;
      return;
    }
    if (at - this.stuckSince < 350) return;
    this.stuckSince = at;
    this.lastPos = null;
    const open = new Set(this.snap.openDoors);
    const door = this.town.map.interactables
      .filter((i) => i.kind === 'door' && i.level === me.level && !open.has(i.refId ?? i.id) && distance(i, me) <= i.radius)
      .sort((a, b) => distance(a, me) - distance(b, me))[0];
    if (door && !this.tried.has(door.id)) {
      if (chance(0.3)) this.tried.add(door.id); // locked, perhaps
      void this.send('player:interact', { targetId: door.id });
      return;
    }
    this.path = null;
    if (chance(0.5)) this.goal = null;
    const angle = Math.random() * Math.PI * 2;
    this.steer(Math.cos(angle), Math.sin(angle));
  }
  goTo(target, goal = {}) {
    const me = this.snap.you;
    const from = this.town.world.nearestFree(me);
    const to = this.town.world.nearestFree({ x: target.x, y: target.y, level: target.level ?? 0 });
    this.path = this.town.world.findPath(from, to);
    this.goal = this.path ? { ...goal, target } : null;
    return this.path !== null;
  }

  // ------------------------------------------------------------ mind: about 3 Hz

  asked = new Map();
  think(at) {
    const { phase } = this.phase;
    if (!this.self.alive) return this.wander(0.02);
    if (phase === 'DISCUSSION' || phase === 'VOTING') return this.thinkTrial(at);
    if (at < this.busyUntil || this.snap.you.busyUntil > this.snap.t) return;
    if (phase !== 'DAY' && phase !== 'NIGHT') return;
    if (this.helpTown(at) || this.lookAtBodies(at)) return;
    if (!this.self.task && chance(0.15)) this.useAbilities(at);
    return this.doErrand(at) || this.hunt() || this.wander(0.1);
  }

  chat(channel, lines, params = {}) {
    const text = Object.entries(params).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, v), pick(lines));
    void this.send('chat:send', { channel, text });
  }
  isAlly(id) {
    return this.self.allies.some((a) => a.id === id);
  }
  living() {
    return this.players.filter((p) => p.alive && p.id !== this.id);
  }

  /** A mission: walk to its next object, open the job and hand it in no sooner than the server allows. */
  doErrand(at) {
    const { task } = this.self;
    if (task) {
      this.steer(0, 0);
      if (this.snap.t < task.readyAt + 300) return true;
      this.busyUntil = at + 700;
      void this.send('player:interact', { targetId: task.itemId, option: 'done' });
      return true;
    }
    const me = this.snap.you;
    const open = this.self.objectives.filter((o) => o.kind === 'errand' && !o.done && o.at && !this.tried.has(`${o.id}:${o.progress}`));
    const next = open.sort((a, b) => distance(a.at, me) - distance(b.at, me))[0];
    if (!next) return false;
    return this.useThing(this.town.map.interactables.find((i) => i.id === next.at.itemId), `${next.id}:${next.progress}`, at);
  }
  /** Goes to an object and uses it once it is within reach. */
  useThing(item, key, at) {
    if (!item) return false;
    const me = this.snap.you;
    if (item.level === me.level && distance(item, me) <= item.radius * 0.9) {
      this.path = null;
      this.steer(0, 0);
      this.busyUntil = at + item.durationMs + 700;
      this.asked.set(key, (this.asked.get(key) ?? 0) + 1);
      // Out of line of sight, taken by somebody else: after a few times, something else.
      if (this.asked.get(key) > 4) this.tried.add(key);
      void this.send('player:interact', { targetId: item.id });
      return true;
    }
    if (this.goal?.key === key && this.path) return true;
    if (this.goTo(item, { key })) return true;
    this.tried.add(key);
    return false;
  }
  /** Runs indoors, fetches water, holds the valve: whatever keeps the town standing. */
  helpTown(at) {
    const { crisis } = this.phase;
    if (!crisis) return false;
    const me = this.snap.you;
    const { map, world } = this.town;
    const nearest = (list) => [...list].sort((a, b) => distance(a, me) - distance(b, me))[0];
    if (crisis.kind === 'storm') {
      if (world.isIndoors(me)) { this.steer(0, 0); return true; }
      if (this.goal?.key === crisis.id && this.path) return true;
      const b = nearest(map.buildings.map((x) => ({ x: x.rect.x + x.rect.w / 2, y: x.rect.y + x.rect.h / 2, level: 0 })));
      return this.goTo(b, { key: crisis.id });
    }
    if (crisis.kind === 'fire' && me.carrying !== 'bucket') return this.useThing(nearest(map.interactables.filter((i) => i.kind === 'water')), `${crisis.id}:water`, at);
    const site = nearest(crisis.sites.filter((x) => x.done < x.need && x.held === 0).map((x) => x.item));
    if (crisis.kind === 'leak' && crisis.sites.some((x) => x.held > 0 && distance(x.item, me) < x.item.radius)) { this.steer(0, 0); return true; }
    return this.useThing(site, `${crisis.id}:${site?.id}`, at);
  }

  /** Reads the abilities from the catalogue, so new roles are played without touching this file. */
  useAbilities(at) {
    for (const state of this.self.abilities) {
      const def = ABILITIES_BY_ID.get(state.abilityId);
      if (!def || state.blocked || state.readyAt > this.snap.t || state.usesLeftMatch === 0) continue;
      if (!chance(this.hostile(def) ? 0.8 : 0.12)) continue;
      const target = this.targetFor(def);
      if (!target) continue;
      this.path = null;
      this.steer(0, 0);
      this.busyUntil = at + def.castMs + 400;
      void this.send('ability:use', { abilityId: def.id, target });
      return true;
    }
    return false;
  }
  hostile(def) {
    return def.effects.some((e) => e.type === 'attack' || e.type === 'poison' || e.type === 'capture');
  }
  seen(def) {
    const me = this.snap.you;
    const range = def?.targetRules.range ?? 99;
    return this.snap.actors.filter((a) => a.seen !== 'ghost' && a.level === me.level && distance(a, me) <= range * 0.95
      && (!def || def.targetRules.allowAllies || !this.isAlly(a.id)))
      .sort((a, b) => distance(a, me) - distance(b, me));
  }
  targetFor(def) {
    const me = this.snap.you;
    switch (def.target) {
      case 'none': return {};
      case 'evidence': {
        const evidence = pick(this.evidence);
        return evidence ? { evidenceId: evidence.id } : null;
      }
      case 'body': {
        const body = this.snap.bodies.find((b) => b.level === me.level && distance(b, me) <= (def.targetRules.range ?? 99) * 0.95);
        return body ? { bodyId: body.id } : null;
      }
      case 'place': {
        const { range } = def.targetRules;
        const away = (b) => Math.hypot(Math.max(b.rect.x - me.x, 0, me.x - b.rect.x - b.rect.w), Math.max(b.rect.y - me.y, 0, me.y - b.rect.y - b.rect.h));
        const place = pick(this.town.map.buildings.filter((b) => range === null || away(b) <= range));
        return place ? { placeId: place.id } : null;
      }
      default: {
        if (def.targetRules.range === null) {
          const someone = pick(this.living().filter((p) => def.targetRules.allowAllies || !this.isAlly(p.id)));
          return someone ? { playerId: someone.id, ...(def.target === 'player_text' ? { text: pick(TALK.letter) } : {}) } : null;
        }
        if (def.targetRules.allowSelf && chance(0.2)) return { playerId: this.id };
        const someone = this.seen(def)[0];
        if (!someone) return null;
        if (def.target !== 'two_players') return { playerId: someone.id };
        const second = pick(this.living().filter((p) => p.id !== someone.id));
        return second ? { playerId: someone.id, secondPlayerId: second.id } : null;
      }
    }
  }
  /** Whoever has a ready weapon follows the nearest person who is not an ally. */
  hunt() {
    const armed = this.self.abilities.some((s) => {
      const def = ABILITIES_BY_ID.get(s.abilityId);
      return def && this.hostile(def) && !s.blocked && s.readyAt <= this.snap.t && s.usesLeftMatch !== 0;
    });
    if (!armed) return false;
    const prey = this.seen().find((a) => !this.isAlly(a.id));
    if (!prey) return false;
    this.goTo(prey, { key: 'hunt' });
    return true;
  }
  /** Whoever finds a body calls the town together. */
  lookAtBodies(at) {
    const me = this.snap.you;
    const body = this.snap.bodies.find((b) => b.level === me.level && !this.tried.has(b.id));
    if (!body || (this.self.faction === 'GANG' && chance(0.9))) return false;
    if (distance(body, me) <= 1.3) {
      this.tried.add(body.id);
      this.path = null;
      this.steer(0, 0);
      this.busyUntil = at + 1200;
      void this.send('body:report', { bodyId: body.id });
      return true;
    }
    if (this.goal?.key === body.id && this.path) return true;
    if (this.goTo(body, { key: body.id })) return true;
    this.tried.add(body.id);
    return false;
  }
  wander(talk) {
    if (this.path) return true;
    if (this.self.alive && chance(talk * 0.2)) this.chat('near', this.phase.phase === 'NIGHT' ? TALK.night : TALK.day);
    if (chance(0.7)) return true;
    const { map } = this.town;
    const spots = map.interactables.filter((i) => !['door', 'window', 'stairs', 'hide', 'vault'].includes(i.kind));
    const spot = chance(0.75) && spots.length > 0 ? pick(spots) : { ...pick(map.spawns), level: 0 };
    return this.goTo(spot, { key: 'wander' });
  }

  // ------------------------------------------------------------ trial

  thinkTrial() {
    const t = this.trial;
    if (!t) return;
    this.trialPlan ??= { stage: null, spoke: 0, accused: false, voted: false, act: 0 };
    const plan = this.trialPlan;
    if (plan.stage !== t.stage) {
      plan.stage = t.stage;
      plan.voted = false;
      // Not everybody at once: people take a moment.
      plan.act = this.snap.t + Math.random() * Math.max(500, (t.stageEndsAt - this.snap.t) * 0.6);
    }
    if (this.snap.t < plan.act) return;
    if (t.stage === 'discussion') {
      if (!plan.accused && t.accusationsLeft > 0 && chance(0.8)) {
        plan.accused = true;
        const target = this.suspect(t.accusations.map((a) => a.target));
        if (!target) return;
        void this.send('trial:accuse', { targetId: target.id });
        if (chance(0.6)) this.chat('trial', TALK.accuse, { name: target.name });
      } else if (plan.spoke < 2 && chance(0.05)) {
        plan.spoke += 1;
        if (this.evidence.length > 0 && chance(0.5)) void this.send('evidence:share', { evidenceId: pick(this.evidence).id });
        else this.chat('trial', TALK.trial);
      }
    } else if (t.stage === 'defense' && t.speaker === this.id && plan.spoke < 5) {
      plan.spoke = 5;
      this.chat('trial', TALK.defense);
      setTimeout(() => void this.send('trial:rest'), 2500);
    } else if (t.stage === 'voting' && !plan.voted) {
      plan.voted = true;
      const options = t.candidates.filter((id) => id !== this.id && !this.isAlly(id));
      const abstain = options.length === 0 || (this.game.settings.voting.allowAbstain && chance(0.1));
      void this.send('vote:cast', { targetId: abstain ? null : pick(options) });
    }
  }
  /** Mostly joins whoever is already accused, or no trial would ever reach a majority. */
  suspect(accused) {
    const options = this.living().filter((p) => !this.isAlly(p.id));
    const popular = options.filter((p) => accused.includes(p.id));
    return popular.length > 0 && chance(0.65) ? pick(popular) : pick(options);
  }

  // ------------------------------------------------------------ measurements

  /** Bytes read from the TCP socket: what really travelled, after compression, frames included. */
  wireBytes() {
    const read = this.socket.io.engine?.transport?.ws?._socket?.bytesRead ?? 0;
    const delta = Math.max(0, read - this.metrics.base);
    this.metrics.base = read;
    this.metrics.bytes += delta;
    return delta;
  }
}

const percentile = (list, p) => {
  if (list.length === 0) return 0;
  const sorted = [...list].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
};
function report(bots, seconds, title) {
  const rates = bots.map((b) => b.wireBytes() / seconds / 1024);
  const gaps = bots.flatMap((b) => b.metrics.gaps.splice(0));
  const rtt = bots.flatMap((b) => b.metrics.rtt.splice(0));
  const missed = bots.reduce((sum, b) => sum + b.metrics.missed, 0);
  for (const b of bots) b.metrics.missed = 0;
  const f = (v, digits = 1) => v.toFixed(digits);
  console.log(
    `[${title}] KB/s per client avg ${f(rates.reduce((a, b) => a + b, 0) / rates.length)} max ${f(Math.max(...rates))}`
    + ` | snapshots/s ${f(gaps.length / bots.length / seconds)} gap ms p50 ${f(percentile(gaps, 0.5))} p95 ${f(percentile(gaps, 0.95))} max ${f(Math.max(0, ...gaps))} skipped ${missed}`
    + ` | ack ms p50 ${f(percentile(rtt, 0.5))} p95 ${f(percentile(rtt, 0.95))}`,
  );
}
function refusals(bots) {
  const total = new Map();
  for (const b of bots) for (const [what, n] of b.metrics.refused) total.set(what, (total.get(what) ?? 0) + n);
  const lines = [...total].sort((a, b) => b[1] - a[1]).map(([what, n]) => `  ${n} x ${what}`);
  console.log(lines.length > 0 ? `refused commands:\n${lines.join('\n')}` : 'refused commands: none');
}
function narrateResult(result) {
  const names = result.winners.factions.length > 0 ? result.winners.factions.join(', ') : 'nobody';
  console.log(`\nMatch ${result.matchId} is over. Winners: ${names} (${result.winners.reason.key})`);
  for (const p of result.players) {
    console.log(`  ${p.won ? '*' : ' '} ${p.name.padEnd(12)} ${ROLES_BY_ID[p.role].id.padEnd(14)} ${p.survived ? 'alive' : 'dead '}  $${p.rewards.dollars}  ${p.rewards.xp} xp`);
  }
}

const REFUSALS = {
  'room.not_found': 'Não existe sala com o código {code}. Confira o código na tela da sala: ele muda a cada sala criada.',
  'room.full': 'A sala {code} está cheia. Aumente o número de vagas ou use um --count menor.',
  'room.in_progress': 'A partida da sala {code} já começou. Chame os bots antes de começar.',
  'room.password_required': 'A sala {code} tem senha. Use --password "a senha".',
  'room.wrong_password': 'A senha da sala {code} está errada.',
};
const everybody = [];

async function main() {
  if (!args.create && !/^[A-Z0-9]{5}$/.test(args.room?.toUpperCase() ?? '')) {
    throw new Error('Diga o código da sala, com 5 letras ou números. Exemplo: pnpm bots --room ABCDE --count 5');
  }
  const bots = Array.from({ length: COUNT }, (_, i) => new Bot(i));
  bots[0].lead = true;
  everybody.push(...bots);
  await Promise.all(bots.map((b) => b.login()));
  say(`${COUNT} bots connected to ${args.url}`);

  const leader = bots[0];
  let code = args.room?.toUpperCase();
  if (args.create) {
    const created = await leader.send('room:create', { name: 'Teste de bots', isPublic: HUMANS > 0, mode: args.mode });
    if (!created.ok) throw new Error(`room not created: ${created.error.key}`);
    code = created.data.code;
    const settings = defaultSettings(args.mode);
    if (args.fast) {
      settings.durations = FAST_DURATIONS;
      settings.rules.maxRounds = 3;
    }
    const applied = await leader.send('room:settings', { settings });
    if (!applied.ok) throw new Error(`settings refused: ${applied.error.key}`);
  } else if (args.fast) {
    console.warn('--fast only works with --create: in your own room, set the durations in the lobby');
  }
  console.log(`room ${code}`);
  for (const bot of args.create ? bots.slice(1) : bots) {
    const joined = await bot.send('room:join', { code, ...(args.password ? { password: args.password } : {}) });
    if (!joined.ok) throw new Error((REFUSALS[joined.error.key] ?? `${bot.name} could not join: ${joined.error.key}`).replace('{code}', code));
  }

  let since = performance.now();
  for (const b of bots) b.wireBytes();
  const observer = args.observe && setInterval(() => {
    const now = performance.now();
    report(bots, (now - since) / 1000, leader.phase?.phase ?? 'LOBBY');
    since = now;
  }, 10_000);
  const quit = (exitCode = 0) => {
    if (observer) clearInterval(observer);
    if (args.observe) refusals(bots);
    for (const b of bots) b.socket.disconnect();
    process.exit(exitCode);
  };
  process.on('SIGINT', () => quit());
  leader.onClosed = () => quit();

  if (!args.create) {
    say('bots stay in the room for every match; Ctrl+C removes them');
    leader.onResult = narrateResult;
    return;
  }
  for (let played = 0; played < GAMES; played++) {
    const everyoneReady = () => leader.room?.status === 'lobby' && leader.room.members.length >= COUNT + HUMANS
      && leader.room.members.every((m) => m.ready || m.isHost);
    while (!everyoneReady()) await wait(200);
    const over = new Promise((resolve) => { leader.onResult = resolve; });
    const started = await leader.send('room:start');
    if (!started.ok) throw new Error(`match not started: ${started.error.key} ${JSON.stringify(started.error.params ?? {})}`);
    const began = performance.now();
    narrateResult(await over);
    console.log(`duration: ${Math.round((performance.now() - began) / 1000)} s`);
    if (played + 1 < GAMES) {
      await wait(3000);
      await leader.send('room:rematch');
    }
  }
  await wait(1000);
  quit();
}

main().catch((err) => {
  const offline = err instanceof TypeError && err.message === 'fetch failed';
  console.error(offline ? `O servidor não respondeu em ${args.url}. Abra o jogo com "pnpm dev" primeiro.` : err instanceof Error ? err.message : err);
  // Closing the sockets lets the process end by itself; a hard exit in the middle of that crashes on Windows.
  for (const b of everybody) b.socket?.disconnect();
  process.exitCode = 1;
});
