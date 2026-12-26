/**
 * MODEL-2 (SUBSTRATE sprint, 19 Dec 2026) — WHAT EACH MODEL WILL ACCEPT, IN ONE PLACE.
 *
 * Not a call path. Nothing here constructs a client or sends a request. It answers two questions for
 * the provider (`src/lib/aria/providers/anthropic.ts`) and for the handful of routes that let a
 * signed-in user pick a model by id:
 *
 *   1. Which model id does each tier mean today?
 *   2. Is this request body valid for that model, and if not, what must be taken out?
 *
 * ── THE FACTS, READ 19 Dec 2026 — NOT FROM MEMORY ──────────────────────────────────────────────
 *   · Opus 4.5 (`claude-opus-4-5-20251101`) is deprecated 23 Nov 2026 and retires 22 Jan 2027;
 *     replacement `claude-opus-5-5`.            platform.claude.com/docs/en/about-claude/model-deprecations
 *   · On claude-opus-5-5 and claude-sonnet-5-5: `temperature` / `top_p` / `top_k` must be omitted;
 *     `thinking: {type:'enabled', budget_tokens}` → 400; `thinking: {type:'disabled'}` → 400;
 *     `tool_choice` `any` / `tool` → 400; a prefilled last assistant turn → 400; adaptive thinking
 *     is on when no `thinking` field is sent; thinking blocks can come BEFORE the first text block,
 *     with an empty `thinking` field by default.
 *        platform.claude.com/docs/en/models/opus-5-5/migration-guide
 *        platform.claude.com/docs/en/models/sonnet-5-5/migration-guide
 *   · On claude-haiku-5-5: same for sampling params, `enabled` thinking and prefill, and thinking is on
 *     by default — BUT a forced `tool_choice` IS accepted (the reply then starts with the tool call and
 *     carries no thinking block).          platform.claude.com/docs/en/models/haiku-5-5/migration-guide
 *
 * ── WHAT IS DELIBERATELY NOT DONE HERE ─────────────────────────────────────────────────────────
 *   · No `output_config.effort` is sent. The documented default is `medium`. Choosing a lower one to
 *     save tokens is a behaviour decision that needs the eval set and a real key — neither exists in
 *     the workspace this was written in.
 *   · A trailing assistant turn (prefill) is NOT silently dropped. No call site in this repo ends a
 *     request on one (read at every push site in MODEL-1 and again here); if one ever does, the 400
 *     is the honest signal, and quietly deleting the turn would change what was asked.
 */

/** The model a request that used to go to Opus 4.5 now goes to. */
export const OPUS_MODEL_ID = 'claude-opus-5-5'

/** Today's cheap-tier model. Active; production default. */
export const HAIKU_45_MODEL_ID = 'claude-haiku-4-5-20251001'
/** The candidate cheap-tier model. Off by default — see `resolveCheapModelId`. */
export const HAIKU_55_MODEL_ID = 'claude-haiku-5-5'

/**
 * Models that run adaptive thinking by default and refuse the 4.x request knobs. Explicit ids, not a
 * pattern: the overview page warns not to infer a model's line from its id.
 */
const ADAPTIVE_ONLY = new Set<string>(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'])
/** Of those, the ones that reject a forced tool_choice. Haiku 5.5 accepts it. */
const REJECTS_FORCED_TOOL = new Set<string>(['claude-opus-5-5', 'claude-sonnet-5-5'])

export function isAdaptiveOnlyModel(modelId: string): boolean {
  return ADAPTIVE_ONLY.has(modelId)
}

/**
 * THE ONE SWITCH FOR THE CHEAP TIER. `ARIA_CHEAP_MODEL=claude-haiku-5-5` moves the provider's `haiku`
 * tier to Haiku 5.5. Unset, empty, or anything else → Haiku 4.5, exactly as before.
 *
 * ⚠️ DEFAULT IS 4.5 ON PURPOSE. Haiku 5.5 is a tenth of the price, but its behaviour on Aria's prompts
 * has not been checked against a real key, it tokenises the same text into ~30% more tokens, and its
 * thinking counts toward `max_tokens` — a tight cap can stop after a thinking block with no text.
 * An unrecognised value falls back rather than being sent, so a typo cannot become a 404.
 */
export function resolveCheapModelId(env: Record<string, string | undefined> = process.env): string {
  const v = (env.ARIA_CHEAP_MODEL ?? '').trim()
  return v === HAIKU_55_MODEL_ID ? HAIKU_55_MODEL_ID : HAIKU_45_MODEL_ID
}

/**
 * FINISH-1 (26 Dec 2026, founder: "finish everything") — jobs nobody waits on (the daily report, the nightly agents) use Haiku 5.5: a tenth
 * of the price of 4.5 and already answering every Ask question without a failure (7 of 7 in the four days read). `ARIA_BACKGROUND_MODEL=haiku-4-5`
 * puts them back without a deploy of code. Only the cheap tier moves: a Sonnet or Opus job is returned as it came.
 */
export function resolveBackgroundModelId(modelId: string, env: Record<string, string | undefined> = process.env): string {
  if (modelId !== HAIKU_45_MODEL_ID) return modelId
  return (env.ARIA_BACKGROUND_MODEL ?? '').trim() === 'haiku-4-5' ? HAIKU_45_MODEL_ID : HAIKU_55_MODEL_ID
}
/** Its thinking counts toward max_tokens and it needs about 30% more tokens for the same words, so the caller's limit gets room for both. */
export function roomFor(modelId: string, maxTokens: number): number {
  return ADAPTIVE_ONLY.has(modelId) ? Math.ceil(maxTokens * 1.3) + 2000 : maxTokens
}

/**
 * MIND-2 (24 Dec 2026) — the model that answers a real question in Ask. Founder: "4 to 9 cents USD per question is a
 * lot". Haiku 5.5 thinks before it answers and costs $0.10 in / $0.50 out per MTok, a twentieth of Sonnet 5.5 and a
 * tenth of the Haiku 4.5 that answered most questions before. `ARIA_MIND_MODEL` moves it to Sonnet 5.5, Sonnet 4.6
 * or Opus 5.5; any other value falls back, so a typo cannot become a 404.
 */
export const MIND_MODEL_ID = HAIKU_55_MODEL_ID
export function resolveMindModelId(env: Record<string, string | undefined> = process.env): string {
  const v = (env.ARIA_MIND_MODEL ?? '').trim()
  return v === OPUS_MODEL_ID || v === 'claude-sonnet-5-5' || v === 'claude-sonnet-4-6' ? v : MIND_MODEL_ID
}

/**
 * Ids a CLIENT may still send after the model behind them changed. A conversation started on Opus 4.5
 * stored that id in `conversations.aimodel`; `ChatWindow` reads it back and sends it on the next turn,
 * and an installed browser tab may be running a bundle that predates this change. Without this map the
 * user-pick routes would quietly demote those turns to their default (Haiku or Sonnet).
 */
const LEGACY_REQUEST_IDS: Record<string, string> = {
  'claude-opus-4-5-20251101': OPUS_MODEL_ID, // deprecated 2026-11-23, retires 2027-01-22
}

/** A user-supplied model id, with a superseded id mapped to its replacement. Anything else unchanged. */
export function resolveRequestedModelId(id: string | null | undefined): string {
  if (!id) return ''
  return LEGACY_REQUEST_IDS[id] ?? id
}

/**
 * Make a Messages API body valid for `modelId`. For every model outside ADAPTIVE_ONLY it returns the
 * body UNCHANGED (same object) — the Haiku 4.5 / Sonnet 4.6 requests in production are not touched.
 *
 * For an adaptive-only model:
 *   · `temperature`, `top_p`, `top_k` removed;
 *   · `thinking: {type:'enabled'|'disabled'}` removed (no field = adaptive). A `max_tokens` the caller
 *     already raised to fit a thinking budget is left as raised — thinking still counts toward it;
 *   · a forced `tool_choice` (`tool` / `any`) becomes `{type:'auto'}` on the models that 400 on it.
 *     The caller's tools are still offered; the model is no longer FORCED to call one. That is a
 *     real behaviour difference, and it is the only valid request on those models.
 */
export function shapeRequestForModel<T extends object>(modelId: string, body: T): T {
  if (!ADAPTIVE_ONLY.has(modelId)) return body
  const out: Record<string, unknown> = { ...(body as Record<string, unknown>) }
  delete out.temperature
  delete out.top_p
  delete out.top_k
  const thinking = out.thinking as { type?: string } | undefined
  if (thinking && (thinking.type === 'enabled' || thinking.type === 'disabled')) delete out.thinking
  const tc = out.tool_choice as { type?: string } | undefined
  if (tc && (tc.type === 'tool' || tc.type === 'any') && REJECTS_FORCED_TOOL.has(modelId)) {
    out.tool_choice = { type: 'auto' }
  }
  return out as unknown as T
}

/**
 * The reply text, read BY TYPE. On a 5.5 model `content[0]` can be a thinking block, and reading
 * `content[0].text` returns `undefined` → an empty answer that looks like success.
 */
export function textOfContent(content: unknown): string {
  if (!Array.isArray(content)) return ''
  return content
    .filter((b): b is { type: string; text: string } =>
      !!b && typeof b === 'object' && (b as { type?: unknown }).type === 'text' && typeof (b as { text?: unknown }).text === 'string')
    .map((b) => b.text)
    .join('')
}
