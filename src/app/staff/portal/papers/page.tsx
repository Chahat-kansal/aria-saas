'use client'
/** TEAM-2 — My papers: first days, paperwork left, and my own signed copies. */
import { Signed, useMyPapers, Welcome } from '@/components/staff-app/Papers'
import { Card, Failed, fs, LinkBtn, PageTop, Skeleton, T } from '@/components/staff-app/ui'

export default function PapersPage() {
  const { d, failed, load } = useMyPapers()
  return (
    <div>
      <PageTop title="My papers" sub="Paperwork to finish, and what you have signed" />
      {failed && <div style={{ marginBottom: 14 }}><Failed what="Your papers" onTry={() => void load()} /></div>}
      {!d ? !failed && <Skeleton blocks={[120, 180]} /> : <>
        {d.paperwork && <Card accent={T.amber}><p style={{ margin: 0, fontSize: fs(15), color: T.ink, lineHeight: 1.5 }}>Your paperwork is not finished.</p><LinkBtn href={d.paperwork.link} style={{ width: '100%', marginTop: 12 }}>Finish it</LinkBtn></Card>}
        {d.welcome && <Welcome w={d.welcome} onDone={load} />}
        <Signed list={d.signed} />
      </>}
    </div>
  )
}
