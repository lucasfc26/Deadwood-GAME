import type { DawnReport } from '@deadwood/protocol';
import { allIds, living, msg, send } from './core.js';
import { lookOf } from './describe.js';
import type { Body, GameMsg, Match } from './state.js';
import { placeOf } from './errands.js';

/**
 * The morning paper. It only knows what a town could know: who is missing, what was heard, what was broken. It never
 * names an author, a role that the rules keep hidden, a poisoning that can still be cured, a foiled attack or anything learned by an ability.
 */
type Article = DawnReport['articles'][number];

const deathArticle = (m: Match, b: Body): Article => {
  const name = m.byId.get(b.playerId)?.name ?? '';
  if (!b.found) return { text: msg('news.missing', { name }), tone: 'mystery', illustration: 'missing' };
  return { text: msg(`news.death_${b.cause as 'knife'}`, { name, place: b.placeName }), tone: 'bad', illustration: b.cause };
};

export function publishNews(m: Match): DawnReport {
  const r = m.rng.news;
  const night = m.night;
  const articles: Article[] = night.deaths.map((b) => deathArticle(m, b));

  if (night.shots.length > 0) {
    const place = r.pick(night.shots).placeName;
    articles.push({ text: msg(r.chance(0.6) ? 'news.shots_place' : 'news.shots', { place, count: night.shots.length }), tone: 'bad', illustration: 'gun' });
  }
  if (night.burgled.length > 0) articles.push({ text: msg('news.burgled', { place: r.pick(night.burgled).placeName }), tone: 'bad', illustration: 'safe' });
  if (night.struggles.length > 0 && r.chance(0.55)) articles.push({ text: msg('news.struggle', { place: r.pick(night.struggles).placeName }), tone: 'mystery', illustration: 'fight' });
  if (night.bells > 0) articles.push({ text: msg('news.bell'), tone: 'mystery', illustration: 'bell' });
  if (night.windows.length > 0 && r.chance(0.6)) articles.push({ text: msg('news.window', { place: r.pick(night.windows).placeName }), tone: 'mystery', illustration: 'window' });
  const last = m.eventHistory.filter((h) => h.round === m.round).at(-1);
  if (last) articles.push({ text: msg(`news.event_${last.id as 'sandstorm'}`), tone: 'event', illustration: last.id });

  // Somebody always saw a hat somewhere. True two times out of three, and never tied to a crime.
  const visits = m.placeLog.filter((e) => e.round === m.round && e.phase === 'NIGHT' && e.dir === 'in');
  if (visits.length > 0 && r.chance(0.7)) {
    const v = r.pick(visits);
    const who = r.chance(0.66) ? m.byId.get(v.playerId) : r.pick(m.players);
    const item = m.map.interactables.find((i) => i.buildingId === v.buildingId);
    const place = m.map.buildings.find((b) => b.id === v.buildingId)?.name ?? (item ? placeOf(m, item) : '');
    if (who) articles.push({ text: msg('news.sighting', { look: lookOf(who, r), place, clock: v.clock }), tone: 'mystery', illustration: 'silhouette' });
  }

  const dead = night.deaths;
  const headline: GameMsg =
    dead.length > 1 ? msg('headline.massacre', { count: dead.length })
    : dead.length === 1 ? headlineForOne(m, dead[0] as Body)
    : night.shots.length > 0 ? msg('headline.shots')
    : night.burgled.length > 0 ? msg('headline.burglary')
    : msg(`headline.quiet_${r.int(1, 5) as 1}`, { town: m.map.lore.townName, mayor: m.map.lore.mayor });

  if (articles.length < 5) articles.push({ text: msg(`news.weather_${m.forecast.weather}`), tone: 'info', illustration: 'weather' });
  const fillers = r.shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14] as const);
  const people = living(m);
  while (articles.length < 4) {
    articles.push({
      text: msg(`news.filler_${fillers.pop() ?? 1}`, { town: m.map.lore.townName, mayor: m.map.lore.mayor, name: people.length > 0 ? r.pick(people).name : m.map.lore.mayor }),
      tone: 'info', illustration: 'ad',
    });
  }

  const report: DawnReport = {
    round: m.round, paperName: m.map.lore.newspaper, headline, articles: articles.slice(0, 6),
    deaths: dead.map((b) => {
      const p = m.byId.get(b.playerId);
      return { playerId: b.playerId, role: p?.publicRole ? p.role.id : null, placeName: b.found ? b.placeName : '' };
    }),
  };
  send(m, allIds(m), 'game:dawn', report);
  return report;
}

function headlineForOne(m: Match, b: Body): GameMsg {
  const name = m.byId.get(b.playerId)?.name ?? '';
  if (!b.found) return msg('headline.missing', { name });
  return msg(`headline.death_${m.rng.news.int(1, 4) as 1}`, { name, place: b.placeName, town: m.map.lore.townName });
}
