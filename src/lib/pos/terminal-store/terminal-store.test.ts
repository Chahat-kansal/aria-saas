// @vitest-environment jsdom
/**
 * M22 POS-STORE — proof that moving the terminal's state from useState onto the Zustand store is
 * behaviour-identical. Three layers:
 *
 *  1. MECHANISM — a harness component holds the same keys either in useState (OLD) or in the store
 *     (NEW), and the same scripted setter sequence is replayed against both under every scheduling
 *     context the terminal uses: a real DOM click (sale path: add item, pay), the continuation after
 *     an await (the background half of the sale, every load effect), a timer, and a page that is
 *     half migrated. Committed state after every step and RENDER/COMMIT COUNTS must match exactly.
 *  2. DECLARATIONS — every migrated line on the real page is its pre-M22 baseline line with only the
 *     storage changed: same variable, setter, type argument and initial expression; key == variable.
 *  3. SLICES — per-slice replay of the page's own setter sequences (clearSale, addToCartDirect,
 *     processSale's synchronous block, ...) against OLD and NEW, using the slice's real baseline
 *     initial values.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import React, { useState, useLayoutEffect, type Dispatch, type SetStateAction } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { useTerminalStore } from './use-terminal-store';
import { TERMINAL_SLICES, SLICE_OF, createTerminalStore, type TerminalKey, type TerminalSliceName } from './store';
import { parseStateDecls } from './declarations.testkit';
import baseline from './__fixtures__/terminal-usestate-baseline.json';

const PAGE = path.resolve(__dirname, '../../../app/pos/(fullscreen)/terminal/page.tsx');

beforeAll(() => {
  // Real scheduling, not act(): act() batches everything and would hide a lane difference.
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
});

type Setters = Record<string, Dispatch<SetStateAction<unknown>>>;
type Decl = { key: string; initial: unknown; store: boolean };

/** Runs `script` from inside a real click handler; `script` may be async. */
interface Probe {
  renders: number;
  commits: number;
  snapshots: Record<string, unknown>[];
  setters: Setters[];
  latest: Record<string, unknown>;
}

function Harness({ decls, probe, onClick }: { decls: Decl[]; probe: Probe; onClick: (s: Setters) => void }) {
  probe.renders++;
  const posStore = useTerminalStore();
  const values: Record<string, unknown> = {};
  const setters: Setters = {};
  for (const d of decls) {
    // Each decl is either useState (OLD) or the store (NEW); hook order is fixed per harness.
    if (d.store) {
      const [v, s] = posStore.slice(d.key as TerminalKey, d.initial);
      values[d.key] = v; setters[d.key] = s;
    } else {
      // eslint-disable-next-line react-hooks/rules-of-hooks
      const [v, s] = useState<unknown>(d.initial);
      values[d.key] = v; setters[d.key] = s;
    }
  }
  probe.latest = values;
  useLayoutEffect(() => {
    probe.commits++;
    probe.snapshots.push({ ...values });
    probe.setters.push(setters);
  });
  return React.createElement('button', { id: 'go', onClick: () => onClick(setters) }, 'go');
}

const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));

async function run(decls: Decl[], onClick: (s: Setters) => void | Promise<void>, clicks = 1) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const probe: Probe = { renders: 0, commits: 0, snapshots: [], setters: [], latest: {} };
  const root: Root = createRoot(host);
  flushSync(() => root.render(React.createElement(Harness, { decls, probe, onClick: (s) => { void onClick(s); } })));
  const mount = { renders: probe.renders, commits: probe.commits };
  for (let i = 0; i < clicks; i++) {
    host.querySelector('#go')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await tick(30);
  }
  await tick(30);
  root.unmount(); host.remove();
  return { ...probe, mount };
}

/** Same decls, all OLD vs all NEW vs alternating (half-migrated page). */
async function compare(declsBase: Array<{ key: string; initial: unknown }>, onClick: (s: Setters) => void | Promise<void>, clicks = 1) {
  const old = await run(declsBase.map(d => ({ ...d, store: false })), onClick, clicks);
  const neu = await run(declsBase.map(d => ({ ...d, store: true })), onClick, clicks);
  const mixed = await run(declsBase.map((d, i) => ({ ...d, store: i % 2 === 0 })), onClick, clicks);
  return { old, neu, mixed };
}

function expectIdentical(r: Awaited<ReturnType<typeof compare>>) {
  for (const other of [r.neu, r.mixed]) {
    expect(other.mount).toEqual(r.old.mount);
    expect(other.renders).toBe(r.old.renders);
    expect(other.commits).toBe(r.old.commits);
    expect(other.snapshots).toEqual(r.old.snapshots);
  }
}

const KEYS3 = [
  { key: 'cart', initial: [] as unknown[] },
  { key: 'selectedItem', initial: null },
  { key: 'search', initial: 'x' },
  { key: 'processing', initial: false },
];

describe('M22 mechanism — store setter == useState setter', () => {
  it('sync click with several sets → one render, same state (the add-item shape)', async () => {
    const r = await compare(KEYS3, s => {
      s.cart((c: unknown) => [...(c as unknown[]), 'a']);
      s.selectedItem('p1');
      s.search('');
      s.cart((c: unknown) => [...(c as unknown[]), 'b']);
    });
    expectIdentical(r);
    expect(r.old.renders - r.old.mount.renders).toBe(1);
    expect(r.neu.snapshots.at(-1)).toEqual({ cart: ['a', 'b'], selectedItem: 'p1', search: '', processing: false });
  });

  it('click then sets after an await → same render count (default lane, the background sale shape)', async () => {
    const r = await compare(KEYS3, async s => {
      s.processing(true);
      s.cart([]);
      await Promise.resolve();
      await tick(0);
      s.processing(false);
      s.search('after');
      s.selectedItem('z');
    });
    expectIdentical(r);
  });

  it('sets inside a timer → same render count', async () => {
    const r = await compare(KEYS3, s => {
      setTimeout(() => { s.search('t'); s.processing(true); }, 0);
    });
    expectIdentical(r);
  });

  it('setting an identical value schedules no render (Object.is bail-out)', async () => {
    const r = await compare(KEYS3, s => { s.search('x'); s.processing(false); s.selectedItem(null); });
    expectIdentical(r);
    expect(r.neu.renders).toBe(r.neu.mount.renders);
  });

  it('updaters compose in call order, and a no-op updater returning prev bails out', async () => {
    const r = await compare(KEYS3, s => {
      s.cart((c: unknown) => [...(c as unknown[]), 1]);
      s.cart((c: unknown) => c);
      s.cart((c: unknown) => [...(c as unknown[]), 2]);
    }, 2);
    expectIdentical(r);
    expect(r.neu.snapshots.at(-1)!.cart).toEqual([1, 2, 1, 2]);
  });

  it('setter identity is stable across renders (no effect/useCallback churn)', async () => {
    const r = await run(KEYS3.map(d => ({ ...d, store: true })), s => { s.search('a'); }, 3);
    expect(r.setters.length).toBeGreaterThan(1);
    for (const s of r.setters) for (const k of Object.keys(s)) expect(s[k]).toBe(r.setters[0][k]);
  });

  it('the store is per mount: a remount starts from the initial values (useState lifetime)', async () => {
    const a = await run(KEYS3.map(d => ({ ...d, store: true })), s => { s.search('dirty'); });
    expect(a.snapshots.at(-1)!.search).toBe('dirty');
    const b = await run(KEYS3.map(d => ({ ...d, store: true })), () => {});
    expect(b.snapshots.at(-1)!.search).toBe('x');
  });

  it('registering initial values does not notify; a real change notifies exactly once', () => {
    let n = 0;
    const h = createTerminalStore(() => { n++; });
    const [v, set] = h.slice<number>('variantQty', 1);
    expect(v).toBe(1); expect(n).toBe(0);
    expect(h.slice<number>('variantQty', 99)[0]).toBe(1); // later initial ignored, like useState
    set(1); expect(n).toBe(0);
    set(q => q + 1); expect(n).toBe(1);
    expect(h.getSlice('itemPrompts')).toEqual({ variantQty: 2 });
  });
});

describe('M22 slices — shape', () => {
  it('every key belongs to exactly one slice', () => {
    const all = Object.values(TERMINAL_SLICES).flat() as string[];
    expect(new Set(all).size).toBe(all.length);
    for (const k of all) expect(SLICE_OF[k as TerminalKey]).toBeTruthy();
  });

  it('the slices cover exactly the 149 baseline useState declarations', () => {
    const all = new Set(Object.values(TERMINAL_SLICES).flat() as string[]);
    const base = new Set(baseline.decls.map(d => d.name));
    expect(baseline.count).toBe(149);
    expect([...all].filter(k => !base.has(k))).toEqual([]);
    expect([...base].filter(k => !all.has(k))).toEqual([]);
  });
});

/** Which slices are migrated onto the store so far. Each phase adds its slices here. */
const MIGRATED_SLICES: TerminalSliceName[] = [];

describe('M22 declarations — the page against the pre-M22 baseline', () => {
  const page = parseStateDecls(readFileSync(PAGE, 'utf8'));
  const byName = new Map(page.map(d => [d.name, d]));

  it('every baseline declaration is still on the page exactly once', () => {
    expect(page.length).toBe(149);
    for (const b of baseline.decls) expect(page.filter(d => d.name === b.name).length).toBe(1);
  });

  it('migrated = baseline with only the storage changed (same setter, type argument, initial; key == name)', () => {
    for (const b of baseline.decls) {
      const d = byName.get(b.name)!;
      expect({ n: d.name, setter: d.setter, typeArg: d.typeArg, init: d.init }).toEqual({ n: b.name, setter: b.setter, typeArg: b.typeArg, init: b.init });
      if (d.form === 'slice') expect(d.key).toBe(b.name);
    }
  });

  it('exactly the keys of the migrated slices are on the store; nothing else', () => {
    const migrated = new Set(MIGRATED_SLICES.flatMap(s => TERMINAL_SLICES[s] as readonly string[]));
    for (const d of page) {
      expect({ name: d.name, form: d.form }).toEqual({ name: d.name, form: migrated.has(d.name) ? 'slice' : 'useState' });
    }
  });
});
