# Aria's backup

GitHub > Actions > **aria-backup** > Run workflow. It copies the live database, logins and uploaded files, rebuilds the copy in a throwaway
database, checks every table's row count, then stores it encrypted. It only reads from the live database.

Nightly runs are off. To turn them on, set the repository **variable** `BACKUP_NIGHTLY_ENABLED` to `true`.

## The eight secrets (Settings > Secrets and variables > Actions)

| Name | What it is |
|---|---|
| `BACKUP_DB_URL` | Supabase > Connect > Session pooler, with the database password in it |
| `BACKUP_PASSPHRASE` | 20 or more random characters. Keep it in a password manager: without it no backup can be opened |
| `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_KEY_ID`, `BACKUP_S3_SECRET` | A private bucket of your own (Cloudflare R2 or any S3 storage) and a key for that bucket only |
| `SUPABASE_S3_KEY_ID`, `SUPABASE_S3_SECRET` | Supabase > Storage > S3 access keys |

## Getting it back

    gpg --decrypt aria-db-<date>.tar.gz.gpg | tar -xzf -
    psql --single-transaction -v ON_ERROR_STOP=1 -f roles.sql -f schema.sql -c 'set session_replication_role = replica' -f data.sql -d "<new database>"
    psql --single-transaction -v ON_ERROR_STOP=1 -f history_schema.sql -f history_data.sql -d "<new database>"
    psql -v ON_ERROR_STOP=1 -f storage_policies.sql -d "<new database>"

Uploaded files: an rclone `crypt` remote over `<bucket>/files`, with the same passphrase. The three edge functions are not in the copy.
