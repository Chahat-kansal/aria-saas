// Schema that is drafted in docs/aria/ddl-pack and NOT applied to production, for the pretend database only. Nothing here touches a real database.
//   DDL=drafts SHOP=big bash scripts/phone-pass/start.sh      (nothing set = the tables exactly as production has them)
// 25_business_bank.sql and 27_area_needs.sql were applied on 26 Dec 2026, so they are in the ordinary table list now.
// When one of these is applied and scripts/phone-pass/column-types.json has it, take it out of here.
export const DRAFTS = [
  { file: '26_availability_requests.sql', table: 'staff_availability', columns: { status: 'text', decided_by: 'uuid', decided_at: 'timestamptz' }, checks: { status: ['approved', 'pending', 'declined'] }, defaults: { status: 'approved' } },
]
/** Adds them to the tables the pretend database knows. Returns the defaults each table's existing rows get, as `add column … default` would give them. */
export function addDrafts(TYPES, SHAPE) {
  const defaults = {}
  for (const d of DRAFTS) {
    if (d.create && !TYPES[d.table]) { TYPES[d.table] = {}; SHAPE[d.table] = { req: d.required ?? [], ck: {}, fk: {} } }
    const have = new Set(Object.values(TYPES[d.table]).flat())
    for (const [c, ty] of Object.entries(d.columns)) if (!have.has(c)) (TYPES[d.table][ty] ??= []).push(c)
    SHAPE[d.table] ??= {}; SHAPE[d.table].ck = { ...(SHAPE[d.table].ck ?? {}), ...(d.checks ?? {}) }; SHAPE[d.table].fk = { ...(SHAPE[d.table].fk ?? {}), ...(d.fk ?? {}) }
    if (d.defaults) defaults[d.table] = d.defaults
  }
  return defaults
}
