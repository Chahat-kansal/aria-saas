// BRAIN-8 P3 — "make me a …": which requests the artifact maker claims, and which files each kind
// gets. Pure; no I/O.
//
// DELIBERATELY NOT CLAIMED (they keep the path that serves them today — RULE 0):
//   · spreadsheets / Excel / CSV exports  → the main lane's export tool, which can export any query
//     (the artifact ledger is narrower); every artifact still offers an XLSX download
//   · "poster" / "flyer" / "image" alone   → the image fast-path (generated imagery). A PRINTABLE poster
//     (pdf / A3 / A4 / print) is claimed here, as a laid-out page with real text
//   · dashboards, rankings, comparisons    → the existing deliverable views
//   · "how do I make a menu?"              → a how-to question, not a request to make one

import type { ArtifactFormat, ArtifactKind, ArtifactLayout } from './types'

export interface ArtifactAsk { kind: ArtifactKind; layout: ArtifactLayout; reason: string }

const LEAD_RE = /^\s*(please\s+)?(can|could|would|will)\s+(you|u|aria)\b|^\s*(please\s+)?(aria,?\s+)?(make|create|build|design|draft|write|produce|generate|prepare|put together|whip up|mock up|turn|do|redo|update)\b|\b(i|we)\s+(need|want|would like|'d like)\b|\b(get|give|make)\s+(me|us)\b|\bplease\s+(make|create|build|design|draft|write|produce|generate|prepare)\b/i
const HOWTO_RE = /^\s*(how\s+(do|can|should|would)\s+(i|we)|how\s+to|what('s| is)\s+the\s+best\s+way\s+to|where\s+(do|can)\s+i)\b/i

const NOUNS: Array<{ re: RegExp; kind: ArtifactKind; layout: ArtifactLayout; reason: string }> = [
  { re: /\b(slide ?deck|slides|deck|presentation|power ?point|pptx|pitch deck|keynote)\b/i, kind: 'slides', layout: 'deck', reason: 'deck' },
  { re: /\b(menu|price ?list|specials board|drinks list|wine list|cocktail list)\b/i, kind: 'menu', layout: 'menu', reason: 'menu' },
  { re: /\b(mini[- ]?app|interactive (page|tool|table|price list|calculator)|calculator|tracker|checklist app|little tool)\b/i, kind: 'mini_app', layout: 'mini_app', reason: 'mini_app' },
  { re: /\b((printable|print|a3|a4|pdf)\s+(poster|flyer|sign|notice)|(poster|flyer|sign|notice)\s+(to print|as a pdf|for print|in a3|in a4|pdf))\b/i, kind: 'image', layout: 'poster', reason: 'printable poster' },
  { re: /\b(letter|cover letter|sop|standard operating procedure|procedure|handbook|policy|memo|proposal|training (guide|doc|sheet)|checklist|job description|position description)\b/i, kind: 'document', layout: 'letter', reason: 'letter/SOP' },
  { re: /\b(one[- ]?pager|one page summary|fact ?sheet)\b/i, kind: 'document', layout: 'one_pager', reason: 'one-pager' },
  { re: /\b(word doc(ument)?|docx|\.docx|ms word)\b/i, kind: 'document', layout: 'report', reason: 'word document' },
  { re: /\b(pdf|printable (report|summary|document)|(report|summary|document|write-?up|briefing pack|board pack|bank pack|end[- ]of[- ]month pack)\b)/i, kind: 'pdf', layout: 'report', reason: 'document/report' },
]

/** Spreadsheet/export asks stay on the export tool (see header). */
const EXPORT_RE = /\b(spreadsheet|excel|xlsx|csv|export)\b/i
/** The legacy deliverable views keep their own asks. */
const LEGACY_VIEW_RE = /\b(dashboard|scorecard|rank|ranking|leaderboard|top \d+|compare|comparison|versus|vs\.?)\b/i

export function detectArtifactRequest(message: string): ArtifactAsk | null {
  const m = String(message ?? '').trim()
  if (!m || m.length > 2000) return null
  if (HOWTO_RE.test(m)) return null
  if (!LEAD_RE.test(m)) return null
  const hit = NOUNS.find(n => n.re.test(m))
  if (!hit) return null
  // "make me a pdf/report" that is really a spreadsheet export or a dashboard view keeps that path,
  // unless the owner named a document format (pdf / word / slides / menu…) — then they asked for a file.
  const namedFormat = /\b(pdf|word|docx|slides?|deck|presentation|power ?point|menu|letter|sop|poster|flyer|one[- ]?pager)\b/i.test(m)
  if (EXPORT_RE.test(m) && !namedFormat) return null
  if (LEGACY_VIEW_RE.test(m) && !namedFormat) return null
  return { kind: hit.kind, layout: hit.layout, reason: hit.reason }
}

/** Which files an artifact of this kind is produced in. PDF/PNG/HTML are always attempted. */
export function formatsFor(kind: ArtifactKind, hasData: boolean): ArtifactFormat[] {
  const base: ArtifactFormat[] = ['pdf', 'png', 'html']
  switch (kind) {
    case 'slides': return [...base, 'pptx', ...(hasData ? ['xlsx'] as ArtifactFormat[] : [])]
    case 'spreadsheet': return [...base, 'xlsx', 'csv']
    case 'mini_app': return ['html', 'pdf', 'png', ...(hasData ? ['xlsx', 'csv'] as ArtifactFormat[] : [])]
    case 'image': return base
    case 'chart': return [...base, ...(hasData ? ['xlsx', 'csv'] as ArtifactFormat[] : [])]
    default: return [...base, 'docx', ...(hasData ? ['xlsx'] as ArtifactFormat[] : [])]
  }
}

/** A short default title before the writer names it. */
export function provisionalTitle(ask: ArtifactAsk, message: string): string {
  const label: Record<ArtifactKind, string> = { document: 'Document', pdf: 'Report', slides: 'Slide deck', spreadsheet: 'Spreadsheet', chart: 'Chart', mini_app: 'Interactive page', image: 'Poster', menu: 'Menu', other: 'Document' }
  const m = String(message).replace(/\s+/g, ' ').trim()
  const about = /\b(?:for|about|on|of)\s+(.{3,60}?)(?:[.?!]|$)/i.exec(m)?.[1]
  return about ? label[ask.kind] + ' — ' + about.replace(/^(my|our|the)\s+/i, '') : label[ask.kind]
}
