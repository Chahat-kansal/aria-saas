import { describe, it, expect } from 'vitest'
import {
  runResearchTask, parsePlan, resolveCaps, linkCitations, reportHtml,
  type ResearchDeps, type ResearchTaskRow, type ResearchStore,
} from './engine'
import type { SearchDeps, WebSearchToolResult, RunWebSearchArgs } from '@/lib/aria/search'
import type { AiCallRow } from '@/lib/aria/log-ai-call'

/**
 * PARITY-RESEARCH P3 — the research job, run end to end with fakes for the task table, the search
 * layer, page reads and the model. No network, no spend.
 */

const BID = 'ff5055a0-c351-4ada-817a-1804961035f3'
const TASK: ResearchTaskRow = {
  id: '11111111-1111-1111-1111-111111111111', business_id: BID, status: 'queued',
  title: 'Research: should I open Sundays', task_prompt: 'should I open on Sundays in Fitzroy?',
  spec: { kind: 'research', question: 'should I open on Sundays in Fitzroy?', conversation_id: null },
}

function fakeStore(cancelAfterStatusReads = Infinity) {
  const updates: Array<Record<string, unknown>> = []
  const outputs: Array<Record<string, unknown>> = []
  let reads = 0
  let status = 'queued'
  const store: ResearchStore = {
    async status() { reads++; return reads > cancelAfterStatusReads ? 'cancelled' : status },
    async update(_id, patch) { updates.push(patch); if (typeof patch.status === 'string' && status !== 'cancelled') status = patch.status as string },
    async saveOutput(row) { outputs.push(row); return 'out-' + outputs.length },
  }
  return { store, updates, outputs }
}

function fakeSearch(perSearchMicros = 20_000, over?: (q: string) => WebSearchToolResult) {
  const queries: string[] = []
  const tags: string[] = []
  const search = async (a: RunWebSearchArgs, d?: SearchDeps): Promise<WebSearchToolResult> => {
    queries.push(a.query); tags.push(a.costTag ?? '')
    await d?.log?.({ business_id: BID, agent_key: 'web_search', role: 'search', provider: 'anthropic', cost_usd_micros: perSearchMicros, cost_tag: a.costTag } as AiCallRow)
    if (over) return over(a.query)
    const i = queries.length
    return {
      query: a.query, provider: 'anthropic', source: 'web', note: 'web', count: 1,
      results: [{ title: 'Source ' + i, url: 'https://s' + i + '.example.com/', snippet: 'Sunday penalty rate is 125% (source ' + i + ')', published_date: null }],
    }
  }
  return { search, queries, tags }
}

const fetchPage: ResearchDeps['fetchPage'] = async (a, d) => {
  await d?.log?.({ business_id: BID, agent_key: 'web_fetch', role: 'search', provider: 'anthropic', cost_usd_micros: 5_000 } as AiCallRow)
  return { kind: 'done', result: { url: a.url, content: 'Full page text for ' + a.url } }
}

function fakeModel(report = 'Opening Sundays costs more in wages [1], and foot traffic is higher on weekends [2].\n\n## What to check next\n- Your Sunday-hour sales') {
  const calls: string[] = []
  const model: ResearchDeps['model'] = async req => {
    calls.push(req.agentKey)
    if (req.agentKey === 'research_plan') return { ok: true, raw: '{"queries":["Sunday penalty rates hospitality award 2026","Fitzroy cafe foot traffic Sunday","Sunday trading cafe Melbourne"]}', cost_cents: 1 }
    return { ok: true, raw: report, cost_cents: 8 }
  }
  return { model, calls }
}

const noopLog: SearchDeps = { log: async () => true }

describe('runResearchTask — plan → searches → pages → cited report', () => {
  it('runs every real step, cites its sources, saves a WEB-ONLY document artifact', async () => {
    const { store, updates, outputs } = fakeStore()
    const s = fakeSearch()
    const m = fakeModel()
    const out = await runResearchTask(TASK, { store, search: s.search, fetchPage, model: m.model, env: {} }, noopLog)

    expect(out.status).toBe('done')
    expect(out.outputStatus).toBe('ready')
    expect(s.queries).toHaveLength(3)
    expect(s.tags.every(t => t === 'search:research')).toBe(true)
    expect(m.calls).toEqual(['research_plan', 'research_synthesis'])
    expect(out.pagesRead).toBe(3)
    // cost: plan 1¢ + 3 × 20,000 µ$ + 3 × 5,000 µ$ + report 8¢
    expect(out.costMicros).toBe(10_000 + 60_000 + 15_000 + 80_000)
    expect(out.costKnown).toBe(true)

    const doc = outputs[0]
    expect(doc).toMatchObject({ output_kind: 'document', kind_detail: 'research', status: 'ready', business_id: BID })
    const snap = doc.data_snapshot as Record<string, unknown>
    expect(snap.web_only).toBe(true)
    expect(String(snap.markdown)).toContain('[[1]](https://s1.example.com/)')
    expect(String(snap.markdown)).toContain('## Sources (web)')
    expect(String(doc.render_html)).toContain('<sup><a href="https://s1.example.com/"')
    expect(String(doc.render_html)).toContain('not from your business data')

    // the progress the owner sees: real steps, ending all done
    const last = updates[updates.length - 1]
    expect(last.status).toBe('done')
    expect(last.output_id).toBe('out-1')
    const steps = last.steps as Array<{ label: string; state: string }>
    expect(steps.map(x => x.label)).toEqual([
      'Planning the research',
      'Searching: Sunday penalty rates hospitality award 2026', 'Searching: Fitzroy cafe foot traffic Sunday', 'Searching: Sunday trading cafe Melbourne',
      'Reading the most useful pages', 'Writing the report',
    ])
    expect(steps.every(x => x.state === 'done')).toBe(true)
  })

  it('CANCEL — the owner cancels mid-run: no report call, findings so far saved as PARTIAL with a note', async () => {
    const { store, outputs, updates } = fakeStore(3) // cancelled from the 4th status read (after the first search)
    const s = fakeSearch()
    const m = fakeModel()
    const out = await runResearchTask(TASK, { store, search: s.search, fetchPage, model: m.model, env: {} }, noopLog)
    expect(out.status).toBe('cancelled')
    expect(m.calls).not.toContain('research_synthesis')
    expect(s.queries.length).toBeLessThan(3)
    expect(outputs[0]).toMatchObject({ status: 'partial' })
    expect(String(outputs[0].status_note)).toMatch(/Cancelled by the owner/)
    // the engine never writes a status over the cancel
    expect(updates.filter(u => 'status' in u && u.status !== 'running')).toHaveLength(0)
  })

  it('COST CAP — searching stops when the next search would eat the report\'s reserve; the report says so', async () => {
    const { store, outputs } = fakeStore()
    const s = fakeSearch(20_000)
    const out = await runResearchTask({ ...TASK, spec: { ...TASK.spec, cap_micros: 150_000 } }, { store, search: s.search, fetchPage, model: fakeModel().model, env: {} }, noopLog)
    expect(s.queries).toHaveLength(1)
    expect(out.outputStatus).toBe('partial')
    expect(String(outputs[0].status_note)).toMatch(/cost cap/)
  })

  it('CITATIONS — a report with no inline citation is saved as partial, says so, and still lists every source', async () => {
    const { store, outputs } = fakeStore()
    const out = await runResearchTask(TASK, { store, search: fakeSearch().search, fetchPage, model: fakeModel('Sundays are busy. [9]').model, env: {} }, noopLog)
    expect(out.outputStatus).toBe('partial')
    expect(String(outputs[0].status_note)).toMatch(/did not cite its sources inline/)
    expect(String(outputs[0].status_note)).toMatch(/1 citation\(s\) pointed at no source/)
    expect(String((outputs[0].data_snapshot as { markdown: string }).markdown)).toContain('1. [Source 1](https://s1.example.com/)')
  })

  it('SEARCH LIMIT — every search refused by the daily cap → the task fails with the honest limit text, no report', async () => {
    const { store, updates, outputs } = fakeStore()
    const limited = fakeSearch(0, () => ({ error: 'Search limit reached for today — x', limit_reached: true, source: 'web' }))
    const m = fakeModel()
    const out = await runResearchTask(TASK, { store, search: limited.search, fetchPage, model: m.model, env: {} }, noopLog)
    expect(out.status).toBe('failed')
    expect(outputs).toHaveLength(0)
    expect(m.calls).not.toContain('research_synthesis')
    expect(updates[updates.length - 1]).toMatchObject({ status: 'failed', error_message: 'Search limit reached for today — x' })
  })

  it('an unknown search cost (Tavily) makes the task cost "known part only", never a false total', async () => {
    const { store } = fakeStore()
    const s = fakeSearch(null as unknown as number)
    const out = await runResearchTask(TASK, { store, search: s.search, fetchPage, model: fakeModel().model, env: {} }, noopLog)
    expect(out.costKnown).toBe(false)
  })
})

describe('the pieces', () => {
  it('parsePlan: junk → the question itself; duplicates dropped; capped', () => {
    expect(parsePlan('no json', 'q?', 5)).toEqual(['q?'])
    expect(parsePlan('{"queries":["a","A","b","c"]}', 'q', 2)).toEqual(['a', 'b'])
  })
  it('resolveCaps: the env sets the ceiling; a task may ask for less, never more', () => {
    expect(resolveCaps(null, {}).capMicros).toBe(500_000)
    expect(resolveCaps(null, { ARIA_RESEARCH_TASK_CAP_CENTS: '20' }).capMicros).toBe(200_000)
    expect(resolveCaps({ cap_micros: 9_000_000 }, { ARIA_RESEARCH_TASK_CAP_CENTS: '20' }).capMicros).toBe(200_000)
    expect(resolveCaps({ cap_micros: 100_000 }, {}).capMicros).toBe(100_000)
    expect(resolveCaps({ max_searches: 50 }, {}).maxSearches).toBe(8)
  })
  it('linkCitations: [n] → a link to source n; an out-of-range [n] is removed and counted', () => {
    const r = linkCitations('a [1] b [3]', [{ n: 1, title: 't', url: 'https://x.example.com', snippet: '', read: false, excerpt: '' }])
    expect(r.markdown).toBe('a [[1]](https://x.example.com) b ')
    expect(r.invalid).toBe(1)
  })
  it('reportHtml escapes everything and only links http(s)', () => {
    const h = reportHtml('<b>T</b>', '<script>x</script> [a](javascript:alert(1)) [b](https://ok.example.com)', 'm')
    expect(h).not.toContain('<script>')
    expect(h).not.toContain('href="javascript')
    expect(h).toContain('href="https://ok.example.com"')
    expect(h).toContain('&lt;b&gt;T&lt;/b&gt;')
  })
})
