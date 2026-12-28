# Estado da implementação

Atualizado em 28/12/2026. "Verificado" quer dizer que foi executado, não apenas escrito.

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
| 9. Testes e publicação | Parcial | Pilha de produção exercitada em Docker no Windows, com HTTPS de teste. Falta o servidor Ubuntu |

## Falta

- Instalar no servidor Ubuntu, com domínio e certificado reais (roteiro em `DEPLOY.md`).
- Login real com `launchToken` da MaselCorp Games.
- Partidas com pessoas: balanceamento, clareza das regras e som. Os números atuais vêm de agentes quase aleatórios.
- Ouvir o áudio inteiro, começando pelas vozes sintéticas (grito, coiote, cavalo, galo), a gaita e o tiro. Página de teste:
  `npx vite --port 5184 --strictPort` em `apps/client`, depois `/src/audio/dev.html`.
- Testar em Firefox, Safari e celulares.
- Medir em computadores com placa de vídeo intermediária ou integrada.
- Desenhar o cavalo comprado na loja (hoje aparece como nome e cor).
- Voz por proximidade (WebRTC) e painel de administração visual: hoje a administração é só por API.

## Diferença em relação ao roadmap original

Salas de 6 e 7 jogadores usam 4/1/1 e 4/1/2 (cidade/gangue/neutros) em vez de 3/2/1 e 4/2/1, porque com dois
criminosos a gangue vencia cerca de 75% das simulações. O anfitrião pode ajustar a composição.
