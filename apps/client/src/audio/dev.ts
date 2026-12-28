/**
 * Sound bench, not part of the game: hear everything by hand, and measure it. `window.bench` is what the automated
 * audit drives in a headless browser.
 */
import { createDirector, type InspectableDirector } from './director';
import { centsBetween, loudness, measurePitch, onsetDensity, spectrum, stats, summary } from './dsp/analysis';
import { BEDS, CREATURES, CREATURE_TAKES, type BedId, type CreatureId } from './dsp/ambience';
import { gainToDb, midiToHz } from './dsp/core';
import { INSTRUMENTS, RANGES } from './dsp/instruments';
import { SFX, SFX_IDS } from './dsp/sfx';
import { AmbiencePlayer, type Scene } from './engine/ambience';
import { Bank } from './engine/bank';
import type { Job } from './engine/bake';
import { Mixer } from './engine/mixer';
import { Deck } from './engine/music';
import { SfxPlayer, type PlayOpts } from './engine/sfx';
import { Composer } from './score/composer';
import type { ScoreMood } from './score/types';
import type { MusicMood, SfxId } from '../contracts';

const RATE = 48000;
const FULL = { master: 1, music: 1, sfx: 1, ambience: 1 };
const MOODS: MusicMood[] = ['menu', 'lobby', 'day', 'night', 'dawn', 'trial', 'win_town', 'win_gang', 'win_neutral', 'silence'];
const SCORES: ScoreMood[] = ['menu', 'lobby', 'day', 'night', 'dawn', 'trial', 'win_town', 'win_gang', 'win_neutral', 'saloon'];
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

// ---------------------------------------------------------------- offline

const channelsOf = (b: AudioBuffer): Float32Array[] => Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i));

async function stage(seconds: number): Promise<{ ctx: OfflineAudioContext; bank: Bank; mixer: Mixer }> {
  const ctx = new OfflineAudioContext(2, Math.round(seconds * RATE), RATE);
  const bank = new Bank(ctx, 1024 * 1024 * 1024);
  const mixer = new Mixer(ctx, bank);
  mixer.setVolumes(FULL, 0);
  await mixer.ready;
  return { ctx, bank, mixer };
}
async function renderMood(mood: ScoreMood, seconds: number, seed: string, solo: Deck['solo'] = null): Promise<{ channels: Float32Array[]; deck: Deck }> {
  const { ctx, bank, mixer } = await stage(seconds);
  const deck = new Deck(ctx, bank, mixer.musicIn, new Composer(seed, mood));
  deck.solo = solo;
  await deck.prepare(seconds);
  deck.start(0.02, 0.02);
  // Pumped every half second like in the game: same scheduling path, and only the notes at hand cost CPU.
  deck.pump(1);
  for (let t = 0.5; t < seconds; t += 0.5) {
    void ctx.suspend(t).then(() => {
      deck.pump(1);
      return ctx.resume();
    });
  }
  const out = await ctx.startRendering();
  bank.dispose();
  return { channels: channelsOf(out), deck };
}
async function renderSfx(id: SfxId, opts?: PlayOpts): Promise<Float32Array[]> {
  const { ctx, bank, mixer } = await stage(10);
  await Promise.all(Array.from({ length: SFX[id].takes }, (_, take) => bank.request({ kind: 'sfx', id, take }, 0)));
  // Not at zero: the limiter needs a moment to settle, which in the game happens before anyone can click.
  void ctx.suspend(0.5).then(() => {
    new SfxPlayer(ctx, bank, mixer).play(id, opts);
    return ctx.resume();
  });
  const out = await ctx.startRendering();
  bank.dispose();
  return channelsOf(out);
}
async function renderJob(job: Job): Promise<Float32Array[]> {
  const ctx = new OfflineAudioContext(1, 1, RATE);
  const bank = new Bank(ctx);
  const b = await bank.request(job, 0);
  bank.dispose();
  return channelsOf(b);
}

const round = (v: number, d = 1): number => Math.round(v * 10 ** d) / 10 ** d;
function describe(ch: Float32Array[]) {
  const s = summary(ch, RATE);
  return {
    s: round(s.seconds), peak: round(s.peakDb), lufs: round(s.lufs), lufsM: round(s.lufsM), dc: Number(s.dc.toExponential(1)), clipped: s.clipped, step: round(s.maxStep, 3), centroid: Math.round(s.centroid), nan: s.nan,
  };
}
/** Longest stretch below -60 dBFS, seconds. */
function longestSilence(ch: Float32Array): number {
  const hop = RATE / 20;
  let run = 0;
  let best = 0;
  for (let i = 0; i + hop <= ch.length; i += hop) {
    run = stats(ch.subarray(i, i + hop)).peak < 0.001 ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best / 20;
}

// ---------------------------------------------------------------- pictures

const heat = (v: number): string => `hsl(${28 + 22 * v} ${70 + 20 * v}% ${Math.round(5 + 72 * v)}%)`;
function draw(ch: Float32Array[], title: string): void {
  const c = $<HTMLCanvasElement>('view');
  const g = c.getContext('2d')!;
  const { width: W } = c;
  const waveH = 120;
  const mono = ch[0]!;
  g.fillStyle = '#120d0a';
  g.fillRect(0, 0, W, c.height);
  g.fillStyle = '#d99a4e';
  for (let x = 0; x < W; x++) {
    const seg = mono.subarray(Math.floor((x / W) * mono.length), Math.floor(((x + 1) / W) * mono.length) + 1);
    let lo = 0;
    let hi = 0;
    for (const v of seg) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    g.fillRect(x, waveH / 2 - (hi * waveH) / 2, 1, Math.max(1, ((hi - lo) * waveH) / 2));
  }
  const top = waveH + 8;
  const H = c.height - top;
  const size = 4096;
  for (let x = 0; x < W; x += 2) {
    const s = spectrum(mono, Math.floor((x / W) * Math.max(0, mono.length - size)), size);
    for (let y = 0; y < H; y += 3) {
      const hz = 40 * (12000 / 40) ** (1 - y / H);
      const db = gainToDb(s[Math.round((hz * size) / RATE)] ?? 0);
      const v = Math.min(1, Math.max(0, (db + 95) / 75));
      if (v > 0.02) {
        g.fillStyle = heat(v);
        g.fillRect(x, top + y, 2, 3);
      }
    }
  }
  g.fillStyle = '#eadcc4';
  g.font = '13px Consolas';
  g.fillText(`${title}  ${round(mono.length / RATE)} s`, 8, 16);
  for (const hz of [100, 440, 1000, 4000]) g.fillText(`${hz}`, 4, top + H * (1 - Math.log(hz / 40) / Math.log(300)));
}
const picture = (): string => $<HTMLCanvasElement>('view').toDataURL('image/png');

// ---------------------------------------------------------------- audit

const bench = {
  async instruments() {
    const out: Record<string, unknown>[] = [];
    for (const inst of INSTRUMENTS) {
      const range = inst in RANGES ? RANGES[inst as keyof typeof RANGES] : null;
      const notes = range ? [range[0], Math.round((range[0] + range[1]) / 2), range[1]] : [0];
      for (const midi of notes) {
        const ch = await renderJob({ kind: 'note', spec: { inst, midi, layer: 1, dur: 1, art: 'plain', take: 0 } });
        const hz = midiToHz(midi);
        out.push({ inst, midi, ...describe(ch), cents: range ? round(centsBetween(measurePitch(ch[0]!, RATE, hz, 0.15, 0.3), hz)) : null });
      }
    }
    return out;
  },
  async mood(mood: ScoreMood, seconds = 60, seed = 'audit') {
    const t0 = performance.now();
    const { channels, deck } = await renderMood(mood, seconds, seed);
    draw(channels, `${mood} (${seed})`);
    const windows: number[] = [];
    for (let i = 0; i + 10 * RATE <= channels[0]!.length; i += 10 * RATE) windows.push(round(loudness(channels.map((c) => c.subarray(i, i + 10 * RATE)), RATE).integrated));
    const l = stats(channels[0]!).rms;
    const r = stats(channels[1]!).rms;
    return {
      mood, seed, ...describe(channels), onsets: round(onsetDensity(channels[0]!, RATE)), notes: deck.notes, dropped: deck.dropped, silence: longestSilence(channels[0]!), balance: round(gainToDb(l / r)), per10s: windows.join(' '),
      form: deck.history.map((h) => h.label).join(' '), ms: Math.round(performance.now() - t0),
    };
  },
  /** Loudness of each part on its own: who is in front, who is behind. */
  async stems(mood: ScoreMood, seconds = 60, seed = 'audit', detailed = false) {
    const out: Record<string, number> = {};
    const tune = (e: { role: string }): boolean => e.role === 'lead' || e.role === 'answer';
    for (const [name, solo] of [['melody', tune], ['band', (e: { role: string }) => !tune(e)]] as const) {
      out[name] = round(loudness((await renderMood(mood, seconds, seed, solo)).channels, RATE).integrated);
    }
    if (detailed) for (const role of ['lead', 'answer', 'comp', 'bass', 'pad', 'perc', 'colour']) {
      const { channels } = await renderMood(mood, seconds, seed, (e) => e.role === role);
      out[role] = round(loudness(channels, RATE).integrated);
    }
    return { mood, ...out };
  },
  async loud(mood: ScoreMood, seconds: number, seeds: number) {
    const all: number[] = [];
    let peak = -99;
    for (let i = 0; i < seeds; i++) {
      const { channels } = await renderMood(mood, seconds, `cal${i}`);
      all.push(round(loudness(channels, RATE).integrated));
      peak = Math.max(peak, gainToDb(Math.max(...channels.map((c) => stats(c).peak))));
    }
    return { mood, mean: round(all.reduce((a, b) => a + b, 0) / all.length), all, peak: round(peak) };
  },
  async sfx(id: SfxId, opts?: PlayOpts) {
    const ch = await renderSfx(id, opts);
    draw(ch, id);
    return { id, ...describe(ch), balance: round(gainToDb(stats(ch[0]!).rms / Math.max(1e-6, stats(ch[1]!).rms))) };
  },
  async bed(id: BedId) {
    const ch = await renderJob({ kind: 'bed', id });
    draw(ch, id);
    const c = ch[0]!;
    // The jump at the loop point compared with an ordinary step of the same signal.
    return { id, ...describe(ch), seam: round(Math.abs(c[0]! - c[c.length - 1]!), 4) };
  },
  async creature(id: CreatureId, take: number) {
    const ch = await renderJob({ kind: 'creature', id, take });
    draw(ch, `${id} ${take}`);
    return { id, take, ...describe(ch) };
  },
  /** Ambience in real scenes, through the whole chain. */
  async scene(s: Scene, seconds = 20) {
    const { ctx, bank, mixer } = await stage(seconds);
    for (const id of BEDS) await bank.request({ kind: 'bed', id }, 0);
    const amb = new AmbiencePlayer(ctx, bank, mixer, 'audit');
    amb.set(s);
    // Beds open in promise callbacks; the clock of an offline context only starts when asked.
    await new Promise((r) => setTimeout(r, 50));
    amb.update(1);
    await new Promise((r) => setTimeout(r, s.nearSaloon > 0 ? 1500 : 50));
    amb.update(seconds);
    const out = channelsOf(await ctx.startRendering());
    draw(out, JSON.stringify(s));
    bank.dispose();
    return { ...s, ...describe(out) };
  },
  picture,
  live: null as InspectableDirector | null,
  tap: null as { stop(): Float32Array[] } | null,
  /** Records what the real director sends to the speakers. */
  async record() {
    const rig = director.rig();
    if (!rig) throw new Error('unlock first');
    const code = "registerProcessor('tap', class extends AudioWorkletProcessor { process(i){ const c=i[0]; if(c.length) this.port.postMessage(c.map(x=>x.slice())); return true; } })";
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    await rig.ctx.audioWorklet.addModule(url);
    const node = new AudioWorkletNode(rig.ctx, 'tap', { channelCount: 2, channelCountMode: 'explicit' });
    const parts: Float32Array[][] = [];
    node.port.onmessage = (e: MessageEvent<Float32Array[]>) => parts.push(e.data);
    rig.mixer.out.connect(node);
    this.tap = {
      stop: () => {
        rig.mixer.out.disconnect(node);
        return [0, 1].map((k) => {
          const out = new Float32Array(parts.length * 128);
          parts.forEach((p, i) => out.set(p[k]!, i * 128));
          return out;
        });
      },
    };
  },
  finish(title: string) {
    const ch = this.tap!.stop();
    this.tap = null;
    draw(ch, title);
    return { title, ...describe(ch), silence: longestSilence(ch[0]!) };
  },
};
export type Bench = typeof bench;
declare global {
  interface Window {
    bench: Bench;
    director: InspectableDirector;
  }
}

// ---------------------------------------------------------------- hands-on panel

const director = createDirector();
bench.live = director;
window.bench = bench;
window.director = director;
const log = (x: unknown): void => {
  $('log').textContent = `${JSON.stringify(x)}\n${$('log').textContent ?? ''}`.slice(0, 20000);
};
const panel = $('panel');
function group(title: string): (label: string, onClick: (b: HTMLButtonElement) => void) => HTMLButtonElement {
  const h = document.createElement('h2');
  h.textContent = title;
  const box = document.createElement('div');
  panel.append(h, box);
  return (label, onClick) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => {
      director.unlock();
      onClick(b);
    };
    box.append(b);
    return b;
  };
}
const moodButtons = new Map<MusicMood, HTMLButtonElement>();
const addMood = group('Musica');
for (const m of MOODS) {
  moodButtons.set(m, addMood(m, () => {
    director.setMood(m);
    moodButtons.forEach((b, id) => b.classList.toggle('on', id === m));
  }));
}
const addSfx = group('Efeitos (clique: perto | Shift: longe a direita | Alt: atras da parede)');
let modifiers = { shift: false, alt: false };
window.addEventListener('pointerdown', (e) => (modifiers = { shift: e.shiftKey, alt: e.altKey }), true);
for (const id of SFX_IDS) {
  addSfx(id, () => director.play(id, modifiers.shift ? { at: { x: 9, y: -9, level: 0 } } : modifiers.alt ? { at: { x: 2, y: 2, level: 0 }, muffled: true } : {}));
}
addSfx('caminhar', () => {
  for (let i = 0; i < 12; i++) setTimeout(() => director.play((['step_sand', 'step_wood', 'step_stone', 'step_grass'] as const)[Math.floor(i / 3)]!), i * 330);
});
const scene: Scene = { night: false, indoors: false, weather: 'clear', storm: false, nearSaloon: 0 };
const addScene = group('Ambiente');
const toggle = (key: 'night' | 'indoors' | 'storm', label: string): HTMLButtonElement =>
  addScene(label, (b) => {
    scene[key] = !scene[key];
    b.classList.toggle('on', scene[key]);
    director.setAmbience(scene);
  });
toggle('night', 'noite');
toggle('indoors', 'interior');
toggle('storm', 'tempestade');
for (const w of ['clear', 'windy', 'dusty', 'rain'] as const) addScene(w, () => director.setAmbience(Object.assign(scene, { weather: w })));
for (const n of [0, 0.3, 1]) addScene(`saloon ${n}`, () => director.setAmbience(Object.assign(scene, { nearSaloon: n })));

async function playJob(job: Job): Promise<void> {
  const rig = director.rig();
  if (!rig) return;
  const b = await rig.bank.request(job, 0);
  const src = new AudioBufferSourceNode(rig.ctx, { buffer: b });
  src.connect(rig.mixer.sfx);
  src.start();
}
const addInst = group('Instrumentos (uma frase curta)');
const PHRASE = [0, 7, 12, 11, 7, 4, 2, 0];
for (const inst of INSTRUMENTS) {
  addInst(inst, () => {
    const range = inst in RANGES ? RANGES[inst as keyof typeof RANGES] : null;
    PHRASE.slice(0, range ? 8 : 4).forEach((p, i) => {
      const midi = range ? Math.min(range[1], Math.ceil((range[0] + 5) / 12) * 12 + p) : 0;
      setTimeout(() => void playJob({ kind: 'note', spec: { inst, midi, layer: 1, dur: i === 7 ? 1.2 : 0.3, art: 'plain', take: i % 3 } }), i * 330);
    });
  });
}
const addCreature = group('Bichos e ruidos da cidade');
for (const id of CREATURES) addCreature(id, () => void playJob({ kind: 'creature', id, take: Math.floor(Math.random() * CREATURE_TAKES) }));

const volumes = { master: 0.8, music: 0.7, sfx: 0.85, ambience: 0.75 };
const volBox = document.createElement('div');
volBox.append(Object.assign(document.createElement('h2'), { textContent: 'Volumes' }));
for (const key of Object.keys(volumes) as (keyof typeof volumes)[]) {
  const label = document.createElement('label');
  const input = Object.assign(document.createElement('input'), { type: 'range', min: '0', max: '1', step: '0.01', value: String(volumes[key]) });
  input.oninput = () => {
    volumes[key] = Number(input.value);
    director.setVolumes(volumes);
  };
  label.append(key, input);
  volBox.append(label);
}
panel.append(volBox);

const measure = $('measure');
const tool = (label: string, run: () => Promise<unknown>): void => {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = () => void run().then(log);
  measure.append(b);
};
for (const m of SCORES) tool(m, () => bench.mood(m, 60, Math.random().toString(36).slice(2)));
tool('todos os instrumentos', () => bench.instruments());
tool('todos os efeitos', async () => {
  const all: unknown[] = [];
  for (const id of SFX_IDS) all.push(await bench.sfx(id));
  return all;
});

let analyser: AnalyserNode | null = null;
const scopeCanvas = $<HTMLCanvasElement>('scope');
const wave = new Float32Array(2048);
function frame(): void {
  const rig = director.rig();
  if (rig) {
    if (!analyser) {
      analyser = new AnalyserNode(rig.ctx, { fftSize: 2048 });
      rig.mixer.out.connect(analyser);
    }
    analyser.getFloatTimeDomainData(wave);
    const g = scopeCanvas.getContext('2d')!;
    g.fillStyle = 'rgba(18,13,10,.45)';
    g.fillRect(0, 0, scopeCanvas.width, scopeCanvas.height);
    g.strokeStyle = '#e3a35c';
    g.beginPath();
    wave.forEach((v, i) => g.lineTo((i / wave.length) * scopeCanvas.width, 55 - v * 54));
    g.stroke();
    const { mood, deck } = rig.music.status;
    const s = deck?.playing;
    $('now').textContent = `${mood}${s ? ` - peca ${s.piece + 1}, ${s.label}, ${Math.round(s.bpm)} bpm, energia ${round(s.energy, 2)}` : ''} | vozes ${rig.sfx.active} | buffers ${rig.bank.size.buffers}, na fila ${rig.bank.size.waiting}, notas ${round(rig.bank.size.noteMb)} MB | camas ${rig.ambience.status.beds.join(', ')}`;
  }
  requestAnimationFrame(frame);
}
frame();
