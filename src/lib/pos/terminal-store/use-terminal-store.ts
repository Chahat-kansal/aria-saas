'use client'
/**
 * M22 POS-STORE — the one hook the terminal page calls to get its store.
 *
 * One `useReducer` per page: the store calls its dispatch from inside each setter's call stack, so
 * React gives the render the same lane (sync in a click, default after an await) and the same
 * batching that the replaced `useState` setter would have had. See store.ts for why this is not
 * Zustand's `useStore` (useSyncExternalStore), and terminal-store.test.ts for the proof.
 *
 * The store lives in a ref: one per mounted terminal, gone when it unmounts — same lifetime as the
 * useState it replaces.
 */
import { useReducer, useRef } from 'react';
import { createTerminalStore, type TerminalStoreHandle } from './store';

const bump = (n: number) => n + 1;

export function useTerminalStore(): TerminalStoreHandle {
  const [, force] = useReducer(bump, 0);
  const ref = useRef<TerminalStoreHandle | null>(null);
  if (ref.current === null) ref.current = createTerminalStore(force as () => void);
  return ref.current;
}
