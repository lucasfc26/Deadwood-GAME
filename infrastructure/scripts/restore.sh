#!/usr/bin/env bash
# Replaces the database with a dump made by backup.sh. Stop the server first:
#   docker compose -f docker-compose.prod.yml stop server
#   infrastructure/scripts/restore.sh /var/backups/deadwood/deadwood-20270101T030000Z.dump
#   docker compose -f docker-compose.prod.yml up -d
set -euo pipefail

file="${1:?usage: restore.sh <file.dump>}"
container="${POSTGRES_CONTAINER:-deadwood-prod-postgres}"
server="${SERVER_CONTAINER:-deadwood-prod-server}"

[ -f "$file" ] || { echo "not found: $file" >&2; exit 1; }
docker exec -i "$container" pg_restore --list < "$file" > /dev/null || { echo "not a valid dump: $file" >&2; exit 1; }
if [ -n "$(docker ps --quiet --filter "name=^${server}$")" ]; then
  echo "$server is running: stop it before restoring" >&2
  exit 1
fi
if [ "${CONFIRM:-}" != "yes" ]; then
  read -r -p "This replaces ALL current data in $container with $file. Type 'yes' to continue: " answer
  [ "$answer" = "yes" ] || { echo "cancelled"; exit 1; }
fi

# One transaction: either the whole dump goes in, or the database stays as it was.
docker exec -i "$container" sh -c \
  'pg_restore --username="$POSTGRES_USER" --dbname="$POSTGRES_DB" --clean --if-exists --no-owner --single-transaction --exit-on-error' < "$file"
echo "restored $file"
