# DEADWOOD

Jogo multiplayer de dedução social no Velho Oeste, para 4 a 12 pessoas, no navegador. Todos andam livremente pela
cidade, de dia e de noite; por isso, não basta mentir sobre quem você é: é preciso justificar onde estava.

![Votação](docs/screenshots/jogo-votacao.png)

- **Cidade procedural.** Ruas, prédios, interiores e nomes nascem de uma seed e mudam a cada partida.
- **23 funções** em três facções, com rastros, testemunhas, provas falsificáveis e álibis.
- **Jornal do amanhecer** que conta a noite pela metade.
- **A Verdade:** o replay final mostra no mapa por onde cada um andou e quem mentiu.
- **Nenhum arquivo de arte ou som:** personagens, prédios, música e efeitos são gerados por código.

## Rodar

Requisitos: Node 22 ou mais novo e pnpm 11.

```bash
pnpm install
pnpm dev
```

Abra http://localhost:5180. Sem configuração alguma, o servidor guarda tudo em memória; contas e histórico somem ao
reiniciar. Para persistir, suba PostgreSQL e Redis e siga [docs/DEPLOY.md](docs/DEPLOY.md):

```bash
pnpm docker:up
```

## Testar sozinho

Crie uma sala, copie o código e complete com bots. Eles são clientes reais ligados por rede, feitos para
desenvolvimento e teste de carga; não substituem jogadores.

```bash
pnpm bots --room CODIGO --count 5
```

## Testes

```bash
pnpm test                               # pacotes e cliente
pnpm --filter @deadwood/server test     # servidor, com 12 conexões reais
```

## Documentação

| Documento | Assunto |
|---|---|
| [TECHNICAL_ARCHITECTURE](docs/TECHNICAL_ARCHITECTURE.md) | Decisões e visão geral |
| [GAME_DESIGN](docs/GAME_DESIGN.md) · [GAME_RULES](docs/GAME_RULES.md) · [ROLES_AND_ABILITIES](docs/ROLES_AND_ABILITIES.md) | O jogo |
| [WORLD_GENERATION](docs/WORLD_GENERATION.md) · [ART_DIRECTION](docs/ART_DIRECTION.md) | Cidade e arte |
| [NETWORK_PROTOCOL](docs/NETWORK_PROTOCOL.md) · [DATABASE_SCHEMA](docs/DATABASE_SCHEMA.md) | Contratos |
| [DEPLOY](docs/DEPLOY.md) · [PLATFORM_INTEGRATION](docs/PLATFORM_INTEGRATION.md) | Produção e MaselCorp Games |
| [IMPLEMENTATION_ROADMAP](docs/IMPLEMENTATION_ROADMAP.md) | O que está pronto e o que falta |
