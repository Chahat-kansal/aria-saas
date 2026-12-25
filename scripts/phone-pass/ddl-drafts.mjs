// Schema that is drafted in docs/aria/ddl-pack and NOT applied to production, for the pretend database only. Nothing here touches a real database.
//   DDL=drafts SHOP=big bash scripts/phone-pass/start.sh      (nothing set = the tables exactly as production has them)
// When one of these is applied and scripts/phone-pass/column-types.json has it, take it out of here.
export const DRAFTS = [
  { file: '25_business_bank.sql', table: 'business_bank_details', create: true,
    columns: { business_id: 'uuid', bsb: 'text', account_number: 'text', account_name: 'text', bank_code: 'text', apca_user_id: 'text', account_last3: 'text', updated_by: 'uuid', updated_at: 'timestamptz' },
    required: ['business_id', 'bsb', 'account_number', 'account_name', 'bank_code', 'apca_user_id'] },
  { file: '26_availability_requests.sql', table: 'staff_availability', columns: { status: 'text', decided_by: 'uuid', decided_at: 'timestamptz' }, checks: { status: ['approved', 'pending', 'declined'] }, defaults: { status: 'approved' } },
  { file: '27_area_needs.sql', table: 'pos_staffing_rules', columns: { area_id: 'uuid' }, fk: { staff_areas: [['area_id', 'pos_staffing_rules_area_id_fkey']] } },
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
