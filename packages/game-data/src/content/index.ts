import { withPreposition } from './grammar.js';
import { CATALOG_TEXT } from './catalog.js';
import { INVESTIGATION_TEXT } from './investigation.js';
import { LORE_TEXT } from './lore.js';
import { MESSAGES_TEXT } from './messages.js';
import { ROLES_TEXT } from './roles.js';
import { TOWN_TEXT } from './town.js';

const TEXT = { ...ROLES_TEXT, ...CATALOG_TEXT, ...TOWN_TEXT, ...INVESTIGATION_TEXT, ...MESSAGES_TEXT, ...LORE_TEXT } as const;

/** Every key that exists. The engine builds its messages with this type, so a missing text is a compile error. */
export type ContentKey = keyof typeof TEXT;

/**
 * Brazilian Portuguese texts of everything the engine and the data can mention. Placeholders: `{param}`,
 * `{count|um|vários}` (plural) and `{de:place}` (preposition contracted with the article).
 */
export const CONTENT_PT_BR: Record<string, string> = TEXT;

/** Groups: preposition, parameter, singular, plural. */
export const PLACEHOLDER = /\{(?:(\w+):)?(\w+)(?:\|([^|{}]*)\|([^{}]*))?\}/g;
export { withPreposition } from './grammar.js';

/** Resolves nested messages; missing pieces are left visible so that they are noticed. */
export function formatContent(
  message: { key: string; params?: Record<string, unknown> }, dictionary: Record<string, string> = CONTENT_PT_BR,
): string {
  const template = dictionary[message.key];
  if (template === undefined) return message.key;
  return template.replace(PLACEHOLDER, (whole, preposition: string | undefined, name: string, one?: string, many?: string) => {
    const v = message.params?.[name];
    if (v === undefined || v === null) return whole;
    if (one !== undefined) return Number(v) === 1 ? one : (many ?? '');
    const text = typeof v === 'object' ? formatContent(v as { key: string; params?: Record<string, unknown> }, dictionary) : String(v);
    return preposition ? withPreposition(preposition, text) : text;
  });
}
