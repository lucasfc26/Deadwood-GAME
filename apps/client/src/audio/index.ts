import type { CreateAudioDirector } from '../contracts';
import { createDirector } from './director';

/** Procedural music, effects and ambience. Nothing is downloaded: every sound is synthesised in the browser. */
export const createAudioDirector: CreateAudioDirector = () => createDirector();
