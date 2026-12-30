import type { ArtBaker, CreateArtBaker } from '../contracts';
import { Engine } from './engine/engine';
import { Slicer } from './engine/scheduler';
import { mountLiveTown } from './live/town';
import { bakeCharacterSheet } from './rig/bake';
import { bakePortraitCanvas } from './rig/portrait';
import { mountArtStage } from './stage/stage';
import { bakeTownArt } from './town/bake';

/** How long the bake target stays allocated after the last job. */
const IDLE_MS = 4000;

/** The engine is created lazily: importing this module costs nothing until something is baked. */
export const createArtBaker: CreateArtBaker = (): ArtBaker => {
  let engine: Engine | null = null;
  let characters: Promise<void> | null = null;
  let towns: Promise<void> | null = null;
  let jobs = 0;
  let timer = 0;
  const get = (): Engine => (engine ??= new Engine({ bake: true }));
  /** Jobs may overlap: no job ever yields between lighting something and drawing it. */
  const run = async <T>(job: (e: Engine) => Promise<T>): Promise<T> => {
    jobs++;
    window.clearTimeout(timer);
    try { return await job(get()); } finally {
      if (--jobs === 0) timer = window.setTimeout(() => { if (jobs === 0) engine?.rest(); }, IDLE_MS);
    }
  };
  const readyCharacters = (e: Engine): Promise<void> => (characters ??= e.warmUp('character'));
  const readyTowns = (e: Engine): Promise<void> => (towns ??= e.warmUp('town'));
  return {
    bakeCharacter: (a) => run(async (e) => { await readyCharacters(e); return bakeCharacterSheet(e, a, new Slicer()); }),
    bakePortrait: (a, size, opts) => run(async (e) => { await readyCharacters(e); return bakePortraitCanvas(e, a, size, opts); }),
    bakeTown: (map, onProgress) => run(async (e) => { await readyTowns(e); return bakeTownArt(e, map, onProgress ?? (() => undefined)); }),
    mountTown: (canvas, map, onProgress) => mountLiveTown(canvas, map, onProgress ?? (() => undefined)),
    mountStage: (canvas, opts) => mountArtStage(canvas, opts),
    dispose() { window.clearTimeout(timer); engine?.dispose(); engine = null; characters = towns = null; },
  };
};
