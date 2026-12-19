import { describe, it, expect } from 'vitest'
import { join } from 'node:path'
import {
  directCallPatternsIn,
  isCountedPath,
  scanDirectAnthropicCallers,
  stripComments,
} from '../../../scripts/lib/anthropic-direct-callers'

/**
 * BRAIN-SUBSTRATE-A P1 (BRAIN-0) — THE DIRECT-CALLER RATCHET. IT ONLY GOES DOWN.
 *
 * Counts, from the TREE, every source file outside `src/lib/ai/` and `src/lib/aria/providers/` that
 * reaches Anthropic without the gateway: SDK constructor, `.messages.create/stream/batches`, or a
 * hand-written `fetch` to api.anthropic.com. See scripts/lib/anthropic-direct-callers.ts for why
 * this sits beside the W1 allow-list rather than replacing it (the allow-list cannot see raw REST
 * callers — two exist today and neither is on it).
 *
 * ── TODAY'S NUMBER, MEASURED 20 Dec 2026 at ea766c4: 169 ──────────────────────────────────────
 *   165 construct the SDK · 159 call messages.create · 7 call messages.stream · 2 raw REST.
 *   The architecture report (19 Dec, at dd382dd) said 172. The difference is the comment strip,
 *   checked by hand: three files (receipt-scan, winback-send, loyalty/challenges) only MENTION
 *   constructing the SDK in a comment recording that AI-GROUNDING-1 migrated them. 172 − 3 = 169.
 *
 * ⚠️ MIGRATE A FILE ONTO callModel(), THEN LOWER THIS NUMBER. Never raise it: raising it is adding
 * a model call nobody's ledger, failover or 5.5 request rules can see.
 */
const CEILING = 169

const ROOT = join(__dirname, '..', '..', '..')

describe('BRAIN-0 · direct Anthropic callers outside the gateway ratchet down, never up', () => {
  const callers = scanDirectAnthropicCallers(ROOT)

  it('ANTI-VACUITY — the scan read the real tree and found known callers', () => {
    expect(callers.length).toBeGreaterThan(100)
    const files = callers.map(c => c.file)
    expect(files).toContain('src/app/api/agent/route.ts')
    // the two raw-REST callers the W1 allow-list cannot see
    expect(files).toContain('src/app/api/aria/sync-reviews/route.ts')
    expect(files).toContain('src/lib/aria-batch.ts')
  })

  it('IT HAS NOT GROWN', () => {
    expect(callers.length, 'direct Anthropic callers grew from ' + CEILING + ' to ' + callers.length
      + ' — a new file calls Anthropic without going through callModel() (src/lib/ai/gateway.ts)')
      .toBeLessThanOrEqual(CEILING)
  })

  it('the gateway homes and tests are not counted — they are where the calls belong', () => {
    const files = callers.map(c => c.file)
    expect(files.some(f => f.startsWith('src/lib/ai/'))).toBe(false)
    expect(files.some(f => f.startsWith('src/lib/aria/providers/'))).toBe(false)
    expect(isCountedPath('src/lib/aria/providers/anthropic.ts')).toBe(false)
    expect(isCountedPath('src/app/api/x/route.test.ts')).toBe(false)
    expect(isCountedPath('src/app/api/x/route.ts')).toBe(true)
  })
})

// Built by concatenation so this file does not itself trip the canon rail's SDK-constructor scan.
const NEW_SDK = 'new ' + 'Anthropic'

describe('BRAIN-0 · the detector itself — each pattern fires, comments do not', () => {
  it('sees every direct-call shape', () => {
    expect(directCallPatternsIn('const a = ' + NEW_SDK + '({ apiKey })')).toEqual(['sdk-constructor'])
    expect(directCallPatternsIn('await client.messages.create({})')).toEqual(['messages.create'])
    expect(directCallPatternsIn('client.messages.stream({})')).toEqual(['messages.stream'])
    expect(directCallPatternsIn('client.messages.batches.create({})')).toEqual(['messages.batches'])
    expect(directCallPatternsIn("await fetch('https://api.anthropic.com/v1/messages', {})")).toEqual(['raw-rest'])
  })

  it('a comment that only describes the pattern is not a call', () => {
    expect(directCallPatternsIn('// was a raw `' + NEW_SDK + '()` call\nconst x = 1')).toEqual([])
    expect(directCallPatternsIn('/* client.messages.create( */ const y = 2')).toEqual([])
  })

  it('the // inside a URL string is not mistaken for a comment', () => {
    expect(stripComments("fetch('https://api.anthropic.com/v1') // tail")).toBe("fetch('https://api.anthropic.com/v1') ")
    expect(stripComments('const t = `a // b`')).toBe('const t = `a // b`')
  })
})

/**
 * BRAIN-0 — A DIRECT CALLER THAT CAN SEND A 5.5 MODEL MUST SHAPE ITS BODY.
 *
 * The gateway applies `shapeRequestForModel` on every send (providers/anthropic.ts). The 169 direct
 * callers above do not pass through it, and five of them let the signed-in user pick Opus, which is
 * `claude-opus-5-5` since MODEL-2 (research, chat, project/generate, plugins, builder). Their bodies
 * happen to be valid today — no temperature, no thinking, no forced tool — but nothing kept them so:
 * the next person to add `temperature` to one of those five would ship a 400 to every Opus turn.
 * This rail makes the rule structural: any direct caller that names a 5.5 id (or the helpers that
 * resolve to one) must also route its body through `shapeRequestForModel(`.
 */
const NAMES_A_55_MODEL = /claude-(opus|sonnet|haiku)-5-5|\bOPUS_MODEL_ID\b|\bresolveCheapModelId\s*\(/

describe('BRAIN-0 · direct callers that can send a 5.5 model shape the request', () => {
  const callers = scanDirectAnthropicCallers(ROOT)
  const readCode = (rel: string) => stripComments(require('node:fs').readFileSync(join(ROOT, rel), 'utf8') as string)
  const sending55 = callers.map(c => c.file).filter(f => NAMES_A_55_MODEL.test(readCode(f)))

  it('ANTI-VACUITY — the user-pick Opus routes are found', () => {
    expect(sending55).toEqual(expect.arrayContaining([
      'src/app/api/builder/route.ts',
      'src/app/api/chat/route.ts',
      'src/app/api/plugins/route.ts',
      'src/app/api/project/generate/route.ts',
      'src/app/api/research/route.ts',
      'src/lib/aria/response-validator.ts',
    ]))
  })

  it('every one of them calls shapeRequestForModel(', () => {
    const unshaped = sending55.filter(f => !/\bshapeRequestForModel\s*\(/.test(readCode(f)))
    expect(unshaped, 'these files can send a 5.5 model id directly but never shape the body: ' + unshaped.join(', ')).toEqual([])
  })
})
