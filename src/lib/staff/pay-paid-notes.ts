/** The two lines a pay run keeps in its own notes: the day it was paid (pay-paid.ts) and the day its super was sent (super-due.ts). Pure, so a screen can read them. */
const LINE = /^Marked as paid on (\d{4}-\d{2}-\d{2})$/
const linesOf = (notes: unknown) => String(notes ?? '').split('\n')
export const paidOn = (notes: unknown): string | null => linesOf(notes).map(l => l.match(LINE)?.[1]).filter((x): x is string => !!x).pop() ?? null
export const withPaid = (notes: unknown, on: string): string => [...linesOf(notes).filter(l => l && !LINE.test(l)), `Marked as paid on ${on}`].join('\n')
/** The notes a person should read: these two lines are shown elsewhere, as dates. */
export const notesToShow = (notes: unknown): string => linesOf(notes).filter(l => !LINE.test(l) && !/^Super sent on \d{4}-\d{2}-\d{2}( for: .+)?$/.test(l)).join('\n').trim()
