'use client'
import { useEffect, useRef } from 'react'
import { lockPreviewHtml } from '@/lib/artifacts/preview'

/**
 * PARITY-8 P5 (C13/C14) — hosts a mini-app and is its ONLY way to save.
 *
 * The app runs in an iframe whose sandbox grants scripts only — never the same-origin token — so it
 * has an opaque origin (no cookies, no access to this page), under the no-network CSP. It posts {aria:'mini-app-kv', id, op,
 * payload}; this component accepts a message only when it comes from THIS iframe's window, allows only
 * `list` and `put`, and forwards them to /api/aria/mini-apps/<appId>/kv — scoped server-side to the
 * signed-in owner's business and this app id. Replies go back to the same window.
 */
export function ToolAppFrame({ appId, html, height = 640, title }: { appId: string; html: string; height?: number; title: string }) {
  const ref = useRef<HTMLIFrameElement | null>(null)

  useEffect(() => {
    async function onMessage(ev: MessageEvent) {
      const win = ref.current?.contentWindow
      if (!win || ev.source !== win) return
      const d = ev.data as { aria?: unknown; id?: unknown; op?: unknown; payload?: unknown } | null
      if (!d || d.aria !== 'mini-app-kv' || typeof d.id !== 'string' || d.id.length > 80) return
      const reply = (ok: boolean, data?: unknown, error?: string) => win.postMessage({ aria: 'mini-app-kv-reply', id: d.id, ok, data, error }, '*')
      const base = '/api/aria/mini-apps/' + encodeURIComponent(appId) + '/kv'
      try {
        if (d.op === 'list') {
          const r = await fetch(base, { cache: 'no-store' })
          const j = await r.json().catch(() => ({})) as { entries?: unknown; error?: string }
          return r.ok ? reply(true, { entries: j.entries ?? [] }) : reply(false, null, j.error ?? 'Could not load saved entries')
        }
        if (d.op === 'put') {
          const p = (d.payload ?? {}) as { key?: unknown; value?: unknown }
          const r = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'put', key: p.key, value: p.value }) })
          const j = await r.json().catch(() => ({})) as { entry?: unknown; error?: string }
          return r.ok ? reply(true, { entry: j.entry }) : reply(false, null, j.error ?? 'Not saved')
        }
        reply(false, null, 'Not allowed')
      } catch (e) { reply(false, null, (e as Error).message) }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [appId])

  return (
    <iframe
      ref={ref}
      title={title}
      srcDoc={lockPreviewHtml(html, true)}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      className="w-full block"
      style={{ height, border: 'none', background: '#FBFAF6' }}
    />
  )
}
