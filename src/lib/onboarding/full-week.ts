import { WEEK_ORDER, type EditorDay } from '@/lib/trading-hours'
/** V16 — the site's days, and the rest as closed: the screen says so before the owner agrees. Client-safe. */
export const fullWeek = (h: EditorDay[]): EditorDay[] => WEEK_ORDER.map(d => h.find(x => x.day_of_week === d) ?? { day_of_week: d, is_closed: true, open: '', close: '' })
