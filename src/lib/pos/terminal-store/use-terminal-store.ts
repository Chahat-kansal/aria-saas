'use client'
/**
 * M22 POS-STORE — the one hook the terminal page calls to get its store.
 *
 * One `useReducer` per page: the store calls its dispatch from inside each setter's call stack, so
 * React gives the render the same lane (sync in a click, default after an await) and the same
 * batching that the replaced `useState` setter would have had. See store.ts for why this is not
 * Zustand's `useStore` (useSyncExternalStore), and terminal-store.test.ts for the proof.
 *
 * The reducer runs at render time and keeps the SAME version number when no key differs from what
 * the last committed render read — so React renders, sees no hook state changed, and bails out without a
 * commit. That is useState's own rule for a batch that nets to no change (set A→B→A), and it is
 * what keeps commit counts identical, not just render counts.
 *
 * The store lives in a ref: one per mounted terminal, gone when it unmounts — same lifetime as the
 * useState it replaces.
 */
import { useInsertionEffect, useReducer, useRef } from 'react';
import { createTerminalStore, type TerminalStoreHandle } from './store';

export function useTerminalStore(): TerminalStoreHandle {
  const ref = useRef<TerminalStoreHandle | null>(null);
  const [, force] = useReducer(
    (version: number) => (ref.current !== null && ref.current.changedSinceCommit() ? version + 1 : version),
    0,
  );
  if (ref.current === null) ref.current = createTerminalStore(force as () => void);
  ref.current.markRendered();
  const handle = ref.current;
  // No deps: runs on every commit of the page, before any layout effect can set state again.
  useInsertionEffect(() => { handle.markCommitted(); });
  return handle;
}
