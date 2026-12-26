import type { ReactNode } from 'react'
import { cookies } from 'next/headers'
import StaffShell from '@/app/staff/StaffShell'
import { canRead } from '@/lib/staff/first-answer'
import { FIRST_MARK, LANG_COOKIE } from '@/lib/staff/first-path'
import { readLang } from '@/lib/staff/portal-lang'
import { tableOf } from '@/lib/staff/portal-words'
import { firstScript } from '@/lib/staff/portal-words-load'

/**
 * TEAM-8 — the very first open of Home (lib/staff/first-path.ts). The address the person sees is /staff/portal. It is made for one person, on every request, and kept nowhere:
 * Next sends every page made this way with "private, no-cache, no-store".
 */
export const dynamic = 'force-dynamic'
// Not from staff/layout: that one brings the sign-in client with it (login-client.ts).
export { metadata, viewport } from '../staff/head'

export default function FirstLayout({ children }: { children: ReactNode }) {
  const all = cookies().getAll(), lang = readLang(all.find(c => c.name === LANG_COOKIE)?.value)
  return <>
    <script {...{ [FIRST_MARK]: '' }} dangerouslySetInnerHTML={{ __html: firstScript(lang) }} />
    <StaffShell first={{ lang, words: lang === 'en' ? null : tableOf(lang), show: canRead(all) }}>{children}</StaffShell>
  </>
}
