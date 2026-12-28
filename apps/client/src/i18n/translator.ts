import { PLACEHOLDER, withPreposition } from '@deadwood/game-data';
import type { Msg } from '@deadwood/shared';

export type Dictionary = Readonly<Record<string, string>>;
export type Params = Msg['params'];

/**
 * Template syntax:
 *   {name}               parameter; a nested Msg is translated first
 *   {count|um|vários}    plural pick on a numeric parameter
 *   {de:place}           preposition contracted with the article of the name, by the content's own grammar
 */
const TOKEN = PLACEHOLDER;

export interface Translator {
  (key: string, params?: Params): string;
}

export function createTranslator(dictionaries: readonly Dictionary[], onMissing?: (key: string) => void): Translator {
  const find = (key: string): string | undefined => {
    for (const d of dictionaries) {
      const hit = Object.hasOwn(d, key) ? d[key] : undefined;
      if (hit !== undefined) return hit;
    }
    return undefined;
  };
  const translate: Translator = (key, params) => {
    const template = find(key);
    if (template === undefined) {
      onMissing?.(key);
      return key;
    }
    return template.replace(TOKEN, (whole, preposition: string | undefined, name: string, one?: string, many?: string) => {
      const value = params && Object.hasOwn(params, name) ? params[name] : undefined;
      if (value === undefined) return whole;
      if (one !== undefined) return Number(value) === 1 ? one : (many ?? '');
      const text = typeof value === 'object' ? translate(value.key, value.params) : String(value);
      return preposition ? withPreposition(preposition, text) : text;
    });
  };
  return translate;
}

/** True when any dictionary can resolve the key. */
export const hasKey = (dictionaries: readonly Dictionary[], key: string) => dictionaries.some((d) => Object.hasOwn(d, key));
