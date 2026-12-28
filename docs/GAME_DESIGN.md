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

Vitórias da Cidade, em %, modo história, 40 partidas por tamanho em seis cidades geradas (erro típico de ±8 pontos por linha):

| 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | Total |
|---|---|---|---|---|---|---|---|---|---|
| 18 | 38 | 53 | 53 | 45 | 43 | 75 | 40 | 48 | 45,6 |

O Bando fica com o restante (54,4% no total). Para doze jogadores há uma segunda medição, com as durações reais das fases: Cidade 53%, Bando
47%, em 120 partidas.

O que foi ajustado a partir das medições:

- **Seis e sete jogadores tinham dois foras da lei** e o Bando vencia cerca de três em cada quatro partidas. Agora têm um.
- **Menos de três foras da lei:** só um deles é matador, para uma mesa pequena não se esvaziar antes do segundo julgamento.
- **Veneno:** duas doses por partida em vez de três.
- **Relíquias:** o cemitério também conta, porque depender só de cadáver fresco quase nunca bastava.

Pontos em aberto:

- **Quatro jogadores favorecem o Bando** (por volta de 70% somando todas as medições). Duas mortes decidem a partida.
  Proibir a faca na primeira noite foi testado e não mudou o resultado de forma mensurável, então ficou de fora.
- **Dez jogadores favorecem a Cidade** (65% a 75% no modo história).
- **Coveiro Clandestino** vence por volta de 20% e **Sobrevivente** de 60% a 80%. É o esperado de agentes que não planejam, mas
  merece atenção com jogadores reais.

### Repetir a medição

```
npx tsc -b packages/game-core
node packages/game-core/dist/match/testing/balance.js [partidas por tamanho] [story|hunt|chaos] [fixture]
```

Quarenta partidas por tamanho levam cerca de um minuto e meio.
