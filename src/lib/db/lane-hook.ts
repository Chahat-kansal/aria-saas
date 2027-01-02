/** The one line supabase-fresh.ts needs from slow-lane.ts, kept apart so that file stays free of Node-only imports. */
export const laneHook: {
  take: () => Promise<() => void> | null
  /** M46 — set by lib/aria/agents/job-scope.ts. Sees every write; an answer given here means the write is never sent. */
  write: (url: string, init: RequestInit) => Response | null
} = { take: () => null, write: () => null }
