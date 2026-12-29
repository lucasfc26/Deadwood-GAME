/** Names of the bots a host can add to a room. They always carry the "Bot" so that nobody takes them for a person. */
export const BOT_NAMES: readonly string[] = ['Zeca', 'Dita', 'Tião', 'Rosa', 'Chico', 'Nena', 'Juca', 'Lola', 'Bento', 'Cida', 'Nico', 'Vera'].map((n) => `Bot ${n}`);

/** What bots say. They speak little, and never claim to have seen something they did not see. */
export const BOT_LINES = {
  day: [
    'Bom dia, povo.', 'Vou cuidar da minha tarefa.', 'Esse vento não traz coisa boa.', 'Tem poeira até no café hoje.', 'Dia bom para trabalhar.',
    'Se precisar de mim, estou por aqui.', 'Que calor, hein?', 'Ando de olho em todo mundo.',
  ],
  /** From the second day on. */
  morning: ['Alguém viu alguma coisa ontem à noite?', 'Você leu o jornal?', 'Dormi com um olho aberto.', 'Quem andou pela rua de noite?'],
  crisis: ['Corram, precisam de nós!', 'Alguém me ajuda aqui?', 'Estou indo para lá.', 'Depressa, o tempo está acabando!'],
  night: ['Quem está aí?', 'Fique longe de mim.', 'Noite ruim para andar sozinho.', 'Ouvi passos.', 'Melhor ficar perto da luz.', 'Não gosto desse silêncio.'],
  /** Backed by evidence in hand. */
  accuse: ['O que eu tenho no caderno aponta para {name}.', 'Juntei as pistas, e elas levam a {name}.', '{name}, explique as provas que eu tenho.'],
  /** Backed by the speaker's own eyes and the time of death in the paper. */
  seen: [
    'Vi {name} {em:place} às {clock}. {victim} morreu ali entre {from} e {to}.',
    '{name}, o que você fazia {em:place} às {clock}? {victim} morreu ali, entre {from} e {to}.',
  ],
  hunch: ['Não tenho prova, mas desconfio de {name}.', 'É só palpite: {name}.'],
  alibi: ['Às {clock} eu estava {em:place}. Perguntem a quem passou por lá.', 'Não fui eu. Às {clock} eu andava {em:place}.'],
  evidence: ['Olhem o que eu achei.', 'Tenho uma prova. Está na mesa.', 'Isto aqui precisa de explicação.'],
  defense: ['Não fui eu. Olhem as provas antes de votar.', 'Vocês vão se arrepender disso.', 'Estão acusando a pessoa errada.'],
} as const;
