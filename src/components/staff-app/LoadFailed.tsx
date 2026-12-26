'use client'
/** TEAM-8 — what a page shows when its own read failed. Never "you have nothing": nobody knows that yet. */
import { useState } from 'react'
import { Btn, Card, PageTop, T } from './ui'

export function LoadFailed({ title, what, again }: { title?: string; what: string; again: () => Promise<unknown> | void }) {
  const [busy, setBusy] = useState(false)
  return <>{title && <PageTop title={title} />}<div role="alert" data-testid="load-failed"><Card>
    <p style={{ margin: 0, fontSize: 15.5, color: T.ink, lineHeight: 1.5 }}><b>Could not load {what}.</b> Check your signal. Nothing has been changed.</p>
    <Btn data-testid="try-again" kind="soft" busy={busy} style={{ marginTop: 12, width: '100%' }} onClick={async () => { setBusy(true); await again(); setBusy(false) }}>Try again</Btn>
  </Card></div></>
}
