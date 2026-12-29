# DEADWOOD

Jogo multiplayer de dedução social no Velho Oeste, para 4 a 12 pessoas, no navegador. Todos andam livremente pela
cidade, de dia e de noite; por isso, não basta mentir sobre quem você é: é preciso justificar onde estava.

![Votação](docs/screenshots/jogo-votacao.png)

- **Cidade procedural.** Ruas, prédios, interiores e nomes nascem de uma seed e mudam a cada partida.
- **23 funções** em três facções, com rastros, testemunhas, provas falsificáveis e álibis.
- **Dois modos de tiroteio:** Bang Bang, solo ou em times, e Rescue, xerifes contra bandidos.
- **Tudo ao mesmo tempo:** missões com minijogos, incêndios, nevascas, vazamentos, apagões e armadilhas, de dia e de noite.
- **Reuniões na hora:** ache um corpo ou toque o sino, e a cidade inteira vai para a delegacia comparar horários.
- **Jornal** que diz quem morreu e entre que horas, e publica os culpados se a cidade terminar todas as missões.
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

No menu, **Aprender jogando** abre uma partida só sua, com cinco bots e dicas na tela. Em qualquer sala, o anfitrião pode
clicar em **Adicionar bot** numa vaga ou em **Completar com bots**.

Para teste de carga há também bots de linha de comando, que são clientes reais ligados por rede:

```bash
pnpm bots --room CODIGO --count 5
```

## Testes

```bash
pnpm test                               # pacotes e cliente
pnpm --filter @deadwood/server test     # servidor, com 12 conexões reais
```

## Publicar na MaselCorp Games

O jogo roda em `https://games.maselcorp.com.br/deadwood/`, ao lado dos outros da loja, e entra com a conta dela:

```bash
docker compose -f docker-compose.prod.yml -f docker-compose.masel.yml up -d --build
```

O passo a passo está em [DEPLOY](docs/DEPLOY.md); os textos, a capa e o cenário para o cadastro, em
[PLATFORM_INTEGRATION](docs/PLATFORM_INTEGRATION.md) e na pasta `build`.

## Documentação

| Documento | Assunto |
|---|---|
| [TECHNICAL_ARCHITECTURE](docs/TECHNICAL_ARCHITECTURE.md) | Decisões e visão geral |
| [GAME_DESIGN](docs/GAME_DESIGN.md) · [GAME_RULES](docs/GAME_RULES.md) · [ROLES_AND_ABILITIES](docs/ROLES_AND_ABILITIES.md) | O jogo |
| [WORLD_GENERATION](docs/WORLD_GENERATION.md) · [ART_DIRECTION](docs/ART_DIRECTION.md) | Cidade e arte |
| [NETWORK_PROTOCOL](docs/NETWORK_PROTOCOL.md) · [DATABASE_SCHEMA](docs/DATABASE_SCHEMA.md) | Contratos |
| [DEPLOY](docs/DEPLOY.md) · [PLATFORM_INTEGRATION](docs/PLATFORM_INTEGRATION.md) | Produção e MaselCorp Games |
| [IMPLEMENTATION_ROADMAP](docs/IMPLEMENTATION_ROADMAP.md) | O que está pronto e o que falta |
