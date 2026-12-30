/**
 * Render lab: the real GameView against a fake authoritative loop. Open /src/game/dev.html.
 * Query: seed, players, blocks=1 (grey-box art), bare=1 (no panel), mute=1, q=low|medium|high, latency, jitter, loss, and
 * run=a;b;c to call the commands below on load. The same commands are available as `lab.*` in the console.
 */
import { createWorld, generateTown } from '@deadwood/game-core';

import { SIM, type Building, type WorldPos } from '@deadwood/shared';
import { createArtBaker } from '../art';
import { createAudioDirector } from '../audio';
import type { AudioDirector, HoverTarget } from '../contracts';
import { bakeBlockTown } from './dev/block-baker';
import { FakeServer } from './dev/fake-server';
import { DeadwoodView } from './view';

const q = new URLSearchParams(location.search);
const num = (k: string, d: number): number => Number(q.get(k) ?? d);
const el = (id: string): HTMLElement => {
  const e = document.getElementById(id);
  if (!e) throw new Error(id);
  return e;
};
document.body.classList.toggle('bare', q.get('bare') === '1');

const map = generateTown(q.get('seed') ?? 'deadwood');
const world = createWorld(map);
const conditions = { latencyMs: num('latency', 60), jitterMs: num('jitter', 20), loss: num('loss', 0) / 100, reorder: false };
const silent: AudioDirector = {
  unlock() {}, setVolumes() {}, setMood() {}, setAmbience() {}, setListener() {}, play() {}, dispose() {},
};
const audio = q.get('mute') === '1' ? silent : createAudioDirector();
addEventListener('pointerdown', () => audio.unlock(), { once: true });
const art = createArtBaker();
if (q.get('blocks') === '1') art.bakeTown = async (m) => bakeBlockTown(m);

const server = new FakeServer(world, conditions, num('players', 10), {
  phase: (p) => view.setPhase(p), cue: (c) => view.cue(c), self: (s) => view.setSelf(s),
});
const hoverEl = el('hover');
const seen = { hover: null as HoverTarget | null, place: '', interactions: [] as string[], abilities: [] as string[], minimap: 0 };
const view = new DeadwoodView(el('game'), {
  art, audio, t: (k) => k,
  hooks: {
    sendMove: (i) => server.up.send(performance.now(), i),
    sendAim: () => undefined,
    reload: () => undefined,
    report: (id) => { seen.interactions.push(id); },
    interact: (c) => { seen.interactions.push(c.targetId); server.interact(c); },
    useAbility: (c) => { seen.abilities.push(JSON.stringify(c.target)); view.setTargeting(null); },
    onHover: (h) => {
      seen.hover = h;
      hoverEl.style.display = h ? 'block' : 'none';
      if (!h) return;
      hoverEl.textContent = `${h.inRange ? '[E] ' : ''}${h.labelKey}`;
    },
    onHoverMove: (x, y) => { hoverEl.style.left = `${x}px`; hoverEl.style.top = `${y}px`; },
    onGuide: () => undefined,
    onPlaceChanged: (p) => { seen.place = p?.name ?? ''; },
    onMinimap: () => { seen.minimap++; },
    onLoadProgress: (f) => { el('stats').textContent = `loading ${(f * 100).toFixed(0)}%`; },
    onReady: () => undefined,
  },
});
let options = { zoom: num('zoom', 1), look: 1, reducedMotion: false, shadows: true, quality: (q.get('q') ?? 'high') as 'low' | 'medium' | 'high' };
view.setOptions(options);

const building = (kind: string): Building => {
  const b = map.buildings.find((x) => x.kind === kind);
  if (!b) throw new Error(`no ${kind}`);
  return b;
};
const middle = (b: Building, level: 0 | 1 = 0): WorldPos => ({ x: b.rect.x + b.rect.w / 2, y: b.rect.y + b.rect.h / 2, level });

/** Everything the buttons and the screenshot script can do. */
const commands = {
  day: () => server.setPhase('DAY', 0.4, 'clear', [], []),
  morning: () => server.setPhase('DAY', 0.02, 'clear', [], []),
  golden: () => server.setPhase('DAY', 0.87, 'clear', [], []),
  dusk: () => server.setPhase('DAY', 0.99, 'clear', [], []),
  night: () => server.setPhase('NIGHT', 0.3, 'clear', [], []),
  dawn: () => server.setPhase('NIGHT', 0.99, 'clear', [], []),
  snow: () => server.setPhase('DAY', 0.5, 'snow', [], []),
  fire: () => server.trouble('fire', building('saloon').id),
  leak: () => server.trouble('leak', ''),
  lights: () => server.trouble('lights', ''),
  traps: () => server.snare(),
  windy: () => server.setPhase('DAY', 0.5, 'windy', [], []),
  dusty: () => server.setPhase('DAY', 0.5, 'dusty', [], []),
  rain: () => server.setPhase('DAY', 0.4, 'rain', [], []),
  rainnight: () => server.setPhase('NIGHT', 0.4, 'rain', [], []),
  storm: () => server.setPhase('DAY', 0.4, 'windy', ['sandstorm'], []),
  blackout: () => server.setPhase('NIGHT', 0.4, 'clear', ['blackout'], map.buildings.map((b) => b.id)),
  train: () => { server.setPhase('DAY', 0.4, 'clear', ['train_arrival'], []); server.cue('train', middle(building('station'))); },
  trial: () => { server.setPhase('DISCUSSION', 0.4, 'clear', [], []); view.setTrial(server.trial('p1')); view.say('p1', 'Eu estava no saloon a noite toda, pergunte ao bartender!'); },
  verdict: () => { server.setPhase('RESOLUTION', 0.4, 'clear', [], []); view.setTrial(server.trial('p1')); },
  release: () => { server.release(); view.setTrial(null); commands.day(); },
  silhouettes: () => { server.silhouettes = !server.silhouettes; },
  ghost: () => { server.ghost = !server.ghost; view.setSelf(server.self()); },
  bodies: () => { server.showBodies = !server.showBodies; },
  doors: () => { const all = server.open.size > 0; server.open.clear(); if (!all) for (const d of map.doors) server.open.add(d.id); },
  crowd: () => server.crowd(server.position, 8, 2.6),
  shot: () => server.cue('gunshot', { ...server.position, x: server.position.x + 3 }),
  cues: () => (['glass', 'coins', 'piano', 'smoke', 'struggle', 'bell', 'scream'] as const).forEach((k, i) => server.cue(k, { ...server.position, x: server.position.x + (i % 3) * 2 - 2, y: server.position.y + Math.floor(i / 3) * 2 - 2 })),
  thunder: () => server.cue('thunder', server.position),
  emotes: () => ['gesture_tip_hat', 'gesture_point', 'gesture_suspicious', 'gesture_celebrate'].forEach((ref, i) => server.cue('emote', server.position, { actorId: `p${i + 1}`, ref })),
  talk: () => { view.say('p0', 'Boa tarde, forasteiro.'); view.say('p1', 'Alguém viu o xerife? Ouvi um tiro perto da estação e ninguém quer falar nada.'); },
  target: () => view.setTargeting({ abilityId: 'dev', target: 'player', range: 4 }),
  targetplace: () => view.setTargeting({ abilityId: 'dev', target: 'place', range: null }),
  cancel: () => view.setTargeting(null),
  plaza: () => server.teleport({ ...map.plaza, y: map.plaza.y + 4, level: 0 }),
  street: () => { const b = building('saloon'); server.teleport({ x: b.rect.x + b.rect.w / 2, y: b.rect.y + b.rect.h + 2, level: 0 }); },
  saloon: () => server.teleport(middle(building('saloon'))),
  upstairs: () => server.teleport(middle(building('saloon'), 1)),
  hotel: () => server.teleport(middle(building('hotel'))),
  loft: () => server.teleport(middle(building('hotel'), 1)),
  bank: () => server.teleport(middle(building('bank'))),
  church: () => server.teleport(middle(building('church'))),
  forge: () => server.teleport(middle(building('blacksmith'))),
  jail: () => server.teleport(middle(building('sheriff_office'))),
  behind: () => { const b = building('saloon'); server.teleport({ x: b.rect.x + b.rect.w / 2, y: b.rect.y - 1, level: 0 }); },
  station: () => { const b = building('station'); server.teleport({ x: b.rect.x + b.rect.w / 2, y: b.rect.y + b.rect.h + 2.5, level: 0 }); },
  loco: () => { const p = map.props.find((x) => x.kind === 'locomotive'); if (p) server.teleport({ x: p.x + 3, y: p.y + 3, level: 0 }); },
  corner: () => server.teleport({ x: 3, y: 3, level: 0 }),
  graves: () => { const a = map.areas.find((x) => x.kind === 'cemetery'); if (a) server.teleport({ x: a.x + a.w / 2, y: a.y + a.h / 2, level: 0 }); },
  restart: () => view.start(server.start()),
} satisfies Record<string, () => unknown>;
type CommandName = keyof typeof commands;

const lab = {
  view, server, world, map, seen, commands, ready: false, error: '',
  run: (list: string) => { for (const c of list.split(';')) if (c in commands) void commands[c as CommandName](); },
  at: (x: number, y: number, level: 0 | 1 = 0) => server.teleport({ x, y, level }),
  options: (o: Partial<typeof options>) => { options = { ...options, ...o }; view.setOptions(options); },
  debug: () => view.debug(),
};
declare global {
  interface Window { lab: typeof lab }
}
window.lab = lab;

for (const name of Object.keys(commands) as CommandName[]) {
  const b = document.createElement('button');
  b.textContent = name;
  b.onclick = () => { void commands[name](); b.blur(); };
  el('buttons').append(b);
}
for (const [key, max] of [['latencyMs', 400], ['jitterMs', 200], ['loss', 0.3]] as const) {
  const label = document.createElement('label');
  const input = document.createElement('input');
  Object.assign(input, { type: 'range', min: '0', max: String(max), step: key === 'loss' ? '0.01' : '5', value: String(conditions[key]) });
  const show = () => { label.firstChild!.textContent = `${key} ${input.value} `; };
  label.append(document.createTextNode(''), input);
  input.oninput = () => { conditions[key] = Number(input.value); show(); };
  show();
  el('net').append(label);
}

setInterval(() => server.update((s) => view.applySnapshot(s)), 4);
view.start(server.start()).then(() => {
  lab.run(q.get('run') ?? '');
  lab.ready = true;
}).catch((e: unknown) => {
  lab.error = e instanceof Error ? (e.stack ?? e.message) : String(e);
  console.error(e);
});
setInterval(() => {
  if (!lab.ready) return;
  const d = view.debug();
  el('stats').textContent = [
    `${(1000 / (d.frameMean ?? 16)).toFixed(0)} fps  cpu ${d.cpuMean?.toFixed(2)} ms (max ${d.cpuMax?.toFixed(1)})  walk ${SIM.WALK_SPEED}`,
    `prediction err ${d.predictionMean?.toFixed(4)} max ${d.predictionMax?.toFixed(3)} snaps ${d.snaps}`,
    `pieces ${d.drawnPieces}/${d.pieces}  particles ${d.particles}  lights ${d.lightCalls}`,
    `interp ${d.interpolationDelay?.toFixed(0)} ms  offset ${d.tickOffset}`, `${seen.place}  ${d.x?.toFixed(1)}, ${d.y?.toFixed(1)}`,
  ].join('\n');
}, 300);
