import type { Metadata } from 'next'
import WhoFeed from '@/components/aria/WhoFeed'
import { PAGE_TITLES } from '@/lib/ui/page-titles'

export const metadata: Metadata = { title: PAGE_TITLES['/dashboard/agents/now'] }

/** G3 — who is doing what: Aria, each agent, and the team. */
export default function Page() {
  return (
    <main className="p-6 m-pad" style={{ maxWidth: 760, color: 'var(--text-primary, #E8EDE7)' }}>
      <h1 style={{ margin: '0 0 4px', fontSize: 24, fontWeight: 500 }}>Who is doing what</h1>
      <p style={{ margin: '0 0 20px', fontSize: 15, lineHeight: 1.5, color: 'var(--text-secondary, #A8B5A8)' }}>Aria, her agents and your team, right now.</p>
      <WhoFeed />
    </main>
  )
}
