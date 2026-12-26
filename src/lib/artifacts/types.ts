// BRAIN-8 — the artifact maker: shared types.
//
// An ARTIFACT is an `aria_task_outputs` row (the head: title, kind, status, current_version_id) plus
// its `aria_artifact_versions` rows (every render, every edit). Both tables are LIVE (DDL-PACK-PARITY
// 07, read 20 Dec 2026). Nothing here invents schema: every literal below is one of that DDL's CHECK
// lists, and `artifact-types.test.ts` pins them so a drift fails a test, not an insert.

/** `aria_task_outputs.output_kind` values the engine writes (the CHECK also keeps the 4 legacy kinds). */
export const ARTIFACT_KINDS = ['document', 'pdf', 'slides', 'spreadsheet', 'chart', 'mini_app', 'image', 'menu', 'other'] as const
export type ArtifactKind = typeof ARTIFACT_KINDS[number]

/** `aria_task_outputs.status` / `aria_artifact_versions.status`. `partial|unable|needs_input` REQUIRE a note. */
export const ARTIFACT_STATUSES = ['ready', 'generating', 'failed', 'partial', 'unable', 'needs_input'] as const
export type ArtifactStatus = typeof ARTIFACT_STATUSES[number]
export const STATUSES_NEEDING_NOTE: readonly ArtifactStatus[] = ['partial', 'unable', 'needs_input']

/** `aria_artifact_versions.source_kind`. */
export const SOURCE_KINDS = ['html', 'react', 'pptxgenjs', 'python', 'typst', 'markdown', 'svg', 'legacy_template'] as const
export type SourceKind = typeof SOURCE_KINDS[number]

/** The private bucket (public=false, any mime, 100 MB — read live 20 Dec 2026). The CHECK allows only this. */
export const ARTIFACT_BUCKET = 'aria-artifacts'
export const ARTIFACT_SIGNED_TTL_SECONDS = 60

/** Page designs. Each is a fixed, tested template — model-written code runs ONLY in the sandbox. */
export const ARTIFACT_LAYOUTS = ['report', 'one_pager', 'deck', 'menu', 'poster', 'invoice', 'dashboard', 'letter', 'mini_app', 'reel', 'board', 'live_numbers', 'tool_app'] as const
export type ArtifactLayout = typeof ARTIFACT_LAYOUTS[number]

/**
 * PARITY-7/8 — layouts that run their OWN pipeline (not the spec writer → page template path):
 *   board        plan board / whiteboard (columns + sticky notes), owner-edited   (src/lib/artifacts/board)
 *   live_numbers certified-figure tiles, re-read from the canonical helpers on every open (./live)
 *   tool_app     AI mini-app with per-app saved data (form + formulas + log)        (./mini-app)
 * `reel` DOES use the spec path; it adds an MP4/GIF render (./motion). The spec writer is never shown
 * the three dedicated layouts.
 */
export const DEDICATED_LAYOUTS = ['board', 'live_numbers', 'tool_app'] as const
export type DedicatedLayout = typeof DEDICATED_LAYOUTS[number]
export const SPEC_LAYOUTS: readonly ArtifactLayout[] = ARTIFACT_LAYOUTS.filter(l => !(DEDICATED_LAYOUTS as readonly string[]).includes(l))
export function isDedicatedLayout(l: unknown): l is DedicatedLayout {
  return typeof l === 'string' && (DEDICATED_LAYOUTS as readonly string[]).includes(l)
}

/**
 * PARITY-7 P1 (C6/D6) — print and platform sizes. One design renders at any of these. Pixel sizes are
 * the platforms' own recommended canvases; paper sizes are ISO. `table_talker` = A5 portrait (the
 * common counter/table tent insert); `a_frame` = A1 portrait (standard A-frame / sandwich board).
 */
export const ARTIFACT_SIZES = {
  a4: { label: 'A4 poster', w: 210, h: 297, unit: 'mm' },
  a3: { label: 'A3 poster', w: 297, h: 420, unit: 'mm' },
  a_frame: { label: 'A-frame sign (A1)', w: 594, h: 841, unit: 'mm' },
  voucher: { label: 'Voucher (DL)', w: 210, h: 99, unit: 'mm' },
  card: { label: 'Card (90 × 55 mm)', w: 90, h: 55, unit: 'mm' },
  a4_wide: { label: 'A4 landscape', w: 297, h: 210, unit: 'mm' },
  table_talker: { label: 'Table talker (A5)', w: 148, h: 210, unit: 'mm' },
  ig_post: { label: 'Instagram post (4:5)', w: 1080, h: 1350, unit: 'px' },
  ig_square: { label: 'Instagram square', w: 1080, h: 1080, unit: 'px' },
  ig_story: { label: 'Instagram / Facebook story', w: 1080, h: 1920, unit: 'px' },
  fb_post: { label: 'Facebook post', w: 1200, h: 630, unit: 'px' },
} as const
export type ArtifactSize = keyof typeof ARTIFACT_SIZES
export const ARTIFACT_SIZE_KEYS = Object.keys(ARTIFACT_SIZES) as ArtifactSize[]
export function isArtifactSize(v: unknown): v is ArtifactSize {
  return typeof v === 'string' && (ARTIFACT_SIZE_KEYS as string[]).includes(v)
}

/** Every file format the engine can hand back. Which ones a given artifact has depends on its kind. */
export const ARTIFACT_FORMATS = ['pdf', 'png', 'html', 'docx', 'pptx', 'xlsx', 'csv', 'mp4', 'gif'] as const
export type ArtifactFormat = typeof ARTIFACT_FORMATS[number]

export const FORMAT_MIME: Record<ArtifactFormat, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  html: 'text/html; charset=utf-8',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv; charset=utf-8',
  mp4: 'video/mp4',
  gif: 'image/gif',
}

/* ── the data ledger ──────────────────────────────────────────────────────────────────────────── */

export type FigureUnit = 'AUD' | 'count' | 'percent' | 'hours' | 'text' | 'date'

/** One verified figure. `value: null` = UNKNOWN and is rendered as "unknown", never 0 (GROUNDING-TEETH). */
export interface LedgerFigure {
  key: string
  label: string
  value: number | string | null
  unit: FigureUnit
  /** aria_evidence_ledger.source_id the figure came from. Required. */
  source_id: string
  as_of: string | null
}

/** A verified table (e.g. the price list, top products). Cells are typed; money cells are numbers. */
export interface LedgerTable {
  key: string
  label: string
  source_id: string
  columns: { key: string; label: string; unit: FigureUnit }[]
  rows: Record<string, number | string | null>[]
  as_of: string | null
}

export interface ArtifactLedger {
  business_id: string
  business_name: string | null
  /** IANA timezone of the business (from the snapshot); dates print in it. */
  tz?: string | null
  generated_at: string
  figures: Record<string, LedgerFigure>
  tables: Record<string, LedgerTable>
  /** Facts the substrate itself reported as unknown — listed so the writer can say so. */
  unknown: string[]
}

/* ── the spec: structured JSON the model writes; code renders it ──────────────────────────────── */

/** Inline text may carry `{{fig:key}}` — code substitutes the ledger value. Typed money/% are stripped. */
export type SpecBlock =
  | { type: 'heading'; text: string; level?: 1 | 2 | 3 }
  | { type: 'paragraph'; text: string }
  | { type: 'bullets'; items: string[] }
  | { type: 'kpis'; figures: string[] }
  | { type: 'table'; table: string; columns?: string[]; limit?: number; title?: string }
  | { type: 'chart'; chart: 'bar' | 'line' | 'pie'; title?: string; table?: string; x?: string; y?: string; figures?: string[] }
  | { type: 'callout'; text: string; tone?: 'info' | 'good' | 'warn' }
  | { type: 'menu_section'; title: string; table?: string; category?: string; note?: string }
  | { type: 'quote'; text: string; by?: string }
  | { type: 'divider' }
  | { type: 'signature'; name?: string; role?: string }

export interface SpecSlide {
  title: string
  subtitle?: string
  blocks: SpecBlock[]
  notes?: string
}

export interface ArtifactTheme {
  /** 'aria' = the house style. Anything else is the owner's asked-for direction, kept to safe tokens. */
  palette: 'aria' | 'warm' | 'mono' | 'bold' | 'pastel' | 'retro' | 'night'
  /** Optional accent hex; rejected (→ palette default) when it fails contrast. */
  accent?: string
  density: 'airy' | 'balanced' | 'compact'
  headline_scale: 'normal' | 'large' | 'xl'
  /** FREE-DESIGN-1 — set by code from the finished design, never by the spec writer. */
  custom?: import('./design/tokens').CustomLook
}

/** TYPE-OVER — words the owner typed over the finished page: the nth of `of` places that read `was`. */
export interface TypedOver { was: string; nth: number; of: number; text: string }

export interface ArtifactSpec {
  version: 1
  kind: ArtifactKind
  layout: ArtifactLayout
  title: string
  subtitle?: string
  audience?: string
  theme: ArtifactTheme
  blocks: SpecBlock[]
  /** Deck only. */
  slides?: SpecSlide[]
  /** PARITY-7 — print/platform size for poster, menu and reel layouts. Absent = the layout's default. */
  size?: ArtifactSize
  /** What the owner typed over words that came from the records, put back after every rebuild. */
  typed?: TypedOver[]
  /** What the writer could not do honestly (e.g. "no cost data recorded"). Drives partial / needs_input. */
  gaps: string[]
  /** Set when the request cannot proceed without the owner: drives needs_input / unable. */
  blocked?: { status: 'needs_input' | 'unable'; reason: string } | null
}

export interface ArtifactCheckIssue {
  code: 'raw_token' | 'unverified_figure' | 'allergen_claim' | 'empty_section' | 'unknown_figure' | 'unknown_key' | 'contrast' | 'layout'
  detail: string
}

export interface RenderedArtifact {
  html: string
  /** Plain visible text of the page, for the deterministic checks. */
  text: string
}
