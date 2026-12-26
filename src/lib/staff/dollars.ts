/** TEAM-8 — money as it is written everywhere a staff member sees it: $4,746.85. Whole cents in. */
export const dollars = (cents: number): string => { const c = Math.round(Number(cents) || 0), [whole, part] = (Math.abs(c) / 100).toFixed(2).split('.'); return `${c < 0 ? '-' : ''}$${whole.replace(/\B(?=(\d{3})+$)/g, ',')}.${part}` }
