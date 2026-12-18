// LIVE-REPAIR-4 — the builder/plugins streams report failures as a `{ error }` event (e.g. a reply
// that was generated but not saved). ChatWindow used to ignore that event entirely; it now shows the
// server's own message through the component's existing toast.error display.
export function streamErrorMessage(event: unknown): string | null {
  if (!event || typeof event !== 'object') return null
  const e = (event as { error?: unknown }).error
  return typeof e === 'string' && e.trim() !== '' ? e : null
}
