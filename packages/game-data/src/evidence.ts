import type { EvidenceType } from '@deadwood/shared';

/** Which attributes of the person it points to appear in the text. A forger rewrites exactly these. */
export type SubjectAspect = 'name' | 'look' | 'cloth' | 'sole';
export interface EvidenceTemplate {
  type: EvidenceType;
  /** How the holder came by it: `origin.<origin>`. */
  origin: 'saw' | 'heard' | 'found' | 'search' | 'job' | 'paper' | 'gossip' | 'letter' | 'receipt';
  /** 0..1 estimate shown to the holder. Forged pieces keep the value of the genuine one. */
  reliability: number;
  about: SubjectAspect[];
}
const t = (type: EvidenceType, origin: EvidenceTemplate['origin'], reliability: number, about: SubjectAspect[] = []): EvidenceTemplate => ({
  type, origin, reliability, about,
});

/** Text of template X = content key `evidence.X`. */
export const EVIDENCE_TEMPLATES = {
  // Perception
  witness_clear: t('witness', 'saw', 0.9, ['name']),
  witness_shape: t('witness', 'saw', 0.5, ['look']),
  witness_noise: t('witness', 'heard', 0.35),
  // Crime scenes
  body: t('body_report', 'found', 0.8),
  body_poison: t('body_report', 'found', 0.8),
  scene_cloth: t('fabric', 'found', 0.6, ['cloth']),
  scene_sole: t('footprint', 'found', 0.6, ['sole']),
  scene_casing: t('casing', 'found', 0.8),
  scene_blood: t('blood', 'found', 0.6),
  scene_vial: t('poison', 'found', 0.7),
  scene_look: t('investigation', 'job', 0.65, ['look']),
  scene_drag: t('blood', 'job', 0.7),
  scene_escape: t('footprint', 'job', 0.7),
  scene_fuel: t('object', 'found', 0.6, ['sole']),
  trap_scrap: t('object', 'found', 0.6, ['cloth']),
  break_in: t('object', 'found', 0.6, ['sole']),
  // Professional readings
  autopsy: t('body_report', 'job', 0.85),
  behaviour_suspicious: t('investigation', 'job', 0.7, ['name']),
  behaviour_murky: t('investigation', 'job', 0.4, ['name']),
  behaviour_calm: t('investigation', 'job', 0.65, ['name']),
  authentic: t('investigation', 'job', 0.75),
  tampered: t('investigation', 'job', 0.75),
  tracks: t('footprint', 'job', 0.6, ['sole']),
  boots: t('footprint', 'job', 0.9, ['name', 'sole']),
  stakeout: t('investigation', 'job', 0.7),
  stakeout_none: t('investigation', 'job', 0.7),
  house_rumors: t('rumor', 'job', 0.55),
  doorstep: t('investigation', 'job', 0.8),
  tail: t('investigation', 'job', 0.85, ['name']),
  // Papers
  archive: t('document', 'paper', 0.55),
  ledger: t('document', 'paper', 0.75, ['name']),
  epitaph: t('body_report', 'paper', 0.5),
  poster: t('document', 'paper', 0.6, ['look', 'sole']),
  bounty_look: t('document', 'paper', 0.8, ['look']),
  bounty_sole: t('document', 'paper', 0.8, ['sole']),
  bounty_place: t('document', 'gossip', 0.6),
  receipt: t('document', 'receipt', 0.8, ['name']),
  gold_receipt: t('document', 'receipt', 0.9, ['name']),
  // Hearsay
  rumor_visit: t('rumor', 'gossip', 0.4, ['name']),
  rumor_shape: t('rumor', 'gossip', 0.35, ['look']),
  rumor_shady: t('rumor', 'gossip', 0.3, ['name']),
  whisper_1: t('rumor', 'gossip', 0.4, ['name']),
  whisper_2: t('rumor', 'gossip', 0.4, ['name']),
  whisper_3: t('rumor', 'gossip', 0.4, ['name']),
} as const satisfies Record<string, EvidenceTemplate>;
export type EvidenceTemplateId = keyof typeof EVIDENCE_TEMPLATES;
