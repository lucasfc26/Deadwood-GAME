/** Names and flavour, in Brazilian Portuguese. Purely cosmetic: draws from its own random streams. */
import type { PlaceKind, Rng, TownLore } from '@deadwood/shared';

type Gender = 'm' | 'f';
/** Noun plus its gender, so that adjectives and prepositions agree. */
const CREATURES: readonly (readonly [string, Gender])[] = [
  ['Mula', 'f'], ['Coiote', 'm'], ['Urubu', 'm'], ['Cascavel', 'f'], ['Bode', 'm'], ['Tatu', 'm'], ['Galinha', 'f'], ['Búfalo', 'm'],
  ['Escorpião', 'm'], ['Jumento', 'm'], ['Raposa', 'f'], ['Coruja', 'f'], ['Lagarto', 'm'], ['Potranca', 'f'], ['Corvo', 'm'], ['Doninha', 'f'],
];
const TRAITS: readonly (readonly [string, string])[] = [
  ['Manco', 'Manca'], ['Caolho', 'Caolha'], ['Endividado', 'Endividada'], ['Banguela', 'Banguela'], ['Sonolento', 'Sonolenta'],
  ['Teimoso', 'Teimosa'], ['Bêbado', 'Bêbada'], ['Arrependido', 'Arrependida'], ['Vesgo', 'Vesga'], ['Ruivo', 'Ruiva'],
  ['Empoeirado', 'Empoeirada'], ['Desconfiado', 'Desconfiada'], ['Sem Dono', 'Sem Dona'], ['Dançante', 'Dançante'],
];
const FIRST = [
  'Ezequiel', 'Jeremias', 'Dorotéia', 'Clementina', 'Bartolomeu', 'Horácio', 'Filomena', 'Percival', 'Zulmira', 'Tibúrcio', 'Leocádia',
  'Anacleto', 'Eulália', 'Gumercindo', 'Josefina', 'Silvério', 'Amélia', 'Cornélio', 'Ofélia', 'Belarmino', 'Hortência', 'Virgílio',
] as const;
const LAST = [
  'Pé-de-Chumbo', 'Mão-Leve', 'Boaventura', 'Pólvora', 'Dente-de-Ouro', 'Carabina', 'Poeira', 'Espora', 'Tranca-Rua', 'Bigode', 'Ferradura',
  'Quebra-Galho', 'Nogueira', 'Sete-Vidas', 'Bala-Perdida', 'Cascalho', 'Rapadura', 'Trovão', 'Magalhães', 'Vintém', 'Sapato-Furado', 'Pistola',
] as const;
const TOWN_HEAD = ['Poço', 'Vale', 'Arroio', 'Morro', 'Vila', 'Passo', 'Cruz', 'Barranco', 'Serra', 'Curva', 'Descanso', 'Porteira'] as const;
const TOWN_TAIL = [
  'Seco', 'do Urubu', 'da Mula Morta', 'do Enforcado', 'da Última Bala', 'sem Lei', 'da Viúva Alegre', 'do Diabo Cansado', 'do Ouro Falso',
  'da Boa Morte', 'do Coiote', 'das Sete Covas', 'da Bota Furada', 'do Perdão', 'da Poeira', 'do Cacto Torto', 'da Forca Velha',
] as const;
const STREETS = [
  'Rua da Poeira', 'Rua do Duelo', 'Rua das Esporas', 'Rua da Bala Perdida', 'Rua dos Bigodes', 'Rua do Meio-Dia', 'Rua da Ferradura',
  'Rua do Xerife Morto', 'Rua das Viúvas', 'Rua da Boa Mira', 'Rua do Último Gole', 'Rua dos Devedores', 'Rua da Sela Vazia', 'Rua do Chapéu Furado',
  'Rua das Promessas', 'Rua do Cavalo Doido', 'Rua da Pepita', 'Rua do Bom Motivo',
] as const;
const ALLEYS = [
  'Beco do Suspiro', 'Beco da Faca', 'Beco do Gato', 'Beco sem Testemunha', 'Beco da Garrafa', 'Beco do Cochicho', 'Beco da Aposta',
  'Beco do Tropeço', 'Beco da Sombra', 'Beco do Rato', 'Beco dos Dedos Leves', 'Beco da Lamparina', 'Beco do Calote', 'Beco do Juramento',
  'Beco da Carta Marcada', 'Beco do Bueiro', 'Beco da Meia-Noite', 'Beco do Adeus',
] as const;
const PLAZAS = ['Praça do Fundador', 'Praça da Forca', 'Praça do Poço', 'Praça da Justiça', 'Praça do Sol a Pino', 'Praça da Concórdia', 'Praça dos Discursos'] as const;
const CEMETERIES = ['Cemitério Bota Virada', 'Cemitério da Boa Terra', 'Cemitério Sete Palmos', 'Cemitério do Último Trago', 'Cemitério Paz Tardia'] as const;
const PAPERS = ['A Gazeta', 'O Clarim', 'O Boato', 'A Tribuna', 'O Mexerico', 'O Correio', 'A Trombeta', 'O Estilhaço'] as const;
const PAPER_TAIL = ['da Fronteira', 'do Meio-Dia', 'da Poeira', 'Independente', 'dos Vivos', 'da Verdade Relativa', 'Imparcial (Quase)', 'do Oeste'] as const;

const creature = (rng: Rng): string => {
  const [noun, g] = rng.pick(CREATURES);
  const trait = rng.pick(TRAITS);
  return `${noun} ${g === 'm' ? trait[0] : trait[1]}`;
};
const person = (rng: Rng): string => `${rng.pick(FIRST)} ${rng.pick(LAST)}`;

function placeName(kind: PlaceKind, rng: Rng, town: string): string {
  switch (kind) {
    case 'saloon': return `Saloon ${rng.pick([creature, creature, () => rng.pick(['Último Trago', 'Dama de Espadas', 'Copo Furado', 'Dente de Ouro', 'Fígado Valente'])])(rng)}`;
    case 'sheriff_office': return rng.pick(['Delegacia', 'Delegacia Central', `Delegacia ${rng.pick(['Mão Firme', 'Olho Vivo', 'Ordem e Pólvora', 'Estrela Torta'])}`]);
    case 'bank': return `Banco ${rng.pick(['Cofre Furado', 'Boa-Fé', 'Pepita & Filhos', 'Vintém de Prata', 'Mão Fechada', 'Quase Seguro', 'do Juro Alto'])}`;
    case 'hotel': return `Hotel ${rng.pick(['Percevejo Real', 'Sono Leve', 'Lençol Limpo', 'Grande Oeste', 'Duas Estrelas', 'Boa Noite', `Dona ${rng.pick(['Dorotéia', 'Filomena', 'Zulmira', 'Leocádia'])}`])}`;
    case 'clinic': return `Clínica ${rng.pick(['Bisturi Cego', 'Santa Paciência', 'Quase Curado', 'Boa Sorte', `Dr. ${rng.pick(LAST)}`])}`;
    case 'church': return `Igreja ${rng.pick(['de São Tiroteio', 'do Perdão Rápido', 'de Santa Poeira', 'dos Arrependidos', 'de São Jerônimo'])}`;
    case 'warehouse': return `Armazém ${rng.pick(['Secos & Suspeitos', 'Tem de Tudo', 'Peso Honesto', 'Três Irmãos', 'Caixote Fundo', 'Fiado Só Amanhã'])}`;
    case 'blacksmith': return `Ferraria ${rng.pick(['Bigorna Rachada', 'Ferro Quente', 'Casco de Ferro', 'Martelo Surdo', `do ${rng.pick(['Tibúrcio', 'Anacleto', 'Silvério', 'Belarmino'])}`])}`;
    case 'station': return `Estação ${town}`;
    case 'residence': return rng.pick([() => `Casa de ${person(rng)}`, () => `Rancho ${creature(rng)}`, () => `Casa da Família ${rng.pick(LAST)}`])();
    case 'cemetery': return rng.pick(CEMETERIES);
    case 'plaza': return rng.pick(PLAZAS);
    case 'alley': return rng.pick(ALLEYS);
    case 'street': return rng.pick(STREETS);
    case 'outskirts': return 'Arredores';
  }
}

/** Hands out names that never repeat within a town. */
export class Namer {
  readonly town: string;
  private readonly used = new Set<string>();

  constructor(private readonly rng: Rng) {
    this.town = `${rng.pick(TOWN_HEAD)} ${rng.pick(TOWN_TAIL)}`;
    // "Poço Seco" agrees; the feminine heads need "Seca".
    if (/^(Vila|Cruz|Serra|Curva|Porteira) Seco$/.test(this.town)) this.town = this.town.replace('Seco', 'Seca');
  }

  name(kind: PlaceKind): string {
    let name = '';
    for (let i = 0; i < 30; i++) {
      name = placeName(kind, this.rng, this.town);
      if (!this.used.has(name)) break;
    }
    for (let n = 2; this.used.has(name); n++) name = `${name.replace(/ \d+$/, '')} ${n}`;
    this.used.add(name);
    return name;
  }
}

/**
 * Portuguese templates of the town's story. `TownLore.story` carries only a key and params; the Rules team copies these
 * texts into the content dictionary. Every story receives every param, so translations may use any of them.
 */
export const LORE_STORY_TEMPLATES: Record<string, string> = {
  'lore.story.1': '{town} nasceu em {founded}, quando {founder} jurou ter achado ouro aqui. Era pirita. A cidade ficou por teimosia, e {mayor} governa por falta de concorrentes.',
  'lore.story.2': 'Em {founded}, a carroça de {founder} quebrou neste exato lugar. Ninguém soube consertar, então fundaram {town} em volta dela.',
  'lore.story.3': 'Dizem que {founder} ganhou {town} num jogo de cartas em {founded}, com cinco ases na mão. No {saloon}, ninguém pergunta pelo quinto.',
  'lore.story.4': '{town} já teve {number} xerifes. O recorde de permanência é de onze dias. {newspaper} mantém a contagem na primeira página.',
  'lore.story.5': 'O trem chegou a {town} por erro de mapa, em {founded}. {mayor} mandou construir a estação antes que alguém percebesse.',
  'lore.story.6': 'O {bank} foi assaltado {number} vezes desde {founded}. Em três delas, segundo {newspaper}, o próprio cofre ajudou.',
  'lore.story.7': '{founder} prometeu que {town} seria a capital do Oeste. Hoje tem um poço, um sino e gente demais dizendo que estava dormindo na hora do crime.',
  'lore.story.8': 'Um {animal} foi eleito prefeito de {town} em {founded}. Fez um bom governo. {mayor} ainda sofre com a comparação.',
  'lore.story.9': 'Nada acontece em {town} sem que {newspaper} publique antes. Ontem saiu o obituário de alguém que ainda está vivo.',
  'lore.story.10': 'O sino da {church} toca sozinho desde {founded}. {mayor} culpa o vento. O coveiro prefere não comentar.',
  'lore.story.11': '{founder} enterrou a fortuna em algum lugar de {town} e morreu antes de desenhar o mapa. Já cavaram {number} buracos; dois deles viraram o cemitério.',
  'lore.story.12': 'No {hotel}, o quarto treze está sempre reservado em nome de {founder}, morto em {founded}. A conta continua sendo paga.',
};

export function makeLore(rng: Rng, namer: Namer, nameOf: (kind: PlaceKind) => string): TownLore {
  const founded = rng.int(1848, 1879);
  const mayor = person(rng);
  let founder = person(rng);
  while (founder === mayor) founder = person(rng);
  const newspaper = `${rng.pick(PAPERS)} ${rng.pick(PAPER_TAIL)}`;
  return {
    townName: namer.town,
    founded,
    mayor,
    newspaper,
    story: {
      key: `lore.story.${rng.int(1, 12)}`,
      params: {
        town: namer.town, founded, founder, mayor, newspaper, number: rng.int(7, 38), animal: rng.pick(['bode', 'jumento', 'galo', 'cachorro', 'porco']),
        saloon: nameOf('saloon'), bank: nameOf('bank'), hotel: nameOf('hotel'), church: nameOf('church'),
      },
    },
  };
}
