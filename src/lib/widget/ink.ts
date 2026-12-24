/** Words on a shop's own colour: white, unless the colour is so pale that white cannot be read on it (under 3:1). */
export function inkOn(hex: string): '#ffffff' | '#111111' {
  const h = hex.replace('#', ''), full = h.length < 6 ? h.slice(0, 3).split('').map(c => c + c).join('') : h.slice(0, 6)
  const [r, g, b] = [0, 2, 4].map(i => { const v = parseInt(full.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 })
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05) >= 3 ? '#ffffff' : '#111111'
}
