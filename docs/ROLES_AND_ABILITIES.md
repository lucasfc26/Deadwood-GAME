# Ofícios e habilidades

Os 23 ofícios de DEADWOOD. Os números vêm de `packages/game-data/src/roles.ts`, que é a fonte da verdade: o motor
não conhece ofício nenhum pelo nome, só interpreta esses dados. As regras gerais estão em `GAME_RULES.md`.

## Como ler

- **Alcance** em passos (tiles). "Remota" dispensa proximidade. Salvo aviso, é preciso ver o alvo, sem parede no meio.
- **Preparo** é o tempo parado antes do efeito, visível para quem estiver olhando. Se o alvo sair do alcance, ou se você for
  algemado, a ação é cancelada e o uso não é gasto.
- **Recarga** é a espera até poder usar de novo. Tudo vale de dia e de noite; a recarga de quem mata segue a regra da sala.
- **Barulho** é o raio em que se ouve a ação.

## Cidade

Vence quando não sobra ninguém do bando e há pelo menos um cidadão vivo.

### Xerife (`sheriff`) · único

Trinta anos lendo gente por cima do bigode. Observa alguém de perto e, em poucos segundos, sabe se aquele comportamento cheirava mal.

**Olho Clínico da Lei** (`read_suspect`): alcance 3,5 · preparo 2,5 s · recarga 45 s · resultado 10 s depois

Estude alguém de perto. Em 10 segundos, você saberá se o comportamento recente era tranquilo, duvidoso ou suspeito. Pode errar.

*Contrajogo:* Erra por natureza. "Incriminar" empurra a leitura para suspeito; vizinhos de ofício duvidoso também parecem culpados. Uma leitura é motivo de conversa, não de cela.

### Delegado (`deputy`) · único

Tem quatro pares de algemas e nenhuma paciência. Quem ele algema passa um bom tempo sem usar habilidades nem se esconder.

**Algemar** (`handcuff`): alcance 2 · preparo 1,4 s · recarga 40 s · 4 por partida · barulho 4

Detém alguém por 35 segundos: sem habilidades, sem esconderijo. Quatro pares por partida.

*Contrajogo:* Exige encostar no alvo. O ferreiro corta as algemas e quem tem gazuas (Ladrão, Contrabandista) se solta na metade do tempo.

### Médico (`doctor`)

Diploma duvidoso, mãos firmes. Protege uma pessoa por vez contra um ataque e carrega dois antídotos na maleta.

**Vigília Médica** (`night_watch`): alcance 2,5 · preparo 2 s · recarga 30 s

Protege uma pessoa contra um ataque por 45 segundos. Não repete o último paciente; você mesmo, só uma vez.

*Contrajogo:* Segura um ataque só e não repete paciente. Atacar outra pessoa, ou esperar a proteção passar, resolve. Não segura veneno.

**Antídoto** (`antidote`): alcance 2 · preparo 2,5 s · recarga 5 s · 2 por partida

Cura um envenenamento. Duas doses por partida, gosto horrível em ambas.

*Contrajogo:* Duas doses. Dada a quem está saudável, é desperdiçada.

### Detetive (`detective`)

Lê uma cena de crime como quem lê jornal: começa pelas mortes. Encontra pistas que os outros pisoteiam e desconfia de provas bonitas demais.

**Examinar a Cena** (`inspect_scene`): alcance 2,2 · preparo 4 s · recarga 8 s

Vasculhe os arredores de um corpo em busca de até duas pistas que ninguém viu.

*Contrajogo:* "Varrer a Cena" apaga as pistas; levar o corpo embora afasta o detetive delas.

**Conferir Prova** (`authenticate`): uma prova sua · preparo 3 s · recarga 30 s

Analise uma prova que você possui e diga se ela parece autêntica ou adulterada. Acerta quase sempre.

*Contrajogo:* Acerta 85% das vezes e não analisa provas que não apontam ninguém.

### Coveiro (`undertaker`) · único

Os mortos contam tudo para ele, só que devagar. Examina corpos e descobre causa, hora e um palpite sobre o ofício do falecido.

**Autópsia** (`autopsy`): alcance 2,2 · preparo 4,5 s · recarga 8 s

Examine um corpo: causa da morte, horário aproximado e dois palpites sobre o ofício do falecido, dos quais um é certo.

*Contrajogo:* Dos dois ofícios, um é invenção. Corpo escondido não é examinado.

### Vigia (`watchman`)

Escolhe um lugar, acende o cachimbo e não pisca. Pouco depois, descreve quem entrou e quem saiu, com hora marcada, ou pelo menos o chapéu.

**Tocaia** (`stakeout`): alcance 12 · preparo 1 s · recarga 50 s · resultado 40 s depois

Escolha um lugar próximo. Em 40 segundos, você recebe a descrição e a hora de quem entrou e saiu dali nesse tempo.

*Contrajogo:* Dá aparência, não nome, e troca descrições de vez em quando (15%). Entrar pela janela ou trocar de lugar antes ajuda.

### Caçador (`hunter`)

Enxerga pegadas onde os outros enxergam areia. Lê a sola, a direção e a idade do rastro, e sabe medir uma bota de longe.

**Ler Rastros** (`read_tracks`): sem alvo · preparo 2,5 s · recarga 15 s

Examine as pegadas ao redor: sola, direção e idade do rastro mais interessante.

*Contrajogo:* Toda sola é usada por pelo menos duas pessoas. O ferreiro troca a sola; tempestade e "Varrer a Cena" apagam o rastro.

**Medir Botas** (`measure_boots`): alcance 2,2 · preparo 1,5 s · recarga 12 s

Descubra que sola alguém calça. Agache-se com naturalidade.

*Contrajogo:* Precisa chegar perto, e só vale até a próxima visita ao ferreiro.

### Bartender (`bartender`)

Enxuga o mesmo copo há doze anos e escuta tudo. Escolhe um estabelecimento e logo recebe os nomes que passaram por lá.

**Ouvir o Balcão** (`house_rumors`): remota · preparo 1,5 s · recarga 45 s · resultado 6 s depois

Escolha um estabelecimento. Em instantes, chegam alguns nomes que passaram por lá há pouco. Um deles pode ser invenção.

*Contrajogo:* Um dos nomes pode ser inventado, e ter passado por um lugar não é crime.

### Padre (`priest`) · único

Reza baixinho e com pontaria. Sua bênção impede, por um minuto, que alguém seja incriminado, seguido, furtado ou enredado em fofoca.

**Bênção** (`blessing`): alcance 3 · preparo 2 s · recarga 40 s

Por um minuto, essa pessoa não pode ser incriminada, seguida, furtada nem usada em boatos.

*Contrajogo:* Uma pessoa por vez, e quem tentou manipular descobre que ela está abençoada.

### Carteiro (`postman`)

Nem chuva, nem tiroteio. Entrega cartas anônimas e percebe quanta gente respira atrás de uma porta.

**Carta Anônima** (`anonymous_letter`): remota · preparo 1,2 s · recarga 40 s

Envie um bilhete sem assinatura a qualquer pessoa viva. A tinta não revela o remetente.

*Contrajogo:* Qualquer um pode mentir numa carta, inclusive o próprio carteiro.

**Encostar o Ouvido** (`doorstep_check`): alcance 4 · preparo 1,5 s · recarga 15 s

Chegue perto de um prédio e descubra quantas pessoas estão lá dentro.

*Contrajogo:* Conta cabeças, não diz de quem.

## Bando

Vence quando os membros vivos do bando são tantos quantos todos os outros vivos. Exatamente um membro vivo carrega sempre a faca: se o dono morre, outro a herda, seja qual for o ofício.

### Bandido (`bandit`) · único

O trabalho sujo do bando, limpo na medida do possível. Mata de perto e em silêncio relativo, com um tempo de espera entre um golpe e outro.

**Faca do Bando** (`murder`): alcance 1,6 · preparo 1,1 s · recarga 35 s · só depois de 20 s de jogo · barulho 6

Mate alguém ao alcance do braço. Depois, espere a mão parar de tremer. Se o dono da faca morrer, outro membro do bando a herda.

*Contrajogo:* Vigília, colete, "Ás na Manga", testemunhas, luz, companhia. Afastar-se antes do fim do golpe cancela tudo. Logo depois de uma reunião a faca não sai da bainha.

### Falsificador (`forger`) · único

Assina por qualquer um, inclusive pelo juiz. Reescreve uma prova sua para apontar outra pessoa e deixa inocentes com cara de culpados.

**Adulterar Prova** (`tamper`): uma prova sua · preparo 3,5 s · recarga 45 s

Reescreva uma prova sua para apontar outra pessoa. Quem a receber não notará diferença alguma.

*Contrajogo:* O detetive confere. Provas já mostradas no julgamento não podem ser alteradas, e quem viu a original pode estranhar.

**Incriminar** (`frame`): alcance 3 · preparo 2 s · recarga 40 s

Plante modos suspeitos em alguém: por um minuto e meio, leituras e tocaias tendem a apontar essa pessoa.

*Contrajogo:* A bênção bloqueia. Some em um minuto e meio.

### Ladrão (`thief`)

Dedos leves, consciência idem. Bate carteiras com provas dentro e some com os registros de um prédio inteiro.

**Bater Carteira** (`pickpocket`): alcance 1,6 · preparo 1,3 s · recarga 25 s

Furte uma prova, um objeto ou alguns dólares. A vítima percebe depois de um tempo.

*Contrajogo:* A bênção bloqueia, a vítima percebe em 20 segundos e quem estiver olhando também.

**Arrombar** (`burgle`): alcance 1,5 · preparo 4 s · recarga 40 s · barulho 5

Leve os registros e o trocado de um prédio. Até o fim do dia seguinte, ninguém consulta nada ali.

*Contrajogo:* Faz barulho, demora quatro segundos e deixa uma marca de sola para quem revistar o prédio.

### Espião (`spy`) · único

Sombra de aluguel do bando. Escolhe um alvo e o acompanha através das paredes por algum tempo, sabendo por onde andou.

**Seguir de Longe** (`tail`): alcance 9 · preparo 0,9 s · recarga 45 s

Por 40 segundos, veja o alvo através das paredes a até 14 passos e, no fim, receba os lugares e as horas por onde passou.

*Contrajogo:* A bênção bloqueia. Afastar-se mais de 14 passos corta a visão através das paredes.

### Envenenador (`poisoner`) · único

Cozinha mal de propósito. O veneno aparece em segundos, e a vítima tem menos de um minuto para achar um remédio. Ou não.

**Envenenar** (`poison`): alcance 1,7 · preparo 1,3 s · recarga 50 s · só depois de 25 s de jogo · 2 por partida · resultado 12 s depois

O mal-estar surge em 12 segundos; a morte, 50 segundos depois, se não houver cura. Duas doses por partida.

*Contrajogo:* Dá um minuto de prazo: remédio da clínica (estoque limitado), antídoto do médico ou o frasco do trem. O ladrão pode esvaziar a clínica antes.

### Pistoleiro (`gunslinger`) · único

Duas balas, nenhuma dúvida. Mata de longe, mas a cidade inteira ouve o estampido.

**Tiro Certeiro** (`long_shot`): alcance 6,5 · preparo 1,7 s · recarga 50 s · só depois de 60 s de jogo · 2 por partida · barulho 45

Mate alguém à distância. Só a partir do segundo minuto de jogo. Duas balas por partida e um barulho que acorda até o defunto.

*Contrajogo:* Duas balas, só a partir do segundo minuto, e a cidade inteira ouve. A cápsula fica no lugar de onde saiu o tiro.

### Contrabandista (`smuggler`)

Transporta qualquer carga, viva ou nem tanto. Carrega corpos, varre pegadas e abre portas que deveriam estar trancadas.

**Carregar Corpo** (`haul_body`): alcance 1,8 · preparo 1,5 s · recarga 10 s

Ponha um corpo nas costas por até 40 segundos. Todos que o virem saberão que aquilo não é um saco de batatas.

*Contrajogo:* Quem carrega é visto carregando. Algemas derrubam a carga. Uma busca encontra o corpo escondido.

**Largar Corpo** (`drop_body`): sem alvo

Deixe o corpo onde você está. Dentro de um esconderijo, só uma busca o encontra.

*Contrajogo:* Largado ao relento, o corpo é achado como qualquer outro.

**Varrer a Cena** (`clean_scene`): sem alvo · preparo 3 s · recarga 25 s

Apague pegadas e pistas num raio de cinco passos.

*Contrajogo:* Três segundos parado ao lado de um cadáver é um álibi difícil. Não apaga o que as testemunhas viram.

## Neutros

Cada um tem a própria meta, que se soma ao resultado das facções. Um neutro pode vencer junto com a Cidade ou com o Bando.

### Apostador (`gambler`)

Já apostou a mula, a casa e o cunhado. Agora aposta a própria pele: vence se ainda respirar quando a história acabar.

**Vence se:** Estar vivo quando a partida terminar, vença quem vencer.

**Ás na Manga** (`ace_sleeve`): sem alvo · preparo 1 s · recarga 45 s · 3 por partida

Aposte na própria sorte: por 45 segundos, 60% de chance de escapar do primeiro ataque.

*Contrajogo:* Falha em quatro de cada dez vezes, e só há três por partida.

### Pistoleiro de Aluguel (`hired_gun`) · único

Recebeu um nome num papel e meio pagamento. Vence se o alvo cair pelas suas mãos ou pelo seu voto.

**Vence se:** O alvo secreto morre pelas suas mãos, ou é condenado com o seu voto.

**Cumprir Contrato** (`contract`): alcance 1,8 · preparo 1,5 s · recarga 45 s · só depois de 60 s de jogo · 2 por partida · barulho 8

Elimine o seu alvo secreto, e só ele. Só a partir do segundo minuto de jogo.

*Contrajogo:* Só a partir do segundo minuto, contra uma única pessoa e no corpo a corpo, com todas as proteções valendo.

### Caçador de Recompensas (`bounty_hunter`) · único

Procura um fora da lei a partir de pistas do cartaz. Vence ao laçar a pessoa certa ou ao votar na sua condenação.

**Vence se:** Laçar a pessoa procurada, ou votar na condenação dela.

**Laçar** (`capture`): alcance 1,8 · preparo 2,5 s · recarga 30 s · 3 por partida · barulho 5

Se for a pessoa do cartaz, a recompensa é sua. Se não for, você amarrou um cidadão que vai lembrar disso.

*Contrajogo:* Três cordas por partida. Errar deixa uma testemunha amarrada, furiosa e muito viva.

### Vigarista (`con_artist`) · único

Vende relógio sem ponteiro e verdade sem fundo. Vence quando dois outros jogadores votarem, no mesmo julgamento, em quem ele escolheu.

**Vence se:** Num mesmo julgamento, pelo menos dois outros jogadores votam no seu alvo. Não é preciso que ele seja condenado.

**Cochichar** (`whisper`): alcance 3 · preparo 2 s · recarga 35 s

Plante no ouvido de uma pessoa próxima um boato sobre outra. Para quem ouve, parece um boato qualquer.

*Contrajogo:* A bênção bloqueia nos dois sentidos. Boato tem confiabilidade baixa e aparece assim na ficha da prova.

### Sobrevivente (`survivor`)

Escapou de duas guerras, uma enchente e um casamento. Só quer continuar vivo por alguns dias.

**Vence se:** Chegar vivo ao fim de quatro dias (três com até seis jogadores). Depois disso, a vitória é sua mesmo que morra. Estar vivo quando a partida acaba antes disso também vale.

**Colete Reforçado** (`hunker_down`): sem alvo · preparo 1,2 s · recarga 40 s · 2 por partida

Uma chapa de fogão por baixo da camisa: por um minuto, resiste a um ataque. Duas por partida.

*Contrajogo:* Duas chapas por partida, um golpe cada. Não protege da cela nem de veneno.

### Coveiro Clandestino (`grave_robber`) · único

Acredita que caixão não tem bolso, então alguém precisa cuidar dos pertences. Vence ao recuperar relíquias de mortos diferentes.

**Vence se:** Juntar duas relíquias de mortos diferentes. Só aparece com seis jogadores ou mais.

**Recolher Relíquia** (`plunder`): alcance 2 · preparo 3,5 s · recarga 10 s

Retire de um corpo um objeto de valor sentimental. Sentimental para você.

*Contrajogo:* Leva mais de três segundos ao lado de um corpo. Cada corpo rende uma relíquia só.

## Criar um ofício novo

1. Acrescente o id em `ROLE_IDS` (`packages/shared`) e uma entrada em `ROLES`, combinando efeitos que já existem.
2. Escreva os textos em `content/roles.ts`. Sem eles, o TypeScript não compila e o teste do dicionário falha.
3. Só se o verbo for inédito, registre um efeito em `match/effects`, com `check` (recusa) e `run` (resultado).
4. Se a meta for inédita, registre um tipo de vitória em `match/goals.ts`.
5. Teste sucesso, falha e contrajogo em `abilities.test.ts` e rode a simulação de equilíbrio.
