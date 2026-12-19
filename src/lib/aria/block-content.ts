import type { AskBlock } from './ask-types'
import { markdownToPlainLines } from './markdown-lite'

/**
 * S6 PHASE 1 — A HEADING WITH NOTHING UNDER IT IS A FAKE CONTROL.
 *
 * ── WHAT WENT WRONG ─────────────────────────────────────────────────────────────────────────────
 * The surface rendered `COUNCIL READ` with GROWTH · RISK · STRATEGY · CONTEXT beneath it and
 * nothing under any of them. Both council block renderers print their chrome — the panel, the
 * header, the coloured role labels — BEFORE looking at whether there is any text to show:
 *
 *   dashboard/BlockRenderer.tsx:86-105   `Council read` header, then `(block.items ?? []).map(...)`
 *   dashboard/BlockRenderer.tsx:108-126  Growth / Risk / Strategy boxes from block.growth etc.
 *
 * So an empty `items: []`, or a `council_split` whose fields came back undefined, renders as four
 * labelled headings promising an analysis that does not exist. That is the same defect this sprint
 * series has found five times over: something presents as working when it isn't.
 *
 * ── THE COUNCIL IS MEANT TO RETURN SECTIONS. THIS IS NOT A SCAFFOLD BEING RETIRED ───────────────
 * council.ts:457-461 explicitly asks the model for `brain_readouts` and `council_split` with their
 * content, and route.ts:1309 passes `council.ask_blocks` straight through. So sections are real
 * when the model produces them — the failure is that nothing checked whether it had.
 *
 * ── WHY THIS IS ONE FUNCTION AND NOT A GUARD IN EACH RENDERER ──────────────────────────────────
 * There are TWO block renderers (components/dashboard and components/aria) plus the route that
 * emits blocks. Three places to decide "is this empty?" is three places to disagree, which is this
 * codebase's most-repeated failure. The route drops empty blocks so they never reach a client, and
 * both renderers refuse to draw one that arrives anyway — from an older deploy, a replayed
 * conversation, or a path nobody has thought about yet.
 */

/** Text that is present and actually says something. */
function speaks(v: unknown): boolean {
  return typeof v === 'string' && v.trim().length > 0
}

/** An array that contains at least one entry carrying something. */
function hasEntries(v: unknown): boolean {
  if (!Array.isArray(v) || v.length === 0) return false
  return v.some(entry => {
    if (entry === null || entry === undefined) return false
    if (typeof entry === 'string') return entry.trim().length > 0
    if (typeof entry === 'number') return Number.isFinite(entry)
    if (typeof entry === 'object') {
      return Object.entries(entry as Record<string, unknown>)
        // `&&` binds tighter than `||`, so this needs the parentheses: without them a `type` key
        // holding a number would count as content and keep an otherwise-empty entry alive.
        .some(([k, val]) => k !== 'type' && (speaks(val) || (typeof val === 'number' && Number.isFinite(val))))
    }
    return true
  })
}

/**
 * S7 PHASE 2 — WHICH FIELD IS THE BODY, PER BLOCK TYPE.
 *
 * S6 taught this predicate three shapes. The live screenshot showed a fourth — a `data_table`
 * carrying `TOP CUSTOMERS — ALL LAPSED 60+ DAYS` with columns and no rows — and the phase-1
 * inventory found 13 types in total that can print a header over an empty body.
 *
 * ⚠️ `data_table`'s body is `rows`, NOT `columns`. Columns ARE the header: a table with columns and
 * no rows is exactly the reported defect, so counting a non-empty `columns` as content would
 * reproduce the bug while looking like a fix. Same reasoning for `spreadsheet`'s `headers`.
 *
 * A type listed here is content-free when NONE of its body fields carries an entry. A type NOT
 * listed is never dropped — S6's conservative rule, kept deliberately: losing a real answer is far
 * worse than showing an empty panel, and this map is a claim about shapes we have actually read.
 *
 * Exported so the phase-3 rail can assert its own scan reaches at least every type claimed here —
 * an under-reaching scan would report "nothing unjudged" and mean nothing by it.
 */
export const BODY_FIELDS: Record<string, string[]> = {
  data_table:       ['rows'],
  spreadsheet:      ['rows'],
  comparison_table: ['rows'],
  action_card:      ['buttons'],
  action_list:      ['items'],
  menu_list:        ['items'],
  metric_row:       ['items'],
  task_plan:        ['steps'],
  infographic:      ['sections'],
  slides:           ['slides'],
  chart:            ['values', 'metrics'],
  bar:              ['data'],
  styled_chart:     ['data'],

  // S7 PHASE 3 — FOUND BY THE RAIL, MISSED BY PHASES 1 AND 2.
  // ask-types.ts is written in two eras: multi-line variants above line ~160, single-line ones
  // below it. Both earlier scans were line-anchored, so they read the multi-line half and were
  // blind to the single-line half — which is 11 of the 34 types. These four are the same defect
  // as data_table, sitting in the half nobody had looked at:
  //   progress_bars / activity_stream — uppercase title, then items.map() into an empty panel
  //   clay_chart                      — a solid accent-coloured card with a title bar and an
  //                                     empty 100px chart container under it
  //   bento_grid                      — no title, but a padded grid box drawn around nothing
  bento_grid:       ['items'],
  progress_bars:    ['items'],
  activity_stream:  ['items'],
  clay_chart:       ['data'],
}

/**
 * True when a block would render its chrome and promise content it does not have.
 *
 * Only block types with a header-plus-body shape are judged. Everything else returns false — a
 * block type this function has not been taught about is NEVER silently dropped, because losing a
 * real answer is far worse than showing an empty panel.
 */
export function isContentFreeBlock(block: AskBlock | null | undefined): boolean {
  if (!block || typeof block !== 'object') return true
  const b = block as Record<string, unknown>

  const bodyFields = BODY_FIELDS[String(b.type)]
  if (bodyFields) return !bodyFields.some(f => hasEntries(b[f]))

  switch (b.type) {
    case 'brain_readouts': {
      // The header renders unconditionally; the body is items.map(). No speaking item, no panel.
      const items = Array.isArray(b.items) ? b.items : []
      return !items.some(i => speaks((i as Record<string, unknown>)?.text))
    }
    case 'council_split': {
      // Three labelled boxes (Growth / Risk / Strategy) plus the question. If none of them speaks,
      // the owner gets four labels and a border.
      return !(speaks(b.question) || speaks(b.growth) || speaks(b.risk) || speaks(b.strategy))
    }
    case 'lead':
      return !speaks(b.content)
    default:
      return false
  }
}

/** Removes blocks that would render a promise they cannot keep. Order is preserved. */
export function dropContentFreeBlocks(blocks: AskBlock[] | null | undefined): AskBlock[] {
  if (!Array.isArray(blocks)) return []
  return blocks.filter(b => !isContentFreeBlock(b))
}

/**
 * ASK-SETUP-FIX — A BLOCK THAT REPEATS THE ANSWER IS THE ANSWER TWICE.
 *
 * Every Ask surface draws the answer's markdown AND its blocks (AskAriaTransition.tsx, the classic
 * page). A `lead` or `text` block whose words are already in the answer therefore prints the
 * answer a second time, as unformatted prose under the formatted one. Live, 19 Dec: the setup
 * coach's lead paragraph, then its steps again with `[label](/href)` shown raw. Four lanes built
 * such a block from their own response (`[{ type: 'lead', content: responseText }]`).
 *
 * Only `lead` and `text` are judged, and only by what they SAY: a block is an echo when every
 * non-empty line of it, reduced to plain words, already appears in the answer reduced the same way.
 * Any line that adds something keeps the whole block. Every other block type is kept untouched —
 * a chart or a table is never "already in the text".
 */
function plainWords(s: string): string {
  return markdownToPlainLines(s).toLowerCase().replace(/[^a-z0-9$%.]+/g, ' ').replace(/\s+/g, ' ').trim()
}

export function isAnswerEcho(block: AskBlock | null | undefined, answerText: string | null | undefined): boolean {
  if (!block || (block.type !== 'lead' && block.type !== 'text')) return false
  const answer = plainWords(String(answerText ?? ''))
  if (!answer) return false
  const lines = String((block as { content?: unknown }).content ?? '').split('\n').map(plainWords).filter(Boolean)
  return lines.length > 0 && lines.every(l => answer.includes(l))
}

/** Blocks minus any that only repeat the answer text drawn above them. Order is preserved. */
export function dropBlocksEchoingAnswer(blocks: AskBlock[] | null | undefined, answerText: string | null | undefined): AskBlock[] {
  if (!Array.isArray(blocks)) return []
  return blocks.filter(b => !isAnswerEcho(b, answerText))
}

// BRAIN-QUALITY-3 P4 — the council's internal lane names ("growth", "risk", "strategy", "context")
// were rendered to the owner verbatim, uppercase, under a "Council read" header. They are routing
// labels, not owner language. Mapped here, once, for both renderers; an unknown role gets a neutral
// label rather than its raw key.
export const ADVISOR_ROLE_LABEL: Record<string, string> = {
  growth: 'Opportunity',
  risk: 'Watch out',
  strategy: 'Next move',
  context: 'Around you',
}
export function advisorRoleLabel(role: string | null | undefined): string {
  return ADVISOR_ROLE_LABEL[String(role ?? '').toLowerCase()] ?? 'Aria'
}
/** The header over the readouts. */
export const ADVISOR_READOUT_HEADER = "Aria's read"
