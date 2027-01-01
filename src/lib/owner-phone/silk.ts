/** ARIA-PHONE-1 — the wallpapers: ribbons of light drawn once onto a canvas. No image files to download. */
export const WALLPAPERS = {
  Aurora: ['#040818', '#1c0b33', '#19d3c5', '#6b5bff', '#ff4fa3'],
  Ember: ['#180408', '#33091c', '#ff7a1a', '#ff2d55', '#ffd23a'],
  Lagoon: ['#021618', '#062b3d', '#2fe6a8', '#19b6ff', '#b6ff6b'],
  Forest: ['#04120c', '#0d2b1f', '#7fb897', '#2d8a5c', '#e6c27a'],
} as const
export type Wallpaper = keyof typeof WALLPAPERS

export function paintSilk(c: HTMLCanvasElement, name: Wallpaper) {
  const x = c.getContext('2d')
  if (!x) return
  const p = WALLPAPERS[name], w = c.width, h = c.height, seed = name.length
  const g = x.createLinearGradient(0, 0, w * 0.5, h)
  g.addColorStop(0, p[0]); g.addColorStop(1, p[1])
  x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1; x.fillStyle = g; x.fillRect(0, 0, w, h)
  x.globalCompositeOperation = 'lighter'
  for (const [bx, by, k] of [[0.85, 0.12, 2], [0.1, 0.5, 3], [0.8, 0.86, 4]]) {
    const q = x.createRadialGradient(w * bx, h * by, 0, w * bx, h * by, w * 0.95)
    q.addColorStop(0, p[k]); q.addColorStop(1, '#000')
    x.globalAlpha = 0.36; x.fillStyle = q; x.fillRect(0, 0, w, h)
  }
  x.lineWidth = Math.max(1, w / 240)
  for (let r = 0; r < 3; r++) for (let i = 0; i < 150; i++) {
    const t = i / 150
    x.beginPath()
    for (let X = -w / 20; X <= w * 1.06; X += w / 36) {
      const u = X / w
      const y = h * (0.2 + 0.27 * r) + Math.sin(u * 2.6 + r * 2.1 + seed + t * 0.9) * h * 0.12 + Math.sin(u * 5.3 + seed * 2 + r + t * 2.2) * h * 0.035 + (t - 0.5) * h * 0.22 * Math.sin(u * 3.1 + r * 1.3 + seed)
      if (X < 0) x.moveTo(X, y); else x.lineTo(X, y)
    }
    x.strokeStyle = p[2 + r]; x.globalAlpha = 0.09 * Math.sin(t * Math.PI); x.stroke()
  }
}
