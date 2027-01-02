'use client'
import { useCallback, useEffect, useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import { useReader } from '@/lib/query/use-read'
import Link from 'next/link'
import { useOwnerBusiness } from '../OwnerBusinessContext'
import { INK, SUBTEXT, BORDER } from '@/app/owner/theme'
import { AgentCardView, agentBtn } from '@/components/owner-app/agents/AgentCardView'
import type { AgentCard } from '@/lib/aria/agents/card'

interface Pick { id: string; name: string; does: string; when: string; hired: boolean; good_for: string[] }
interface ChatAgent { id: string; name: string; told: string; enabled: boolean; may_change: boolean }
const FOR: Record<string, string> = { cafe: 'cafés', restaurant: 'restaurants', bottle_shop: 'bottle shops' }
const title: React.CSSProperties = { fontWeight: 700, fontSize: 18, color: INK, margin: '28px 0 10px' }
const card: React.CSSProperties = { background: '#fff', border: '1px solid ' + BORDER, borderRadius: 12, padding: 16 }
const grey: React.CSSProperties = { fontSize: 13, color: SUBTEXT, lineHeight: 1.5 }

/** M46 — the agents this shop hired: try one without it doing anything, see what it did, cap its spending, go back to how it was. */
export default function OwnerAgentsPage() {
  const business = useOwnerBusiness()
  const [agents, setAgents] = useState<AgentCard[] | null>(null)
  const [gallery, setGallery] = useState<Pick[]>([]), [chat, setChat] = useState<ChatAgent[] | null>([]), [hiring, setHiring] = useState<string | null>(null)
  const [bad, setBad] = useState<string | null>(null)
  const read = useReader()
  const load = useCallback(async () => {
    try {
      const j = await read<{ agents: AgentCard[]; gallery?: Pick[]; chat_agents: ChatAgent[] | null }>('/api/owner/agents?business_id=' + business.id, { fresh: true })
      setAgents(j.agents); setGallery(j.gallery ?? []); setChat(j.chat_agents); setBad(null)
    } catch (e) { setBad((e as Error).message || 'Your agents could not be read. Check your connection.') }
  }, [business.id, read])
  useEffect(() => { void load() }, [load])
  async function hire(id: string) {
    setHiring(id)
    try {
      const res = await saveFetch('/api/owner/agents', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: business.id, hire: id }) })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error)
      await load()
    } catch (e) { setBad((e as Error).message || 'That did not reach Aria. Check your connection and try again.') }
    setHiring(null)
  }
  return (
    <div style={{ padding: '20px 20px 24px', maxWidth: 640, margin: '0 auto' }}>
      <Link href={'/owner/' + business.slug + '/jobs'} style={{ fontSize: 13, color: SUBTEXT, display: 'inline-block', minHeight: 44, lineHeight: '44px' }}>← Jobs</Link>
      <div style={{ fontWeight: 700, fontSize: 26, color: INK }}>Agents</div>
      <div style={{ fontSize: 14, color: SUBTEXT, marginTop: 4, lineHeight: 1.5 }}>Each one does one job for you. An agent prepares and suggests; it never sends, orders, pays or changes anything by itself.</div>
      {bad && <div role="alert" style={{ fontSize: 14, color: '#b91c1c', marginTop: 16 }}>{bad} <button type="button" onClick={() => void load()} style={{ minHeight: 44, border: 'none', background: 'none', color: INK, textDecoration: 'underline', cursor: 'pointer', fontSize: 14 }}>Try again</button></div>}
      {!agents && !bad && <div style={{ fontSize: 14, color: SUBTEXT, marginTop: 20 }}>Loading your agents.</div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 20 }}>
        {agents?.length === 0 && <div style={{ fontSize: 14, color: SUBTEXT }}>You have not hired an agent yet.</div>}
        {agents?.map(a => <AgentCardView key={a.id} agent={a} businessId={business.id} onChanged={load} />)}
      </div>
      {chat === null && <div style={{ ...grey, marginTop: 12 }}>The agents you described in chat could not be read just now.</div>}
      {chat && chat.length > 0 && <div style={title}>Agents you described in chat</div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {chat?.map(c => (
          <div key={c.id} style={card}>
            <div style={{ fontWeight: 600, fontSize: 15, color: INK, overflowWrap: 'anywhere' }}>{c.name}</div>
            <div style={{ ...grey, overflowWrap: 'anywhere' }}>{c.told}</div>
            <div style={{ ...grey, marginTop: 6 }}>{c.enabled ? 'On. ' : 'Off. '}It shapes how Aria answers you in chat. {c.may_change ? 'It may suggest changes; you approve each one.' : 'It may only look things up.'}</div>
          </div>
        ))}
      </div>
      {gallery.some(g => !g.hired) && <div style={title}>Ready to hire</div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {gallery.filter(g => !g.hired).map(g => (
          <div key={g.id} style={{ ...card, display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 600, fontSize: 15, color: INK }}>{g.name}</div>
              <div style={{ fontSize: 14, color: INK, lineHeight: 1.5 }}>{g.does}</div>
              <div style={grey}>{g.when}. No AI cost.{g.good_for.length < 3 ? ' Made for ' + g.good_for.map(f => FOR[f] ?? f).join(' and ') + '.' : ''}</div>
            </div>
            <button type="button" style={{ ...agentBtn, flexShrink: 0 }} disabled={hiring !== null} aria-label={'Hire ' + g.name} onClick={() => void hire(g.id)}>{hiring === g.id ? 'Hiring' : 'Hire'}</button>
          </div>
        ))}
      </div>
    </div>
  )
}
