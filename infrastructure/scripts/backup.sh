#!/usr/bin/env bash
# Dumps the production database. Cron example in docs/DEPLOY.md.
#   infrastructure/scripts/backup.sh [folder]
# KEEP_DAYS (default 14) bounds how long dumps are kept.
set -euo pipefail

folder="${1:-/var/backups/deadwood}"
keep_days="${KEEP_DAYS:-14}"
container="${POSTGRES_CONTAINER:-deadwood-prod-postgres}"

umask 077 # the dump contains password hashes
mkdir -p "$folder"
file="$folder/deadwood-$(date -u +%Y%m%dT%H%M%SZ).dump"

# Written under another name first: a file called .dump is always a complete one.
docker exec "$container" sh -c 'pg_dump --username="$POSTGRES_USER" --dbname="$POSTGRES_DB" --format=custom --compress=6' > "$file.partial"
docker exec -i "$container" pg_restore --list < "$file.partial" > /dev/null
mv "$file.partial" "$file"

# Only our own files, and only after a good new one exists.
find "$folder" -maxdepth 1 -type f \( -name 'deadwood-*.dump' -o -name 'deadwood-*.dump.partial' \) -mtime "+$keep_days" -delete
echo "$file ($(du -h "$file" | cut -f1))"
