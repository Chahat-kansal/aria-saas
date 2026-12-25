/** TILL-NEXT — rooms to start from. Only offered when a shop has no layout yet, and nothing is saved until the owner says so. */
import type { FloorRow } from './floor-scene'

type T = [kind: string, x: number, y: number, w: number, h: number, seats?: number, shape?: string, area?: string]
const room = (list: T[]): FloorRow[] => {
  let n = 0
  return list.map(([kind, x, y, w, h, seats = 0, shape = 'rectangle', area], i) => ({ id: `new-s${i}`, name: kind === 'table' ? String(++n) : LABEL[kind], element_type: kind, pos_x: x, pos_y: y, width: w, height: h, seats, shape, rotation: 0, status: 'available', seating_area: area ?? null }))
}
export const LABEL: Record<string, string> = { table: 'Table', bar: 'Bar', counter: 'Counter', kitchen: 'Kitchen', entrance: 'Door', wall: 'Wall', plant: 'Plant' }
const grid = (nx: number, ny: number, x: number, y: number, dx: number, dy: number, w: number, h: number, seats: number, shape: string, area?: string): T[] =>
  Array.from({ length: nx * ny }, (_, i) => ['table', x + (i % nx) * dx, y + Math.floor(i / nx) * dy, w, h, seats, shape, area] as T)

export const STARTERS: { name: string; about: string; rows: FloorRow[] }[] = [
  { name: 'Small café', about: '8 tables, counter at the side', rows: room([['entrance', 20, 20, 60, 44], ['counter', 20, 130, 50, 170], ...grid(4, 1, 200, 50, 130, 0, 64, 64, 2, 'square'), ...grid(4, 1, 200, 210, 140, 0, 72, 72, 4, 'round'), ['plant', 720, 380, 40, 40]]) },
  { name: 'Restaurant', about: '12 tables, bar and kitchen', rows: room([['entrance', 20, 20, 60, 44], ['bar', 240, 20, 260, 50], ['kitchen', 640, 20, 200, 120], ...grid(4, 1, 70, 180, 150, 0, 110, 64, 4, 'rectangle'), ...grid(4, 1, 70, 330, 150, 0, 72, 72, 4, 'round'), ...grid(2, 1, 70, 490, 240, 0, 170, 90, 6, 'booth'), ...grid(2, 1, 690, 230, 0, 0, 64, 64, 2, 'square').map((t, i) => { const c = [...t] as T; c[2] = 230 + i * 160; return c })]) },
  { name: 'Long and narrow', about: '7 tables down one wall', rows: room([['entrance', 20, 160, 60, 44], ['counter', 180, 20, 260, 50], ['kitchen', 760, 20, 180, 110], ...grid(6, 1, 180, 230, 120, 0, 64, 64, 2, 'square'), ['table', 520, 40, 140, 64, 6, 'rectangle']]) },
  { name: 'Bar', about: 'Long bar, high tables, booths', rows: room([['entrance', 20, 20, 60, 44], ['bar', 180, 20, 420, 55], ...grid(5, 1, 80, 210, 130, 0, 60, 60, 3, 'round'), ...grid(3, 1, 80, 370, 230, 0, 170, 90, 6, 'booth')]) },
  { name: 'Inside and out', about: '6 tables in, 6 on the footpath', rows: room([['counter', 20, 60, 50, 170], ...grid(3, 2, 170, 60, 130, 150, 64, 64, 2, 'square'), ['wall', 550, 20, 14, 170], ['entrance', 550, 210, 60, 44], ['wall', 550, 270, 14, 130], ...grid(2, 3, 640, 40, 140, 140, 64, 64, 2, 'round', 'Outside')]) },
]
