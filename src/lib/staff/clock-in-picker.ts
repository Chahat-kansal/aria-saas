// FIX-ROUND-4B Phase 3 — phone audit row 27: Staff › Clock in/out was a free-text "Your name" box.
// It is now a picker built from the business's active staff list.
//
// CLOCK-IN SEMANTICS ARE UNCHANGED. The widget still POSTs `{ staff_name }` to /api/pos/timesheets,
// and that route resolves the person by an exact, case-insensitive match on
// `${first_name} ${last_name}`.trim() among ACTIVE staff_members (route.ts, INTEL-COMPUTE-1). So each
// option's VALUE is exactly that string — the same text a correctly typed name produced — and the
// row written (staff_id, staff_member_id, staff_name, pay rate) is identical. The label may show a
// preferred name; the value never does.

export interface PickerMember {
  first_name: string | null
  last_name: string | null
  preferred_name?: string | null
  position?: string | null
  status?: string | null
}

export interface PickerOption { value: string; label: string }

/** The exact string /api/pos/timesheets matches on. */
export function clockInName(m: PickerMember): string {
  return `${m.first_name ?? ''} ${m.last_name ?? ''}`.trim()
}

export function clockInOptions(members: PickerMember[]): PickerOption[] {
  const seen = new Set<string>()
  const out: PickerOption[] = []
  for (const m of members) {
    if (m.status && m.status !== 'active') continue
    const value = clockInName(m)
    if (!value || seen.has(value.toLowerCase())) continue
    seen.add(value.toLowerCase())
    const pref = m.preferred_name?.trim()
    const shown = pref && pref.toLowerCase() !== value.toLowerCase() ? `${pref} (${value})` : value
    out.push({ value, label: m.position ? `${shown} — ${m.position}` : shown })
  }
  return out.sort((a, b) => a.label.localeCompare(b.label))
}
