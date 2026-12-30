import type { ChatMessage, GameStart, NewsReport, Notification, PhaseInfo, RoomState, SelfState } from '@deadwood/protocol';
import type { EvidenceView } from '@deadwood/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { townClock } from './clock';
import { jot, placeNameOf } from './diary';
import { usableChannels, useMatch } from './match';
import { pruneNotes, useNotebook } from './notebook';
import { canStart, useRoom } from './room';
import { DEFAULT_SETTINGS, sanitizeSettings, useSettings } from './settings';

/** Only the fields the stores look at. */
const part = <T>(v: unknown): T => v as T;
const phase = (p: string) => part<PhaseInfo>({ phase: p, round: 1 });
const start = (over: object = {}) => part<GameStart>({ matchId: 'm1', townSeed: 's', settings: {}, you: 'me', players: [], phase: phase('PREPARATION'), self: { alive: true }, evidence: [], chat: [], trial: null, ...over });
const chat = (id: string, fromId = 'x') => part<ChatMessage>({ id, fromId, text: id });

describe('settings', () => {
  it('repairs whatever was in localStorage', () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings({ volumes: { master: 9, music: 'loud' }, zoom: Number.NaN, quality: 'ultra', shadows: 'yes', textScale: 0.1 })).toEqual({
      ...DEFAULT_SETTINGS, volumes: { ...DEFAULT_SETTINGS.volumes, master: 1 }, textScale: 0.85,
    });
  });
  it('updates, clamps and resets', () => {
    useSettings.getState().setVolume('music', -3);
    useSettings.getState().update({ safeColors: true, zoom: 50, look: 9 });
    expect(useSettings.getState()).toMatchObject({ safeColors: true, zoom: 1.6, look: 2.5, volumes: { music: 0 } });
    useSettings.getState().reset();
    expect(useSettings.getState()).toMatchObject({ ...DEFAULT_SETTINGS });
  });
});

describe('room', () => {
  const room = (id: string) => part<RoomState>({ id, members: [] });
  it('keeps the chat inside a room and clears it between rooms', () => {
    const s = useRoom.getState();
    s.setRoom(room('a'));
    s.addChat(chat('1'));
    s.addChat(chat('1'));
    s.setRoom(room('a'));
    expect(useRoom.getState().chat).toHaveLength(1);
    s.setRoom(room('b'));
    expect(useRoom.getState().chat).toHaveLength(0);
  });
  it('explains why a match cannot start', () => {
    const m = (name: string, isHost: boolean, ready: boolean, connected = true) => ({ name, isHost, ready, connected });
    expect(canStart(part({ members: [m('Host', true, false), m('Ana', false, true), m('Bia', false, false), m('Caio', false, true, false)] }), 5)).toEqual({ ok: false, missing: 1, waiting: ['Bia', 'Caio'] });
    expect(canStart(part({ members: [m('Host', true, false), m('Ana', false, true)] }), 2).ok).toBe(true);
  });
});

describe('match', () => {
  beforeEach(() => useMatch.getState().reset());
  const s = () => useMatch.getState();

  it('shows the role card at the start, not after a reload in mid-match', () => {
    s().start(start());
    expect(s().revealSeen).toBe(false);
    s().reset();
    s().start(start({ phase: phase('NIGHT') }));
    expect(s().revealSeen).toBe(true);
  });
  it('keeps the log on reconnection and drops it for another match', () => {
    s().start(start());
    s().notify(part<Notification>({ id: 'n1' }), 1, '08:00');
    s().notify(part<Notification>({ id: 'n1' }), 2, '08:05');
    s().start(start());
    expect(s().log).toHaveLength(1);
    s().start(start({ matchId: 'm2' }));
    expect(s().log).toHaveLength(0);
  });
  it('flags new evidence once and replaces updated evidence', () => {
    const e = (text: string) => part<EvidenceView>({ id: 'e1', text });
    s().addEvidence(e('a'));
    expect(s().freshEvidence.has('e1')).toBe(true);
    s().seeEvidence();
    s().addEvidence(e('b'));
    expect(s().evidence).toEqual([e('b')]);
    expect(s().freshEvidence.size).toBe(0);
  });
  it('drops evidence that the server says is gone', () => {
    s().start(start());
    s().addEvidence(part<EvidenceView>({ id: 'e1' }));
    s().addEvidence(part<EvidenceView>({ id: 'e2' }));
    s().removeEvidence('e1');
    expect(s().evidence.map((e) => e.id)).toEqual(['e2']);
  });
  it('never unfolds the newspaper by itself, and folds it when the vote starts', () => {
    s().start(start());
    s().setPhase(phase('DISCUSSION'));
    s().setNews(part<NewsReport>({ round: 1 }));
    expect(s().newsOpen).toBe(false);
    s().openNews(true);
    s().setPhase(phase('DISCUSSION'));
    expect(s().newsOpen).toBe(true);
    s().setPhase(phase('VOTING'));
    expect(s().newsOpen).toBe(false);
  });
  it('counts unread messages from others only', () => {
    s().start(start());
    s().addChat(chat('1', 'me'));
    s().addChat(chat('2', 'ana'));
    expect(s().unread).toBe(1);
    s().readChat();
    expect(s().unread).toBe(0);
  });
  it('drops a pending target when the phase changes', () => {
    s().setTargeting({ abilityId: 'x', target: 'player', range: 3 });
    s().setPhase(phase('NIGHT'));
    expect(s().targeting).toBeNull();
  });
  it('keeps the aim while the same phase goes on', () => {
    s().setPhase(phase('NIGHT'));
    s().setTargeting({ abilityId: 'x', target: 'player', range: 3 });
    s().setPhase(phase('NIGHT'));
    expect(s().targeting).not.toBeNull();
  });
  it('does not notify for a hover that says the same', () => {
    const hover = (inRange: boolean) => part<Parameters<ReturnType<typeof s>['setHover']>[0]>({ kind: 'interactable', id: 'door', inRange, labelKey: 'k' });
    s().setHover(hover(true));
    let calls = 0;
    const off = useMatch.subscribe(() => { calls++; });
    s().setHover(hover(true));
    expect(calls).toBe(0);
    s().setHover(hover(false));
    expect(calls).toBe(1);
    off();
  });
  it('offers only the channels that work right now', () => {
    const self = (o: object) => part<SelfState>({ alive: true, faction: 'TOWN', allies: [], ...o });
    const at = (p: string, o: object = {}, trial: unknown = null) => usableChannels({ phase: phase(p), self: self(o), trial: part(trial), settings: null });
    const gang = { faction: 'GANG', allies: ['a'] };
    expect(at('DAY')).toEqual(['near']);
    expect(at('NIGHT', gang)).toEqual(['near', 'gang']);
    expect(at('VOTING', gang, {})).toEqual(['trial', 'gang']);
    expect(at('DAY', { faction: 'GANG' })).toEqual(['near']);
    expect(at('NIGHT', { ...gang, alive: false })).toEqual(['dead']);
    expect(at('FINISHED')).toEqual([]);
  });
});

describe('notebook', () => {
  it('marks, unmarks and annotates per match', () => {
    const n = useNotebook.getState();
    n.mark('m', 'ana', 'suspect');
    n.mark('m', 'bia', 'trusted');
    n.mark('m', 'ana', null);
    n.setPlayerNote('m', 'bia', 'x'.repeat(500));
    expect(useNotebook.getState().byMatch.m).toMatchObject({ marks: { bia: 'trusted' } });
    expect(useNotebook.getState().byMatch.m?.perPlayer.bia).toHaveLength(200);
  });
  it('keeps only the most recent matches', () => {
    const all = Object.fromEntries([1, 2, 3].map((i) => [`m${i}`, { text: '', marks: {}, perPlayer: {}, touchedAt: i }]));
    expect(Object.keys(pruneNotes(all, 2))).toEqual(['m3', 'm2']);
  });
});

describe('town clock', () => {
  const day = { clock: { from: 360, to: 1140 }, startedAt: 1000, endsAt: 2000 };
  it('runs evenly through the phase and past midnight', () => {
    expect(townClock(day, 1000)).toBe('06:00');
    expect(townClock(day, 1500)).toBe('12:30');
    expect(townClock(day, 9999)).toBe('19:00');
    expect(townClock({ ...day, clock: { from: 1140, to: 1800 } }, 2000)).toBe('06:00');
  });
  it('stands still during a meeting', () => {
    expect(townClock({ clock: { from: 615, to: 615 }, startedAt: 5, endsAt: 5 }, 90)).toBe('10:15');
  });
});

describe('diary', () => {
  it('extends the last line of whoever stays, and starts another when they move', () => {
    let d = jot([], [{ playerId: 'a', place: 'Saloon' }, { playerId: 'b', place: null }], 1, '08:00');
    d = jot(d, [{ playerId: 'a', place: 'Saloon' }], 1, '08:10');
    d = jot(d, [{ playerId: 'a', place: 'Banco' }], 1, '08:20');
    expect(d).toEqual([
      { playerId: 'a', place: 'Saloon', round: 1, from: '08:00', to: '08:10' },
      { playerId: 'b', place: null, round: 1, from: '08:00', to: '08:00' },
      { playerId: 'a', place: 'Banco', round: 1, from: '08:20', to: '08:20' },
    ]);
    expect(jot(d, [{ playerId: 'a', place: 'Banco' }], 1, '08:20')).toBe(d);
  });
  it('names the building first, then the open area', () => {
    const map = part<Parameters<typeof placeNameOf>[0]>({
      buildings: [{ name: 'Banco', rect: { x: 0, y: 0, w: 4, h: 4 } }], areas: [{ name: 'Praça', buildingId: null, x: 0, y: 0, w: 9, h: 9 }],
    });
    expect([placeNameOf(map, 1, 1), placeNameOf(map, 6, 6), placeNameOf(map, 20, 1)]).toEqual(['Banco', 'Praça', null]);
  });
});
