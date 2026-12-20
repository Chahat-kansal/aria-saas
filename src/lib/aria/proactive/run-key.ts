import { createHash } from 'crypto'

/**
 * PARITY-12 — a deterministic UUID for ONE RUN of something recurring (a standing job's Monday run, a
 * day's brief). owner_notifications dedupes on (subject_type, subject_id, reason) FOREVER, so a standing
 * job notified under its own id would buzz exactly once in its life — every later run deduped silently.
 * Keying the notification on (job id, venue date) keeps the "never twice" promise per run instead.
 */
export function runKey(...parts: string[]): string {
  const h = createHash('sha256').update(parts.join('|')).digest('hex')
  return h.slice(0, 8) + '-' + h.slice(8, 12) + '-5' + h.slice(13, 16) + '-a' + h.slice(17, 20) + '-' + h.slice(20, 32)
}
