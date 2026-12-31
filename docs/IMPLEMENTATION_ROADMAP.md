# Estado da implementação

Atualizado em 29/12/2026. "Verificado" quer dizer que foi executado, não apenas escrito.

| Etapa do roadmap | Estado | Como foi verificada |
|---|---|---|
| 1. Fundação | Pronta | Monorepo, tipos, builds, health checks. 47 testes do servidor com PostgreSQL e Redis reais |
| 2. Mundo e movimentação | Pronta | 1.000 seeds válidas; colisão, portas, interiores e segundo andar no servidor real |
| 3. Multiplayer | Pronta | 12 conexões simultâneas a 20 Hz; reconexão no meio da partida |
| 4. Game core | Pronta | 23 funções com testes de sucesso, falha e contrajogada; simulações até o fim |
| 5. Investigação | Pronta | Rastros, testemunhas, corpos, adulteração; teste contra vazamento de segredos |
| 6. Julgamento | Pronta | Acusação, defesa, voto, empate e sentença jogados no navegador |
| 7. Conteúdo | Pronta, com ressalvas | Eventos, loja, progressão. Ver "Falta" |
| 8. Arte e áudio | Pronta, com ressalva | Revisão visual no jogo. Áudio medido (volume, afinação, sem distorção), mas ainda não ouvido por uma pessoa |
| 9. Testes e publicação | Parcial | Pilha de produção exercitada em Docker no Windows, com HTTPS de teste. Entrada pela MaselCorp Games testada com a API real. Falta o servidor Ubuntu |

## Falta

- Instalar no servidor Ubuntu, ao lado da loja (roteiro em `DEPLOY.md`). O login pela loja já foi testado com a API dela, em um
  banco descartável.
- Rever salas de 4 e 7 jogadores, que pendem para o Bando, e de 6, 9 e 12, que pendem para a Cidade. Ver `GAME_DESIGN.md`.
- Partidas com pessoas: balanceamento, clareza das regras e som. Os números atuais vêm de agentes quase aleatórios.
- Ouvir o áudio inteiro, começando pelas vozes sintéticas (grito, coiote, cavalo, galo), a gaita e o tiro. Página de teste:
  `npx vite --port 5184 --strictPort` em `apps/client`, depois `/src/audio/dev.html`.
- Testar em Firefox, Safari e celulares.
- Medir em computadores com placa de vídeo intermediária ou integrada.
- Desenhar o cavalo comprado na loja (hoje aparece como nome e cor).
- Voz por proximidade (WebRTC) e painel de administração visual: hoje a administração é só por API.

## Acrescentado depois do primeiro teste com o autor

Bots no lobby, partida "Aprender jogando", dicas, seta e contorno amarelos do recado, escadas a pé, assentos e esconderijos
de verdade. Verificado no navegador e por testes.

Depois: velocidade única, sem corrida; julgamento na delegacia; condenado preso na cela, com o fantasma livre; mãos e braços
dos personagens corrigidos.

Depois: modos Bang Bang e Rescue, tamanho da cidade e escolha manual de times e classes. Verificado por testes, por centenas de
partidas entre bots e no navegador. Falta jogar com pessoas, e os testes de banco não rodaram depois dessas mudanças.

Depois: modo história refeito para ser contínuo. Oito missões por pessoa com minijogos, corpo avisado na hora, sino de emergência, cinco sabotagens,
jornal com o horário das mortes, caderno de quem foi visto e nomes publicados quando as missões terminam. Verificado por testes, por centenas de
partidas entre bots e no navegador. Falta jogar com pessoas.

Depois: o anfitrião escolhe a visão (isométrica, terceira ou primeira pessoa) e, na isométrica, fixa a mesma distância para todos
ou libera a escolha. Verificado por testes e no navegador, incluindo uma partida de Bang Bang em primeira pessoa no servidor local.
Falta: jogar uma partida completa em 3D com pessoas, medir em placas de vídeo fracas e testar a captura do mouse nos navegadores comuns
(o painel de testes não permite capturá-lo). Os 7 testes de banco não rodaram depois desta mudança.

Depois: visão sem limite de distância em primeira e terceira pessoa, filtro dos saltos do mouse, personagens 20% menores, arma nas duas mãos ao
mirar e andar, queda e renascimento vistos de fora, pulo de janela com apoio, aviso de acerto e funil mais estreito. Verificado por testes, no
navegador e em 580 partidas de Rescue entre bots (xerifes vencem 55%). Falta: sentir o mouse capturado e a mira com pessoas; testes de banco.

## Diferença em relação ao roadmap original

Salas de 6 jogadores usam 4/1/1 (cidade/gangue/neutros) em vez de 3/2/1, que favorecia demais o Bando. Salas de 7 voltaram ao 4/2/1 do roadmap. O anfitrião pode ajustar a composição.

O condenado não é enforcado na praça: fica preso na delegacia, onde também acontece a votação.
