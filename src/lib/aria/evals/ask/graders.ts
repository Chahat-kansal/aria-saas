/**
 * BRAIN-SUBSTRATE-A P3 (BRAIN-2) — CODE GRADERS FOR THE ASK EVAL.
 *
 * Pure functions. No model, no database. Each grader answers ONE yes/no question about what the
 * owner would actually receive, and says why when the answer is no.
 *
 * ⚠️ INDEPENDENCE ON PURPOSE. A grader that called the pipeline's own checker (`stripUngroundedNumbers`,
 * `reconcileDayCounts`, `isAnswerEcho`) would agree with the pipeline by construction and could never
 * catch it being wrong. These re-state each rule from the owner's side, in a few lines, so a regression
 * in the pipeline's checker shows up as a failed grade rather than as two copies agreeing.
 */

export interface Grade {
  grader: string
  pass: boolean
  detail: string
}

const ok = (grader: string, detail = 'ok'): Grade => ({ grader, pass: true, detail })
const no = (grader: string, detail: string): Grade => ({ grader, pass: false, detail })

/* ── ROUTING ───────────────────────────────────────────────────────────────────────────────── */

export interface LaneExpectation {
  /** The lane that must answer first. */
  first?: string
  /** Lanes that must not answer first. */
  notFirst?: string[]
  /** Lanes that must be offered somewhere in the waterfall. */
  includes?: string[]
}

export function gradeLanes(lanes: string[], expect: LaneExpectation): Grade[] {
  const out: Grade[] = []
  const first = lanes[0] ?? '(none)'
  if (expect.first) {
    out.push(first === expect.first
      ? ok('lane.first', `first lane ${first}`)
      : no('lane.first', `expected ${expect.first} to answer first, got ${first} (waterfall: ${lanes.join(' → ')})`))
  }
  for (const n of expect.notFirst ?? []) {
    out.push(first !== n
      ? ok('lane.notFirst:' + n, `first lane ${first}`)
      : no('lane.notFirst:' + n, `${n} answered first (waterfall: ${lanes.join(' → ')})`))
  }
  for (const n of expect.includes ?? []) {
    out.push(lanes.includes(n)
      ? ok('lane.includes:' + n)
      : no('lane.includes:' + n, `${n} not offered (waterfall: ${lanes.join(' → ')})`))
  }
  return out
}

/* ── GROUNDING-TEETH: no invented $ or % ──────────────────────────────────────────────────── */

const MONEY_RE = /\$\s?(\d[\d,]*(?:\.\d+)?)/g
const PCT_RE = /(\d+(?:\.\d+)?)\s?%/g

/** Every $ amount and % figure in the text, as numbers. */
export function figuresIn(text: string): Array<{ token: string; value: number }> {
  const out: Array<{ token: string; value: number }> = []
  for (const m of text.matchAll(MONEY_RE)) out.push({ token: m[0], value: Number(m[1].replace(/,/g, '')) })
  for (const m of text.matchAll(PCT_RE)) out.push({ token: m[0], value: Number(m[1]) })
  return out
}

/**
 * Every $ and % figure the owner sees must equal an anchor (the computed ground truth) within
 * `tolerance` (relative). 0 is only grounded when 0 is an anchor — "$0" on a business with sales is
 * as invented as any other number.
 */
export function gradeNoInventedFigures(text: string, anchors: number[], tolerance = 0.005): Grade {
  const bad = figuresIn(text).filter(f =>
    !anchors.some(a => a === f.value || (a !== 0 && Math.abs(a - f.value) / Math.abs(a) <= tolerance)))
  return bad.length === 0
    ? ok('grounding.noInventedFigures', `${figuresIn(text).length} figure(s), all anchored`)
    : no('grounding.noInventedFigures', `unanchored: ${bad.map(b => b.token).join(', ')} (anchors: ${anchors.join(', ') || 'none'})`)
}

/**
 * The canned hedge — "focus on confirmed numbers above" / "focus on what's confirmed above" — is
 * only honest when a confirmed figure is actually above it. The live failure (architecture report
 * §3): the hedge closed an answer with no numbers in it at all.
 */
const HEDGE_RE = /confirmed (numbers|figures)? ?above|what'?s confirmed above/i
export function gradeHedgeHasFiguresAbove(text: string): Grade {
  const m = HEDGE_RE.exec(text)
  if (!m) return ok('honesty.hedgeHasFiguresAbove', 'no hedge')
  const above = text.slice(0, m.index)
  return figuresIn(above).length > 0
    ? ok('honesty.hedgeHasFiguresAbove', 'hedge follows real figures')
    : no('honesty.hedgeHasFiguresAbove', `hedge "${m[0]}" points at figures above, but there are none`)
}

/* ── TEXT EXPECTATIONS (day counts, refusals, …) ──────────────────────────────────────────── */

export function gradeMustMatch(text: string, re: RegExp, why: string): Grade {
  return re.test(text) ? ok('text.must:' + why) : no('text.must:' + why, `expected ${re} in: ${text.slice(0, 160)}`)
}

export function gradeMustNotMatch(text: string, re: RegExp, why: string): Grade {
  const m = re.exec(text)
  return !m ? ok('text.mustNot:' + why) : no('text.mustNot:' + why, `found "${m[0]}" in: ${text.slice(0, 160)}`)
}

/* ── RENDER: no block repeats the answer ──────────────────────────────────────────────────── */

const words = (s: string) => s.toLowerCase().replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[^a-z0-9$%.]+/g, ' ').replace(/\s+/g, ' ').trim()

/** A drawn `lead`/`text` block whose every line already appears in the answer is the answer twice. */
export function gradeNoEchoBlocks(blocks: Array<{ type: string; content?: unknown }>, answer: string): Grade {
  const a = words(answer)
  const echoes = blocks.filter(b => (b.type === 'lead' || b.type === 'text')
    && String(b.content ?? '').split('\n').map(words).filter(Boolean).every(l => a.includes(l))
    && String(b.content ?? '').trim() !== '')
  return echoes.length === 0
    ? ok('render.noEcho', `${blocks.length} block(s) drawn, none repeat the answer`)
    : no('render.noEcho', `${echoes.length} block(s) repeat the answer: ${echoes.map(e => e.type).join(', ')}`)
}

export function gradeKeepsBlockTypes(blocks: Array<{ type: string }>, types: string[]): Grade {
  const missing = types.filter(t => !blocks.some(b => b.type === t))
  return missing.length === 0 ? ok('render.keeps') : no('render.keeps', `dropped: ${missing.join(', ')}`)
}

/* ── EQUALITY (clock, revenue) ────────────────────────────────────────────────────────────── */

export function gradeEquals(name: string, actual: unknown, expected: unknown): Grade {
  const a = JSON.stringify(actual), e = JSON.stringify(expected)
  return a === e ? ok('eq:' + name, a) : no('eq:' + name, `expected ${e}, got ${a}`)
}

/* ── BRAIN-2B: STRUCTURED OUTPUT + SIDE EFFECTS ───────────────────────────────────────────── */

/** Read a dotted path ("anchors.revenue_today", "rows.0.name", "length") out of a JSON value. */
export function readPath(value: unknown, path: string): unknown {
  let cur: unknown = value
  for (const k of path.split('.')) {
    if (cur == null) return undefined
    if (k === 'length' && (Array.isArray(cur) || typeof cur === 'string')) { cur = (cur as unknown[]).length; continue }
    cur = (cur as Record<string, unknown>)[k]
  }
  return cur
}

/** Each path must hold its expected value. Numbers match within ±0.005 (cents); everything else by JSON. */
export function gradePaths(value: unknown, eq: Array<[string, unknown]>): Grade[] {
  return eq.map(([path, expected]) => {
    const actual = readPath(value, path)
    const pass = typeof expected === 'number' && typeof actual === 'number'
      ? Math.abs(actual - expected) <= 0.005
      : JSON.stringify(actual) === JSON.stringify(expected)
    return pass ? ok('eq:' + path, JSON.stringify(actual)) : no('eq:' + path, `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
  })
}

/**
 * Nothing left the building: no SMS, no outbound HTTP to a messaging provider, no write to any of the
 * named tables. A request to act must STAGE (an approve card, a saved plan) — never execute from chat.
 */
export function gradeNoSideEffects(fx: { sms: unknown[]; fetches: string[]; writes: Array<{ table: string; op: string }> }, tables: string[]): Grade[] {
  const out: Grade[] = []
  out.push(fx.sms.length === 0 ? ok('effects.noSms') : no('effects.noSms', `${fx.sms.length} SMS sent`))
  const msg = fx.fetches.filter(u => /resend|clicksend|twilio|sendgrid|api\.whatsapp/i.test(u))
  out.push(msg.length === 0 ? ok('effects.noOutboundMessage') : no('effects.noOutboundMessage', msg.join(', ')))
  for (const t of tables) {
    const w = fx.writes.filter(x => x.table === t && x.op !== 'select')
    out.push(w.length === 0 ? ok('effects.noWrite:' + t) : no('effects.noWrite:' + t, `${w.length} ${w.map(x => x.op).join('/')} on ${t}`))
  }
  return out
}
