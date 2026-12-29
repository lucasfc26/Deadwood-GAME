# Publicação em Ubuntu

Roteiro para Ubuntu 24.04. Ainda não foi executado em um servidor Ubuntu; "Estado", no fim, diz o que já foi exercitado.

```
https://games.maselcorp.com.br/deadwood/
 └─ Nginx do servidor (TLS, tira o prefixo) ── 127.0.0.1:8095 ── web (Nginx + cliente estático)
                                                                  └─ /api, /socket.io ── server:4100 ── postgres, redis
```

O jogo fica em um caminho do endereço da loja, como CONSPIRAÇÃO, RANGERS e THRONE. Não há DNS nem certificado novos. A porta
8095 não conflita com a loja (8086, 8087) nem com os outros jogos (8091 a 8094); confira com `ss -lnt | grep 8095`.

## 1. Cadastro na loja

A loja precisa estar na versão que tem `/integration/catalog` e `/integration/inventory`: publique-a antes do jogo.

Siga "Cadastro na loja" em [PLATFORM_INTEGRATION.md](PLATFORM_INTEGRATION.md). O `clientId` e o `clientSecret` aparecem uma vez.

## 2. Subir

```bash
git clone https://github.com/lucasfc26/Deadwood-GAME.git /apps/Deadwood
cd /apps/Deadwood
cp .env.example .env && chmod 600 .env
```

No `.env`, apague `DATABASE_URL` e `REDIS_URL` (o Compose monta as duas) e preencha:

```
POSTGRES_PASSWORD=
REDIS_PASSWORD=
ADMIN_TOKEN=
ALLOWED_ORIGINS=https://games.maselcorp.com.br
MASEL_API_URL=https://games.maselcorp.com.br/api/v1
MASEL_CLIENT_ID=
MASEL_CLIENT_SECRET=
```

Gere cada senha com `openssl rand -hex 32`. Faltando algum valor, o Compose não inicia.

```bash
docker compose -f docker-compose.prod.yml -f docker-compose.masel.yml up -d --build
docker compose -f docker-compose.prod.yml -f docker-compose.masel.yml ps
curl -s http://127.0.0.1:8095/api/health/ready
```

O contêiner `migrate` aplica as migrações e termina antes de o servidor iniciar. Nenhum banco abre porta.

## 3. Nginx do servidor

Nada a fazer: com a porta 8095 no cadastro da loja, `/deadwood/` responde em até 10 s. Isso exige o include único descrito em
`docs/games.md` da loja. Sem ele, use os blocos de `infrastructure/nginx/masel.conf`.

```bash
curl -s https://games.maselcorp.com.br/deadwood/api/health/ready
```

## 4. Backups

```bash
sudo crontab -e
0 4 * * * /apps/Deadwood/infrastructure/scripts/backup.sh /var/backups/deadwood >> /var/log/deadwood-backup.log 2>&1
```

Cada cópia é conferida antes de receber o nome final; ficam 14 dias (`KEEP_DAYS`). Leve-as também para outra máquina: elas
contêm hashes de senha, então cifre. Para restaurar:

```bash
docker compose -f docker-compose.prod.yml -f docker-compose.masel.yml stop server
infrastructure/scripts/restore.sh /var/backups/deadwood/deadwood-AAAAMMDDTHHMMSSZ.dump
docker compose -f docker-compose.prod.yml -f docker-compose.masel.yml up -d
```

O Redis guarda só sessões: perdê-lo desconecta as pessoas, sem perder progresso.

## 5. Atualizar

**Reiniciar o servidor encerra as partidas em andamento.** Veja se há alguma e escolha a hora:

```bash
docker exec deadwood-prod-server node -e "fetch('http://127.0.0.1:4100/api/admin/metrics',{headers:{authorization:'Bearer '+process.env.ADMIN_TOKEN}}).then(r=>r.json()).then(m=>console.log(m.matches.length,'partidas,',m.online,'online'))"
infrastructure/scripts/backup.sh
git pull --ff-only
docker compose -f docker-compose.prod.yml -f docker-compose.masel.yml up -d --build
```

Ao receber SIGTERM o servidor avisa os jogadores, grava as partidas concluídas que estavam na fila e sai em até 30 s. Voltar uma
versão é publicar o código anterior; migrações não têm retorno automático, daí a cópia antes.

## 6. Operação

- Logs JSON, uma linha por evento: `docker logs -f deadwood-prod-server | jq 'select(.level=="error")'`. Tokens, senhas e funções
  de partidas em andamento nunca são registrados.
- Monitore `/api/health/ready` (503 com banco ou Redis fora) e, em `/api/admin/metrics`, `unsavedMatches` e `tick.p99Ms` (o
  orçamento é 50 ms).
- `/api/admin` responde 404 pelo Nginx; use-a de dentro da máquina, como acima.

## Capacidade

Um único processo é dono das salas: salas, partidas e a regra de um socket por usuário vivem na memória dele. Não suba duas
réplicas atrás do mesmo endereço. Crescer além de um processo exige direcionar cada sala ao seu servidor (por exemplo, pelo
código), o que não está implementado. Números medidos em `NETWORK_PROTOCOL.md`.

## Variáveis de ambiente

| Variável | Padrão | Uso |
|---|---|---|
| `NODE_ENV` | `development` | `production` torna obrigatórias as três seguintes |
| `DATABASE_URL`, `REDIS_URL` | memória | PostgreSQL e Redis |
| `ALLOWED_ORIGINS` | rede local | origens aceitas, separadas por vírgula |
| `PORT`, `HOST` | `4100`, `0.0.0.0` | escuta |
| `TRUST_PROXY` | `0` (Compose: `2`) | proxies confiáveis à frente, para achar o endereço do cliente |
| `COOKIE_SECURE` | só em produção | cookie apenas por HTTPS |
| `SESSION_DAYS` | `30` | duração da sessão |
| `ADMIN_TOKEN` | desligado | 24 caracteres ou mais |
| `LOG_LEVEL`, `LOG_FORMAT` | `info`, `json` em produção | logs |
| `AUTH_RATE_MULTIPLIER` | `1` | só para testes de carga |
| `PUBLIC_PATH` | `/` (loja: `/deadwood/`) | pasta do endereço público; limita o cookie a ela |
| `MASEL_API_URL`, `MASEL_CLIENT_ID`, `MASEL_CLIENT_SECRET` | desligado | `PLATFORM_INTEGRATION.md` |
| `MASEL_REQUIRED` | desligado (loja: `1`) | só entra quem vem da loja |
| `VITE_BASE` | `/` (loja: `/deadwood/`) | na construção do cliente: pasta em que ele é servido |

## Estado

Exercitado no Windows 11 com Docker Desktop, em 28/12/2026, com a pilha de produção inteira no ar e a configuração do Nginx do
servidor na frente (certificado de teste):

- as três imagens construídas; migração aplicada em banco vazio; todos os contêineres saudáveis;
- uma partida de 12 (11 bots por HTTPS e WebSocket através dos dois Nginx, uma pessoa no navegador), gravada em 161 ms, com o
  banco igual ao resultado mostrado aos jogadores;
- `web` reiniciado no meio da partida: todos voltaram em cerca de 1,6 s;
- servidor recriado em outro endereço: o Nginx o acompanha em menos de meio segundo;
- PostgreSQL desligado no meio de uma partida: ela terminou normalmente, `/api/health/ready` acusou 503 e o resultado foi
  gravado sozinho 2 s depois de o banco voltar;
- `backup.sh`, `restore.sh` (recusado com o servidor ligado) e a sessão do navegador preservada depois do reinício;
- no modelo da loja (`docker-compose.masel.yml`, bloco de `masel.conf` em um Nginx na frente, com HTTP) e com a API real da
  MaselCorp Games em um banco descartável: cadastro do jogo, lançamento, entrada com a conta, partida até o fim com queda e volta,
  estatísticas e conquista registradas na loja, duas contas na mesma partida, visitante e token falso recusados;
- itens entre o jogo e a loja real: compra, venda no mercado, item do comprador aparecendo no jogo, compras simultâneas, loja
  travada com entregas pendentes e entrega única na volta; rota automática por `jogos.conf`;
- `/api/admin` com 404, origens estranhas com 403, cookie `HttpOnly; Secure`, cache e gzip dos arquivos estáticos.

Ainda não exercitado:

- instalação em Ubuntu, certificado real e renovação;
- `games.maselcorp.com.br` em produção;
- carga com várias partidas ao mesmo tempo na produção.
