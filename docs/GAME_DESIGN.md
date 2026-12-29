# Design do jogo

Por que DEADWOOD funciona do jeito que funciona. As regras exatas estão em `GAME_RULES.md` e os ofícios em
`ROLES_AND_ABILITIES.md`.

## A ideia

Um jogo de dedução social em que a noite não é uma tela preta. Todo mundo continua andando, e cada ação acontece num lugar,
leva tempo, faz barulho e deixa marca. A discussão parte de algo que alguém viu, ouviu ou pisou, em vez de partir
de "tenho um pressentimento".

O tom é de faroeste contado por quem gosta de aumentar a história: há mortes, mas também uma mula que sabe demais.

## Princípios

1. **Nenhuma certeza de graça.** Toda informação sugere e pode estar errada ou ter sido plantada. O xerife erra, a sola é de duas
   pessoas, o balcão inventa um nome. Só o conjunto convence.
2. **Toda ação tem resposta.** Cada habilidade tem pelo menos um contrajogo, listado junto dela.
3. **Risco físico.** Matar exige chegar perto e parar por um instante à vista de quem estiver por ali.
4. **Motivo para andar.** As missões espalham as pessoas, criam encontros e geram álibis verificáveis. Ficar parado num
   canto é possível, mas é suspeito e não paga.
5. **Morrer não é sair da mesa.** Fantasmas assistem a tudo, e quem morreu ainda vence com a facção.
6. **O servidor sabe, o cliente recebe só o que pode saber.** O que um jogador não deveria ver nunca sai do servidor.

## O ritmo

O primeiro modo história era lento: dois ou três recados resolvidos em quinze segundos e, depois, minutos de espera por uma noite e um
amanhecer com hora marcada. O modo atual troca fases por **relógios que correm juntos**:

- **Missões** são o relógio da Cidade. Uma barra que enche obriga o Bando a agir.
- **Ataques** são o relógio do Bando. A espera entre eles dá tempo de fugir, avisar e comparar horários.
- **Crises** quebram os dois. Dividem o grupo entre salvar a cidade e não ficar sozinho com quem começou o incêndio.
- **Reuniões** começam porque alguém achou alguma coisa ou perdeu a paciência, e não porque anoiteceu.

O dia e a noite continuam, sem separação: mudam a luz, a visão e o que cada testemunha consegue afirmar.

**Horários** são a matéria da discussão. O jornal dá um intervalo para a morte; provas, recibos e o caderno trazem a hora exata. Uma mentira
precisa caber nos três.

## Informação e mentira

A mentira é parte do jogo e tem ferramentas próprias: adulterar, incriminar, cochichar, escrever cartas, roubar papéis. Por isso:

- A prova adulterada é idêntica à verdadeira para quem a recebe. O tipo que viaja pela rede nem tem o campo que diria isso.
- Uma prova mostrada no julgamento fica pública e congelada. Não dá para reescrever o que todos já leram.
- Uma morte fica em segredo até alguém avisar ou a cidade se reunir, e nenhuma habilidade à distância entrega que o alvo está morto.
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

Da seed secreta saem, em sequências independentes, ofícios, solas, missões, eventos, boatos, redação do jornal e acasos das
habilidades. Mudar um sistema não embaralha os outros, e a mesma sequência de entradas reproduz a mesma partida, byte a byte.
Isso serve a testes, replays e investigação de denúncias.

## Conteúdo como dado

Ofícios, eventos, provas, missões, conquistas e recompensas são tabelas em `packages/game-data`. O motor tem registros de
verbos (efeitos, metas, efeitos de evento) e nunca pergunta qual é o ofício. As chaves de texto são um tipo do TypeScript: usar uma
frase que não existe não compila.

## Equilíbrio

Medido com agentes quase aleatórios, que andam, cumprem missões, sabotam, usam habilidades e votam com base fraca nas provas. **Isto
só detecta desequilíbrio grosseiro.** Gente de verdade conversa, mente e lembra; os números abaixo não preveem partidas reais.

Medição de 29/12/2026, modo história, com missões, crises e reuniões por aviso:

| Jogadores | Composição (Cidade/Bando/Neutros) | Vitórias da Cidade | Duração média |
|---|---|---|---|
| 4 | 2/1/1 | 36% | 3,6 min |
| 5 | 3/1/1 | 50% | 4,2 min |
| 6 | 4/1/1 | 66% | 4,8 min |
| 7 | 4/2/1 | 34% | 7,1 min |
| 8 | 4/2/2 | 53% | 7,8 min |
| 9 | 5/2/2 | 61% | 9,0 min |
| 10 | 5/3/2 | 45% | 10,5 min |
| 11 | 6/3/2 | 51% | 11,7 min |
| 12 | 7/3/2 | 63% | 12,9 min |

São 200 partidas por linha, com margem de 95% de cerca de 7 pontos. No total de 1.800, 11% acabaram com a cidade destruída e 13% tiveram os
nomes publicados pelas missões. Mesas de oito têm de duas a três crises por partida.

As medições do modo antigo, com amanhecer e julgamento a cada rodada, não valem mais.

Pontos em aberto:

- **Quatro e sete jogadores** pendem para o Bando; **seis, nove e doze**, para a Cidade.
- **Gente de verdade** resolve crises conversando, o que os agentes não fazem. Tempo de resolução e espera entre sabotagens são os primeiros
  números a rever depois de partidas reais.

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
