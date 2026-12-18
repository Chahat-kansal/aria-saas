// LIVE-REPAIR-3 C3 — the scheduled-reports API speaks `hour_aest` + `pages_allowed` (what both
// forms send and the settings list renders), but the live table `scheduled_pdf_reports` has
// `send_hour_aest` + `page_path` (single text, NOT NULL) and a NOT NULL `created_by`. Writing
// the API names straight through made every insert and select fail. These helpers translate at
// the boundary so the clients keep sending and reading exactly what they did.
//
// pages_allowed → page_path: one page maps losslessly. With several pages selected only the
// first is stored — the sender (send-scheduled-reports.ts) reads page_path solely to decide
// "inventory report or generic summary", and the generic summary renders no per-page content,
// so the email is identical either way. Keeping the full multi-page list needs a column
// (PARKED, LIVE-REPAIR-3 C3).

export function pagesToPagePath(pages: unknown[] | null | undefined): string {
  const first = (pages ?? []).find((p): p is string => typeof p === 'string' && p.length > 0)
  return first ?? ''
}

export const SCHEDULED_REPORT_SELECT =
  'id, label, frequency, day_of_week, day_of_month, send_hour_aest, recipients, page_path, include_share_link, is_active, next_send_at, last_sent_at, created_at'

export function rowToApi(row: Record<string, unknown>): Record<string, unknown> {
  const { send_hour_aest, page_path, ...rest } = row
  return {
    ...rest,
    hour_aest: send_hour_aest ?? null,
    pages_allowed: typeof page_path === 'string' && page_path ? [page_path] : [],
  }
}

/** PATCH body (API names) → column updates. Only keys present in the body are written. */
export function patchToColumns(body: Record<string, unknown>): Record<string, unknown> {
  const allowed = ['is_active', 'label', 'recipients', 'hour_aest', 'day_of_week', 'day_of_month', 'include_share_link']
  const updates: Record<string, unknown> = {}
  for (const k of allowed) {
    if (!(k in body)) continue
    updates[k === 'hour_aest' ? 'send_hour_aest' : k] = body[k]
  }
  return updates
}
