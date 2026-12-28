/**
 * Portuguese contracts prepositions with the article of the place name ("de" + "a Praça" = "da Praça"), and the names
 * are generated, so texts write `{de:place}`, `{em:place}`, `{por:place}` or `{o:place}` and the contraction is chosen here.
 */
const FEMININE = new Set(['Avenida', 'Rua', 'Travessa', 'Praça', 'Igreja', 'Delegacia', 'Clínica', 'Estação', 'Casa', 'Ferraria', 'Plataforma', 'Linha']);
const MASCULINE = new Set(['Saloon', 'Banco', 'Hotel', 'Armazém', 'Cemitério', 'Beco', 'Rancho', 'Terreno']);
const PLURAL = new Set(['Arredores', 'Fundos:']);

const FORMS = {
  de: { f: 'da', m: 'do', p: 'dos', none: 'de' },
  em: { f: 'na', m: 'no', p: 'nos', none: 'em' },
  por: { f: 'pela', m: 'pelo', p: 'pelos', none: 'por' },
  // The article alone: "arrombou {o:place}".
  o: { f: 'a', m: 'o', p: 'os', none: '' },
} as const;

/** Names that take no article (towns, people) keep the bare preposition. */
export function withPreposition(preposition: string, name: string): string {
  const key = preposition.toLowerCase();
  const forms = Object.hasOwn(FORMS, key) ? FORMS[key as keyof typeof FORMS] : null;
  if (!forms) return `${preposition} ${name}`;
  const head = name.split(' ', 1)[0] ?? '';
  const form = FEMININE.has(head) ? forms.f : MASCULINE.has(head) ? forms.m : PLURAL.has(head) ? forms.p : forms.none;
  // Headlines are set in capitals: {DE:place}.
  return `${preposition === key ? form : form.toUpperCase()} ${name}`.trimStart();
}
