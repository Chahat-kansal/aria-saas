// MOBILE-CHECK-2 F3 — one sidebar link per destination.
//
// Found live on 19 Dec 2026: "Parcel tracking" appeared under Growth AND Operations, and "Invoices"
// under Overview AND Revenue. Sidebar.tsx builds its sections from three sources — the hard-coded
// Overview list, the industry config's sidebar keys (ALL_ITEMS → item.section) and ALWAYS_SECTIONS
// — and only de-duplicated WITHIN a section, so the same href could land in two sections.
//
// Rule: an href that appears in more than one RENDERED section is kept in exactly one —
// its entry in NAV_HOME_SECTION when that section holds it, otherwise the first rendered section
// in the sidebar's order. Removal only ever happens when another copy remains visible, so no
// destination can disappear from the sidebar (e.g. an industry without 'invoices' keeps the
// Overview link). Sections not in the render order are never touched and never count.

/** Where a duplicated destination belongs, when it is not simply the first section shown. */
export const NAV_HOME_SECTION: Readonly<Record<string, string>> = {
  '/dashboard/parcel-tracking': 'Operations',
  '/dashboard/invoices': 'Revenue',
}

export function dedupeNavSections<T extends { href: string }>(
  sections: Record<string, T[]>,
  sectionOrder: readonly string[],
  homeSection: Readonly<Record<string, string>> = NAV_HOME_SECTION,
): Record<string, T[]> {
  const rendered = sectionOrder.filter(s => (sections[s]?.length ?? 0) > 0)
  const owner = new Map<string, string>()
  for (const s of rendered) {
    for (const item of sections[s]) {
      if (!owner.has(item.href)) owner.set(item.href, s)
    }
  }
  // Prefer the home section where it actually holds the item.
  for (const [href, home] of Object.entries(homeSection)) {
    if (owner.has(href) && rendered.includes(home) && sections[home].some(i => i.href === href)) {
      owner.set(href, home)
    }
  }
  const out: Record<string, T[]> = { ...sections }
  for (const s of rendered) {
    out[s] = sections[s].filter(item => owner.get(item.href) === s)
  }
  return out
}
