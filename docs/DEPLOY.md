# Publicação em Ubuntu

Roteiro para Ubuntu 24.04. Ainda não foi executado em um servidor Ubuntu; "Estado", no fim, diz o que já foi exercitado.

```
internet ── 443 ── Nginx do servidor (TLS) ── 127.0.0.1:8095 ── web (Nginx + cliente estático)
                                                                 └─ /api, /socket.io ── server:4100 ── postgres, redis
```

Só o Nginx do servidor é público. A porta 8095 não conflita com os outros jogos da MaselCorp (8086, 8087, 8091 a 8094).

## 1. Preparação

DNS: registro A (e AAAA) de `deadwood.maselcorp.com.br` para o servidor. Pacotes: Docker Engine com o plugin Compose, Nginx e
Certbot. Firewall: 22, 80 e 443. Mínimo sugerido: 2 vCPU e 2 GB.

```bash
sudo mkdir -p /opt/deadwood && sudo chown "$USER" /opt/deadwood   # copie o repositório para cá
cd /opt/deadwood
cp .env.example .env && chmod 600 .env
```

No `.env`: apague `DATABASE_URL` e `REDIS_URL` (o Compose monta as duas) e preencha a parte de produção. Gere cada segredo com
`openssl rand -hex 32`. Faltando algum, o Compose não inicia.

## 2. Subir

```bash
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml ps
curl -s http://127.0.0.1:8095/api/health/ready
```

O contêiner `migrate` aplica as migrações e termina antes de o servidor iniciar.

## 3. HTTPS

O certificado precisa existir antes do arquivo do site:

```bash
sudo mkdir -p /var/www/certbot
sudo certbot certonly --nginx -d deadwood.maselcorp.com.br
sudo cp infrastructure/nginx/deadwood.maselcorp.com.br.conf /etc/nginx/sites-available/deadwood.maselcorp.com.br
sudo ln -s /etc/nginx/sites-available/deadwood.maselcorp.com.br /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

`certonly` deixa o arquivo intacto. A renovação é automática; confira com `sudo certbot renew --dry-run`.

## 4. Backups

```bash
sudo crontab -e
0 4 * * * /opt/deadwood/infrastructure/scripts/backup.sh /var/backups/deadwood >> /var/log/deadwood-backup.log 2>&1
```

Cada cópia é conferida antes de receber o nome final; ficam 14 dias (`KEEP_DAYS`). Leve-as também para outra máquina: elas
contêm hashes de senha, então cifre. Para restaurar:

```bash
docker compose -f docker-compose.prod.yml stop server
infrastructure/scripts/restore.sh /var/backups/deadwood/deadwood-AAAAMMDDTHHMMSSZ.dump
docker compose -f docker-compose.prod.yml up -d
```

O Redis guarda só sessões: perdê-lo desconecta as pessoas, sem perder progresso.

## 5. Atualizar

**Reiniciar o servidor encerra as partidas em andamento.** Veja se há alguma e escolha a hora:

```bash
docker exec deadwood-prod-server node -e "fetch('http://127.0.0.1:4100/api/admin/metrics',{headers:{authorization:'Bearer '+process.env.ADMIN_TOKEN}}).then(r=>r.json()).then(m=>console.log(m.matches.length,'partidas,',m.online,'online'))"
infrastructure/scripts/backup.sh
docker compose -f docker-compose.prod.yml up -d --build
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
| `MASELCORP_API_URL`, `_CLIENT_ID`, `_CLIENT_SECRET` | desligado | `PLATFORM_INTEGRATION.md` |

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
- `/api/admin` com 404, origens estranhas com 403, cookie `HttpOnly; Secure`, cache e gzip dos arquivos estáticos.

Ainda não exercitado:

- instalação em Ubuntu, certificado real e renovação;
- a integração com a plataforma MaselCorp real;
- carga com várias partidas ao mesmo tempo na produção.
