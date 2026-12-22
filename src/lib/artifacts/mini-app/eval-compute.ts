// SIM-1 P5 — runs the decision tool through the REAL engine (ledger → draft → self-check → repair → page →
// spreadsheet → saved version) with the model's replies replayed and the database in memory.

import { createArtifact, editArtifact, refreshArtifact, type EngineDeps } from '../engine'
import type { ToolAppSpec } from './spec'
import type { DecisionSource } from './decision-facts'
import { decisionCore, type Values } from './decision-core'
import { detectDecisionTool, looksLikeToolChange } from './decision-route'

const BID = 'ff5055a0-c351-4ada-817a-1804961035f3', AID = 'a0000000-0000-4000-8000-000000000051'

export interface FixtureInput { question: string; source: DecisionSource; facts: Record<string, unknown>; reply?: Record<string, unknown>; replies?: (Record<string, unknown> | null)[] }

export function decisionHarness(s: FixtureInput) {
  const replies = [...(s.replies ?? [s.reply ?? null])]
  const calls: { model: string; prior: boolean; instruction: string | null; problems: string[]; catalogue: string }[] = []
  let head: Record<string, unknown> | null = null
  const versions: Record<string, unknown>[] = []
  const files = new Map<string, Buffer>()
  const state = { source: s.source, facts: s.facts }
  const deps: EngineDeps = {
    ledgerSources: { snapshot: async () => ({ facts: state.facts, computed_at: '2026-12-20T03:00:00Z', unknown_fields: [] }), decision: async () => state.source },
    draftDecision: async p => {
      calls.push({ model: p.model, prior: !!p.prior, instruction: p.instruction ?? null, problems: p.faults?.problems ?? [], catalogue: p.catalogue })
      const r = replies.length > 1 ? replies.shift()! : replies[0] ?? null
      return r ? { data: r, error: null, cost_cents: p.model === 'haiku' ? 1.8 : 6 } : { data: null, error: 'the model did not answer', cost_cents: 0 }
    },
    persistLedger: async () => 'stored',
    loadBrandKit: async () => ({ name: 'Test Trader', logoUrl: null, logoEmoji: null, accent: null, font: null, sources: [] }),
    now: () => new Date('2026-12-20T03:00:00Z'), tz: 'Australia/Melbourne',
    store: {
      createHead: async () => { head = { status: 'generating', data_snapshot: null, current_version_id: null }; return AID },
      readHead: async b => (b === BID && head ? { id: AID, business_id: BID, title: String(head.title ?? ''), task_prompt: s.question, output_kind: 'mini_app', status: head.status as never, status_note: null, kind_detail: 'tool_app', current_version_id: head.current_version_id as string | null, render_html: null, data_snapshot: head.data_snapshot as Record<string, unknown> | null, error_message: null, created_at: '2026-12-20T03:00:00Z', conversation_id: null } : null),
      readVersion: async (_b, _a, ref) => (versions.find(v => v.id === ref.id) as never) ?? null,
      nextVersionNo: async () => versions.length + 1,
      uploadVersionFiles: async (_b, _a, n, fs) => fs.map(f => { files.set('v' + n + '/' + f.name, f.bytes); return { name: f.name, path: BID + '/' + AID + '/v' + n + '/' + f.name, bytes: f.bytes.length, sha256: '0'.repeat(64), mime: f.mime } }),
      insertVersion: async row => { versions.push({ ...row, id: 'v' + row.version_no }); return 'v' + row.version_no },
      updateHead: async (_b, _a, patch) => { head = { ...head, ...patch } },
    },
  }
  const app = () => ((head?.data_snapshot as { app?: ToolAppSpec } | null)?.app ?? null)
  return {
    deps, calls, state, files, versions, app, head: () => head,
    create: () => createArtifact({ businessId: BID, userId: null, conversationId: null, request: s.question, kind: 'mini_app', layout: 'tool_app', decision: true, title: 'Decision tool' }, deps),
    edit: (instruction: string, reply: Record<string, unknown> | null) => { replies.length = 0; if (reply) replies.push(reply); return editArtifact({ businessId: BID, userId: null, artifactId: AID, instruction }, deps) },
    refresh: () => refreshArtifact({ businessId: BID, userId: null, artifactId: AID }, deps),
  }
}

export async function buildFixtureTool(s: FixtureInput) {
  const h = decisionHarness(s)
  const o = await h.create()
  return { outcome: o, html: o.html, note: o.statusNote, xlsx: h.files.get('v1/artifact.xlsx') ?? null, app: h.app(), calls: h.calls, h }
}

/** The answer shown at a set of values, exactly as the page works it out. */
export function answerAt(app: ToolAppSpec, set: Values = {}) {
  const core = decisionCore(app), v = core.run({ ...core.start(), ...set }), r = core.verdict(v)
  const name = (k: string) => app.fields.find(f => f.key === k)?.label ?? k
  return { state: r.state, answer: r.index >= 0 && r.state === 'ok' ? app.decision!.verdict[r.index]!.answer : null, text: r.state === 'ok' ? core.fill(app.decision!.verdict[r.index]!.text, v) : '', missing: r.missing.map(name), values: v }
}

/** Eval entry point (subject 'sim'). */
export async function simEval(i: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (i.op === 'route') return { form: detectDecisionTool(String(i.message)) ?? 'words' }
  if (i.op === 'change') return { change: looksLikeToolChange(String(i.message), i.planTrigger === true) }
  const { SIM_SPECS } = await import('@/lib/aria/evals/ask/sim-specs')
  const s = SIM_SPECS.find(x => x.id === i.spec)
  if (!s) throw new Error('no such spec: ' + String(i.spec))
  const t = await buildFixtureTool({ ...s, ...(i.replies ? { replies: i.replies as (Record<string, unknown> | null)[] } : {}) })
  if (!t.app) return { form: detectDecisionTool(s.question) ?? 'words', status: t.outcome.status, note: t.note, calls: t.calls.length }
  const open = answerAt(t.app), filled = answerAt(t.app, (i.fill ?? {}) as Values), moved = answerAt(t.app, { ...(i.fill ?? {}) as Values, ...(i.move ?? {}) as Values })
  const round = (v: Record<string, unknown>) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === 'number' ? Math.round(x * 100) / 100 : x]))
  return {
    form: detectDecisionTool(s.question) ?? 'words', status: t.outcome.status, formats: t.outcome.formats.slice().sort().join(','), calls: t.calls.length,
    start: Object.fromEntries(t.app.fields.map(f => [f.key, f.start ?? null])), sourced: t.app.fields.filter(f => f.source).map(f => f.key).join(','),
    open: { state: open.state, missing: open.missing.join(', ') }, filled: { answer: filled.answer, text: filled.text, values: round(filled.values) }, moved: { answer: moved.answer },
  }
}
