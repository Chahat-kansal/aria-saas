'use client'
/** TEAM-2 — My papers: first days, paperwork left, and my own signed copies. */
import { Signed, useMyPapers, Welcome } from '@/components/staff-app/Papers'
import { Btn, Card, Note, PageTop, T } from '@/components/staff-app/ui'

export default function PapersPage() {
  const { d, failed, load } = useMyPapers()
  return (
    <div>
      <PageTop title="My papers" sub="Paperwork to finish, and what you have signed" />
      {failed && <Card style={{ marginBottom: 14 }}><Note>Your papers could not be loaded.</Note><Btn kind="plain" style={{ marginTop: 10 }} onClick={() => void load()}>Try again</Btn></Card>}
      {!d ? !failed && <div aria-busy="true" style={{ height: 180, borderRadius: 18, background: T.line }} /> : <>
        {d.paperwork && <Card accent="#d79a3f"><p style={{ margin: 0, fontSize: 15, color: T.ink, lineHeight: 1.5 }}>Your paperwork is not finished.</p><a href={d.paperwork.link} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 48, marginTop: 12, borderRadius: 13, background: T.deep, color: '#fff', fontSize: 15, fontWeight: 600, textDecoration: 'none' }}>Finish it</a></Card>}
        {d.welcome && <Welcome w={d.welcome} onDone={load} />}
        <Signed list={d.signed} />
      </>}
    </div>
  )
}
