/**
 * M95 — the till says a few things out loud, in the device's own voice. Off until the owner turns it on. No model, no sound file.
 * It names no person: a customer can hear it. Where a device has no voice it is silent, and nothing waits for it.
 */
export interface AnnounceSettings { on: boolean; percent: number }
export const NO_ANNOUNCE: AnnounceSettings = { on: false, percent: 20 }
export type Said = { kind: 'void' } | { kind: 'drawer' } | { kind: 'refund'; amount: number } | { kind: 'discount'; percent: number }

/** From businesses.enterprise_policies. */
export function readAnnounce(policies: unknown): AnnounceSettings {
  const a = (policies as { announce?: { on?: unknown; percent?: unknown } } | null)?.announce, n = Number(a?.percent)
  return { on: a?.on === true, percent: n >= 1 && n <= 100 ? n : NO_ANNOUNCE.percent }
}
export function announceWords(s: Said): string {
  if (s.kind === 'void') return 'Sale voided.'
  if (s.kind === 'drawer') return 'Drawer opened. No sale.'
  if (s.kind === 'discount') return `Discount of ${Math.round(s.percent)} percent.`
  const c = Math.round(s.amount * 100), d = Math.floor(c / 100), rest = c % 100
  return `Refund. ${d} dollar${d === 1 ? '' : 's'}${rest ? ` ${rest}` : ''}.`
}
interface Line { unitPrice: number; qty: number; discount_percent?: number }
/** What staff took off by hand, as a share of the order. A promotion, a reward or a member price is not staff's doing. */
export function staffDiscount(lines: Line[], byHand: number): number {
  let full = 0, off = Math.max(0, byHand)
  for (const l of lines) { const v = l.unitPrice * l.qty; full += v; off += v * (Number(l.discount_percent) || 0) / 100 }
  return full > 0 ? Math.min(100, (off / full) * 100) : 0
}

let known: AnnounceSettings | null = null
/** The till reads the owner's choices when it opens. */
export const heardPolicies = (policies: unknown) => { known = readAnnounce(policies) }
function speak(s: Said) {
  try {
    const voice = window.speechSynthesis; if (!voice) return
    const u = new SpeechSynthesisUtterance(announceWords(s)); u.lang = 'en-AU'; voice.speak(u)
  } catch (e) { console.warn('[announce]', (e as Error).message) }
}
/** Returns at once. Pages that are not the till ask for the setting the first time. */
export function announce(s: Said): void {
  if (known) { if (known.on) speak(s); return }
  void fetch('/api/pos/till-options').then(r => (r.ok ? r.json() : null)).then(d => { if (!d?.announce) return; known = d.announce as AnnounceSettings; if (known.on) speak(s) }).catch(() => {})
}
export function sayBigDiscount(lines: Line[], byHand: number): void {
  if (!known?.on) return
  const p = staffDiscount(lines, byHand)
  if (p + 0.001 >= known.percent) speak({ kind: 'discount', percent: p })
}
