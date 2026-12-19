import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

// LIVE-REPAIR-3 C4 — aria_scheduled_reports is sent by api/crons/aria-intelligence, run once a
// day from dispatch/h08 (08:00 UTC = 18:00 AEST), and it skips any row whose send_at_hour is not
// the current AEST hour. So any hour other than 18 never sends. Founder decision: keep it daily,
// so every schedule form says 6pm and sends 18.
const root = join(__dirname, '../../..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

describe('scheduled report forms only offer 6pm', () => {
  it('sender runs at h08 UTC and defaults to 18', () => {
    expect(read('src/app/api/cron/dispatch/h08/route.ts')).toContain("crons/aria-intelligence/route")
    expect(read('src/app/api/crons/aria-intelligence/route.ts')).toContain('Number(schedule.send_at_hour) || 18')
  })
  it('Made for you room sends 18 and says 6pm', () => {
    const s = read('src/components/ask-aria-ax/rooms/MadeForYouRoom.tsx')
    expect(s).toContain('send_at_hour: 18,')
    expect(s).toContain('Sent at 6pm')
  })
  it('classic Ask schedule control sends 18 and says 6pm', () => {
    // REWRITTEN IN ASK-PARITY-1 P1: the schedule control moved, unchanged, into the shared
    // DeliverableToolbar so the default surface has it too. Classic reaches it by import; the
    // capability is asserted where it now lives, and the import is asserted so it cannot be dropped.
    expect(read('src/app/dashboard/ask-aria/classic/page.tsx')).toContain("from '@/components/aria/DeliverableToolbar'")
    const s = read('src/components/aria/DeliverableToolbar.tsx')
    expect(s).toContain('send_at_hour: 18,')
    expect(s).toContain('sent at 6pm')
  })
  it('intelligence page no longer offers an hour picker', () => {
    const s = read('src/app/dashboard/ask-aria/intelligence/page.tsx')
    expect(s).toContain('send_at_hour: 18,')
    expect(s).not.toContain('Number(form.send_at_hour)')
    expect(s).not.toContain('Send at hour (AEST 0-23)')
    expect(s).toContain('6pm AEST')
  })
})
