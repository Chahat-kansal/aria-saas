import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { has, type Call, type Result } from '@/lib/aria/test-fakes/recording-supabase'

/**
 * PARITY-FEAT-1 P2 — private chats and the memory switch.
 * MUTATION CHECKS (RUN-PARITY-FEAT-1.md): make isPrivateTurn() always false → the "private turn
 * writes nothing" and "log says [private chat]" tests go red; drop the memory_paused branch of the
 * gate → "paused memory writes nothing" goes red; remove one reader's is_incognito filter → the
 * sibling rail goes red.
 */
const h = vi.hoisted(() => ({ resolver: (() => ({ data: null, error: null })) as (c: Call) => Result }))
const fake = await vi.hoisted(async () => {
  const { makeRecordingSupabase } = await import('@/lib/aria/test-fakes/recording-supabase')
  return makeRecordingSupabase(c => h.resolver(c))
})
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fake.client }))

import { runInTurnScope, markTurnPrivate, isPrivateTurn, privateSafe, PRIVATE_SUMMARY } from './turn-scope'
import { settingsFromRow, upsertRowFor, incognitoPurgeAfter, PRIVACY_DEFAULTS } from './settings'
import { classifySensitivity, memoryWriteGate, sensitivityFor } from '@/lib/aria/memory/write-gate'
import { isIncognitoThread } from './incognito'
import { persistMemories } from '@/lib/aria/memory/extract'
import { maybeWriteMemory } from '@/lib/aria/ask/memory-writer'

beforeEach(() => { fake.calls.length = 0; setResolver(() => ({ data: null, error: null })) })
function setResolver(r: (c: Call) => Result) { h.resolver = r }

describe('turn scope', () => {
  it('is private only inside a scope that was marked, and reaches fire-and-forget work started inside it', async () => {
    expect(isPrivateTurn()).toBe(false)
    let seenLater: boolean | null = null
    let pending: Promise<void> = Promise.resolve()
    await runInTurnScope(async () => {
      expect(isPrivateTurn()).toBe(false)
      await Promise.resolve()
      markTurnPrivate()
      pending = (async () => { await new Promise(r => setTimeout(r, 5)); seenLater = isPrivateTurn() })()
    })
    await pending
    expect(seenLater).toBe(true)
    expect(isPrivateTurn()).toBe(false)
    markTurnPrivate() // outside a scope: a no-op, never global
    expect(isPrivateTurn()).toBe(false)
  })
  it('two turns in parallel do not share privacy', async () => {
    const seen: boolean[] = []
    await Promise.all([
      runInTurnScope(async () => { markTurnPrivate(); await new Promise(r => setTimeout(r, 5)); seen.push(isPrivateTurn()) }),
      runInTurnScope(async () => { await new Promise(r => setTimeout(r, 5)); seen.push(isPrivateTurn()) }),
    ])
    expect(seen.sort()).toEqual([false, true])
  })
  it('privateSafe replaces summaries only inside a private turn', async () => {
    expect(privateSafe('how much did Maya sell')).toBe('how much did Maya sell')
    await runInTurnScope(async () => {
      markTurnPrivate()
      expect(privateSafe('how much did Maya sell')).toBe(PRIVATE_SUMMARY)
      expect(privateSafe(null)).toBeNull()
    })
  })
})

describe('settings', () => {
  it('no row = defaults (memory on, sensitive off, 30 days)', () => {
    expect(settingsFromRow(null)).toEqual(PRIVACY_DEFAULTS)
    expect(settingsFromRow({ memory_enabled: false, memory_paused_at: 'x', memory_sensitive_opt_in: true, incognito_retention_days: 7 }))
      .toEqual({ memoryEnabled: false, memoryPausedAt: 'x', sensitiveOptIn: true, incognitoRetentionDays: 7 })
  })
  it('pausing stamps memory_paused_at (the CHECK needs it); resuming clears it; an existing pause keeps its date', () => {
    const now = '2026-12-20T00:00:00.000Z'
    const paused = upsertRowFor('b', 'u', PRIVACY_DEFAULTS, { memoryEnabled: false }, now)
    expect(paused).toMatchObject({ memory_enabled: false, memory_paused_at: now, updated_by: 'u' })
    const still = upsertRowFor('b', 'u', { ...PRIVACY_DEFAULTS, memoryEnabled: false, memoryPausedAt: '2026-12-01T00:00:00.000Z' }, { sensitiveOptIn: true }, now)
    expect(still).toMatchObject({ memory_enabled: false, memory_paused_at: '2026-12-01T00:00:00.000Z', memory_sensitive_opt_in: true })
    expect(upsertRowFor('b', 'u', { ...PRIVACY_DEFAULTS, memoryEnabled: false, memoryPausedAt: now }, { memoryEnabled: true }, now).memory_paused_at).toBeNull()
  })
  it('a purge date is never more than 30 days out (aria_conversations_incognito_needs_purge)', () => {
    const now = new Date('2026-12-20T00:00:00Z')
    expect(incognitoPurgeAfter(now, 30)).toBe('2027-01-19T00:00:00.000Z')
    expect(incognitoPurgeAfter(now, 90)).toBe('2027-01-19T00:00:00.000Z')
  })
})

describe('sensitivity', () => {
  it('flags health, family, money troubles and staff discipline; leaves trade facts alone', () => {
    for (const t of ['Maya is in hospital this week', 'going through a divorce', 'we are behind on rent', 'gave Sam a written warning']) {
      expect(classifySensitivity(t)).toBe('sensitive')
    }
    for (const t of ['We open at 7am on weekdays', 'Bidfood is our main supplier', 'oat milk sells best on Mondays']) {
      expect(classifySensitivity(t)).toBe('normal')
    }
  })
  it('sensitive is kept only when opted in', () => {
    const s = { readable: true, ...PRIVACY_DEFAULTS }
    expect(sensitivityFor('behind on rent', s)).toBeNull()
    expect(sensitivityFor('behind on rent', { ...s, sensitiveOptIn: true })).toBe('sensitive')
    expect(sensitivityFor('we open at 7', s)).toBe('normal')
  })
})

describe('the memory gate', () => {
  it('a private turn writes nothing and reads nothing', async () => {
    await runInTurnScope(async () => {
      markTurnPrivate()
      expect(await memoryWriteGate('b1', 'c1')).toEqual({ allowed: false, reason: 'private_turn' })
    })
    expect(fake.calls).toHaveLength(0)
  })
  it('fails closed when the settings cannot be read', async () => {
    setResolver(() => ({ data: null, error: { message: 'down' } }))
    expect((await memoryWriteGate('b1')).reason).toBe('settings_unreadable')
  })
  it('paused memory writes nothing', async () => {
    setResolver(c => c.table === 'aria_privacy_settings' ? { data: { memory_enabled: false, memory_paused_at: 'x' }, error: null } : { data: null, error: null })
    expect((await memoryWriteGate('b1')).reason).toBe('memory_paused')
  })
  it('an incognito thread (crons: no turn scope) writes nothing; the thread is read inside its business', async () => {
    setResolver(c => c.table === 'aria_conversations' ? { data: { is_incognito: true }, error: null } : { data: null, error: null })
    expect((await memoryWriteGate('b1', 'c1')).reason).toBe('incognito_thread')
    const conv = fake.calls.find(c => c.table === 'aria_conversations')!
    expect(has(conv, 'eq', 'business_id', 'b1')).toBe(true)
  })
  it('an ordinary thread with memory on is allowed', async () => {
    setResolver(c => c.table === 'aria_conversations' ? { data: { is_incognito: false }, error: null } : { data: null, error: null })
    expect((await memoryWriteGate('b1', 'c1')).allowed).toBe(true)
  })
  it('isIncognitoThread fails PRIVATE on a read error', async () => {
    setResolver(() => ({ data: null, error: { message: 'x' } }))
    expect(await isIncognitoThread('b1', 'c1')).toBe(true)
    expect(await isIncognitoThread('b1', null)).toBe(false)
  })
})

describe('the writers ask the gate', () => {
  it('persistMemories: a private turn inserts nothing', async () => {
    await runInTurnScope(async () => {
      markTurnPrivate()
      const r = await persistMemories('b1', [{ kind: 'fact', content: 'We open at seven every weekday morning', topic: 'hours', importance: 7, confidence: 0.9 }], 'c1')
      expect(r.inserted).toBe(0)
    })
    expect(fake.calls.some(c => c.table === 'aria_business_memory')).toBe(false)
  })
  it('persistMemories: sensitive dropped unless opted in; the rest carry sensitivity + source_conversation_id', async () => {
    let inserted: unknown = null
    setResolver(c => {
      if (c.table === 'aria_conversations') return { data: { is_incognito: false }, error: null }
      if (c.table === 'aria_business_memory' && c.ops.some(o => o.name === 'insert')) { inserted = c.ops.find(o => o.name === 'insert')!.args[0]; return { data: null, error: null } }
      return { data: [], error: null }
    })
    await persistMemories('b1', [
      { kind: 'fact', content: 'We open at seven every weekday morning', topic: 'hours', importance: 7, confidence: 0.9 },
      { kind: 'concern', content: 'The owner is behind on rent this quarter', topic: 'cashflow', importance: 7, confidence: 0.9 },
    ], 'c1')
    expect(inserted).toEqual([expect.objectContaining({ content: 'We open at seven every weekday morning', sensitivity: 'normal', source_conversation_id: 'c1' })])
  })
  it('maybeWriteMemory: paused memory inserts nothing', async () => {
    setResolver(c => c.table === 'aria_privacy_settings' ? { data: { memory_enabled: false, memory_paused_at: 'x' }, error: null } : { data: null, error: null })
    await maybeWriteMemory('b1', 'We open at 7am until 3pm on weekdays.', '', 'c1')
    expect(fake.calls.some(c => c.table === 'aria_business_memory')).toBe(false)
  })
})

describe('SIBLING RAIL — every reader that lists or reuses chats excludes private ones', () => {
  const root = join(__dirname, '..', '..', '..')
  const READERS = [
    'app/api/aria/ask/history/route.ts',
    'app/api/aria/ask/search/route.ts',
    'app/api/cron/memory-extract/route.ts',
    'lib/aria/ask/business-context.ts',
    'lib/aria/cached-answer.ts',
    'app/api/pos/ask/route.ts',
    'app/api/aria/ask/feedback/route.ts',
  ]
  for (const f of READERS) {
    it(f, () => expect(readFileSync(join(root, f), 'utf8')).toMatch(/\.eq\('is_incognito', false\)/))
  }
  it('the purge job is dispatched nightly', () => {
    expect(readFileSync(join(root, 'app/api/cron/dispatch/h17/route.ts'), 'utf8')).toMatch(/name: 'purge-incognito', fn: purgeIncognito/)
  })
})
