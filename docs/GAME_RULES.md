# Regras do jogo

O que o motor faz (`packages/game-core/src/match`). Os 23 ofícios estão em `ROLES_AND_ABILITIES.md`; o porquê das
decisões, em `GAME_DESIGN.md`. Tempos e opções abaixo são os do modo história; o anfitrião pode mudá-los.

## A partida

De 4 a 12 jogadores. Cada um recebe um ofício secreto, que pertence à **Cidade**, ao **Bando** ou aos **Neutros**.

| Jogadores | História e caçada (Cidade/Bando/Neutros) | Caos |
|---|---|---|
| 4 | 2/1/1 | 2/1/1 |
| 5 | 3/1/1 | 3/1/1 |
| 6 | 4/1/1 | 3/1/2 |
| 7 | 4/1/2 | 4/1/2 |
| 8 | 4/2/2 | 4/2/2 |
| 9 | 5/2/2 | 4/2/3 |
| 10 | 6/2/2 | 5/2/3 |
| 11 | 6/3/2 | 5/3/3 |
| 12 | 7/3/2 | 5/3/4 |

O bando sempre tem pelo menos um ofício capaz de matar. Com menos de três foras da lei, os demais não são matadores.

### Modos

- **História:** todos os ofícios, voto aberto, maioria absoluta, empate não condena ninguém.
- **Caçada:** noites mais longas, duas acusações por pessoa, mais eventos de recompensa e só ofícios de perseguição e investigação.
- **Caos:** mais neutros, um evento por oportunidade, votação obrigatória por maioria simples, desempate em segundo turno, e
  o ofício de quem morre fora do julgamento não é revelado.

## A rodada

| Fase | Duração | O que acontece |
|---|---|---|
| Preparação | 30 s | Só na abertura: conhecer a cidade e o próprio ofício. |
| Dia | 180 s | Recados, conversas, investigação. |
| Noite | 120 s | Visão curta. É quando o bando age. |
| Amanhecer | 30 s | Venenos e investigações se resolvem; sai o jornal. |
| Discussão | 100 s | Todos são levados ao círculo. Acusações e, depois, defesas de 20 s. |
| Votação | 35 s | Fecha antes, 1,5 s depois do último voto. |
| Resolução | 14 s | Últimas palavras e veredito. |

A partida termina no máximo na rodada 8. Todos andam livremente de dia, à noite e ao amanhecer, e ninguém é mandado para casa
ao anoitecer. O único teletransporte do jogo é a reunião do julgamento, que congela todos até o fim da resolução.

## Ver e ser visto

- De dia enxerga-se a 17 passos. À noite, a 6,5; entre 6,5 e 11, as pessoas viram **silhuetas** sem nome.
- Luz (postes, lampiões, janelas acesas) devolve o rosto a quem está sob ela. Apagão e tempestade fazem o contrário.
- Paredes escondem. Portas abertas e janelas deixam ver.
- O identificador de uma silhueta muda para cada observador e a cada noite: não dá para comparar anotações.
- Quem se esconde só é notado de muito perto.
- Não se corre algemado, preparando uma habilidade ou carregando um corpo.

## Rastros

- **Livro de entradas:** cada edifício registra quem entrou e saiu. Registros e arquivos consultam esses dados em parte.
- **Pegadas:** dependem do terreno e do tempo e envelhecem. Cada desenho de sola é usado por **pelo menos duas pessoas**.
- **Testemunhas:** quem tinha linha de visão recebe o que de fato percebeu: nome, silhueta ou só um barulho.
- **Corpos:** ficam onde caíram até serem achados. Podem ser examinados, carregados e escondidos.
- **Provas:** cada uma tem origem e confiabilidade. São pessoais até serem mostradas no julgamento. Uma prova adulterada chega
  ao destinatário idêntica a uma verdadeira.

## Objetos da cidade

Tudo em que se pode mexer faz alguma coisa: dá informação, muda a cena ou deixa rastro. É preciso estar perto, do mesmo lado da
parede e com o caminho livre. Andar interrompe a ação.

- **Recados:** todo dia cada um recebe um pequeno roteiro público (buscar aqui, entregar ali). Completá-lo paga alguns dólares e
  rende um **recibo**, que serve de álibi.
- **Clínica:** cura veneno enquanto houver estoque (um frasco por rodada, mais um a cada seis jogadores).
- **Ferreiro:** troca a sola das botas e corta algemas.
- **Cemitério:** o corpo achado é velado ali por uma rodada e depois enterrado.

## Combate e proteção

O golpe tem preparo visível, exige alcance e linha de visão até o fim e falha se o alvo escapar. Resolve na hora: primeiro as
proteções (vigília, chapa, ás na manga, colete), depois a morte, que deixa corpo, pistas, barulho e testemunhas. Quem
sobrevive descobre que foi atacado, e por quem, se viu o rosto.

Nos primeiros segundos da noite (até 12 s, nunca mais de um quinto dela) nenhuma arma pode ser usada.

**Veneno:** o mal-estar aparece no amanhecer seguinte e a morte vem no outro, a menos que haja cura no meio.

**Detenção:** quem está algemado não usa habilidades nem se esconde, só anda, senta e procura o ferreiro. Toda detenção acaba ao
amanhecer, então todos os vivos chegam livres ao julgamento. Se uma regra futura mantiver alguém detido até a votação, essa
pessoa pode falar, mas não votar, e não entra na conta da maioria.

## Jornal da manhã

Conta parte da noite: mortos encontrados, desaparecidos, barulhos, portas arrombadas, mexericos inofensivos. Não aponta
culpados e não menciona o que ninguém percebeu: um veneno ainda curável, um ataque frustrado, um ofício que as regras mantêm
oculto. Quem morreu sem ser encontrado sai como **desaparecido**, sem local.

Até o jornal sair, uma morte é segredo. Mandar uma carta para um morto não revela nada.

## Julgamento

1. **Reunião** (3 s).
2. **Acusações:** uma por pessoa. Os três mais acusados vão a votação.
3. **Defesa:** só o acusado da vez fala no canal do julgamento. Ele pode encerrar antes.
4. **Votação:** ninguém vota em si mesmo. O voto pode mudar até fechar.
5. **Últimas palavras** e **veredito**, que revela o ofício.

- **Maioria absoluta:** mais da metade de quem pode votar. Silêncio conta contra a condenação.
- **Maioria simples:** pelo menos dois votos (um, se só houver dois votantes) e mais votos do que abstenções.
- **Empate:** ninguém é condenado, ou há um único segundo turno entre os empatados. Novo empate absolve.
- **Sem acusação** não há votação, exceto no modo obrigatório, em que todos os vivos viram candidatos e não há defesas.
- **Voto secreto:** só a contagem é divulgada, inclusive depois do veredito. Cada um vê apenas o próprio voto.

## Conversa

| Canal | Quem ouve |
|---|---|
| Perto | Vivos a até 9 passos de dia e 6 à noite. Se quem fala não é visto com clareza, a voz chega **anônima**. |
| Julgamento | Todos, durante o julgamento. |
| Bando | Membros vivos do bando, quando a regra permite que se conheçam. |
| Mortos | Só os mortos. |

Os mortos nunca falam com os vivos. Se a regra de fantasmas estiver ligada, eles passeiam e veem tudo; senão, apenas assistem de
onde caíram.

## Eventos

| Evento | Efeito |
|---|---|
| Tempestade de areia | Visão curta; pegadas somem depressa. |
| Apagão | Metade dos prédios (no mínimo dois) fica às escuras. |
| Assalto ao banco | Cofre aberto, três sacos de ouro. Devolver dá recompensa e recibo; ficar com um saco rende mais no fim. |
| Chegada do trem | Os primeiros a revistar a estação acham colete, antídoto, lampião ou dólares. |
| Procurado | Uma busca igual para todos. Quem terminar primeiro leva US$ 25 e uma pista sobre alguém. |

## Fim de jogo

Conferido depois de cada morte e saída. De dia e à noite, a partida acaba 2,5 s depois do fato; durante o amanhecer e o
julgamento, espera o fim da fase.

1. Todos foram embora: **partida abandonada**, ninguém vence.
2. Ninguém vivo: **ninguém vence** pelas facções.
3. Nenhum fora da lei vivo e algum cidadão vivo: **vence a Cidade**. Se só restarem neutros, nenhuma facção vence.
4. Bando vivo em número igual ou maior que o de todos os outros vivos: **vence o Bando**.
5. Fim da última rodada: vence quem preservou a maior parte da sua gente. Empate favorece a lei.

Os membros mortos vencem com a própria facção. Metas de neutros são contadas à parte e **podem ser simultâneas** a qualquer
resultado, inclusive a um empate.

## Quedas e saídas

O personagem de quem cai continua no mundo e pode ser atacado, acusado e condenado. Voltando em até 120 s, a pessoa recupera tudo o
que podia saber. Depois disso conta como quem **foi embora**: sai do mapa sem deixar corpo, perde a partida mesmo que sua
facção vença e não recebe recompensa. Para a contagem de vitória, ela deixa de estar viva.

## Recompensas

| Motivo | US$ | XP | Máximo |
|---|---|---|---|
| Participar | 10 | 25 | 1 |
| Vencer | 25 | 60 | 1 |
| Sobreviver | 8 | 15 | 1 |
| Meta do ofício | 15 | 30 | 1 |
| Recado cumprido | 4 | 8 | 6 |
| Voto certeiro | 5 | 12 | 4 |
| Desmascarar fora da lei | 6 | 15 | 3 |
| Habilidade bem-sucedida | 2 | 6 | 6 |
| Dinheiro no bolso | 1 | 0 | 40 |

"Dinheiro no bolso" converte metade dos dólares da partida, mais 20 por saco de ouro que ficou com o jogador.
