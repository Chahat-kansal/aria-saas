export interface Pickable { id: string; name: string; price?: number | null }

/** Up to 8 matches; names that start with the words come first. */
export function matches(list: Pickable[], typed: string): Pickable[] {
  const q = typed.trim().toLowerCase()
  if (!q) return list.slice(0, 8)
  const hit = list.filter(p => p.name.toLowerCase().includes(q))
  return [...hit.filter(p => p.name.toLowerCase().startsWith(q)), ...hit.filter(p => !p.name.toLowerCase().startsWith(q))].slice(0, 8)
}

