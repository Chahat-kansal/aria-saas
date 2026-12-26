#!/usr/bin/env bash
# Stops with a plain list when a key is missing. Touches nothing.
set -euo pipefail
missing=()
for k in BACKUP_DB_URL BACKUP_PASSPHRASE BACKUP_S3_ENDPOINT BACKUP_S3_BUCKET BACKUP_S3_KEY_ID BACKUP_S3_SECRET SUPABASE_S3_KEY_ID SUPABASE_S3_SECRET; do
  [ -n "${!k:-}" ] || missing+=("$k")
done
if [ ${#missing[@]} -gt 0 ]; then
  echo "Nothing was backed up. Add these in GitHub, Settings > Secrets and variables > Actions:"
  printf '  - %s\n' "${missing[@]}"
  exit 1
fi
if [ ${#BACKUP_PASSPHRASE} -lt 20 ]; then echo "BACKUP_PASSPHRASE is too short. Use 20 characters or more."; exit 1; fi
echo "All eight keys are there."
