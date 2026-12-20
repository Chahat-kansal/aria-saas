/**
 * PARITY-FEAT-1 — a chainable Supabase fake for route tests. Every builder call is recorded WITH its
 * arguments, so a test can assert the business_id door (`eq('business_id', …)`), the incognito
 * filter, and exactly what was written. Awaiting the chain (or .single/.maybeSingle) resolves to
 * `resolver(call)`. Test-only; imported by *.test.ts files and nothing else.
 */
export interface Op { name: string; args: unknown[] }
export interface Call { table: string; ops: Op[] }
export type Result = { data: unknown; error: { message: string; code?: string } | null; count?: number | null }

export function makeRecordingSupabase(resolver: (c: Call) => Result) {
  const calls: Call[] = []
  const chain = (call: Call) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const p: any = new Proxy({}, {
      get(_t, k) {
        if (k === 'then') return (a: (v: Result) => unknown, b?: (e: unknown) => unknown) => Promise.resolve().then(() => resolver(call)).then(a, b)
        return (...args: unknown[]) => {
          call.ops.push({ name: String(k), args })
          if (k === 'single' || k === 'maybeSingle') return Promise.resolve().then(() => resolver(call))
          return p
        }
      },
    })
    return p
  }
  const client = {
    from: (table: string) => { const c: Call = { table, ops: [] }; calls.push(c); return chain(c) },
    storage: {
      from: (bucket: string) => {
        const c: Call = { table: 'storage:' + bucket, ops: [] }
        calls.push(c)
        return chain(c)
      },
    },
    rpc: (fn: string, args?: unknown) => { const c: Call = { table: 'rpc:' + fn, ops: [{ name: 'rpc', args: [args] }] }; calls.push(c); return chain(c) },
  }
  return { client, calls }
}

export const has = (c: Call, name: string, ...args: unknown[]) =>
  c.ops.some(o => o.name === name && args.every((a, i) => JSON.stringify(o.args[i]) === JSON.stringify(a)))
export const op = (c: Call, name: string) => c.ops.find(o => o.name === name)
export const writeOf = (c: Call) => c.ops.find(o => ['insert', 'update', 'upsert', 'delete'].includes(o.name))
