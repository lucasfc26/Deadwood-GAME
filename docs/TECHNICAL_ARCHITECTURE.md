# Arquitetura técnica

## Visão geral

```text
navegador                                         servidor (Node 22+)
┌──────────────────────────────────────┐          ┌──────────────────────────────────────┐
│ ui/    React + Zustand               │  REST    │ NestJS: auth, perfil, loja, salas    │
│ net/   REST + Socket.IO              │◄────────►│ gateway: validação zod, limites      │
│ game/  Phaser 3: predição, câmera    │ WebSocket│ game: um laço de 20 Hz por partida   │
│ art/   Three.js: modelos -> sprites  │          │   └─ MatchEngine (game-core)         │
│ audio/ WebAudio: música e efeitos    │          │ persistência: Prisma / memória       │
└──────────────┬───────────────────────┘          └───────┬───────────────┬──────────────┘
               │   packages/{shared, protocol, game-data, game-core}      │
               └──────────────────────────────────────────┘        PostgreSQL + Redis
```

## Decisões

### 1. Regras em TypeScript puro, fora do NestJS
`game-core` não conhece rede, banco, relógio nem DOM. O servidor chama `tick(now)`, `command()` e `drain()`. Por isso
uma partida inteira roda em teste, sem subir nada, e a apresentação pode ser trocada sem tocar nas regras.

### 2. O motor decide quem recebe cada informação
Toda mensagem sai do motor com a lista explícita de destinatários (`Outbound.to`), e o estado contínuo é um `Snapshot`
montado para um jogador. O transporte não filtra nada, então não há como esquecer um filtro nele. À noite, quem está
longe chega como silhueta com um identificador opaco.

### 3. Duas seeds
A cidade nasce de `townSeed`, que é pública: cliente e servidor geram o mesmo mapa, que nunca trafega. Papéis, eventos e
demais sorteios usam `secretSeed`, que só é publicada no fim da partida, para auditoria.

O tamanho da cidade viaja como sufixo da seed (`.small`, `.large`), então quem tem a seed tem a cidade certa, inclusive no replay.

### 4. Colisão compartilhada, autoridade única
`World.move` é o mesmo código na simulação e na predição do cliente. Isso não duplica regra: o cliente antecipa o próprio
movimento e se corrige pelo servidor.

### 5. Sprites pré-renderizados a partir de 3D procedural
O roadmap pede Phaser 3 (2D) com aparência de cartoon 3D. Os modelos são construídos em Three.js e renderizados no
navegador para atlas isométricos, com a mesma projeção do mundo (ortográfica, 30 graus). Consequências:
- não há arquivos de arte; cosméticos e cidades novas são combinações de código e dados;
- a iluminação é consistente entre personagens, prédios e objetos;
- a migração futura para 3D em tempo real reaproveita os modelos.
O custo é o tempo de preparação no início da partida.

### 6. Funções orientadas a dados
Uma função é um `RoleDef`; suas habilidades listam `effects`, interpretados por um registro. O motor não testa o ID da
função em nenhum ponto.

### 7. Diferenças em relação à estrutura sugerida
`packages/validation` foi incorporado a `protocol` (os schemas zod são o próprio contrato) e `packages/config` ao
`tsconfig.base.json`. Não há pasta `assets/`, porque arte e som são gerados por código.

## Máquina de estados

```text
LOBBY ─► PREPARATION ─► DAY ◄──────► NIGHT        (missões, habilidades e crises correm nos dois)
                         │   ▲          │ ▲
        corpo avisado,   ▼   │          ▼ │        a reunião devolve à hora em que parou
        sino ou nomes   DISCUSSION ─► VOTING ─► RESOLUTION
        publicados
        vitória verificada a cada morte, a cada crise perdida e a cada troca de fase ─► FINISHED
```

## Versões
Node 22+, TypeScript 6, NestJS 12, Prisma 6.19, React 19, Vite 8, Phaser 3.90, Three 0.188, zod 4. São as mesmas linhas
usadas pela MaselCorp Games.

## Visão 3D ao vivo

`MatchSettings.camera` guarda a visão da sala (`iso`, `third`, `first`) e o zoom isométrico (`number` = igual para todos, `null` = cada um
escolhe). `apps/client/src/game/index.ts` carrega só o motor pedido: o 2D (Phaser) ou o 3D (`game/live` + `art/live`, Three.js). O que os dois
compartilham fica em `game/scene/looks.ts`, que não pode importar nenhum deles. O servidor continua decidindo o que cada um enxerga. Na
isométrica vale o limite de distância; em primeira e terceira pessoa vale `world/glances.ts`: só paredes, pisos e portas fechadas escondem, e
conta o que a câmera pode ver de trás do jogador. O nome só aparece com linha livre até a câmera (`nameInSight`).

O que mantém o quadro leve, em `art/live`:

- **Descarte fora da câmera e por distância:** nada atrás do jogador é desenhado; objetos pequenos somem antes dos grandes.
- **Descarte por oclusão** (`screen.ts`): some o que está inteiro atrás de uma casa ou fora das janelas e portas do cômodo.
- **Níveis de detalhe** (`simplify.ts`): versões com menos polígonos, geradas dos mesmos modelos.
- **Instâncias** (`models.ts`): objetos iguais saem numa chamada só, e a lista só vai à placa quando muda.
- **Interiores sob demanda**, sombra e céu calculados uma vez, e só os 8 lampiões mais próximos iluminam.
- **Resolução adaptável** (`pace.ts`): de 100% a 50% se faltar desempenho, e volta quando reduzir não ajuda.

Medido de dia, 1280x800, RTX 5060, cidade `dev-town-3`: de 6,34 milhões para cerca de 0,5 milhão de triângulos e de 729 para 140 a 216
chamadas por quadro. A visão de cima não foi alterada em desempenho.

**Corpo em primeira pessoa:** `game/live/hands.ts` decide onde as mãos e as pernas devem estar (`OwnBody`), e `art/live/body.ts` leva o esqueleto
até lá, sem a cabeça. É o mesmo modelo que os outros veem; só a pose é própria. Os outros jogadores não recebem nada disso.

**Tamanho das pessoas:** `PERSON` (0,8) em `shared/iso.ts` vale para corpos, sombras, mãos, arma e altura dos olhos nas três visões.

**Mouse:** `game/live/mouse.ts` descarta os saltos que o navegador inventa com o mouse capturado: um salto isolado e muito maior que os
anteriores espera o próximo aviso confirmar a direção.

**Janela:** o servidor move o corpo por `vaultAt` (`shared/vault.ts`), e o cliente reproduz o mesmo caminho com o relógio do servidor (`game/sim/passage.ts`).

**Queda:** `art/live/ragdoll.ts` é só visual e roda no cliente. O corpo que fica no chão continua onde o servidor diz.
