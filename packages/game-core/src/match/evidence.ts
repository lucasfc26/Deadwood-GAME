import type { EvidenceView, PlayerId, Rng, WorldPos } from '@deadwood/shared';
import { EVIDENCE_TEMPLATES, type EvidenceTemplate, type EvidenceTemplateId } from '@deadwood/game-data';
import { allIds, clockAt, dist, living, msg, newId, notify, placeNameAt, record, round1, send } from './core.js';
import { clothOf, lookOf } from './describe.js';
import type { EvidenceRec, Match, MsgParams, Player, WorldClue } from './state.js';
import { visibleSpot } from './visibility.js';

export const templateOf = (id: EvidenceTemplateId): EvidenceTemplate => EVIDENCE_TEMPLATES[id];

/** The parameters that identify the person a piece points to. Genuine and forged pieces go through here alike. */
export function subjectParams(id: EvidenceTemplateId, subject: Player, rng: Rng): MsgParams {
  const out: MsgParams = {};
  for (const aspect of templateOf(id).about) {
    if (aspect === 'name') out['name'] = subject.name;
    else if (aspect === 'look') out['look'] = lookOf(subject, rng);
    else if (aspect === 'cloth') out['cloth'] = clothOf(subject.appearance);
    else out['sole'] = msg(`sole.${subject.sole as 0}`);
  }
  return out;
}

export function makeEvidence(
  m: Match, template: EvidenceTemplateId, pos: WorldPos,
  opts: { subject?: Player | null; params?: MsgParams; reliability?: number; forgedBy?: PlayerId; placeName?: string } = {},
): EvidenceRec {
  const base = templateOf(template);
  const placeName = opts.placeName ?? placeNameAt(m, pos);
  const rec: EvidenceRec = {
    id: newId(m, 'e'), template, round: m.round, clock: clockAt(m), t: m.now - m.start, placeName,
    params: { place: placeName, clock: clockAt(m), ...opts.params, ...(opts.subject ? subjectParams(template, opts.subject, m.rng.evidence) : {}) },
    pos: { ...pos }, subject: opts.subject?.id ?? null,
    forged: opts.forgedBy !== undefined, forgedBy: opts.forgedBy ?? null, holders: [], sharedBy: null,
    reliability: opts.reliability ?? base.reliability,
  };
  m.evidence.set(rec.id, rec);
  return rec;
}

/** What a holder sees. Nothing here depends on `forged`: tampering must stay undetectable from the payload. */
export function viewOf(rec: EvidenceRec): EvidenceView {
  const t = templateOf(rec.template);
  return {
    id: rec.id, type: t.type, origin: msg(`origin.${t.origin}`), text: msg(`evidence.${rec.template}`, rec.params),
    round: rec.round, clock: rec.clock, placeName: rec.placeName, x: round1(rec.pos.x), y: round1(rec.pos.y),
    reliability: rec.reliability, sharedBy: rec.sharedBy,
  };
}

export function giveEvidence(m: Match, p: Player, rec: EvidenceRec): void {
  if (!p.alive) return;
  if (!rec.holders.includes(p.id)) rec.holders.push(p.id);
  p.evidence.add(rec.id);
  send(m, [p.id], 'evidence:found', viewOf(rec));
}

export function heldBy(m: Match, p: Player): EvidenceRec[] {
  return [...p.evidence].map((id) => m.evidence.get(id)).filter((e): e is EvidenceRec => e !== undefined);
}

/** Everybody gets a copy; from then on it is public and can no longer be rewritten. */
export function shareEvidence(m: Match, p: Player, rec: EvidenceRec): void {
  rec.sharedBy = p.id;
  for (const q of m.players) {
    q.evidence.add(rec.id);
    if (q.alive && !rec.holders.includes(q.id)) rec.holders.push(q.id);
  }
  send(m, allIds(m), 'evidence:found', viewOf(rec));
  notify(m, m.players, 'mystery', msg('notify.evidence_shared', { name: p.name }), { icon: 'paper' });
  record(m, 1, msg(rec.forged ? 'timeline.shared_forged' : 'timeline.shared', { name: p.name }), [p.id], p.pos);
}

export function dropClue(m: Match, evidence: EvidenceRec, authors: PlayerId[], spread = 0.6): WorldClue {
  const r = m.rng.evidence;
  const near = m.world.nearestFree({
    x: evidence.pos.x + r.range(-spread, spread), y: evidence.pos.y + r.range(-spread, spread), level: evidence.pos.level,
  });
  const clue: WorldClue = { evidence, pos: near, authors, round: m.round };
  m.clues.push(clue);
  return clue;
}

/** Loose clues are picked up by walking over them where there is light to notice them. */
export function collectClues(m: Match): void {
  if (m.clues.length === 0) return;
  for (const p of living(m)) {
    if (p.frozen || p.hidden) continue;
    for (let i = m.clues.length - 1; i >= 0; i--) {
      const clue = m.clues[i];
      if (!clue || clue.pos.level !== p.pos.level || clue.authors.includes(p.id)) continue;
      const d = dist(clue.pos, p.pos);
      if (d > 1.5 || (d > 0.7 && !visibleSpot(m, clue.pos))) continue;
      if (!m.world.lineOfSight(p.pos, clue.pos, m.doorOpen)) continue;
      m.clues.splice(i, 1);
      giveEvidence(m, p, clue.evidence);
      record(m, 1, msg('timeline.clue_found', { name: p.name, place: clue.evidence.placeName }), [p.id], p.pos);
    }
  }
}
