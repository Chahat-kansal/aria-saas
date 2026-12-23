/**
 * TEST ONLY. Stands in for team-actor's gates in a route test that is about something else (a write error, a scope, a time)
 * and whose small database has no `businesses` table: whoever the test signs in is the owner of the business its getBid gives.
 * Who may actually pass is tested with the real gate in team3-lock.test.ts and team3-permissions.test.ts.
 */
import { NextResponse } from 'next/server'

export async function ownerGates(actual: () => Promise<unknown>): Promise<Record<string, unknown>> {
  const real = await actual() as Record<string, unknown> & { ownerActor: (u: string, b: string) => unknown }
  const gate = async () => {
    const db = (await import('@/lib/supabase-server')).createServerSupabaseClient(), { data: { user } } = await db.auth.getUser()
    if (!user) return { denied: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) }
    const bid = await (await import('@/lib/auth/get-bid')).getBid(db, user.id)
    if (!bid) return { denied: NextResponse.json({ error: 'No business' }, { status: 400 }) }
    return { actor: real.ownerActor(user.id, bid), user, bid, db }
  }
  return { ...real, ownerRoute: gate, routeGate: gate, teamGate: gate }
}
