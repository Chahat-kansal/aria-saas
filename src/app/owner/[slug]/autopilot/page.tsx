'use client'
import Link from 'next/link'
import { useOwnerBusiness } from '../OwnerBusinessContext'
import { INK, SUBTEXT } from '@/app/owner/theme'
import { RulesPanel } from '@/components/owner-app/proactive/RulesPanel'
import { ChannelsPanel } from '@/components/owner-app/proactive/ChannelsPanel'
import { RecapPanel } from '@/components/owner-app/proactive/RecapPanel'

/** PARITY-12 — "Rules & alerts": how far Aria may go, and how it reaches you. */
export default function OwnerAutopilotPage() {
  const business = useOwnerBusiness()
  return (
    <div style={{ padding: '20px 20px 24px', maxWidth: 640, margin: '0 auto' }}>
      <Link href={'/owner/' + business.slug + '/jobs'} style={{ fontSize: 13, color: SUBTEXT, display: 'inline-block', minHeight: 44, lineHeight: '44px' }}>← Jobs</Link>
      <div style={{ fontWeight: 700, fontSize: 26, color: INK }}>Rules &amp; alerts</div>
      <RulesPanel />
      <ChannelsPanel />
      <RecapPanel />
    </div>
  )
}
