/**
 * TEAM-1 — staff_leave.status allows pending, approved, rejected, cancelled. Every Decline button sent 'declined', which the
 * database refuses, so no leave request could be turned down. The word on screen stays "declined"; this is the one place it is translated.
 */
export const leaveToStored = (s: unknown): string => (String(s) === 'declined' ? 'rejected' : String(s))
export const leaveToShown = <T extends { status?: unknown }>(row: T): T => (row.status === 'rejected' ? { ...row, status: 'declined' } : row)
