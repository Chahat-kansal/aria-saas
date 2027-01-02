'use client'
import { useEffect, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { isMain, searchHelp, topicFor, type Topic } from '@/lib/help/topics'

/**
 * MS-NOTICE (M90-2) — "How does this work?" on each main screen: a short answer, where the setting is, a search over the rest, and support.
 * It is a line at the top of the page, not part of either menu. The full-screen till has no room for it; its help is on the till's home page.
 */
export default function HowItWorks() {
  const path = usePathname() ?? '', [open, setOpen] = useState(false)
  useEffect(() => setOpen(false), [path])
  if (!isMain(path)) return null
  return (
    <div className="how-works" style={{ display: 'flex', justifyContent: 'flex-end', padding: '0 12px' }}>
      {/* The team pages are light unless the owner chose dark (TeamLook). */}
      <style>{'.how-works>button{color:var(--text-secondary,#A8B5A8)}.how-works:has(+[data-team-look="board"])>button{color:#44554B}'}</style>
      <button type="button" aria-haspopup="dialog" data-testid="how-it-works" onClick={() => setOpen(true)} style={{ minHeight: 44, padding: '0 6px', border: 'none', background: 'none', fontSize: 13, fontFamily: 'inherit', textDecoration: 'underline', textUnderlineOffset: 3, cursor: 'pointer' }}>How does this work?</button>
      {open && <Help start={topicFor(path)} onClose={() => setOpen(false)} />}
    </div>
  )
}

function Help({ start, onClose }: { start: Topic | null; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null), router = useRouter(), here = usePathname(), [q, setQ] = useState(''), [topic, setTopic] = useState<Topic | null>(start)
  useEffect(() => { const d = box.current; if (d && !d.open) d.showModal(); return () => d?.close() }, [])
  const found = q.trim() ? searchHelp(q) : null, go = (href: string) => { onClose(); if (href !== here) router.push(href) }
  return (
    <dialog ref={box} aria-label="How does this work?" onCancel={e => { e.preventDefault(); onClose() }} onClick={e => { if (e.target === box.current) onClose() }}
      style={{ width: 'min(480px, calc(100vw - 24px))', maxHeight: 'calc(100dvh - 24px)', overflowY: 'auto', margin: 'auto', padding: 0, border: '1px solid var(--divider, rgba(127,127,127,.3))', borderRadius: 16, background: 'var(--bg-elevated, #16211B)', color: 'var(--text-primary, #E8EDE7)', fontFamily: 'inherit' }}>
      <div style={{ padding: '18px 20px 20px', textAlign: 'left' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
          <h2 style={{ flex: 1, margin: '8px 0 0', fontSize: 20, fontWeight: 700 }}>{found ? 'Help' : topic?.name ?? 'Help'}</h2>
          <button type="button" aria-label="Close" onClick={onClose} style={{ width: 44, height: 44, margin: '-4px -10px 0 0', border: 'none', background: 'none', color: 'inherit', fontSize: 20, cursor: 'pointer' }}>×</button>
        </div>
        {!found && topic && <>
          {topic.how.map(t => <p key={t} style={{ margin: '10px 0 0', fontSize: 15, lineHeight: 1.55 }}>{t}</p>)}
          {topic.setting && <button type="button" onClick={() => go(topic.setting!.href)} style={{ ...row, marginTop: 14 }}><span style={dim}>Where the setting is</span>{topic.setting.say}</button>}
          {topic !== start && !topic.at.includes(here ?? '') && <button type="button" onClick={() => go(topic.at[0])} style={row}>Open {topic.name}</button>}
        </>}
        <input type="search" aria-label="Search the help" placeholder="Search the help, such as refund" value={q} onChange={e => setQ(e.target.value)}
          style={{ width: '100%', boxSizing: 'border-box', minHeight: 46, marginTop: 18, padding: '0 14px', borderRadius: 10, border: '1px solid var(--divider, rgba(127,127,127,.4))', background: 'transparent', color: 'inherit', fontSize: 16, fontFamily: 'inherit' }} />
        {found && <div role="status" style={{ marginTop: 6 }}>
          {found.map(t => <button key={t.name} type="button" onClick={() => { setTopic(t); setQ('') }} style={row}><b style={{ display: 'block' }}>{t.name}</b><span style={dim}>{t.how[0]}</span></button>)}
          {!found.length && <p style={{ margin: '12px 0 0', fontSize: 15, lineHeight: 1.5 }}>Nothing in the help matches that. Write to support and a person will read it.</p>}
        </div>}
        {here !== '/dashboard/support' && <button type="button" onClick={() => go('/dashboard/support')} style={{ ...row, marginTop: 12, borderBottom: 'none' }}>Still stuck? Write to support</button>}
      </div>
    </dialog>
  )
}
const row = { display: 'block', width: '100%', minHeight: 48, padding: '10px 0', border: 'none', borderBottom: '1px solid var(--divider, rgba(127,127,127,.25))', background: 'none', color: 'inherit', fontSize: 15, lineHeight: 1.5, fontWeight: 500, textAlign: 'left', fontFamily: 'inherit', cursor: 'pointer' } as const
const dim = { display: 'block', fontSize: 13, fontWeight: 400, lineHeight: 1.5, color: 'var(--text-secondary, #A8B5A8)' } as const
