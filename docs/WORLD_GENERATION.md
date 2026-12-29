# Geração procedural do mundo

Código: `packages/game-core/src/world`. TypeScript puro, sem Node nem DOM. Servidor e cliente geram a mesma cidade a partir
da seed; o mapa nunca trafega pela rede.

```ts
import { createWorld, generateTown } from '@deadwood/game-core';
const world = createWorld(generateTown(seed));
```

## Tamanhos

`sizedSeed(seed, size)` acrescenta `.small` ou `.large`; sem sufixo a cidade é média, igual às de antes. Os nove estabelecimentos existem
sempre. Mudam as casas (2, de 3 a 5, de 8 a 9), as ruas, a praça e o porte dos prédios. Área típica: 4.300, 5.900 e 9.100 tiles.

## Etapas de `generateTown(seed)`

1. **Projetar construções** (`interiors.ts`, `furniture.ts`, `blueprint.ts`). Cada estabelecimento tem um modelo que sorteia
   tamanho, ordem e proporção dos cômodos, liga-os por portas e mobilia cada um conforme a função. Trabalha em coordenadas
   locais, sempre com a fachada para +y.
2. **Planejar o terreno** (`plan.ts`). Quatro fileiras de lotes, três ruas e uma travessa, cortadas por uma via
   norte-sul que se desloca na avenida principal. A ferrovia fica ao norte (estação na primeira fileira) ou a oeste (estação
   fechando a avenida). Uma busca aleatória distribui as construções nas oito meias-fileiras.
3. **Carimbar** (`stamp.ts`). Espelha metade das construções e vira algumas de esquina para leste.
4. **Vestir o exterior** (`outdoors.ts`, `draft.ts`). Barreira natural, praça, cemitério, ferrovia, postes, varandas, currais,
   pomares, hortas, acampamentos, feira, becos e vegetação.
5. **Transpor** metade das cidades (x <-> y). Fachadas sul e leste trocam de lugar, então todas continuam voltadas à câmera.
6. **Validar** (`validate.ts`). Se falhar, sorteia de novo com a seed derivada `seed#1`, `seed#2`...

### Por que as cidades são sempre jogáveis

- Todo objeto sólido cabe nos tiles que reserva; "tiles livres em volta" implica "um jogador passa em volta".
- Dentro: `Blueprint.place` recusa um móvel que isole qualquer tile ou esconda algo útil.
- Fora: `Draft.canBlock` só aceita um objeto se os tiles livres ao redor dele formarem um único trecho. É um teste local que
  preserva a conexão da cidade inteira.
- Os vãos da barreira são menores que o diâmetro do jogador (0,56).
- A validação usa a colisão real, com raio 0,28 e nos dois andares: portas (dois lados), cômodos, interações, spawns, assentos
  do júri e barreira. Interações dispensáveis (`window`, `search`, `hide`, `sit`, `work`) que ficaram inacessíveis viram
  cenário em vez de reprovar a cidade.

## Convenções que os consumidores precisam conhecer

| Tema | Regra |
|---|---|
| Arestas | Cada aresta tem no máximo um entre `Wall`, `Door` e `WindowDef`. Uma janela **não** tem parede junto. |
| Andar superior | Ocupa a mesma área do térreo. Fora dela `floors[1]` é 0. |
| Escadas | Três degraus em linha. `Interactable.refId`, `Stairs.id` e o prop do térreo usam o mesmo id (`stairs_saloon`). No andar 1 existe outro prop `stairs` com `variant` 1 e `opaque: false`: é a abertura com guarda-corpo. |
| Ids de construção | `saloon`, `hotel`, `bank`, `sheriff_office`, `clinic`, `church`, `warehouse`, `blacksmith`, `station`, `residence_1` a `residence_5`. |
| Lanternas de fachada | O prop tem `buildingId: null` (sempre visível); a luz tem o id da construção, então apaga com ela. Postes têm `null` nos dois. |
| `refId` nulo | Só o sino (`ring_bell`), que não tem prop próprio. A caixa de correio aponta para um `fence_post`. |
| Portas e janelas | O ponto de interação fica na própria aresta. Não use `lineOfSight` até ele. |
| `Prop.solid` | Já vem girado. As medidas em rotação 0 estão em `PROP_SPECS`, exportado para a equipe de Arte. |
| Áreas | Ordem do específico ao geral; ids `area_<n>_<tipo>`. A plataforma é `station` com `buildingId: null`. |
| Júri | `court.ts`: 12 lugares em roda no salão da delegacia (`trial.seats`), `stand` para o acusado e pelo menos 6 lugares de preso (`trial.cells`), da cela mais próxima para a mais distante. |
| Praça | `TownMap.plaza` é o ponto de referência da validação e dos spawns. |
| Trem | A locomotiva e os vagões na plataforma são props fixos e sólidos em toda cidade. |

### Tipos de cômodo

`bar`, `back_hall`, `bathroom`, `storage`, `kitchen`, `corridor`, `private_room`, `gambling_den`, `office`, `reception`, `dining`,
`guest_room`, `balcony`, `sheriff_room`, `cells`, `archive`, `interrogation`, `teller_area`, `customer_area`, `vault`,
`documents`, `clinic_reception`, `treatment`, `pharmacy`, `ward`, `nave`, `sacristy`, `bell_tower`, `warehouse_floor`,
`loading_office`, `forge`, `smith_storage`, `waiting_room`, `ticket_office`, `luggage_room`, `living`, `bedroom`, `entry`.

## `createWorld(map)`

- **Movimento** (`collision.ts`): cada tile lista os sólidos que um jogador ali poderia tocar. O deslocamento é dividido em
  passos de até 0,1 tile, menores que o raio, e cada passo resolve primeiro o contato mais profundo. Isso impede atravessar
  paredes e faz o jogador deslizar em cantos. Quem anda reto contra um batente a até 0,3 tile da abertura é desviado para ela.
- **Porta fechada sobre alguém**: a pessoa só pode se mover para fora da porta.
- **Visão**: percurso pela grade de arestas mais props opacos. É simétrica: se A vê B, B vê A.
- **Som**: `wallsBetween` ignora janelas; andares diferentes somam 2 às paredes do andar com mais obstáculos.
- **Luz** (`lighting.ts`): calculada uma vez por lâmpada e tile, respeitando paredes. Não atravessa portas nem depende delas
  estarem abertas; passa por janelas e portas vaivém.
- **Caminhos** (`navigation.ts`): A* numa malha de meio tile conferida com a colisão real. Quando o andar muda entre dois pontos
  seguidos do resultado, o jogador deve usar a escada ali.

## História da cidade

`lore.story.key` vai de `lore.story.1` a `lore.story.12`. Todas recebem os mesmos parâmetros: `town`, `founded`, `founder`,
`mayor`, `newspaper`, `number`, `animal`, `saloon`, `bank`, `hotel`, `church`. Os textos também são exportados em
`LORE_STORY_TEMPLATES`, fonte única para o dicionário.

| Chave | Texto |
|---|---|
| `lore.story.1` | {town} nasceu em {founded}, quando {founder} jurou ter achado ouro aqui. Era pirita. A cidade ficou por teimosia, e {mayor} governa por falta de concorrentes. |
| `lore.story.2` | Em {founded}, a carroça de {founder} quebrou neste exato lugar. Ninguém soube consertar, então fundaram {town} em volta dela. |
| `lore.story.3` | Dizem que {founder} ganhou {town} num jogo de cartas em {founded}, com cinco ases na mão. No {saloon}, ninguém pergunta pelo quinto. |
| `lore.story.4` | {town} já teve {number} xerifes. O recorde de permanência é de onze dias. {newspaper} mantém a contagem na primeira página. |
| `lore.story.5` | O trem chegou a {town} por erro de mapa, em {founded}. {mayor} mandou construir a estação antes que alguém percebesse. |
| `lore.story.6` | O {bank} foi assaltado {number} vezes desde {founded}. Em três delas, segundo {newspaper}, o próprio cofre ajudou. |
| `lore.story.7` | {founder} prometeu que {town} seria a capital do Oeste. Hoje tem um poço, um sino e gente demais dizendo que estava dormindo na hora do crime. |
| `lore.story.8` | Um {animal} foi eleito prefeito de {town} em {founded}. Fez um bom governo. {mayor} ainda sofre com a comparação. |
| `lore.story.9` | Nada acontece em {town} sem que {newspaper} publique antes. Ontem saiu o obituário de alguém que ainda está vivo. |
| `lore.story.10` | O sino da {church} toca sozinho desde {founded}. {mayor} culpa o vento. O coveiro prefere não comentar. |
| `lore.story.11` | {founder} enterrou a fortuna em algum lugar de {town} e morreu antes de desenhar o mapa. Já cavaram {number} buracos; dois deles viraram o cemitério. |
| `lore.story.12` | No {hotel}, o quarto treze está sempre reservado em nome de {founder}, morto em {founded}. A conta continua sendo paga. |

## Ver uma cidade

```
npx tsc -b packages/game-core
node packages/game-core/src/world/dev/preview.mjs minha-seed             # ASCII no terminal
node packages/game-core/src/world/dev/preview.mjs pasta seed-1 seed-2    # SVG de cada andar
```

No SVG: verde = porta principal, amarelo = fundos, branco = interna, magenta = cela ou cofre, azul-claro = janela,
laranja = escada, círculos azuis = spawns, brancos = júri, vermelho = acusado.

## Testes

`pnpm vitest run packages/game-core/src/world`

## Acrescentar conteúdo

- **Móvel ou objeto**: `PROP_KINDS` (shared), medidas em `PROP_SPECS` e, se for interativo, ação em `PROP_VERBS`.
- **Cômodo**: entrada em `FURNISH` e, se o piso não for tábua, em `FLOOR_OF`.
- **Construção**: função em `interiors.ts`, registro em `TEMPLATES`, preferência de fileira em `ROW_COST` e nome em `lore.ts`.

Qualquer mudança nos sorteios altera as cidades de todas as seeds. Servidor e cliente precisam ser publicados juntos.
