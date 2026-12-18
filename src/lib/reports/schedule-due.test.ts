import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { isDueByFrequency, isDeliverableSchedule, normalizeFrequency, readDeliverableSpec } from './schedule-due'

// LIVE-REPAIR-2 phase 2 — the rules the two senders of aria_scheduled_reports share.
//
// MUTATION CHECKS:
//   - make isDueByFrequency `return true` unconditionally -> "a weekly schedule sent three days
//     ago is not due" goes red (that is the daily-email-for-a-weekly-report bug).
//   - delete the `if (isDeliverableSchedule(sched.report_type)) continue` line from
//     src/lib/reports/send-scheduled-reports.ts -> the last test goes red.

const now = new Date('2026-12-18T08:00:05Z')
const daysAgo = (d: number, skewMs = 0) => new Date(now.getTime() - d * 86_400_000 + skewMs)

describe('isDueByFrequency', () => {
  it('a weekly schedule sent three days ago is not due', () => {
    expect(isDueByFrequency('weekly', daysAgo(3), now)).toBe(false)
  })

  it('a weekly schedule is due a week later even when this run started a few seconds early', () => {
    // last week's run began 4 s LATER in the minute than this one: 6.99995 days, not 7.
    expect(isDueByFrequency('weekly', daysAgo(7, 4_000), now)).toBe(true)
  })

  it('monthly waits four weeks', () => {
    expect(isDueByFrequency('monthly', daysAgo(20), now)).toBe(false)
    expect(isDueByFrequency('monthly', daysAgo(28, 4_000), now)).toBe(true)
  })

  it('a schedule that has never been sent is due', () => {
    expect(isDueByFrequency('weekly', null, now)).toBe(true)
    expect(isDueByFrequency('monthly', undefined, now)).toBe(true)
  })

  it('daily, and anything unrecognised, is left to the sender\'s own once-a-day check', () => {
    expect(isDueByFrequency('daily', daysAgo(0.1), now)).toBe(true)
    expect(isDueByFrequency('fortnightly', daysAgo(1), now)).toBe(true)
    expect(isDueByFrequency(null, daysAgo(1), now)).toBe(true)
  })

  it('accepts the timestamp as the database returns it', () => {
    expect(isDueByFrequency('weekly', daysAgo(2).toISOString(), now)).toBe(false)
  })
})

describe('normalizeFrequency / readDeliverableSpec', () => {
  it('keeps the three known frequencies and nothing else', () => {
    expect(normalizeFrequency(' Weekly ')).toBe('weekly')
    expect(normalizeFrequency('hourly')).toBeNull()
    expect(normalizeFrequency(7)).toBeNull()
  })

  it('reads the spec the two surfaces send', () => {
    expect(readDeliverableSpec({ task_prompt: ' Top products this week ', output_kind: 'ranked_list' }))
      .toEqual({ task_prompt: 'Top products this week', output_kind: 'ranked_list' })
  })

  it('a deliverable with no task is not a schedule', () => {
    expect(readDeliverableSpec({ output_kind: 'dashboard' })).toBeNull()
    expect(readDeliverableSpec({ task_prompt: '   ' })).toBeNull()
    expect(readDeliverableSpec('Top products')).toBeNull()
    expect(readDeliverableSpec(null)).toBeNull()
  })

  it('drops anything else a client adds to the spec', () => {
    expect(readDeliverableSpec({ task_prompt: 'x', recipients: ['a@b.c'], output_kind: 5 }))
      .toEqual({ task_prompt: 'x' })
  })
})

describe('who sends a deliverable schedule', () => {
  it('only report_type "deliverable" counts', () => {
    expect(isDeliverableSchedule('deliverable')).toBe(true)
    expect(isDeliverableSchedule('daily_summary')).toBe(false)
    expect(isDeliverableSchedule(null)).toBe(false)
  })

  // A SOURCE assertion, and labelled as one: running the generic sender for real needs a headless
  // browser. What is checked is that its aria_scheduled_reports loop steps over deliverable rows
  // BEFORE it builds anything.
  it('the generic sender steps over deliverable rows before it builds a PDF', () => {
    const src = fs.readFileSync(path.resolve(__dirname, 'send-scheduled-reports.ts'), 'utf8')
    const loop = src.slice(src.indexOf('for (const sched of ariaSched'))
    const skip = loop.indexOf('if (isDeliverableSchedule(sched.report_type)) continue')
    const build = loop.indexOf('generatePDF(')
    expect(skip).toBeGreaterThan(-1)
    expect(build).toBeGreaterThan(skip)
  })
})
