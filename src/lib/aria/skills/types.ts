/**
 * PARITY-10 P1 — WHAT A SKILL IS.
 *
 * Before this sprint a "skill" was a persona: a paragraph of prompt text (aria_skills.system_prompt_addition)
 * stacked onto the main lane's system prompt. It changed Aria's tone, never what she could DO. A JOB SKILL
 * is the four things a job actually needs:
 *
 *   instructions   what the job is, in plain words (shown to the owner on the skill card)
 *   allowedTools   the ONLY data it reads / tools it may use — enforced by the runner, never the model
 *   template       the shape of what comes back (a worksheet, a draft order, a roster, a review list)
 *   costTier       what it costs to run: 'free' (code only, $0), 'cheap' (Haiku), 'standard' (Sonnet)
 *
 * The built-in runners are CODE, not prompts: every figure comes from the business's own rows through
 * the canonical helpers (revenue-snapshot, resolve-cost, the award engine, the replenishment engine),
 * and every figure is recorded in the turn's evidence ledger. A runner never sends, spends, publishes
 * or changes stock, prices or rosters — anything that would is returned as a PROPOSAL the owner acts on.
 *
 * The six personas are untouched (RULE 0): they remain aria_skills rows and still shape the main lane.
 */

export type SkillCostTier = 'free' | 'cheap' | 'standard'

/** What a skill's template produces. Drives the card icon and the eval graders. */
export type SkillOutputKind = 'worksheet' | 'order_draft' | 'roster_proposal' | 'margin_review' | 'close_summary' | 'reply_drafts'
  // OTHER-AI-45 P1 — Money Found (/saved) and the walk-in regulars brief (/regulars).
  | 'proof_ledger' | 'regulars_brief'

/** A PermissionFlag from src/lib/pos/check-permission.ts — the role gate for running the skill (P4). */
export type SkillRoleFlag =
  | 'can_view_reports' | 'can_create_purchase_orders' | 'can_manage_staff'
  | 'can_view_cost_price' | 'can_close_register' | 'can_manage_customers'

export interface SkillRunContext {
  businessId: string
  /** The venue's IANA zone (businesses.timezone, resolved server-side). */
  tz: string
  now: Date
  /** M46 — a practice run: say what would be done. Writes are refused underneath (agents/job-scope.ts). */
  practice?: boolean
  /** The owner's words — a runner may read a period or a name from it; never a tenant key. */
  message: string
}

export interface SkillFigure {
  key: string
  label: string
  /** null = unknown, rendered as unknown. Never a substitute (GROUNDING-TEETH). */
  value: number | null
  unit: 'AUD' | 'count' | 'percent' | 'hours'
}

export interface SkillRunOutput {
  /** Owner-facing markdown: the filled template. */
  text: string
  /** Every number the text states, for the evidence ledger and the artifact ledger. */
  figures: SkillFigure[]
  /** Rows the runner read, by source, for the ledger's row counts. */
  rowsRead: Record<string, number>
  /** What the owner can act on — always a proposal, never an executed write. */
  proposal?: { label: string; href: string } | null
  /** Things the runner could not know, said plainly. */
  unknown: string[]
  /** BAS only: ask the lane to make the downloadable worksheet through the BRAIN-8 artifact engine. */
  artifact?: { kind: 'spreadsheet'; title: string; request: string } | null
}

export interface JobSkill {
  /** Stable id, also the default slash command: `/bas`. */
  id: string
  slash: string
  /** Other words that invoke it after `/` ("/gst" → bas). */
  aliases: readonly string[]
  name: string
  icon: string
  description: string
  instructions: string
  allowedTools: readonly string[]
  output: SkillOutputKind
  template: string
  costTier: SkillCostTier
  roleFlag: SkillRoleFlag
  run(ctx: SkillRunContext): Promise<SkillRunOutput>
}

/** The shape the skills route returns for a job skill (no functions). */
export interface JobSkillCard {
  id: string
  slash: string
  aliases: readonly string[]
  name: string
  icon: string
  description: string
  instructions: string
  allowed_tools: readonly string[]
  output: SkillOutputKind
  template: string
  cost_tier: SkillCostTier
  role_flag: SkillRoleFlag
}
