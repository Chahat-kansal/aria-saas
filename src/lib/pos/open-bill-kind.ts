/** POS-2 — which pos_sales rows are open tables and tabs. On its own so anything that acts on sales can ask. */
export const OPEN_BILL = 'open_bill'
/**
 * A bill whose items all went to another one. Not a void: nothing was cancelled, and voids are counted against
 * the person who served. It stays an empty draft that says where it went, and keeps its number.
 */
export const MOVED_BILL = 'moved_bill'
export const OPEN_STATES = ['draft', 'partial_paid']
export const isOpen = (s: { status?: string | null; source?: string | null } | null | undefined): boolean => !!s && s.source === OPEN_BILL && OPEN_STATES.includes(String(s.status))
/** Voiding one here would leave its table busy, its food cooking and its part payments behind. */
export const NOT_HERE = 'This is an open table or tab. Open it on the till under "Tables and tabs" to pay or close it.'
