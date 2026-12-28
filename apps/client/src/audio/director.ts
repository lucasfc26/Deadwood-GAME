import type { AudioDirector, MusicMood, SfxId } from '../contracts';
import { AmbiencePlayer, type Scene } from './engine/ambience';
import { Bank } from './engine/bank';
import { Mixer, type Volumes } from './engine/mixer';
import { MusicPlayer } from './engine/music';
import { SfxPlayer } from './engine/sfx';
import type { Place } from './engine/spatial';

export interface DirectorOptions {
  /** Fix it to hear the same score twice. */
  seed?: string;
  useWorker?: boolean;
}
export interface Rig {
  ctx: AudioContext;
  bank: Bank;
  mixer: Mixer;
  music: MusicPlayer;
  sfx: SfxPlayer;
  ambience: AmbiencePlayer;
}
/** The director plus a window into the engine, for the dev page. */
export interface InspectableDirector extends AudioDirector {
  rig(): Rig | null;
}
const TICK_MS = 100;
/** Hidden tabs only get one timer per second: schedule further ahead so the music does not stutter. */
const HORIZON = { visible: 0.6, hidden: 3 };
const GESTURES = ['pointerdown', 'keydown', 'touchend'] as const;

export function createDirector(options: DirectorOptions = {}): InspectableDirector {
  const seed = options.seed ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  let rig: Rig | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let disposed = false;
  // Everything may be set before the first gesture; it is applied when the context exists.
  let volumes: Volumes = { master: 0.8, music: 0.7, sfx: 0.85, ambience: 0.75 };
  let mood: MusicMood = 'silence';
  let scene: Scene | null = null;
  let ear: Place = { x: 0, y: 0, level: 0 };

  const tick = (): void => {
    if (!rig || rig.ctx.state !== 'running') return;
    const horizon = document.hidden ? HORIZON.hidden : HORIZON.visible;
    rig.music.pump(horizon);
    rig.ambience.update(horizon);
    rig.sfx.update();
  };
  /** Phones and some laptops suspend the context behind our back; any gesture or return to the tab revives it. */
  const revive = (): void => {
    if (rig && !disposed && rig.ctx.state !== 'running' && rig.ctx.state !== 'closed') void rig.ctx.resume().catch(() => undefined);
  };
  const onVisibility = (): void => {
    if (!document.hidden) revive();
    // Fill the longer horizon before the browser starts throttling timers.
    tick();
  };

  return {
    unlock() {
      if (disposed) return;
      if (rig) {
        revive();
        return;
      }
      if (typeof AudioContext === 'undefined') return;
      let ctx: AudioContext;
      try {
        ctx = new AudioContext({ latencyHint: 'interactive' });
      } catch {
        // No audio device, or too many contexts: the game goes on in silence.
        return;
      }
      const bank = new Bank(ctx, undefined, options.useWorker ?? true);
      const mixer = new Mixer(ctx, bank);
      rig = {
        ctx, bank, mixer, music: new MusicPlayer(ctx, bank, mixer.musicIn, seed), sfx: new SfxPlayer(ctx, bank, mixer), ambience: new AmbiencePlayer(ctx, bank, mixer, seed),
      };
      mixer.setVolumes(volumes, 0.08);
      rig.sfx.setListener(ear);
      if (scene) rig.ambience.set(scene);
      rig.music.setMood(mood);
      rig.sfx.warmUp();
      revive();
      timer = setInterval(tick, TICK_MS);
      document.addEventListener('visibilitychange', onVisibility);
      for (const g of GESTURES) window.addEventListener(g, revive, { capture: true, passive: true });
    },
    setVolumes(v) {
      volumes = { ...v };
      rig?.mixer.setVolumes(volumes);
    },
    setMood(m) {
      mood = m;
      rig?.music.setMood(m);
      // Back at the menu there is no town around us; the next match describes its own.
      if (m === 'menu') {
        scene = null;
        rig?.ambience.clear();
      }
    },
    setAmbience(a) {
      scene = { ...a };
      rig?.ambience.set(scene);
    },
    setListener(x, y, level) {
      ear = { x, y, level };
      rig?.sfx.setListener(ear);
    },
    play(id: SfxId, opts) {
      // A suspended context would queue the sound and fire them all at once on return.
      if (rig?.ctx.state === 'running') rig.sfx.play(id, opts);
    },
    dispose() {
      disposed = true;
      if (timer) clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      for (const g of GESTURES) window.removeEventListener(g, revive, { capture: true });
      if (rig) {
        rig.music.dispose();
        rig.ambience.dispose();
        rig.sfx.stopAll();
        rig.bank.dispose();
        void rig.ctx.close().catch(() => undefined);
        rig = null;
      }
    },
    rig: () => rig,
  };
}
