import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

export interface Settings {
  volumes: { master: number; music: number; sfx: number; ambience: number };
  zoom: number;
  /** How fast the mouse turns the head in first and third person. */
  look: number;
  quality: 'low' | 'medium' | 'high';
  shadows: boolean;
  /** auto follows the operating system. */
  motion: 'auto' | 'reduced' | 'full';
  textScale: number;
  /** Seat and faction colours that survive the common forms of colour blindness. */
  safeColors: boolean;
  /** Stronger panels and text over the world. */
  highContrast: boolean;
  chatOpen: boolean;
  roleOpen: boolean;
  minimapOpen: boolean;
  /** The plaque that says what to do next. */
  tips: boolean;
  /** Set the first time this person walks, so that the first tip is not repeated. */
  walked: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  volumes: { master: 0.8, music: 0.6, sfx: 0.9, ambience: 0.7 },
  zoom: 1,
  look: 1,
  quality: 'high',
  shadows: true,
  motion: 'auto',
  textScale: 1,
  safeColors: false,
  highContrast: false,
  chatOpen: true,
  roleOpen: true,
  minimapOpen: true,
  tips: true,
  walked: false,
};

const clamp = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);

/** localStorage is user-editable and survives upgrades, so nothing read from it is trusted. */
export function sanitizeSettings(raw: unknown): Settings {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const v = (typeof r.volumes === 'object' && r.volumes !== null ? r.volumes : {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  return {
    volumes: {
      master: clamp(v.master, 0, 1, d.volumes.master), music: clamp(v.music, 0, 1, d.volumes.music),
      sfx: clamp(v.sfx, 0, 1, d.volumes.sfx), ambience: clamp(v.ambience, 0, 1, d.volumes.ambience),
    },
    zoom: clamp(r.zoom, 0.6, 1.6, d.zoom),
    look: clamp(r.look, 0.3, 2.5, d.look),
    quality: oneOf(r.quality, ['low', 'medium', 'high'], d.quality),
    shadows: bool(r.shadows, d.shadows),
    motion: oneOf(r.motion, ['auto', 'reduced', 'full'], d.motion),
    textScale: clamp(r.textScale, 0.85, 1.4, d.textScale),
    safeColors: bool(r.safeColors, d.safeColors),
    highContrast: bool(r.highContrast, d.highContrast),
    chatOpen: bool(r.chatOpen, d.chatOpen),
    roleOpen: bool(r.roleOpen, d.roleOpen),
    minimapOpen: bool(r.minimapOpen, d.minimapOpen),
    tips: bool(r.tips, d.tips),
    walked: bool(r.walked, d.walked),
  };
}

/** Falls back to memory where storage is blocked (private windows, tests). */
export const safeStorage = (): StateStorage => {
  const memory = new Map<string, string>();
  const real = () => {
    try {
      return globalThis.localStorage ?? null;
    } catch {
      return null;
    }
  };
  return {
    getItem: (k) => { try { return real()?.getItem(k) ?? memory.get(k) ?? null; } catch { return memory.get(k) ?? null; } },
    setItem: (k, v) => { memory.set(k, v); try { real()?.setItem(k, v); } catch { /* quota or privacy mode */ } },
    removeItem: (k) => { memory.delete(k); try { real()?.removeItem(k); } catch { /* same */ } },
  };
};

export interface SettingsStore extends Settings {
  update(patch: Partial<Settings>): void;
  setVolume(channel: keyof Settings['volumes'], value: number): void;
  reset(): void;
}

export const useSettings = create<SettingsStore>()(
  persist(
    (set) => ({
      ...DEFAULT_SETTINGS,
      update: (patch) => set((s) => sanitizeSettings({ ...s, ...patch })),
      setVolume: (channel, value) => set((s) => ({ volumes: { ...s.volumes, [channel]: Math.min(1, Math.max(0, value)) } })),
      reset: () => set(DEFAULT_SETTINGS),
    }),
    {
      name: 'deadwood.settings',
      version: 1,
      storage: createJSONStorage(safeStorage),
      partialize: (s) => sanitizeSettings(s),
      merge: (saved, current) => ({ ...current, ...sanitizeSettings(saved) }),
    },
  ),
);

export const systemPrefersReducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const reducedMotion = (s: Pick<Settings, 'motion'> = useSettings.getState()) =>
  s.motion === 'reduced' || (s.motion === 'auto' && systemPrefersReducedMotion());
