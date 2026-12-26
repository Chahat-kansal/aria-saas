// Schema that is drafted in docs/aria/ddl-pack and NOT applied to production, for the pretend database only. Nothing here touches a real database.
//   DDL=drafts SHOP=big bash scripts/phone-pass/start.sh      (nothing set = the tables exactly as production has them)
// Waiting: 30_canopy_shifts.sql. 25_business_bank.sql, 26_availability_requests.sql and 27_area_needs.sql were applied on 26 Dec 2026 and are in the ordinary table list now.
// An entry: { file, table, columns: { name: type }, checks: { name: [values] }, defaults: { name: value } }, with create and required for a new table.
// When one of these is applied and scripts/phone-pass/column-types.json has it, take it out of here.
export const DRAFTS = [
  { file: '30_canopy_shifts.sql', table: 'canopy_shifts', create: true, required: ['business_id', 'business_date', 'opened_by'],
    columns: { id: 'uuid', business_id: 'uuid', business_date: 'date', status: 'text', opened_at: 'timestamptz', opened_by: 'uuid', closed_at: 'timestamptz', closed_by: 'uuid', record: 'jsonb', created_at: 'timestamptz' }, checks: { status: ['open', 'closed'] } },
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
