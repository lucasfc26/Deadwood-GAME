/** Control, zero-width and bidi-override characters: used to forge names and break layouts, never to talk. */
// eslint-disable-next-line no-control-regex
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g;

export const cleanText = (value: string): string => value.replace(UNSAFE, ' ').replace(/\s+/g, ' ').trim();
