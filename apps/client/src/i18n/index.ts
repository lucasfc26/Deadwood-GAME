import * as gameData from '@deadwood/game-data';
import type { Msg } from '@deadwood/shared';
import { UI_PT_BR } from './pt-BR';
import { createTranslator, hasKey, type Dictionary, type Params } from './translator';

/** Adding a language = one UI dictionary here plus one content dictionary in game-data. */
export const LOCALES = ['pt-BR'] as const;
export type Locale = (typeof LOCALES)[number];

const contentOf = (name: string): Dictionary => {
  const value = (gameData as unknown as Record<string, unknown>)[name];
  return typeof value === 'object' && value !== null ? (value as Dictionary) : {};
};
const DICTIONARIES: Record<Locale, readonly Dictionary[]> = {
  // Content first: the rules team owns the wording of everything the server names.
  'pt-BR': [contentOf('CONTENT_PT_BR'), UI_PT_BR],
};

const warned = new Set<string>();
const report = (key: string) => {
  if (!import.meta.env?.DEV || warned.has(key)) return;
  warned.add(key);
  console.warn(`[i18n] missing key: ${key}`);
};

let locale: Locale = 'pt-BR';
let current = createTranslator(DICTIONARIES[locale], report);

export function setLocale(next: Locale): void {
  locale = next;
  current = createTranslator(DICTIONARIES[next], report);
  if (typeof document !== 'undefined') document.documentElement.lang = next;
}
export const getLocale = (): Locale => locale;

export const t = (key: string, params?: Params): string => current(key, params);
/** Translates a server message. */
export const tm = (msg: Msg): string => current(msg.key, msg.params);
export const has = (key: string): boolean => hasKey(DICTIONARIES[locale], key);
/** First key that exists, for optional content. */
export const tFirst = (keys: readonly string[], params?: Params): string => t(keys.find(has) ?? keys[0] ?? '', params);
/** Server errors may be newer than this client: never show a raw key to a player. */
export const tError = (msg: Msg): string => (has(msg.key) ? tm(msg) : t('error.unknown'));

export const formatNumber = (n: number): string => new Intl.NumberFormat(locale).format(n);
export const formatDate = (iso: string): string =>
  new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
export const formatDay = (iso: string): string => new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'short' }).format(new Date(iso));
export const formatClock = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
export type { Dictionary, Params } from './translator';
