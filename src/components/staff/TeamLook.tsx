'use client'
/** TEAM-7 — the one switch for how the Team section looks. Light "Board" unless the owner chose the dark roster; the colours are in lib/staff/schedule-look.ts. */
import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { keptLook, LOOK_KEY, leavesRoom, roomCss, teamCss, type Look } from '@/lib/staff/schedule-look'

const CSS = teamCss() + roomCss()
// Before the first paint, so the wrong colours are never seen. (The server has no layout to run, and React says so if asked.)
const useBeforePaint = typeof window === 'undefined' ? useEffect : useLayoutEffect

export default function TeamLook({ children }: { children: ReactNode }) {
  const path = usePathname(), [look, setLook] = useState<Look>('board')
  useBeforePaint(() => { setLook(keptLook()) }, [path])
  // Another tab changed it.
  useEffect(() => { const f = (e: StorageEvent) => { if (e.key === LOOK_KEY || e.key === null) setLook(keptLook()) }; window.addEventListener('storage', f); return () => window.removeEventListener('storage', f) }, [])
  // The roster's own menu changed it: it writes the choice while the press is handled, and this hears the same press just after.
  return <div data-own data-team-look={look} {...(leavesRoom(path ?? '') ? { 'data-team-room': '' } : {})} onClick={() => setLook(keptLook())}><style dangerouslySetInnerHTML={{ __html: CSS }} />{children}</div>
}
