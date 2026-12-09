#!/usr/bin/env bash
# Nightly full backup (spec 05 §5.6): pg_dump in custom format, keep 30 days.
# Schedule it, e.g. cron:  30 1 * * *  DATABASE_URL=... BACKUP_DIR=/backups /path/to/scripts/backup.sh
# Copy BACKUP_DIR off the machine (cloud drive, USB, rclone) so a dead PC does not lose the data.
# Restore into an empty database:  pg_restore --no-owner -d postgres://.../mandi_restore <file>.dump
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is not set}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
KEEP_DAYS="${KEEP_DAYS:-30}"
mkdir -p "$BACKUP_DIR"
file="$BACKUP_DIR/mandi-$(TZ=Asia/Karachi date +%Y%m%d-%H%M).dump"
pg_dump --format=custom --no-owner --file="$file" "$DATABASE_URL"
find "$BACKUP_DIR" -name 'mandi-*.dump' -mtime +"$KEEP_DAYS" -delete
echo "backup written: $file"
