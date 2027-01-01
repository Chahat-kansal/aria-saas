/**
 * MS-BRAND — a logo in one colour, for a receipt printer. Pure: the server makes the stored copy with it, the editor
 * draws its preview with it, and the thermal printer's dots are packed from the same black and white.
 *
 * What counts as ink is what differs from the logo's own background, not what is dark: pale green on white still
 * prints, and white letters on a green tile print as black letters instead of a black block.
 */
export interface Ink { width: number; height: number; /** 1 = black */ dots: Uint8Array }

export function toInk(rgba: Uint8Array | Uint8ClampedArray, w: number, h: number): Ink | null {
  if (w < 2 || h < 2 || rgba.length < w * h * 4) return null
  const px = (i: number, c: number) => { const a = rgba[i * 4 + 3] / 255; return rgba[i * 4 + c] * a + 255 * (1 - a) }
  // The background: the middle value of each channel around the edge.
  const edge: number[] = []
  for (let x = 0; x < w; x++) edge.push(x, (h - 1) * w + x)
  for (let y = 0; y < h; y++) edge.push(y * w, y * w + w - 1)
  const bg = [0, 1, 2].map(c => edge.map(i => px(i, c)).sort((a, b) => a - b)[edge.length >> 1])
  const far = new Float32Array(w * h)
  const seen = new Uint32Array(256)
  for (let i = 0; i < w * h; i++) {
    far[i] = Math.max(Math.abs(px(i, 0) - bg[0]), Math.abs(px(i, 1) - bg[1]), Math.abs(px(i, 2) - bg[2]))
    seen[Math.min(255, Math.round(far[i]))]++
  }
  // The strongest difference that is more than a few stray dots.
  let left = Math.max(1, Math.floor(w * h * 0.002)), top = 255
  while (top > 0 && (left -= seen[top]) > 0) top--
  if (top < 24) return null // one flat colour: there is nothing to print
  const cut = Math.max(20, top * 0.35)
  let x0 = w, y0 = h, x1 = -1, y1 = -1
  for (let i = 0; i < w * h; i++) if (far[i] > cut) {
    const x = i % w, y = (i / w) | 0
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  if (x1 < x0) return null
  const width = x1 - x0 + 1, height = y1 - y0 + 1, dots = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) dots[y * width + x] = far[(y + y0) * w + x + x0] > cut ? 1 : 0
  return { width, height, dots }
}

/** Made smaller to fit, never larger. A dot is black when at least half of what it covers is. */
export function fitInk(ink: Ink, maxW: number, maxH: number): Ink {
  const k = Math.min(1, maxW / ink.width, maxH / ink.height)
  if (k === 1) return ink
  const width = Math.max(1, Math.round(ink.width * k)), height = Math.max(1, Math.round(ink.height * k)), dots = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const ax = Math.floor(x * ink.width / width), bx = Math.max(ax + 1, Math.floor((x + 1) * ink.width / width))
    const ay = Math.floor(y * ink.height / height), by = Math.max(ay + 1, Math.floor((y + 1) * ink.height / height))
    let n = 0
    for (let j = ay; j < by; j++) for (let i = ax; i < bx; i++) n += ink.dots[j * ink.width + i]
    dots[y * width + x] = n * 2 >= (bx - ax) * (by - ay) ? 1 : 0
  }
  return { width, height, dots }
}

/** The ESC/POS picture command (GS v 0): one bit a dot, eight to a byte. */
export function rasterBytes(ink: Ink): number[] {
  const across = Math.ceil(ink.width / 8), out = [0x1d, 0x76, 0x30, 0, across & 255, across >> 8, ink.height & 255, ink.height >> 8]
  for (let y = 0; y < ink.height; y++) for (let b = 0; b < across; b++) {
    let v = 0
    for (let k = 0; k < 8; k++) if (b * 8 + k < ink.width && ink.dots[y * ink.width + b * 8 + k]) v |= 128 >> k
    out.push(v)
  }
  return out
}

/** Ink as picture dots, black on white, to draw on a canvas or hand to an encoder. */
export function inkRgba(ink: Ink): Uint8ClampedArray {
  const out = new Uint8ClampedArray(ink.width * ink.height * 4)
  for (let i = 0; i < ink.dots.length; i++) { const v = ink.dots[i] ? 0 : 255; out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = v; out[i * 4 + 3] = 255 }
  return out
}
