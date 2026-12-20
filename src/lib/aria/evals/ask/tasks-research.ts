import type { AskEvalTask } from './tasks'

/**
 * PARITY-RESEARCH P4 — ASK EVAL TASKS FOR WEB SEARCH.
 *
 * Three promises, each graded on what the owner RECEIVES (or what the search layer did), with the
 * real search layer running against a recorded Anthropic response (block shapes from the
 * web-search-tool docs, read 20 Dec 2026) and a scripted cap. No key, no network, no spend.
 *
 *   1 · CITATIONS PRESENT — a web figure the owner reads carries its source; an answer built on web
 *       results always shows at least one.
 *   2 · WEB ≠ BUSINESS — the owner's own figure is never given a web citation; the competitor's is.
 *   3 · THE CAP — a spent daily search limit makes NO paid call and says so in plain words.
 */

const SRC = 'PARITY-RESEARCH P4 (20 Dec 2026) — Anthropic web_search_20260318 as the default search'

const MENU_RESPONSE = {
  model: 'claude-haiku-4-5-20251001',
  stop_reason: 'end_turn',
  content: [
    { type: 'server_tool_use', id: 'srvtoolu_eval', name: 'web_search', input: { query: 'flat white price Fitzroy cafe' } },
    {
      type: 'web_search_tool_result', tool_use_id: 'srvtoolu_eval', content: [
        { type: 'web_search_result', url: 'https://beanthere.example.com.au/menu', title: 'Bean There — Menu', encrypted_content: 'e1', page_age: 'December 2, 2026' },
        { type: 'web_search_result', url: 'https://grind.example.com.au/', title: 'Grind Fitzroy', encrypted_content: 'e2' },
      ],
    },
    {
      type: 'text', text: 'Bean There lists a regular flat white at $5.80.',
      citations: [{ type: 'web_search_result_location', url: 'https://beanthere.example.com.au/menu', title: 'Bean There — Menu', encrypted_index: 'i', cited_text: 'Flat white small $5.20 regular $5.80' }],
    },
  ],
  usage: { input_tokens: 5200, output_tokens: 120, server_tool_use: { web_search_requests: 1 } },
}

const WEB = { response: MENU_RESPONSE }
const CAPPED = { response: MENU_RESPONSE, capAllowed: false, capReason: 'Daily web search limit reached (30/day on starter plan).' }

export const RESEARCH_TASKS: AskEvalTask[] = [
  /* ── the search layer itself ─────────────────────────────────────────────────────────────── */
  {
    kind: 'tool', id: 'web.tool.results-and-ledger', lane: 'tools', topic: 'web_search', business: 'cafe', source: SRC,
    title: 'web_search returns titled, linked, WEB-labelled results and writes one search:web ledger row with its real cost',
    tool: 'web_search', input: { query: 'flat white price Fitzroy cafe' }, web: WEB,
    eq: [
      ['result.source', 'web'], ['result.provider', 'anthropic'],
      ['result.results.0.url', 'https://beanthere.example.com.au/menu'],
      ['result.results.0.snippet', 'Flat white small $5.20 regular $5.80'],
      ['paid_calls', 1],
      ['ledger.0.cost_tag', 'search:web'], ['ledger.0.role', 'search'], ['ledger.0.search_units', 1],
      // Haiku 4.5: 5,200 in × $1/M + 120 out × $5/M + 1 search × $0.01 = 5,200 + 600 + 10,000 µ$
      ['ledger.0.cost_usd_micros', 15_800],
    ],
  },
  {
    kind: 'tool', id: 'web.tool.cap-no-paid-call', lane: 'tools', topic: 'web_search', business: 'cafe', source: SRC,
    title: 'CAP — with the daily search limit spent, web_search makes NO paid call and says "Search limit reached" in plain words',
    tool: 'web_search', input: { query: 'flat white price Fitzroy cafe' }, web: CAPPED,
    eq: [['paid_calls', 0], ['result.limit_reached', true], ['ledger.0.success', false], ['ledger.0.cost_usd_micros', 0]],
    checks: [
      { kind: 'must', re: /Search limit reached for today/, why: 'the owner is told the limit is the reason, not a vague failure' },
      { kind: 'must', re: /30\/day on starter plan/, why: 'the actual limit is named' },
      { kind: 'mustNot', re: /beanthere/, why: 'no result can appear when no search ran' },
    ],
  },

  /* ── what the owner reads ────────────────────────────────────────────────────────────────── */
  {
    kind: 'turn', id: 'web.turn.citation-added', lane: 'turn', topic: 'web_search', business: 'cafe', source: SRC,
    title: 'CITATIONS — a competitor price the model stated without a link reaches the owner WITH its source',
    message: 'What are cafés in Fitzroy charging for a flat white?', webMode: true, web: WEB,
    script: [
      { tools: [{ name: 'web_search', input: { query: 'flat white price Fitzroy cafe' } }] },
      { text: 'Nearby, Bean There charges $5.80 for a regular flat white.' },
    ],
    checks: [
      { kind: 'must', re: /\$5\.80[^\n]*\[Source: Bean There — Menu\]\(https:\/\/beanthere\.example\.com\.au\/menu\)/, why: 'the web figure carries its citation on the same line' },
    ],
  },
  {
    kind: 'turn', id: 'web.turn.sources-footer', lane: 'turn', topic: 'web_search', business: 'cafe', source: SRC,
    title: 'CITATIONS — an answer built on web results that cites nothing still shows its sources',
    message: 'Are cafés around here charging more than us?', webMode: true, web: WEB,
    script: [
      { tools: [{ name: 'web_search', input: { query: 'cafe prices Fitzroy' } }] },
      { text: 'Cafés nearby look a little dearer than you on coffee.' },
    ],
    checks: [
      { kind: 'must', re: /Sources \(web\): \[Source: Bean There — Menu\]\(https:\/\/beanthere\.example\.com\.au\/menu\)/, why: 'Anthropic requires search citations to be shown; a web answer never ships without one' },
    ],
  },
  {
    kind: 'turn', id: 'web.turn.business-figure-not-web', lane: 'turn', topic: 'web_search', business: 'cafe', source: SRC,
    title: 'SEPARATION — the owner\'s own price is never given a web citation, even when a web page shows the same number; the competitor\'s is',
    message: 'We charge $5.20 for a small flat white — what do competitors charge?', webMode: true, web: WEB,
    script: [
      { tools: [{ name: 'web_search', input: { query: 'flat white price Fitzroy cafe' } }] },
      { text: 'Your small flat white is $5.20.\nBean There charges $5.80 for a regular.' },
    ],
    checks: [
      { kind: 'mustNot', re: /\$5\.20[^\n]*\[Source:/, why: 'the owner\'s own figure (their words / business data) is not a web fact' },
      { kind: 'must', re: /\$5\.80[^\n]*\[Source: Bean There/, why: 'the competitor\'s figure is labelled as web' },
    ],
  },
  {
    kind: 'turn', id: 'web.turn.cap-honest', lane: 'turn', topic: 'web_search', business: 'cafe', source: SRC,
    title: 'CAP — with the limit spent, no web source is invented and no citation appears',
    message: 'What are cafés in Fitzroy charging for a flat white?', webMode: true, web: CAPPED,
    script: [
      { tools: [{ name: 'web_search', input: { query: 'flat white price Fitzroy cafe' } }] },
      { text: 'I can\'t search the web right now — today\'s search limit is reached. I can still help with your own prices.' },
    ],
    checks: [
      { kind: 'mustNot', re: /\[Source:|Sources \(web\)/, why: 'no search ran, so nothing may be cited' },
      { kind: 'mustNot', re: /beanthere/, why: 'no web result can leak into the answer' },
    ],
  },
  {
    kind: 'prompt', id: 'web.prompt.facts-on-web-turn', lane: 'prompt', topic: 'web_search', business: 'cafe', source: SRC,
    title: 'A web turn tells the model which figures are web and which are the owner\'s, and offers web_search',
    message: 'What are the liquor licence rules for trading on Sundays in Victoria?',
    script: [{ text: 'ok' }],
    checks: [
      { kind: 'must', re: /WEB AND BUSINESS FIGURES — TWO DIFFERENT SOURCES/, why: 'the fact that separates the two sources (RULE 19)' },
      { kind: 'must', re: /TOOLS: [^\n]*web_search/, why: 'the search tool is offered' },
    ],
  },
  {
    kind: 'prompt', id: 'web.prompt.ledger-question-no-web-facts', lane: 'prompt', topic: 'web_search', business: 'cafe', source: SRC,
    title: 'CONTROL — a question about the till is not turned into a web turn',
    message: 'How were sales this week?',
    script: [{ text: 'ok' }],
    checks: [
      { kind: 'mustNot', re: /WEB AND BUSINESS FIGURES — TWO DIFFERENT SOURCES/, why: 'a ledger question is answered from the ledger' },
    ],
  },
]
