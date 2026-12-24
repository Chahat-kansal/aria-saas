/** MIND-4 — a date is not a figure. On 25 December "2026-12-25" let an invented $25.00 through as "read from the records". */
export const withoutDates = (s: string): string => s.replace(/\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?/g, ' ')
