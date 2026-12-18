// SCAM-QW3 (19 Dec 2026) — "I've been scammed": guided steps + a timestamped owner record.
// WATCH-AND-WARN ONLY: Aria never moves, recalls or holds money and contacts no one. The owner does
// each step; Aria keeps the order right (bank FIRST — speed is what recovers money) and records
// WHEN each step was done, which supports a later dispute with the bank (and, from the Scams
// Prevention Framework's start, AFCA).
//
// STORE — decided against the live schema 19 Dec 2026: audit_logs (owner-only RLS, no action
// CHECK, metadata jsonb, created_at) is a timestamped owner activity record, so each ticked step is
// one row: action 'security.scam_incident_step', resource_id = incident id. Only a fixed step id,
// a fixed scam-type id and an optional short reference number are kept — no free text.
// ⚠ PARKED (DDL): a dedicated incident table (amount lost, payment method, append-only, notes) —
// exact DDL in docs/aria/RUN-SCAM-QW.md. audit_logs' RLS policy is FOR ALL, so the owner can edit
// their own rows; that is fine for a personal record, weaker than an append-only evidence log.

export const SCAM_TYPES = [
  { id: 'invoice_bank_change', label: 'Paid a fake or changed invoice' },
  { id: 'account_takeover', label: 'Someone got into an account (Aria, bank, email, delivery app)' },
  { id: 'investment_crypto', label: 'Investment or crypto' },
  { id: 'phishing_login', label: 'Gave a password, code or card details to a fake site/call' },
  { id: 'remote_access', label: 'Let someone onto my phone or computer' },
  { id: 'identity_documents', label: 'Shared licence, passport or Medicare details' },
  { id: 'other', label: 'Something else' },
] as const

export type ScamTypeId = typeof SCAM_TYPES[number]['id']

export interface IncidentStep {
  id: string
  title: string
  detail: string
  href?: string
  phone?: string
  /** Shown first for these scam types; null = always relevant. */
  forTypes: ScamTypeId[] | null
  /** The owner may record a reference/receipt number for this step. */
  takesReference: boolean
}

export const INCIDENT_STEPS: IncidentStep[] = [
  { id: 'bank', title: "Call your bank's scam/fraud line now", forTypes: null, takesReference: true,
    detail: 'Use the number on the back of your card or in your banking app — not one from any message. Ask them to try to stop or recall the payment and to lock your cards. Write down the reference number they give you.' },
  { id: 'secure_accounts', title: 'Lock down your accounts', forTypes: ['account_takeover', 'phishing_login', 'remote_access', 'invoice_bank_change'], takesReference: false, href: '/profile',
    detail: 'From a device the scammer has not touched: change your email password first, then banking and Aria. In Aria, Account security → Sign out everywhere. Uninstall any remote-access app you were asked to install.' },
  { id: 'evidence', title: 'Keep the evidence', forTypes: null, takesReference: false,
    detail: "Screenshot the messages, emails, invoices, numbers and payment receipts. Don't delete anything, even if it's embarrassing — the bank and police need it." },
  { id: 'reportcyber', title: 'Report to ReportCyber (police)', forTypes: null, takesReference: true, href: 'https://www.cyber.gov.au/report-and-recover/report',
    detail: 'Report losses and account takeovers here. Save the report reference number.' },
  { id: 'scamwatch', title: 'Report to Scamwatch', forTypes: null, takesReference: false, href: 'https://www.scamwatch.gov.au/report-a-scam',
    detail: 'Helps warn other businesses about the same scam.' },
  { id: 'idcare', title: 'Call IDCARE (free)', forTypes: ['identity_documents', 'phishing_login', 'remote_access', 'account_takeover'], takesReference: true, phone: '1800 595 170',
    detail: 'Australia’s identity and cyber support service. Small business: 1800 595 170. Individuals: 1800 595 160. They help with credit bans and replacing ID documents.' },
  { id: 'credit_ban', title: 'Ask for a credit ban if your ID was shared', forTypes: ['identity_documents'], takesReference: true,
    detail: 'A credit ban stops anyone opening credit in your name. Ask a credit reporting body for one, or ask IDCARE to walk you through it.' },
  { id: 'telco', title: 'Phone showing "SOS only"? Call your telco', forTypes: ['account_takeover', 'identity_documents'], takesReference: true,
    detail: 'Losing signal suddenly can mean your number was moved to a scammer’s SIM. Call your telco from another phone straight away, then your bank.' },
  { id: 'warn_people', title: 'Warn the people who might be targeted next', forTypes: ['account_takeover', 'invoice_bank_change'], takesReference: false,
    detail: 'If your email or accounts were used, tell your suppliers, staff and family by phone not to act on payment or bank-detail requests that seem to come from you.' },
]

export function stepsForType(type: ScamTypeId | null): IncidentStep[] {
  // Bank always first; then the type's own steps; then the rest. Order within groups is fixed.
  const relevant = (s: IncidentStep) => s.forTypes === null || (type !== null && s.forTypes.includes(type))
  const bank = INCIDENT_STEPS.filter(s => s.id === 'bank')
  const rest = INCIDENT_STEPS.filter(s => s.id !== 'bank')
  return [...bank, ...rest.filter(relevant), ...rest.filter(s => !relevant(s))]
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface StepRecordInput {
  incidentId: unknown
  stepId: unknown
  scamType: unknown
  reference: unknown
}

export type ValidStepRecord = { incidentId: string; stepId: string; scamType: ScamTypeId; reference: string | null }

/** Validate an owner's tick. Reference: letters, digits, space, - / # only, max 40 — no free text. */
export function validateStepRecord(i: StepRecordInput): { ok: true; value: ValidStepRecord } | { ok: false; error: string } {
  if (typeof i.incidentId !== 'string' || !UUID_RE.test(i.incidentId)) return { ok: false, error: 'Bad incident id' }
  const step = INCIDENT_STEPS.find(s => s.id === i.stepId)
  if (!step) return { ok: false, error: 'Unknown step' }
  const type = SCAM_TYPES.find(t => t.id === i.scamType)?.id ?? 'other'
  let reference: string | null = null
  if (i.reference != null && i.reference !== '') {
    if (!step.takesReference) return { ok: false, error: 'This step does not take a reference number' }
    const r = String(i.reference).trim()
    if (!/^[A-Za-z0-9 #/-]{1,40}$/.test(r)) return { ok: false, error: 'Reference numbers can use letters, numbers, spaces and - / # (max 40)' }
    reference = r
  }
  return { ok: true, value: { incidentId: i.incidentId.toLowerCase(), stepId: step.id, scamType: type, reference } }
}

export interface IncidentRow { resource_id: string | null; created_at: string; metadata: Record<string, unknown> | null }

export interface IncidentSummary {
  incident_id: string
  scam_type: ScamTypeId
  started_at: string
  steps: Array<{ step_id: string; done_at: string; reference: string | null }>
}

/** Group step rows into incidents, newest incident first; each step's FIRST record is its time. */
export function groupIncidents(rows: IncidentRow[]): IncidentSummary[] {
  const by = new Map<string, IncidentSummary>()
  const sorted = [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at))
  for (const r of sorted) {
    if (!r.resource_id) continue
    const m = r.metadata ?? {}
    const stepId = typeof m.step_id === 'string' ? m.step_id : null
    if (!stepId) continue
    let inc = by.get(r.resource_id)
    if (!inc) {
      const t = SCAM_TYPES.find(x => x.id === m.scam_type)?.id ?? 'other'
      inc = { incident_id: r.resource_id, scam_type: t, started_at: r.created_at, steps: [] }
      by.set(r.resource_id, inc)
    }
    const existing = inc.steps.find(s => s.step_id === stepId)
    const reference = typeof m.reference === 'string' ? m.reference : null
    if (!existing) inc.steps.push({ step_id: stepId, done_at: r.created_at, reference })
    else if (reference && !existing.reference) existing.reference = reference
  }
  return [...by.values()].sort((a, b) => b.started_at.localeCompare(a.started_at))
}
