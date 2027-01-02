'use client'
import DailyMinute from '@/components/aria/DailyMinute'
import StandingOffer from '@/components/aria/StandingOffer'
import Disagreements from '@/components/aria/Disagreements'
import ApprovalsList from '@/components/aria/ApprovalsList'
import { askAboutText } from '@/lib/aria/approvals-shared'

/** GAPS-1 (K11) — everything waiting on you, in one place. */
export default function ApprovalsPage() {
  return (
    <main className="p-6 m-pad" style={{ maxWidth: 760, color: 'var(--text-primary, #E8EDE7)' }}>
      <h1 style={{ margin: '0 0 4px', fontSize: 24, fontWeight: 500 }}>Waiting on you</h1>
      <p style={{ margin: '0 0 20px', fontSize: 14, lineHeight: 1.5, color: 'var(--text-secondary, #A8B5A8)' }}>
        Everything Aria has asked you to decide. <a href="/owner?to=autopilot" style={{ color: 'inherit' }}>Rules &amp; alerts</a>{" "}&middot; <a href="/dashboard/approvals/after" style={{ color: 'inherit' }}>After you said yes</a>
      </p>
      <div style={{ marginBottom: 20 }}><DailyMinute /></div>
      <Disagreements />
      <ApprovalsList onAsk={a => { window.location.href = '/dashboard/ask-aria?q=' + encodeURIComponent(askAboutText(a)) }} />
      <div style={{ marginTop: 24 }}><StandingOffer /></div>
    </main>
  )
}
