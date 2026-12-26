/**
 * TEAM-8 — how big the words of the bottom menu may be. They grow with the phone's own text size, but only as far as the longest of them fits in its share of the
 * screen: at double size "Home", "Shifts" and "Hours" ran into each other. Never under 13px. A letter is taken as 0.58 of the size, a bold one of this typeface.
 */
export const TAB_LEAST = 13, LETTER = .58
export const tabCap = (labels: string[]) => Math.floor(100 / labels.length / (Math.max(...labels.map(l => [...l].length)) * LETTER) * 100) / 100
export const tabSize = (labels: string[]) => `max(${TAB_LEAST}px, min(${TAB_LEAST / 16}rem, ${tabCap(labels)}vw))`
