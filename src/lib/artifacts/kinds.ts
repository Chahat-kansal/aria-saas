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

import type { ArtifactFormat, ArtifactKind, ArtifactLayout, ArtifactSize } from './types'
import { BOARD_RE } from './board/board'
import { LIVE_RE } from './live/live'

export interface ArtifactAsk { kind: ArtifactKind; layout: ArtifactLayout; reason: string }

const LEAD_RE = /^\s*(please\s+)?(can|could|would|will)\s+(you|u|aria)\b|^\s*(please\s+)?(aria,?\s+)?(make|create|build|design|draft|write|produce|generate|prepare|put together|whip up|mock up|turn|do|redo|update)\b|\b(i|we)\s+(need|want|would like|'d like)\b|\b(get|give|make)\s+(me|us)\b|\bplease\s+(make|create|build|design|draft|write|produce|generate|prepare)\b/i
const HOWTO_RE = /^\s*(how\s+(do|can|should|would)\s+(i|we)|how\s+to|what('s| is)\s+the\s+best\s+way\s+to|where\s+(do|can)\s+i)\b/i

export const PAPER_RE = /\b(gift (card|voucher|certificate)s?|vouchers?|coupons?|certificates?|loyalty cards?|stamp cards?|business cards?|invitations?|invites?|greeting cards?|thank[- ]?you cards?|table numbers?|price tags?|infographic|leaflet)\b/i

const NOUNS: Array<{ re: RegExp; kind: ArtifactKind; layout: ArtifactLayout; reason: string }> = [
  // PARITY-7 P3 (C7) — a plan board / whiteboard. Only with a board word: a bare "plan …" stays with the planner.
  { re: BOARD_RE, kind: 'other', layout: 'board', reason: 'board' },
  // PARITY-8 P4 (C8) — live certified numbers (not the legacy dashboard view: that keeps "dashboard").
  { re: LIVE_RE, kind: 'chart', layout: 'live_numbers', reason: 'live_numbers' },
  // PARITY-7 P2 (C9) — a 15-second animated promo from the business's own figures/products (CSS motion →
  // MP4/GIF). Generated-footage asks (influencer, avatar, AI video) stay with Studio Reels — see REEL_STUDIO_RE.
  { re: /\b(reels?|animated (promo|post|video|ad|sign|menu|chart)|motion graphics?|promo video|(week|month) in numbers|numbers (reel|video)|gif)\b/i, kind: 'image', layout: 'reel', reason: 'reel' },
  { re: /\b(slide ?deck|slides|deck|presentation|power ?point|pptx|pitch deck|keynote)\b/i, kind: 'slides', layout: 'deck', reason: 'deck' },
  { re: /\b(menu|price ?list|specials board|drinks list|wine list|cocktail list)\b/i, kind: 'menu', layout: 'menu', reason: 'menu' },
  // PARITY-8 P5 (C13/C14) — a TOOL that works things out and/or keeps a log (saved per app). Calculators and
  // trackers moved here from the read-only mini_app table page: they now compute and save (an upgrade).
  { re: /\b(tip[- ]?(split|pool|share)s?|waste (log|tracker|sheet)|temp(erature)? (log|check|checks|sheet|record|tracker)|fridge (log|check|temps?)|cleaning (log|tracker)|delivery (log|check)|log ?book|log sheet|check ?sheet|calculator|tracker|checklist app|little tool)\b/i, kind: 'mini_app', layout: 'tool_app', reason: 'tool_app' },
  { re: /\b(mini[- ]?app|interactive (page|tool|table|price list|calculator))\b/i, kind: 'mini_app', layout: 'mini_app', reason: 'mini_app' },
  { re: /\b((printable|print|a3|a4|pdf)\s+(poster|flyer|sign|notice)|(poster|flyer|sign|notice)\s+(to print|as a pdf|for print|in a3|in a4|pdf))\b/i, kind: 'image', layout: 'poster', reason: 'printable poster' },
  // PARITY-7 P1 — signage: an A-frame, a table talker, a shop/window/counter sign is a laid-out page.
  { re: /\b(a[- ]?frame( sign| board)?|sandwich board|footpath sign|table talker|table tent|tent card|shop sign|window sign|counter sign|specials sign)\b/i, kind: 'image', layout: 'poster', reason: 'signage' },
  // DESIGN-ROUTER-1 — printed paper goods are pages too: the page designer draws them, at their own size.
  { re: PAPER_RE, kind: 'image', layout: 'poster', reason: 'paper goods' },
  { re: /\b(letter|cover letter|sop|standard operating procedure|procedure|handbook|policy|memo|proposal|training (guide|doc|sheet)|checklist|job description|position description)\b/i, kind: 'document', layout: 'letter', reason: 'letter/SOP' },
  { re: /\b(one[- ]?pager|one page summary|fact ?sheet)\b/i, kind: 'document', layout: 'one_pager', reason: 'one-pager' },
  { re: /\b(word doc(ument)?|docx|\.docx|ms word)\b/i, kind: 'document', layout: 'report', reason: 'word document' },
  { re: /\b(pdf|printable (report|summary|document)|(report|summary|document|write-?up|briefing pack|board pack|bank pack|end[- ]of[- ]month pack)\b)/i, kind: 'pdf', layout: 'report', reason: 'document/report' },
]

/** PARITY-7 P2 — generated-footage reels (Studio Reels: influencer, avatar, AI video) keep their path. */
const REEL_STUDIO_RE = /\b(influencer|avatar|ai video|veo|higgsfield|footage|film(ed)?|camera|voice ?over|lip ?sync|talking)\b/i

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
  if (hit.layout === 'reel' && REEL_STUDIO_RE.test(m)) return null
  // "make me a pdf/report" that is really a spreadsheet export or a dashboard view keeps that path,
  // unless the owner named a document format (pdf / word / slides / menu…) — then they asked for a file.
  const namedFormat = /\b(pdf|word|docx|slides?|deck|presentation|power ?point|menu|letter|sop|poster|flyer|one[- ]?pager|reels?|gif|animated|live|board|whiteboard|kanban)\b/i.test(m)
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
  // PARITY-7/8 — the newer designs name themselves.
  const byLayout: Partial<Record<ArtifactLayout, string>> = { board: 'Plan board', live_numbers: 'Live numbers', tool_app: 'Tool', reel: 'Reel' }
  const name = byLayout[ask.layout] ?? label[ask.kind]
  return about ? name + ' — ' + about.replace(/^(my|our|the)\s+/i, '') : name
}

/* ── PARITY-7 P1 — signage and platform sizes ─────────────────────────────────────────────────── */

const SIZE_WORDS: Array<{ re: RegExp; size: ArtifactSize }> = [
  { re: /\b(a[- ]?frame|sandwich board|footpath sign|pavement sign)\b/i, size: 'a_frame' },
  { re: /\b(table talker|table tent|tent card|counter card)\b/i, size: 'table_talker' },
  { re: /\b(insta(gram)?|ig|facebook|fb)\s+(story|stories)\b|\bstory size\b|\b9:16\b/i, size: 'ig_story' },
  { re: /\b(insta(gram)?|ig)\s+square\b|\bsquare post\b|\b1:1\b/i, size: 'ig_square' },
  { re: /\b(insta(gram)?|ig)\s+(post|feed)\b|\b4:5\b/i, size: 'ig_post' },
  { re: /\b(facebook|fb)\s+(post|feed|image)\b/i, size: 'fb_post' },
  { re: /\ba3\b/i, size: 'a3' },
  { re: /\ba4\b/i, size: 'a4' },
  // Last: the usual size of the thing itself, when no size was named.
  { re: /\b(vouchers?|coupons?|gift (card|certificate)s?)\b/i, size: 'voucher' },
  { re: /\b(loyalty|stamp|business) cards?\b|\bprice tags?\b/i, size: 'card' },
  { re: /\bcertificates?\b/i, size: 'a4_wide' },
  { re: /\b(invitations?|invites?|greeting cards?|thank[- ]?you cards?|table numbers?|leaflet)\b/i, size: 'table_talker' },
  { re: /\binfographic\b/i, size: 'a4' },
]

/** The print/platform size the owner named, if any. Pure. */
export function detectArtifactSize(message: string): ArtifactSize | null {
  const m = String(message ?? '')
  return SIZE_WORDS.find(w => w.re.test(m))?.size ?? null
}
