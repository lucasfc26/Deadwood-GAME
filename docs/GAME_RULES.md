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
| 7 | 4/2/1 | 4/1/2 |
| 8 | 4/2/2 | 4/2/2 |
| 9 | 5/2/2 | 4/2/3 |
| 10 | 5/3/2 | 5/2/3 |
| 11 | 6/3/2 | 5/3/3 |
| 12 | 7/3/2 | 5/3/4 |

O bando sempre tem pelo menos um ofício capaz de matar. Com menos de três foras da lei, os demais não são matadores.

### Modos

- **História:** todos os ofícios, voto aberto, maioria absoluta, empate não condena ninguém.
- **Caçada:** noites um pouco mais longas, duas acusações por pessoa, mais eventos de recompensa e só ofícios de perseguição e investigação.
- **Caos:** mais neutros, um evento por oportunidade, votação obrigatória por maioria simples, desempate em segundo turno, e
  o ofício de quem morre fora do julgamento não é revelado.
- **Bang Bang e Rescue:** tiroteios, sem segredos nem votação. Ver "Tiroteios".

### Montar a partida à mão

- **Tamanho da cidade:** pequena, média, grande ou automática (até 5 jogadores, pequena; de 6 a 9, média; 10 ou mais, grande). Vale para todos
  os modos. O padrão é média, e automática no Bang Bang.
- **Times:** com a divisão automática desligada, o anfitrião escolhe quantos são do Bando e quantos são neutros. A Cidade é o resto da
  mesa, então ninguém precisa refazer a conta quando alguém entra ou sai.
- **Classes:** cada ofício pode ficar fora, entrar no sorteio ou ser garantido, com a quantidade. Ofícios únicos só podem aparecer uma vez.
- A tela diz o que impede a partida (por exemplo, mais ofícios garantidos do que lugares, ou um Bando sem ninguém que mate).

## Tiroteios

- **Bang Bang:** de 2 a 12 jogadores, cada um por si ou em 2 a 6 times. Vence quem sobrar; no fim do tempo, quem tiver mais vidas.
- **Rescue:** xerifes contra bandidos. Dois reféns ficam em casas diferentes; os xerifes vencem ao levar um deles à delegacia, e os
  bandidos vencem se o tempo acabar. Derrubar todo o outro time também vence.
- **Mira:** o mouse aponta e as teclas andam. Segurar o botão estreita o funil durante 1,3 s, até um mínimo que nunca é zero. Um
  clique rápido atira com o funil aberto, da largura de dois personagens. O tiro sai em um ponto sorteado dentro do funil.
- **Acerto:** quando a bala pega alguém, um X e um estalo avisam só quem atirou.
- **Arma:** 1 segundo entre tiros, 4 segundos para recarregar. Vidas, balas por pente e duração são escolhidas na sala.
- **Volta:** quem ainda tem vidas volta em 3 segundos (xerifes do Rescue, em 10), protegido por 2,5 s ou até atirar.
- **Refém:** soltar leva 9 segundos parado; quem conduz anda mais devagar e não pula janela nem se esconde.
- **Janelas:** dá para pular para dentro e para fora; do segundo andar, só para a rua. O pulo leva quase 1 segundo, à vista de todos, e
  nesse tempo não se atira.
- **Esconderijos:** o adversário deixa de ver quem está dentro, mas as balas atravessam. Dura 15 segundos, e então a pessoa espirra e
  sai; só pode se esconder de novo 6 segundos depois. Andar ou mirar também tira de lá.
- **Sentar, beber e tocar o sino** também funcionam. Não dão vantagem.

## O dia

O dia vira noite sem interromper nada: missões, habilidades e sabotagens valem a qualquer hora, cada uma com o seu tempo de espera.
O jogo só para quando alguém chama uma reunião.

| Etapa | Duração | O que acontece |
|---|---|---|
| Preparação | 12 s | Só na abertura: conhecer a cidade e o próprio ofício. |
| Dia | 90 s | Relógio da cidade de 6h às 18h. |
| Noite | 70 s | De 18h às 6h, com visão curta e lampiões acesos. |
| Reunião | 7 s | Todos são levados à delegacia. O relógio da cidade para. |
| Discussão | 50 s | Provas e acusações. Acaba antes se todos os vivos apertarem **Pronto para votar**. Defesas de 12 s. |
| Votação | 25 s | Fecha antes, 1,5 s depois do último voto. |
| Resolução | 9 s | Últimas palavras e veredito. |

Depois da reunião, todos voltam à cidade e o relógio continua. A partida termina no máximo no dia 8.

## Missões

- Cada pessoa recebe **8 missões** (de 1 a 12, à escolha do anfitrião), com um ou mais passos em lugares diferentes. As do Bando e
  dos neutros são de fachada: podem ser feitas para disfarçar, mas não contam na barra da cidade.
- Cada passo abre um **trabalho na tela**: martelar no tempo certo, bombear, separar volumes, transmitir em código, abrir o segredo do
  cofre ou limpar. Leva pelo menos 2,5 s. Andar larga o trabalho.
- A barra no topo soma as missões da Cidade. **Quando ela enche, o jornal publica os nomes dos foras da lei**, e a cidade é chamada na
  hora para votar. O anfitrião pode desligar isso.
- Quem morre continua cumprindo as próprias missões como fantasma, se a regra de fantasmas estiver ligada.
- Cada missão completa rende alguns dólares, e várias dão um **recibo** com o horário, que serve de álibi.

## Corpos, sino e reunião

- **Corpo:** quem chega a 3,5 passos de um corpo pode avisar a cidade (tecla R). A reunião começa na hora.
- **Sino:** cada pessoa tem uma badalada por partida para convocar uma reunião de emergência. Não funciona durante incêndio, nevasca ou
  vazamento, nem nos 20 s depois de uma reunião.
- Uma reunião encerra a crise em andamento.
- O **jornal** sai em toda reunião: diz quem morreu, onde e **entre que horas**, quais crises houve e quem ajudou. O intervalo da hora da
  morte aumenta com o tempo que o corpo levou para ser achado.

## Sabotagem

Só o Bando sabota. A primeira é liberada 25 s depois do começo, e há 45 s de espera entre uma e outra, comum a todo o Bando. Só existe
uma crise por vez. O anfitrião escolhe quais valem, a espera e o tempo para resolver (75 s).

| Sabotagem | O que acontece | Como resolver | Se ninguém resolver |
|---|---|---|---|
| **Incêndio** | O prédio mais próximo (até 5 passos) pega fogo 5 s depois. Perto da metade do tempo, espalha-se para o vizinho. | Encher o balde em qualquer água e jogar nas chamas, várias vezes | A cidade queima, e o **Bando vence** |
| **Vazamento** | A água corre para o fio do telégrafo. | Duas pessoas ao mesmo tempo, uma no registro e outra no fio. Com até quatro vivos, uma ponta de cada vez | Explosão, e o **Bando vence** |
| **Nevasca** | Aviso de 18 s e, depois, metade do tempo de resolução com neve. | Ficar dentro de qualquer prédio | Quem passa 14 s na rua **morre congelado**, inclusive do Bando |
| **Apagão** | Os lampiões se apagam. Só à noite. | Reacender três lampiões em cantos diferentes | Acaba sozinho |
| **Armadilha** | Prende por 13 s o próximo que pisar. Três por pessoa, espera de 30 s à parte. O Bando enxerga as suas. | Outra pessoa solta, com E | Solta-se sozinho |

Quem acende o fogo derrama óleo e pode deixar uma pista no lugar. Quem ajuda numa crise ganha US$ 2 e o nome no jornal.

## Ver e ser visto

- De dia enxerga-se a 17 passos. À noite, a 6,5; entre 6,5 e 11, as pessoas viram **silhuetas** sem nome.
- Luz (postes, lampiões, janelas acesas) devolve o rosto a quem está sob ela. Apagão e tempestade fazem o contrário.
- Paredes escondem. Portas abertas e janelas deixam ver.
- O identificador de uma silhueta muda para cada observador e a cada noite: não dá para comparar anotações.
- Quem se esconde só é notado de muito perto.

## Andar

Não existe corrida: todos andam na mesma velocidade, 4,65 passos por segundo, inclusive algemados e quem carrega um corpo.

## Rastros

- **Livro de entradas:** cada edifício registra quem entrou e saiu. Registros e arquivos consultam esses dados em parte.
- **Pegadas:** dependem do terreno e do tempo e envelhecem. Cada desenho de sola é usado por **pelo menos duas pessoas**.
- **Testemunhas:** quem tinha linha de visão recebe o que de fato percebeu: nome, silhueta ou só um barulho.
- **Corpos:** ficam onde caíram até a reunião seguinte. Podem ser examinados, carregados e escondidos.
- **Provas:** cada uma tem lugar, **hora da cidade**, origem e confiabilidade. São pessoais até serem mostradas no julgamento. Uma prova adulterada chega
  ao destinatário idêntica a uma verdadeira.

- **Quem eu vi:** o caderno anota sozinho as pessoas que você enxergou com clareza, com lugar e hora. É só seu e vem apenas do que
  apareceu na sua tela.

## Objetos da cidade

Tudo em que se pode mexer faz alguma coisa: dá informação, muda a cena ou deixa rastro. É preciso estar perto, do mesmo lado da
parede e com o caminho livre. Andar interrompe a ação.

- **Clínica:** cura veneno enquanto houver estoque (repõe um frasco por dia, mais um a cada seis jogadores).
- **Ferreiro:** troca a sola das botas e corta algemas.
- **Cemitério:** o corpo achado é velado ali por um dia e depois enterrado.

### Andar, sentar e se esconder

- **Escadas:** basta andar contra os degraus, ou clicar neles. Não há botão.
- **Assentos:** quem senta fica no assento de verdade; cada um comporta uma pessoa. Andar levanta.
- **Esconderijos** (feno, armário, caixão, confessionário, cova): quem entra some da tela, e só quem chega bem perto o nota.
  Andar, ou usar o esconderijo de novo, tira de lá.

### Seta amarela

Uma seta e uma trilha levam a pé até a missão mais próxima, com contorno amarelo no próximo objeto ou porta. As outras missões aparecem no
mapa. Durante uma crise, a seta leva ao que é preciso fazer: água, chamas, registro, lampião ou uma porta aberta na nevasca. Só o dono
vê a sua seta. As dicas do topo da tela podem ser desligadas nas configurações.

## Bots

- O anfitrião os adiciona e remove no lobby. O nome começa sempre com "Bot" e eles nunca viram anfitrião.
- Sabem apenas o que um jogador na mesma posição saberia: recebem as mesmas mensagens filtradas.
- Uma sala sem nenhuma pessoa é encerrada, mesmo com bots.
- Quando há uma só pessoa na partida, os bots não usam habilidades contra ela no primeiro dia e só sabotam a cidade depois de 40 segundos. Também não a
  acusam nesse dia sem ter pista.
- Acusam pelo que viram, comparando lugar e hora com o jornal, ou pelas provas que têm, e dizem o motivo. Um bot da Cidade sem pista não
  acusa ninguém; os do Bando e os neutros podem arriscar um palpite.

## Combate e proteção

O golpe tem preparo visível, exige alcance e linha de visão até o fim e falha se o alvo escapar. Resolve na hora: primeiro as
proteções (vigília, chapa, ás na manga, colete), depois a morte, que deixa corpo, pistas, barulho e testemunhas. Quem
sobrevive descobre que foi atacado, e por quem, se viu o rosto.

A espera entre um ataque e outro é de 35 s, à escolha do anfitrião. Nos 12 s depois da abertura e de cada reunião, nenhuma arma pode ser
usada. Com quatro jogadores as esperas de quem mata são 1,6 vez maiores.

**Veneno:** o mal-estar aparece em 12 segundos e a morte vem 50 segundos depois, a menos que haja cura no meio.

**Detenção:** quem está algemado não usa habilidades nem se esconde, só anda, senta e procura o ferreiro.

## O que o jornal não conta

Não aponta culpados, a não ser quando as missões da cidade terminam. Também não menciona o que ninguém percebeu: um veneno ainda
curável, um ataque frustrado, um ofício que as regras mantêm oculto. Quem morreu sem ser encontrado sai como **corpo não encontrado**,
sem local. Mandar uma carta para um morto não revela nada.

## Julgamento

Acontece no salão da delegacia, diante das celas, da reunião ao veredito.

1. **Reunião** (7 s), com o motivo: corpo, sino ou nomes publicados. Neste último caso, vai direto à votação.
2. **Acusações:** uma por pessoa. Os três mais acusados vão a votação.
3. **Defesa:** só o acusado da vez fala no canal do julgamento. Ele pode encerrar antes.
4. **Votação:** ninguém vota em si mesmo. O voto pode mudar até fechar.
5. **Últimas palavras** e **veredito**, que revela o ofício.

- **Maioria absoluta:** mais da metade de quem pode votar. Silêncio conta contra a condenação.
- **Maioria simples:** pelo menos dois votos (um, se só houver dois votantes) e mais votos do que abstenções.
- **Empate:** ninguém é condenado, ou há um único segundo turno entre os empatados. Novo empate absolve.
- **Sem acusação** não há votação, exceto no modo obrigatório, em que todos os vivos viram candidatos e não há defesas.
- **Voto secreto:** só a contagem é divulgada, inclusive depois do veredito. Cada um vê apenas o próprio voto.

### Preso

- O condenado fica **trancado numa cela até o fim da partida**. A porta não abre para ninguém.
- Conta como fora do jogo: não vota, não age e não entra na contagem de vitória.
- Não deixa corpo, então não há o que examinar, carregar ou saquear.
- Quem entra na delegacia e tem visão da cela vê o preso. O fantasma dele sai de onde ele estava e passeia pela cidade.
- Se a regra de fantasmas estiver desligada, o jogador assiste de dentro da cela.

Quem é morto por outro jogador não vai para a cela: deixa um corpo, como sempre.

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

Conferido depois de cada morte e saída. Na rua, a partida acaba 2,5 s depois do fato; durante o julgamento, espera o fim da etapa.

1. Todos foram embora: **partida abandonada**, ninguém vence.
2. Ninguém vivo: **ninguém vence** pelas facções.
3. Nenhum fora da lei vivo e algum cidadão vivo: **vence a Cidade**. Se só restarem neutros, nenhuma facção vence.
4. Bando vivo em número igual ou maior que o de todos os outros vivos: **vence o Bando**.
5. Incêndio ou vazamento não resolvido: **vence o Bando**.
6. Fim do último dia: vence quem preservou a maior parte da sua gente. Empate favorece a lei.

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
| Missão cumprida | 4 | 8 | 6 |
| Voto certeiro | 5 | 12 | 4 |
| Desmascarar fora da lei | 6 | 15 | 3 |
| Habilidade bem-sucedida | 2 | 6 | 6 |
| Dinheiro no bolso | 1 | 0 | 40 |

"Dinheiro no bolso" converte metade dos dólares da partida, mais 20 por saco de ouro que ficou com o jogador.

## Visão e distância da câmera

O anfitrião escolhe, na aba **Modo**, a visão de todos na sala:

- **Isométrica (padrão):** a cidade vista de cima. A distância é a mesma para todos. Com "Cada um escolhe a distância", a roda do mouse volta a funcionar.
- **Terceira pessoa:** a câmera fica atrás do personagem.
- **Primeira pessoa:** pelos olhos do personagem. Você vê os próprios braços, tronco e pernas, e as mãos seguram a arma ou o que estiver carregando.

Nas duas últimas, o mouse gira a visão, W anda para onde se olha e Esc solta o mouse.

Também nas duas últimas, só parede, piso e porta fechada escondem alguém: de resto, vê-se até o fim da cidade. À noite e com tempo ruim, quem
está longe aparece como vulto, sem nome. Na isométrica continua valendo o limite de distância.

Ao morrer, a câmera sai do personagem e mostra o corpo caindo. Nos modos de tiro, ele renasce depois; no modo história, segue como fantasma.
