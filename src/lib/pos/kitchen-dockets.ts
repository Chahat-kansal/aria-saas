/**
 * M66 — kitchen dockets on paper.
 *
 * The kitchen screen's own tickets (pos_kds_tickets) decide what is printed and where: the server writes one per line, for
 * the area its product is made at (kds-fire.ts). So a sale, an order sent to a table, a round, a course sent later, an
 * online order and a CANCEL all come out here, and there is no second set of rules to keep in step.
 *
 * Each ticket is printed once on this till: it is ticked off only after the printer took it.
 */
import type { KitchenDocket } from '@/lib/hardware/escpos'
import { buildKitchenTicketBytes } from '@/lib/hardware/escpos'
import { printerFor, printOn, tillPrinters, type PrintResult } from '@/lib/hardware/till-printers'

export interface ActiveTicket {
  id: string; sale_id: string | null; station: string | null; fired_at: string; table_label: string | null; quantity: number | null
  product_name?: string | null; modifiers_summary?: string | null; notes?: string | null; seat_number?: number | null; course?: number | null; expedited?: boolean | null
}
export interface Printed { [ticketId: string]: number }
export interface PlannedDocket { ids: string[]; docket: KitchenDocket }

const KEY = 'aria_till_dockets_printed'
const DAY = 24 * 3600_000
const read = (): Printed => { try { return JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as Printed } catch { return {} } }
const memory: Printed = {} // the device can refuse to store; a docket is still not printed twice
function tick(ids: string[]) {
  const now = Date.now(), all = read()
  for (const k of Object.keys(all)) if (now - all[k] > DAY) delete all[k]
  for (const i of ids) { all[i] = now; memory[i] = now }
  try { window.localStorage.setItem(KEY, JSON.stringify(all)) } catch { /* memory has it */ }
}

/** What to print now, one docket per order and area, oldest first. */
export function planDockets(tickets: ActiveTicket[], printed: Printed, opts: { stations: string[] | null | undefined; from: number; names?: Record<string, string>; again?: Set<string>; time?: (iso: string) => string }): PlannedDocket[] {
  const groups = new Map<string, ActiveTicket[]>()
  for (const t of [...tickets].sort((a, b) => a.fired_at.localeCompare(b.fired_at))) {
    const area = t.station || 'kitchen'
    if (printed[t.id] || Date.parse(t.fired_at) < opts.from || (opts.stations && !opts.stations.includes(area))) continue
    const k = `${t.sale_id ?? t.id}|${area}`
    groups.set(k, [...(groups.get(k) ?? []), t])
  }
  const time = opts.time ?? (iso => new Date(iso).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }))
  return [...groups.values()].map(g => {
    const area = g[0].station || 'kitchen'
    return {
      ids: g.map(t => t.id),
      docket: {
        station: opts.names?.[area] ?? area, label: g[0].table_label, at: time(g[0].fired_at), ref: '#' + (g[0].sale_id ?? g[0].id).slice(-4).toUpperCase(),
        rush: g.some(t => t.expedited), again: g.some(t => opts.again?.has(t.id)),
        items: [...g].sort((a, b) => (a.course ?? 0) - (b.course ?? 0) || (a.seat_number ?? 0) - (b.seat_number ?? 0)).map(t => {
          const lines = (t.modifiers_summary ?? '').split('\n').filter(Boolean)
          return { qty: Number(t.quantity) || 1, name: t.product_name || lines.shift() || 'Item', options: lines, note: t.notes || null, seat: t.seat_number, course: t.course }
        }),
      },
    }
  })
}

/** What the kitchen has now, and what its areas are called. Read for the printer, not for a screen, so nothing is kept or shared. */
export function kitchenReader() {
  let names: Record<string, string> | null = null
  return async (): Promise<{ tickets: ActiveTicket[]; names: Record<string, string> } | null> => {
    const r = await fetch('/api/pos/kds/tickets/active', { signal: AbortSignal.timeout(15_000) }); if (!r.ok) return null
    if (!names) names = await fetch('/api/pos/kds/stations').then(x => x.ok ? x.json() : null).then((d: { stations?: Array<{ station_key: string; display_name: string }> } | null) => d ? Object.fromEntries((d.stations ?? []).map(s => [s.station_key, s.display_name])) : null).catch(() => null)
    return { tickets: ((await r.json()) as { tickets?: ActiveTicket[] }).tickets ?? [], names: names ?? {} }
  }
}

export interface DocketPrinterDeps { load: () => Promise<{ tickets: ActiveTicket[]; names: Record<string, string> } | null>; onState: (s: { waiting: number; problem: string | null }) => void }
/** Looks every few seconds, and at once after a sale. Never part of a sale. */
export function createDocketPrinter(deps: DocketPrinterDeps) {
  let busy = false, timer: ReturnType<typeof setInterval> | null = null, last = '0|null'
  const again = new Set<string>()
  const say = (waiting: number, problem: string | null) => { const k = waiting + '|' + problem; if (k !== last) { last = k; deps.onState({ waiting, problem }) } }
  async function look() {
    if (busy || !printerFor('kitchen')) { if (!printerFor('kitchen')) say(0, null); return }
    busy = true
    try {
      const run = async () => {
        const got = await deps.load().catch(() => null)
        if (!got) return // no signal: the tickets are on the server, so there is nothing to print yet
        const t = tillPrinters(), plan = planDockets(got.tickets, { ...read(), ...memory }, { stations: t.stations, from: t.docketsFrom ?? 0, names: got.names, again })
        for (const [i, d] of plan.entries()) {
          const r: PrintResult = await printOn('kitchen', p => buildKitchenTicketBytes(d.docket, p.width, p.make))
          if (!r.ok) { if (r.partly) d.ids.forEach(x => again.add(x)); say(plan.length - i, r.error ?? 'It did not print.'); return }
          tick(d.ids)
        }
        say(0, null)
      }
      // Two windows of the till on one device: one of them prints.
      const locks = (navigator as Navigator & { locks?: { request: (n: string, o: { ifAvailable: boolean }, f: (l: unknown) => Promise<void>) => Promise<void> } }).locks
      if (locks) await locks.request('aria-kitchen-dockets', { ifAvailable: true }, async l => { if (l) await run() }); else await run()
    } finally { busy = false }
  }
  return {
    look,
    start() { if (!timer) { timer = setInterval(() => void look(), 5_000); void look() } },
    stop() { if (timer) clearInterval(timer); timer = null },
  }
}
