import type { NewsReport } from '@deadwood/protocol';
import { allIds, clockAt, living, msg, send } from './core.js';
import { deathWindow } from './bodies.js';
import { lookOf } from './describe.js';
import { listMsg } from './effects/info.js';
import type { Body, Fact, GameMsg, Match } from './state.js';

/**
 * The extra edition, out on the steps of the court at every meeting. It only knows what a town could know, and always at
 * what time: who is missing, what was heard, what was broken. It never names an author, a role that the rules keep hidden,
 * a poisoning that can still be cured, a foiled attack or anything learned by an ability. The one exception is the reward
 * for a town that has done all its work: the names of the outlaws.
 */
type Article = NewsReport['articles'][number];
/** Half the span in which a reader is told that somebody died, in town minutes. */
const GUESS_MIN = 40;

const deathArticle = (m: Match, b: Body): Article => {
  const name = m.byId.get(b.playerId)?.name ?? '';
  if (!b.found) return { text: msg('news.missing', { name }), tone: 'mystery', illustration: 'missing' };
  return { text: msg(`news.death_${b.cause}`, { name, place: b.placeName, ...deathWindow(b, GUESS_MIN) }), tone: 'bad', illustration: b.cause };
};
const facts = (list: readonly Fact[]): { place: string; clock: string; count: number } => ({ place: list[0]?.placeName ?? '', clock: list[0]?.clock ?? '', count: list.length });

export function publishNews(m: Match, cause: NewsReport['cause']): NewsReport {
  const r = m.rng.news;
  const news = m.news;
  const outlaws = cause === 'exposed' ? living(m).filter((p) => p.faction === 'GANG') : [];
  const articles: Article[] = [];
  if (outlaws.length > 0) articles.push({ text: msg('news.exposed', { list: listMsg(outlaws.slice(0, 4).map((p) => msg('list.name', { name: p.name }))) }), tone: 'event', illustration: 'silhouette' });
  articles.push(...news.deaths.map((b) => deathArticle(m, b)));

  if (news.shots.length > 0) articles.push({ text: msg('news.shots', facts(r.shuffle(news.shots))), tone: 'bad', illustration: 'gun' });
  for (const c of news.crises) {
    articles.push({ text: msg(`news.crisis_${c.kind}`, { place: c.placeName, clock: c.clock }), tone: 'event', illustration: c.kind });
    if (c.helpers.length > 0) articles.push({ text: msg('news.helpers', { list: listMsg(c.helpers.slice(0, 4).map((name) => msg('list.name', { name }))) }), tone: 'info', illustration: 'medal' });
  }
  if (news.burgled.length > 0) articles.push({ text: msg('news.burgled', facts(r.shuffle(news.burgled))), tone: 'bad', illustration: 'safe' });
  if (news.struggles.length > 0 && r.chance(0.7)) articles.push({ text: msg('news.struggle', facts(r.shuffle(news.struggles))), tone: 'mystery', illustration: 'fight' });
  if (news.windows.length > 0 && r.chance(0.6)) articles.push({ text: msg('news.window', facts(r.shuffle(news.windows))), tone: 'mystery', illustration: 'window' });

  // Somebody always saw a hat somewhere. True two times out of three, and never tied to a crime.
  const visits = m.placeLog.filter((e) => e.t >= news.since && e.dir === 'in');
  if (visits.length > 0 && r.chance(0.8)) {
    const v = r.pick(visits);
    const who = r.chance(0.66) ? m.byId.get(v.playerId) : r.pick(m.players);
    const place = m.map.buildings.find((b) => b.id === v.buildingId)?.name ?? '';
    if (who) articles.push({ text: msg('news.sighting', { look: lookOf(who, r), place, clock: v.clock }), tone: 'mystery', illustration: 'silhouette' });
  }
  const fillers = r.shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14] as const);
  const people = living(m);
  while (articles.length < 3) {
    articles.push({
      text: msg(`news.filler_${fillers.pop() ?? 1}`, { town: m.map.lore.townName, mayor: m.map.lore.mayor, name: people.length > 0 ? r.pick(people).name : m.map.lore.mayor }),
      tone: 'info', illustration: 'ad',
    });
  }

  const report: NewsReport = {
    round: m.round, clock: clockAt(m), cause, paperName: m.map.lore.newspaper, headline: headline(m, cause), articles: articles.slice(0, 7),
    deaths: news.deaths.map((b) => {
      const p = m.byId.get(b.playerId);
      const known = b.found ? { placeName: b.placeName, ...deathWindow(b, GUESS_MIN) } : { placeName: '', from: '', to: '' };
      return { playerId: b.playerId, role: p?.publicRole ? p.role.id : null, ...known };
    }),
    outlaws: outlaws.map((p) => p.id),
  };
  send(m, allIds(m), 'game:news', report);
  return report;
}

function headline(m: Match, cause: NewsReport['cause']): GameMsg {
  const { deaths, shots, crises, burgled } = m.news;
  const town = m.map.lore.townName;
  if (cause === 'exposed') return msg('headline.exposed');
  if (deaths.length > 1) return msg('headline.massacre', { count: deaths.length });
  const [b] = deaths;
  if (b) {
    const name = m.byId.get(b.playerId)?.name ?? '';
    return b.found ? msg(`headline.death_${m.rng.news.int(1, 4) as 1}`, { name, place: b.placeName, town }) : msg('headline.missing', { name });
  }
  if (shots.length > 0) return msg('headline.shots');
  if (crises.length > 0) return msg('headline.crisis', { town });
  if (burgled.length > 0) return msg('headline.burglary');
  return msg(`headline.quiet_${m.rng.news.int(1, 5) as 1}`, { town, mayor: m.map.lore.mayor });
}
