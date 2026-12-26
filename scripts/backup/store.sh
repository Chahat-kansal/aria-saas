#!/usr/bin/env bash
# Locks the database copy with the passphrase, then stores it and the uploaded files (locked by rclone with the same passphrase).
# Only runs after the restore was proven. Adds only: an older copy is never deleted here.
set -euo pipefail
stamp=$(date -u +%Y-%m-%dT%H%MZ)
ref=$(printf '%s' "$BACKUP_DB_URL" | sed -nE 's#.*//postgres\.([a-z0-9]{20}):.*#\1#p')
[ -n "$ref" ] || { echo "BACKUP_DB_URL must be the session pooler address (it starts postgresql://postgres.<project>)."; exit 1; }
tar -C out -cf - . | gzip | gpg --batch --yes --pinentry-mode loopback --passphrase-fd 3 --symmetric --cipher-algo AES256 -o "aria-db-$stamp.tar.gz.gpg" 3<<<"$BACKUP_PASSPHRASE"
rm -rf out
export RCLONE_CONFIG_SRC_TYPE=s3 RCLONE_CONFIG_SRC_PROVIDER=Other RCLONE_CONFIG_SRC_REGION=ap-southeast-2 RCLONE_CONFIG_SRC_FORCE_PATH_STYLE=true
export RCLONE_CONFIG_SRC_ENDPOINT="https://$ref.storage.supabase.co/storage/v1/s3" RCLONE_CONFIG_SRC_ACCESS_KEY_ID="$SUPABASE_S3_KEY_ID" RCLONE_CONFIG_SRC_SECRET_ACCESS_KEY="$SUPABASE_S3_SECRET"
export RCLONE_CONFIG_DST_TYPE=s3 RCLONE_CONFIG_DST_PROVIDER=Other RCLONE_CONFIG_DST_NO_CHECK_BUCKET=true
export RCLONE_CONFIG_DST_ENDPOINT="$BACKUP_S3_ENDPOINT" RCLONE_CONFIG_DST_ACCESS_KEY_ID="$BACKUP_S3_KEY_ID" RCLONE_CONFIG_DST_SECRET_ACCESS_KEY="$BACKUP_S3_SECRET"
export RCLONE_CONFIG_LOCKED_TYPE=crypt RCLONE_CONFIG_LOCKED_REMOTE="dst:$BACKUP_S3_BUCKET/files"
RCLONE_CONFIG_LOCKED_PASSWORD=$(printf '%s' "$BACKUP_PASSPHRASE" | rclone obscure -); export RCLONE_CONFIG_LOCKED_PASSWORD
rclone copyto "aria-db-$stamp.tar.gz.gpg" "dst:$BACKUP_S3_BUCKET/db/aria-db-$stamp.tar.gz.gpg" -q
# copy, not sync: a file deleted in Supabase stays in the backup.
rclone copy src: locked: -q --transfers 8
want=$(rclone size src: --json | jq .count); have=$(rclone size locked: --json | jq .count)
[ "$have" -ge "$want" ] || { echo "Only $have of $want uploaded files were stored."; exit 1; }
echo "Stored aria-db-$stamp and $want uploaded files."
