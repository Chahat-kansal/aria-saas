/**
 * POS-1 — reading and saving a settings form. Four pages each did this by hand, with the same two faults: the form
 * showed made-up defaults until the saved values came (and for good, if they did not), so a change made in that moment
 * was overwritten and a save put the defaults over what the owner had; and "Saved" was shown whatever the server said.
 */
const ANSWER = 'Could not load your saved settings.'

/** The page's own settings only: saving one page must not write another page's older values back. */
export function ownFields<T extends object>(defaults: T, row: Record<string, unknown> | null | undefined): T {
  const out = { ...defaults } as Record<string, unknown>
  for (const k of Object.keys(defaults)) if (row?.[k] !== undefined && row[k] !== null) out[k] = row[k]
  return out as T
}
/** Throws when the saved values could not be read. A shop that has saved nothing yet gets the defaults. */
export async function loadPosSettings<T extends object>(defaults: T): Promise<T> {
  const r = await fetch('/api/pos/settings')
  if (!r.ok) throw new Error(ANSWER)
  const d = await r.json() as { settings?: Record<string, unknown> | null; error?: string }
  if (d.error || !('settings' in d)) throw new Error(ANSWER)
  return ownFields(defaults, d.settings)
}
/** null = saved. Otherwise what to tell the owner. */
export async function savePosSettings(values: object, url = '/api/pos/settings'): Promise<string | null> {
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) })
    if (r.ok) return null
    const d = await r.json().catch(() => ({})) as { error?: string }
    return 'Not saved. ' + (d.error ?? 'Try again.')
  } catch { return 'No connection, so this was not saved.' }
}
