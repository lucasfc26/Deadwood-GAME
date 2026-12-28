import { CONTENT_PT_BR } from '@deadwood/game-data';
import { describe, expect, it } from 'vitest';
import { formatClock, has, t, tError, tFirst, tm } from './index';
import { UI_PT_BR } from './pt-BR';
import { createTranslator } from './translator';

const SOURCES = import.meta.glob(['../ui/**/*.{ts,tsx}', '../net/*.ts', '../state/*.ts', '../main.tsx', '!../ui/dev/**', '!../**/*.test.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

describe('translator', () => {
  const missing: string[] = [];
  const tr = createTranslator([{ hi: 'Oi, {name}!', votes: '{n} {n|voto|votos}', role: 'o Xerife' }, { hi: 'ignored', extra: 'x' }], (k) => missing.push(k));

  it('fills parameters and lets the first dictionary win', () => {
    expect(tr('hi', { name: 'Ana' })).toBe('Oi, Ana!');
    expect(tr('extra')).toBe('x');
  });
  it('translates nested messages before inserting them', () => {
    expect(tr('hi', { name: { key: 'role' } })).toBe('Oi, o Xerife!');
    expect(tr('hi', { name: { key: 'hi', params: { name: { key: 'role' } } } })).toBe('Oi, Oi, o Xerife!!');
  });
  it('picks plurals', () => {
    expect([0, 1, 2].map((n) => tr('votes', { n }))).toEqual(['0 votos', '1 voto', '2 votos']);
  });
  it('does not expand templates that come from players', () => {
    expect(tr('hi', { name: '{name}' })).toBe('Oi, {name}!');
  });
  it('keeps unknown placeholders visible and reports unknown keys', () => {
    expect(tr('hi')).toBe('Oi, {name}!');
    expect(tr('nope')).toBe('nope');
    expect(tr('toString')).toBe('toString');
    expect(missing).toEqual(['nope', 'toString']);
  });
});

describe('pt-BR', () => {
  it('serves both the interface and the game content', () => {
    expect(has('menu.play')).toBe(true);
    for (const key of Object.keys(CONTENT_PT_BR)) expect(has(key), key).toBe(true);
  });
  it('does not redefine game content', () => {
    expect(Object.keys(UI_PT_BR).filter((k) => Object.hasOwn(CONTENT_PT_BR, k))).toEqual([]);
  });
  it('has every key written in the source', () => {
    const files = Object.entries(SOURCES);
    expect(files.length).toBeGreaterThan(40);
    const lost = files.flatMap(([file, code]) =>
      [...code.matchAll(/\b(?:t|tFirst)\((?:[^()'`]*\? )?'([a-z][\w.]*)'(?: : '([a-z][\w.]*)')?/g)].flatMap((m) => [m[1], m[2]])
        .filter((k): k is string => k !== undefined && !has(k)).map((k) => `${file}: ${k}`));
    expect(lost).toEqual([]);
  });
  it('never shows a raw key for an error it does not know', () => {
    expect(tError({ key: 'some.future_error' })).toBe(t('error.unknown'));
    expect(tm({ key: 'error.offline' })).not.toBe('error.offline');
    expect(tFirst(['missing.key', 'menu.play'])).toBe(t('menu.play'));
  });
  it('formats the clock by rounding up, so 0:00 means over', () => {
    expect([180000, 59001, 1, 0, -5].map(formatClock)).toEqual(['3:00', '1:00', '0:01', '0:00', '0:00']);
  });
});
