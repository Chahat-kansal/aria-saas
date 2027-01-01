/** MS-OFF-SWITCH — is this member's spending on hold, from the loyalty settings the till already has (api/pos/loyalty/config `held`)? No request, so it works offline. Client-safe. */
export const heldAtTill = (config: unknown, customerId: string): boolean => { const held = (config as { held?: unknown } | null | undefined)?.held; return Array.isArray(held) && held.includes(customerId) }
