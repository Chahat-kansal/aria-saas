// FIX-ROUND-4A P3 (phone audit T3) — the dashboard briefing card said "Council · strategic" on
// EVERY briefing. For a business still in setup, /api/aria/briefing returns the deterministic setup
// plan (setup_mode: true, council_mode: false, no model call) — the same text Ask's setup coach
// gives — so the label claimed a council deliberation that never happened, next to a Revenue Council
// page that (truthfully) says the daily council is not scheduled for this business.
// The label now names the source the route actually reports.

export interface BriefingSourceFields {
  council_mode?: boolean | null
  setup_mode?: boolean | null
  from_cache?: boolean | null
}

export type BriefingSource = 'council' | 'setup' | 'daily' | 'single'

export function briefingSource(d: BriefingSourceFields): BriefingSource {
  if (d.setup_mode) return 'setup'
  if (d.council_mode) return 'council'
  if (d.from_cache) return 'daily'
  return 'single'
}

/** Owner-facing source label for the card header. Only a real council run says "Council". */
export function briefingSourceLabel(d: BriefingSourceFields, mood?: string | null): string {
  switch (briefingSource(d)) {
    case 'council': return mood ? `Council · ${mood}` : 'Council'
    case 'setup': return 'Setup plan'
    case 'daily': return 'Daily brief'
    case 'single': return 'Aria'
  }
}
