import type { SfxId } from '../../contracts';
import { renderBed, renderCreature, type BedId, type CreatureId } from '../dsp/ambience';
import { renderImpulse, type SpaceId } from '../dsp/impulse';
import { noteKey, renderNote, type NoteSpec } from '../dsp/instruments';
import { renderSfx } from '../dsp/sfx';

/** Everything that can be printed to a buffer. */
export type Job =
  | { kind: 'note'; spec: NoteSpec }
  | { kind: 'sfx'; id: SfxId; take: number }
  | { kind: 'bed'; id: BedId }
  | { kind: 'creature'; id: CreatureId; take: number }
  | { kind: 'space'; id: SpaceId };

export function jobKey(j: Job): string {
  switch (j.kind) {
    case 'note': return noteKey(j.spec);
    case 'sfx':
    case 'creature': return `${j.kind}/${j.id}/${j.take}`;
    default: return `${j.kind}/${j.id}`;
  }
}
/** Pure: the same job always gives the same samples, wherever it runs. */
export function bake(j: Job, rate: number): Float32Array[] {
  switch (j.kind) {
    case 'note': return [renderNote(j.spec, rate)];
    case 'sfx': return [renderSfx(j.id, j.take, rate)];
    case 'creature': return [renderCreature(j.id, j.take, rate)];
    case 'bed': return renderBed(j.id, rate);
    case 'space': return renderImpulse(j.id, rate);
  }
}
export interface BakeRequest {
  key: string;
  job: Job;
  rate: number;
}
export interface BakeReply {
  key: string;
  channels: Float32Array[];
}
