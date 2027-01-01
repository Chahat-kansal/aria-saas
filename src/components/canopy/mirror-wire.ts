'use client'
import { supabase } from '@/lib/supabase'
import { cut, joiner, openKey, seal, unseal, type Channel, type FromEye, type FromShop, type Side } from '@/lib/canopy/mirror'

/** One sealed channel. Messages leave one after another, in order; a big one goes in pieces with a breath between. */
export async function wire<In extends FromShop | FromEye>(c: Channel, me: Side, hear: (m: In) => void, state: (joined: boolean) => void) {
  const key = await openKey(c.key), join = joiner(), other: Side = me === 'shop' ? 'eye' : 'shop'
  let joined = false, shut = false, line = Promise.resolve(), inbox = Promise.resolve(), waiting = 0
  const ch = supabase.channel(c.topic, { config: { broadcast: { self: false, ack: false } } })
  ch.on('broadcast', { event: other }, ({ payload }: { payload: unknown }) => {
    const whole = join(payload); if (!whole) return
    inbox = inbox.then(async () => { const m = await unseal<In>(key, other, whole); if (m && !shut) hear(m) }) // opened in the order they came
  }).subscribe((s: string) => { joined = s === 'SUBSCRIBED'; if (!shut) state(joined) })
  const say = (m: FromShop | FromEye) => {
    waiting++
    line = line.then(async () => {
      if (!joined || shut) return
      const parts = cut(await seal(key, me, m), Math.random().toString(36).slice(2, 10))
      for (const p of parts) { if (shut) return; await ch.send({ type: 'broadcast', event: me, payload: p }); if (parts.length > 1) await new Promise(r => setTimeout(r, 60)) }
    }).catch(() => { /* the other side notices the gap and asks again */ }).finally(() => { waiting-- })
    return line
  }
  return { say, behind: () => waiting, close: () => { shut = true; void supabase.removeChannel(ch) } }
}
export type Wire = Awaited<ReturnType<typeof wire>>
