/** CX-APP-2 — which map pictures cover a small window around a point (standard web map maths). PURE. */
export interface Tile { x: number; y: number; z: number; left: number; top: number }
export function tilesAround(lat: number, lng: number, z: number, width: number, height: number): Tile[] {
  const n = 2 ** z, rad = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180
  const px = ((lng + 180) / 360) * n * 256, py = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n * 256
  const x0 = px - width / 2, y0 = py - height / 2, out: Tile[] = []
  for (let x = Math.floor(x0 / 256); x * 256 < x0 + width; x++) for (let y = Math.floor(y0 / 256); y * 256 < y0 + height; y++) if (y >= 0 && y < n) out.push({ x: ((x % n) + n) % n, y, z, left: Math.round(x * 256 - x0), top: Math.round(y * 256 - y0) })
  return out
}
