/** The one line supabase-fresh.ts needs from slow-lane.ts, kept apart so that file stays free of Node-only imports. */
export const laneHook: { take: () => Promise<() => void> | null } = { take: () => null }
