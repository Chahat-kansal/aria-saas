import Link from 'next/link'
import type { RuleOrigin } from '@/lib/aria/rule-origin'

/** S1-2 — one line under a house rule: the chat it came from, or how else it got there. */
export default function RuleOriginLine({ o, color }: { o: RuleOrigin | null | undefined; color: string }) {
  if (!o) return null
  const d = new Date(o.at), day = Number.isNaN(d.getTime()) ? '' : ' on ' + d.toLocaleDateString('en-AU', { day: 'numeric', month: 'numeric', year: 'numeric' })
  return <p style={{ margin: '4px 0 0', fontSize: 13, lineHeight: 1.5, color, overflowWrap: 'anywhere' }}>{
    o.kind === 'chat' ? o.conversation_id ? <>From your chat <Link href={'/dashboard/ask-aria?c=' + encodeURIComponent(o.conversation_id)} style={{ color: 'inherit', textDecoration: 'underline' }}>{o.title?.trim() || 'with Aria'}</Link>{day}.</> : o.other ? `From another person’s chat with Aria${day}.` : `From a chat you have since deleted${day ? ',' + day.slice(3) : ''}.`
      : o.kind === 'setup' ? `From your answers when you set up${day}.` : o.kind === 'noticed' ? `Aria suggested it${day}, and you said yes.` : o.kind === 'records' ? `Aria saw it in your records${day}.` : o.kind === 'result' ? `From how something turned out${day}.` : `You typed it in${day}.`
  }</p>
}
