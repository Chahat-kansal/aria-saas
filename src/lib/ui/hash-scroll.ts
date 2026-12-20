// FIX-MOBILE-2 (20 Dec 2026) — make `#anchor` links land on their section.
// Dashboard pages render their content only after the business loads, so when the browser tries
// to scroll to `#bank` / `#slow-day` on arrival the element does not exist yet and the page opens
// at the top. This retries for a short while until the element appears, then scrolls to it.

export interface HashScrollDeps {
  find: (id: string) => { scrollIntoView: (opts?: ScrollIntoViewOptions) => void } | null
  schedule: (fn: () => void, ms: number) => unknown
}

/** Returns the decoded element id for a location hash, or null when there is none. */
export function idFromHash(hash: string | null | undefined): string | null {
  if (!hash || hash === '#') return null
  const raw = hash.startsWith('#') ? hash.slice(1) : hash
  try { return decodeURIComponent(raw) || null } catch { return raw || null }
}

/**
 * Tries to scroll to the hash target, retrying every `intervalMs` up to `maxTries` times.
 * Resolves true when the element was found and scrolled to, false when it never appeared.
 */
export function scrollToHashWhenReady(hash: string, deps: HashScrollDeps, maxTries = 20, intervalMs = 150): Promise<boolean> {
  const id = idFromHash(hash)
  if (!id) return Promise.resolve(false)
  return new Promise(resolve => {
    let tries = 0
    const attempt = () => {
      const el = deps.find(id)
      if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); resolve(true); return }
      tries += 1
      if (tries >= maxTries) { resolve(false); return }
      deps.schedule(attempt, intervalMs)
    }
    attempt()
  })
}
