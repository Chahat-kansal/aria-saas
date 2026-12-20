/**
 * PARITY-RESEARCH P2 — WEB FACTS ARE LABELLED AS WEB; BUSINESS FIGURES COME ONLY FROM THE LEDGER.
 *
 * Pure functions, safe on the server and in tests:
 *
 *   · `wantsWebSearch(message)` — the "current events" questions Aria should search for on its own:
 *     supplier and competitor prices, competitor menus, regulations and award rates, weather, news.
 *   · `webSourcesFromToolCalls(calls)` — every web result the model was actually shown this turn.
 *   · `applyWebCitations(answer, sources, businessNumbers)` —
 *       1. a line that states a figure found ONLY in a web source (not in any business tool result)
 *          and carries no link gets that source's citation appended: a web number is never left
 *          looking like one of the owner's own figures;
 *       2. when web results were used and the answer cites none of them, a "Sources (web)" line is
 *          added — Anthropic requires search citations to be shown to the end user (docs, 20 Dec 2026).
 *
 * Citations use the `[Source: Title](URL)` form the Ask prompt has always asked for; the answer
 * renderer draws those as source chips that open the page in a new tab.
 */

export interface WebSource { title: string; url: string; text: string }

/**
 * Questions about the world outside the till. Deliberately specific: "how were sales this week" must
 * NOT match — it is a ledger question, and a web search there would be cost with no answer in it.
 */
export const WEB_INTENT_RE = new RegExp([
  String.raw`\bweather\b`, String.raw`\bforecast(?:ed)? (?:rain|temperature|heat|storm)`,
  String.raw`\b(?:news|headlines?)\b`,
  String.raw`\bcompetitors?\b.{0,40}\b(?:menu|menus|price|prices|pricing|charge|charging|open|hours|doing|offer)`,
  String.raw`\b(?:menu|menus|price|prices|pricing)\b.{0,40}\bcompetitors?\b`,
  String.raw`\bsuppliers?'?\b.{0,40}\b(?:price list|prices|pricing|price rise|price increase|cost(?:s)? (?:going|gone) up)`,
  String.raw`\b(?:wholesale|market) (?:price|prices|rate|rates)\b`,
  String.raw`\b(?:regulation|regulations|regulator|licen[cs]e (?:rules|conditions|fees?)|liquor (?:law|laws|licen[cs]e|licen[cs]ing)|food safety (?:rules|law|standard))`,
  String.raw`\b(?:award rate|award rates|penalty rates?|minimum wage|fair work|super(?:annuation)? guarantee rate)\b`,
  String.raw`\b(?:ato|tax office)\b.{0,40}\b(?:rule|rules|change|changes|rate|rates|deadline)`,
  String.raw`\b(?:search the web|search online|look (?:it )?up online|google it|on the internet)\b`,
  String.raw`\bwhat(?:'s| is) (?:happening|on) (?:in|near|around)\b`,
  String.raw`\b(?:events?|festival|footy|afl|grand final|public holiday) (?:this|next) (?:week|weekend|month)\b`,
].join('|'), 'i')

export function wantsWebSearch(message: string): boolean {
  return WEB_INTENT_RE.test(message ?? '')
}

interface ToolCallLike { name: string; result: unknown }

/** The web results the model was shown — from `web_search` results and successful `fetch_url` reads. */
export function webSourcesFromToolCalls(calls: readonly ToolCallLike[]): WebSource[] {
  const out: WebSource[] = []
  const add = (s: WebSource) => { if (s.url && !out.some(x => x.url === s.url)) out.push(s) }
  for (const c of calls) {
    const r = c.result as Record<string, unknown> | null
    if (!r || typeof r !== 'object' || 'error' in r) continue
    if (c.name === 'web_search' && Array.isArray(r.results)) {
      const summary = typeof r.summary === 'string' ? r.summary : ''
      const cits = Array.isArray(r.citations) ? r.citations as Array<{ url?: string; cited_text?: string }> : []
      for (const x of r.results as Array<{ title?: string; url?: string; snippet?: string }>) {
        if (typeof x?.url !== 'string') continue
        const cited = cits.filter(ci => ci.url === x.url).map(ci => ci.cited_text ?? '').join(' ')
        // The summary's sentences are attributed through their citations; the summary text itself
        // is kept on the FIRST result only, so a figure that appears nowhere else still maps somewhere.
        add({ title: x.title || x.url, url: x.url, text: [x.snippet ?? '', cited, out.length === 0 ? summary : ''].join(' ') })
      }
    } else if (c.name === 'fetch_url' && typeof r.url === 'string' && typeof r.content === 'string') {
      add({ title: typeof r.title === 'string' && r.title ? r.title : r.url, url: r.url, text: r.content.slice(0, 20_000) })
    }
  }
  return out
}

/** Every number written in a piece of text, normalised ("$1,250.50" → 1250.5, "12%" → 12). */
export function numbersIn(text: string): number[] {
  const out: number[] = []
  for (const m of (text ?? '').matchAll(/(?<![\w.])\$?\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s?%?/g)) {
    const n = Number(m[1].replace(/,/g, '') + (m[2] ? '.' + m[2] : ''))
    if (Number.isFinite(n)) out.push(n)
  }
  return out
}

/** Numbers that are not figures (years, small counts) — never used to attribute a line to the web. */
function isAttributable(n: number): boolean {
  if (Number.isInteger(n) && n >= 1900 && n <= 2100) return false
  if (Number.isInteger(n) && n <= 10) return false
  return true
}

const LINK_RE = /\]\((https?:\/\/[^)\s]+)\)/

function citation(s: WebSource): string {
  const title = s.title.replace(/[[\]]/g, '').trim().slice(0, 80) || hostOf(s.url)
  return '[Source: ' + title + '](' + s.url + ')'
}

export function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url }
}

export interface WebCitationResult { text: string; labelled: number; footerAdded: boolean }

export function applyWebCitations(answer: string, sources: readonly WebSource[], businessNumbers: readonly number[]): WebCitationResult {
  if (!answer || sources.length === 0) return { text: answer, labelled: 0, footerAdded: false }
  const business = new Set(businessNumbers.map(n => Math.round(n * 100)))
  const srcNums = sources.map(s => new Set(numbersIn(s.text).filter(isAttributable).map(n => Math.round(n * 100))))

  let labelled = 0
  let inCode = false
  const lines = answer.split('\n').map(line => {
    if (/^\s*```/.test(line)) { inCode = !inCode; return line }
    if (inCode || LINK_RE.test(line) || /^\s*\|/.test(line)) return line // cited already, code, or a table row
    for (const n of numbersIn(line).filter(isAttributable)) {
      const key = Math.round(n * 100)
      if (business.has(key)) continue // the owner's own figure: never relabelled as web
      const i = srcNums.findIndex(set => set.has(key))
      if (i >= 0) { labelled++; return line.replace(/\s*$/, '') + ' ' + citation(sources[i]) }
    }
    return line
  })
  let text = lines.join('\n')

  const citedUrls = new Set([...text.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)].map(m => m[1]))
  const citesAWebSource = sources.some(s => citedUrls.has(s.url))
  let footerAdded = false
  if (!citesAWebSource) {
    text = text.replace(/\s*$/, '') + '\n\nSources (web): ' + sources.slice(0, 5).map(citation).join(' · ')
    footerAdded = true
  }
  return { text, labelled, footerAdded }
}

/**
 * The prompt facts for a web turn (RULE 19: the FACT the model lacked, not a prohibition).
 * `ownerAsked` = the owner switched "Search the web" on for this question.
 */
export function webTurnFacts(ownerAsked: boolean): string {
  return '\n\n## WEB AND BUSINESS FIGURES — TWO DIFFERENT SOURCES\n'
    + (ownerAsked
      ? 'The owner switched on "Search the web" for this question, so call web_search before answering (read a page with fetch_url when a result needs detail).\n'
      : 'This question is about something outside the business (prices elsewhere, competitors, rules, weather or news), so web_search is the source for that part.\n')
    + '- Figures from web_search / fetch_url describe the outside world (a competitor, a regulator, the market). Each one is followed by its citation [Source: Title](URL), using only URLs those tools returned.\n'
    + '- The business\'s own figures (sales, costs, stock, staff) come from the business data tools and the venue facts. A web page never supplies one of the owner\'s own numbers, and a business number never carries a web citation.\n'
    + '- When comparing the two, name which is which: "your average flat white is $X (your sales)" vs "nearby cafés list $Y [Source: …](…)".\n'
    + '- If the search returns nothing useful, or says the search limit is reached, say that plainly and answer from the business data.'
}
