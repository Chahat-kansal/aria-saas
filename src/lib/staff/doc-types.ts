/** TEAM-1 — the certificates Australian cafes, bottle shops and restaurants are asked for. Client-safe. */
export const DOC_TYPES = { rsa: 'RSA', food_safety: 'Food safety', first_aid: 'First aid', working_with_children: 'Working with children', drivers_licence: "Driver's licence", other: 'Other' } as const
export type DocType = keyof typeof DOC_TYPES
