'use client'
import { useState, type ReactNode } from 'react'
import { T, Chip } from './ui'
import ChatsTab, { type ChatsExtras } from './ChatsTab'
import SettingsTab from './SettingsTab'

// INBOX-1 — the customer messaging workspace. Each phase registers its tab here.

export interface InboxTab { key: string; label: string; render: () => ReactNode }

export default function InboxApp({ extraTabs = [], chatsExtras }: { extraTabs?: InboxTab[]; chatsExtras?: ChatsExtras }) {
  const tabs: InboxTab[] = [
    { key: 'chats', label: 'Conversations', render: () => <ChatsTab extras={chatsExtras} /> },
    ...extraTabs,
    { key: 'settings', label: 'Settings', render: () => <SettingsTab /> },
  ]
  const [tab, setTab] = useState('chats')
  const cur = tabs.find(t => t.key === tab) ?? tabs[0]
  return (
    <div className="m-pad" style={{ minHeight: '100vh', background: T.bg, color: T.ink, fontFamily: T.font, padding: '16px 14px 48px' }}>
      <div style={{ maxWidth: 1180, margin: '0 auto' }}>
        <h1 style={{ fontSize: 26, fontWeight: 800, margin: '0 0 2px', fontFamily: T.serif, fontStyle: 'italic' }}>Messages</h1>
        <p style={{ fontSize: 13, color: T.soft, margin: '0 0 12px' }}>SMS, email, WhatsApp and your website chat — one inbox, linked to your customers and your live menu and stock.</p>
        <div role="tablist" className="m-tab-scroll" style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 10 }}>
          {tabs.map(t => <Chip key={t.key} active={t.key === cur.key} onClick={() => setTab(t.key)}>{t.label}</Chip>)}
        </div>
        {cur.render()}
      </div>
    </div>
  )
}
