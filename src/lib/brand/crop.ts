/**
 * MS-BRAND (M82-2) — how a new logo sits in its square before the owner touches it. Pure.
 * Every customer page shows the logo in a circle or a rounded square. A logo that already fills a square goes to the edges;
 * anything else (wide, tall, see-through, on white) is set in far enough that a circle never cuts a letter off.
 */
export interface Crop { /** Size of the picture against the square: 1 = its longer side is as long as the square. */ zoom: number; /** Middle of the picture, from the middle of the square, in squares. */ x: number; y: number; background: string }
export interface Edges { /** Part of the edge you can see through, 0 to 1. */ clear: number; /** The one colour around the edge, when there is one. */ colour: [number, number, number] | null; /** The part you can see is nearly all pale. */ pale: boolean }

export const MIN_ZOOM = 0.2, MAX_ZOOM = 4
const hex = (c: number[]) => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')

export function readEdges(rgba: Uint8Array | Uint8ClampedArray, w: number, h: number): Edges {
  const at: number[] = []
  for (let x = 0; x < w; x++) at.push(x, (h - 1) * w + x)
  for (let y = 1; y < h - 1; y++) at.push(y * w, y * w + w - 1)
  const solid = at.filter(i => rgba[i * 4 + 3] > 127)
  const mid = [0, 1, 2].map(c => solid.map(i => rgba[i * 4 + c]).sort((a, b) => a - b)[solid.length >> 1] ?? 255)
  const same = solid.filter(i => [0, 1, 2].every(c => Math.abs(rgba[i * 4 + c] - mid[c]) < 24)).length
  let seen = 0, light = 0
  for (let i = 0; i < w * h; i++) if (rgba[i * 4 + 3] > 127) { seen++; if (Math.min(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]) > 200) light++ }
  return { clear: at.length ? 1 - solid.length / at.length : 0, colour: solid.length && same / solid.length > 0.9 ? mid as [number, number, number] : null, pale: seen > 0 && light / seen > 0.85 }
}

export function firstCrop(w: number, h: number, e: Edges): Crop {
  const long = Math.max(w, h), short = Math.min(w, h), seeThrough = e.clear > 0.02
  const white = !!e.colour && Math.min(...e.colour) > 235
  // A pale logo with nothing behind it would vanish on white.
  const background = seeThrough ? (e.pale ? '#0a0a0a' : '#ffffff') : e.colour ? hex(e.colour) : '#ffffff'
  if (!seeThrough && !white && short / long > 0.88) return { zoom: long / short, x: 0, y: 0, background }
  // Corner to corner it must fit the circle, with a little air.
  const corner = Math.hypot(w, h) / long
  return { zoom: Math.min(0.94 / corner, 0.86), x: 0, y: 0, background }
}

/** Kept so that some of the picture is always inside the square. */
export function clampCrop(c: Crop): Crop {
  const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, c.zoom)), far = Math.max(0.5, zoom / 2)
  const keep = (v: number) => Math.min(far, Math.max(-far, v))
  return { ...c, zoom, x: keep(c.x), y: keep(c.y) }
}

/** Where to draw a w by h picture in a square of `side`. */
export function place(c: Crop, w: number, h: number, side: number): { x: number; y: number; w: number; h: number } {
  const k = side * c.zoom / Math.max(w, h), dw = w * k, dh = h * k
  return { x: side / 2 + c.x * side - dw / 2, y: side / 2 + c.y * side - dh / 2, w: dw, h: dh }
}
