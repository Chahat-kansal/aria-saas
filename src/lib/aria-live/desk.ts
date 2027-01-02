/** ARIA-LIVE-1 — the small decisions behind the assistant, kept apart from the drawing so they can be tested. Pure. */
import type { OwnerJob } from '@/lib/owner-app/jobs'

export const COMPANION_KEY = 'aria_companion'
export const COMPANION_EVENT = 'aria:companion'
/** On unless the owner sent her off. */
export const companionOn = (stored: string | null) => stored !== 'off'
export function setCompanion(on: boolean) {
  try { localStorage.setItem(COMPANION_KEY, on ? 'on' : 'off') } catch { /* private window: until this page closes */ }
  window.dispatchEvent(new CustomEvent(COMPANION_EVENT, { detail: on }))
}
// Set in a Canopy window or another tab: this page hears of it too.
if (typeof window !== 'undefined') window.addEventListener('storage', e => { if (e.key === COMPANION_KEY) window.dispatchEvent(new CustomEvent(COMPANION_EVENT, { detail: companionOn(e.newValue) })) })

/** "open stock", "show me the roster", "go to reports" → what to open. Anything else is a question. */
export function openWish(text: string): string | null {
  const m = text.trim().replace(/[.!?]+$/, '').match(/^(?:please\s+)?(?:open|launch|show(?:\s+me)?|go\s+to|bring\s+up)\s+(?:the\s+|my\s+|up\s+)*(.{2,40})$/i)
  return m && m[1].split(/\s+/).length <= 4 ? m[1].trim() : null
}

export interface JobNews { finished: OwnerJob[]; stuck: OwnerJob[]; asks: OwnerJob[]; seen: string[] }
const tag = (j: OwnerJob) => `${j.id}:${j.status}:${j.completed_at ?? ''}`
/** What changed since she last looked. The first look (`seen` null) announces nothing: old news is not news. */
export function jobNews(jobs: OwnerJob[], seen: string[] | null): JobNews {
  const now = jobs.filter(j => j.status === 'done' || j.status === 'failed' || j.status === 'needs_input'), tags = now.map(tag), old = new Set(seen ?? tags), fresh = now.filter(j => !old.has(tag(j)))
  return { finished: fresh.filter(j => j.status === 'done'), stuck: fresh.filter(j => j.status === 'failed'), asks: fresh.filter(j => j.status === 'needs_input'), seen: [...new Set([...(seen ?? []), ...tags])].slice(-60) }
}
export const stepOf = (j: OwnerJob): string => (j.status === 'needs_input' ? 'Needs something from you' : j.steps.find(s => s.state === 'active')?.label ?? (j.status === 'queued' ? 'Up next' : 'Working on it'))
/** How soon to look again: often while something is running, rarely otherwise. */
export const lookAgainMs = (running: number) => (running > 0 ? 20_000 : 5 * 60_000)
/** A sentence for her bubble. The whole answer is in the panel. */
export function inShort(text: string): string {
  const plain = text.replace(/```[\s\S]*?```/g, ' ').replace(/[*_#`>|]|\[(.*?)\]\(.*?\)/g, '$1').replace(/\s+/g, ' ').trim(), first = plain.match(/^.{12,110}?[.!?](?=\s|$)/)?.[0]
  return first ?? (plain.length > 100 ? 'I’ve written it out for you.' : plain)
}
