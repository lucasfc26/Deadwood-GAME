# Design do jogo

Por que DEADWOOD funciona do jeito que funciona. As regras exatas estão em `GAME_RULES.md` e os ofícios em
`ROLES_AND_ABILITIES.md`.

## A ideia

Um jogo de dedução social em que a noite não é uma tela preta. Todo mundo continua andando, e cada ação acontece num lugar,
leva tempo, faz barulho e deixa marca. A discussão da manhã parte de algo que alguém viu, ouviu ou pisou, em vez de partir
de "tenho um pressentimento".

O tom é de faroeste contado por quem gosta de aumentar a história: há mortes, mas também uma mula que sabe demais.

## Princípios

1. **Nenhuma certeza de graça.** Toda informação sugere e pode estar errada ou ter sido plantada. O xerife erra, a sola é de duas
   pessoas, o balcão inventa um nome. Só o conjunto convence.
2. **Toda ação tem resposta.** Cada habilidade tem pelo menos um contrajogo, listado junto dela.
3. **Risco físico.** Matar exige chegar perto e parar por um instante à vista de quem estiver por ali.
4. **Motivo para andar.** Os recados diários espalham as pessoas, criam encontros e geram álibis verificáveis. Ficar parado num
   canto é possível, mas é suspeito e não paga.
5. **Morrer não é sair da mesa.** Fantasmas assistem a tudo, e quem morreu ainda vence com a facção.
6. **O servidor sabe, o cliente recebe só o que pode saber.** O que um jogador não deveria ver nunca sai do servidor.

## O ciclo

O dia produz rotina, a noite produz desvios da rotina, o jornal conta metade e o julgamento briga pela outra metade. Cada fase
alimenta a seguinte:

- **Dia:** recados deixam registros e recibos. Boatos circulam. Neutros começam a trabalhar.
- **Noite:** visão curta e silhuetas anônimas. É quando os registros do dia passam a valer alguma coisa.
- **Amanhecer:** primeiro os venenos, depois manipulações, depois informações. Quem protege age antes de quem ataca.
- **Julgamento:** poucas acusações por pessoa, para que cada uma pese.

## Informação e mentira

A mentira é parte do jogo e tem ferramentas próprias: adulterar, incriminar, cochichar, escrever cartas, roubar papéis. Por isso:

- A prova adulterada é idêntica à verdadeira para quem a recebe. O tipo que viaja pela rede nem tem o campo que diria isso.
- Uma prova mostrada no julgamento fica pública e congelada. Não dá para reescrever o que todos já leram.
- Mortes ficam em segredo até o jornal, e nenhuma habilidade à distância entrega que o alvo está morto.
- Silhuetas trocam de identificador por observador e por noite, e a ordem em que aparecem não segue a dos assentos.

## Neutros

São o tempero. Suas metas não anulam a das facções e podem coincidir com qualquer uma, o que evita a figura do neutro que
estraga a partida dos outros. O Pistoleiro de Aluguel e o Caçador de Recompensas também vencem **pelo voto**, para que a
conversa seja um caminho tão bom quanto a violência. Se o alvo de alguém sai de cena por outro motivo, a pessoa recebe um novo.

## Jogadores que caem

Punir demais afasta quem tem internet ruim; punir de menos premia quem abandona a mesa ao ser descoberto. O meio-termo: dois
minutos de tolerância com o personagem exposto no mundo e, depois disso, saída definitiva, sem prêmio. A saída não deixa corpo,
para não virar pista falsa.

## Procedural

Da seed secreta saem, em sequências independentes, ofícios, solas, recados, eventos, boatos, redação do jornal e acasos das
habilidades. Mudar um sistema não embaralha os outros, e a mesma sequência de entradas reproduz a mesma partida, byte a byte.
Isso serve a testes, replays e investigação de denúncias.

## Conteúdo como dado

Ofícios, eventos, provas, recados, conquistas e recompensas são tabelas em `packages/game-data`. O motor tem registros de
verbos (efeitos, metas, efeitos de evento) e nunca pergunta qual é o ofício. As chaves de texto são um tipo do TypeScript: usar uma
frase que não existe não compila.

## Equilíbrio

Medido com agentes quase aleatórios, que andam, cumprem recados, usam habilidades e votam com base fraca nas provas. **Isto
só detecta desequilíbrio grosseiro.** Gente de verdade conversa, mente e lembra; os números abaixo não preveem partidas reais.

Medição de 28/12/2026, modo história, durações reais das fases, já com a velocidade única e o julgamento na delegacia:

| Jogadores | Composição (Cidade/Bando/Neutros) | Partidas | Vitórias da Cidade | Margem de 95% |
|---|---|---|---|---|
| 4 | 2/1/1 | 120 | 40% | 32% a 49% |
| 5 | 3/1/1 | 120 | 60% | 51% a 68% |
| 6 | 4/1/1 | 120 | 79% | 71% a 86% |
| 7 | 4/2/1 | 250 | 47% | 41% a 53% |
| 8 | 4/2/2 | 120 | 66% | 57% a 74% |
| 9 | 5/2/2 | 120 | 72% | 63% a 79% |
| 10 | 5/3/2 | 250 | 39% | 33% a 45% |
| 11 | 6/3/2 | 120 | 63% | 54% a 71% |
| 12 | 7/3/2 | 120 | 73% | 65% a 80% |

Na caçada, 150 partidas cada: 4/2/1 dá 49% (41% a 57%) e 5/3/2 dá 45% (37% a 53%).

Outras composições, 200 partidas cada, medidas **antes** da mudança de velocidade e do julgamento na delegacia:

| Jogadores | Composição | Vitórias da Cidade | Margem de 95% |
|---|---|---|---|
| 6 | 3/2/1 (roadmap) | 23% | 18% a 29% |
| 7 | 4/1/2 (anterior) | 86% | 80% a 90% |
| 10 | 6/2/2 (anterior) | 86% | 81% a 90% |
| 10 | 5/2/3 | 78% | 72% a 83% |

**As medições anteriores a esta não valem.** Os agentes tinham um defeito: ficavam oscilando em volta dos pontos do caminho e
quase não chegavam a lugar algum (23 interações por partida; corrigidos, 481). Os ajustes da lista abaixo foram feitos com
aqueles agentes.

Com menos de 200 partidas por linha a margem é larga demais para mudar uma composição.

O que foi ajustado a partir das medições:

- **Sete e dez jogadores** passaram para 4/2/1 e 5/3/2, porque a Cidade vencia 86% com um fora da lei a menos.
- **Seis jogadores** têm um fora da lei em vez de dois.
- **Menos de três foras da lei:** só um deles é matador, para uma mesa pequena não se esvaziar antes do segundo julgamento.
- **Veneno:** duas doses por partida em vez de três.
- **Relíquias:** o cemitério também conta, porque depender só de cadáver fresco quase nunca bastava.

Pontos em aberto:

- **Dez jogadores** agora pendem para o Bando (39% para a Cidade na história, 45% na caçada). Bem menos do que os 86% de antes.
- **Seis jogadores** ficam em 79% com um fora da lei e em 23% com dois: nenhuma das duas composições equilibra sozinha.
- **Quatro jogadores** pendem um pouco para o Bando. Duas mortes decidem a partida.
- **Coveiro Clandestino** vence menos que os outros neutros nas mesas de seis a oito (24% a 30%, amostras de 20 a 49
  partidas). Condenados não deixam corpo, o que lhe tira alvos.

### Tiroteios

Bots contra bots no Rescue, em 29/12/2026, 100 partidas por linha (margem de cerca de 10 pontos), com 9 segundos para soltar um refém. Onde
há dois valores, a medição foi repetida com outras seeds:

| Jogadores | Xerifes, cidade média (padrão) | Xerifes, cidade automática |
|---|---|---|
| 4 | 58% e 49% | 73% (pequena) |
| 6 | 51% | 56% (média) |
| 8 | 51% | 52% (média) |
| 12 | 43% e 56% | 53% (grande) |

Com 5 segundos para soltar, os xerifes venciam de 65% a 83%. Na cidade pequena com 4 jogadores a delegacia fica perto demais; por isso o
padrão do Rescue é a cidade média.

### Repetir a medição

```
npx tsc -b packages/game-core
node packages/game-core/dist/match/testing/balance.js [partidas por tamanho] [story|hunt|chaos] [fixture]
```

Quarenta partidas por tamanho levam cerca de um minuto e meio.
