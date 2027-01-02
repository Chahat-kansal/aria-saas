/** ARIA-PHONE-2 — what was typed, made safe to put in a name filter: letters, digits, spaces, hyphens and apostrophes only, so no wildcard and no second filter can be slipped in. */
export function searchTerm(raw: string | null | undefined): string | null {
  const q = (raw ?? '').normalize('NFC').replace(/[^\p{L}\p{N} '’-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40)
  return q.length < 2 ? null : q
}
