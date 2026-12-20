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
export const ARTIFACT_LAYOUTS = ['report', 'one_pager', 'deck', 'menu', 'poster', 'invoice', 'dashboard', 'letter', 'mini_app'] as const
export type ArtifactLayout = typeof ARTIFACT_LAYOUTS[number]

/** Every file format the engine can hand back. Which ones a given artifact has depends on its kind. */
export const ARTIFACT_FORMATS = ['pdf', 'png', 'html', 'docx', 'pptx', 'xlsx', 'csv'] as const
export type ArtifactFormat = typeof ARTIFACT_FORMATS[number]

export const FORMAT_MIME: Record<ArtifactFormat, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  html: 'text/html; charset=utf-8',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv; charset=utf-8',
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
}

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
