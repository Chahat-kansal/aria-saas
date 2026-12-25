'use client'
import { useOnDataChanged, useReader } from '@/lib/query/use-read'
import { saveFetch } from '@/lib/api/save-fetch'
import { useCallback, useEffect, useState } from 'react'
import { useBusinessContext } from '@/components/providers/BusinessProvider'
import { POS_PERMISSIONS, PERMISSION_LABELS, ROLE_DEFAULTS, type PosPermissionKey } from '@/lib/pos-permissions'

type PosUser = {
  id: string
  business_id: string
  name: string
  role: string
  permissions: Partial<Record<PosPermissionKey, boolean>>
  manager_pin: string | null
  is_active: boolean
  last_login_at: string | null
  created_at: string
}

const ROLE_COLOR: Record<string, string> = {
  owner: 'bg-[var(--team-accent-soft,rgba(168,85,247,0.2))] text-[color:var(--team-accent,#d8b4fe)]',
  manager: 'bg-[var(--team-up,rgba(59,130,246,0.2))] text-[color:var(--team-accent,#93c5fd)]',
  supervisor: 'bg-[var(--team-up,rgba(99,102,241,0.2))] text-[color:var(--team-accent,#a5b4fc)]',
  cashier: 'bg-[var(--team-accent-soft,rgba(16,185,129,0.2))] text-[color:var(--team-ok,#6ee7b7)]',
}

export default function PosUsersPage() {
  const { business } = useBusinessContext()
  const [users, setUsers] = useState<PosUser[]>([])
  const [loading, setLoading] = useState(true)
  const [expanded, setExpanded] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Record<string, { permissions: Record<string, boolean>; manager_pin: string }>>({})
  const [saving, setSaving] = useState<string | null>(null)
  const [saveMsg, setSaveMsg] = useState<Record<string, string>>({})

  const read = useReader()
  const load = useCallback(async () => {
    if (!business?.id) return
    try { setUsers((await read<{ users?: PosUser[] }>(`/api/pos/users?business_id=${business.id}`, { what: 'your till logins' })).users ?? []) } catch { /* said as a toast */ }
    setLoading(false)
  }, [business?.id, read])

  useEffect(() => { void load() }, [load])
  useOnDataChanged(() => void load())

  function getDraft(u: PosUser) {
    return drafts[u.id] ?? {
      permissions: { ...u.permissions },
      manager_pin: u.manager_pin ?? '',
    }
  }

  function setPermFlag(userId: string, key: PosPermissionKey, value: boolean) {
    setDrafts(prev => ({
      ...prev,
      [userId]: {
        ...getDraftById(userId, prev),
        permissions: { ...getDraftById(userId, prev).permissions, [key]: value },
      },
    }))
  }

  function getDraftById(userId: string, prev: typeof drafts) {
    const u = users.find(x => x.id === userId)
    return prev[userId] ?? { permissions: { ...(u?.permissions ?? {}) }, manager_pin: u?.manager_pin ?? '' }
  }

  function applyRoleDefaults(u: PosUser) {
    const defaults = ROLE_DEFAULTS[u.role] ?? ROLE_DEFAULTS.cashier
    setDrafts(prev => ({
      ...prev,
      [u.id]: { ...getDraftById(u.id, prev), permissions: { ...defaults } as Record<string, boolean> },
    }))
  }

  async function save(u: PosUser) {
    if (!business?.id) return
    const draft = getDraft(u)
    setSaving(u.id)
    setSaveMsg(prev => ({ ...prev, [u.id]: '' }))
    const r = await saveFetch(`/api/pos/users/${u.id}`, {
      inline: true,
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        business_id: business.id,
        permissions: draft.permissions,
        manager_pin: draft.manager_pin || null,
      }),
    })
    const j = await r.json()
    setSaving(null)
    if (r.ok) {
      setSaveMsg(prev => ({ ...prev, [u.id]: 'Saved' }))
      await load()
      setTimeout(() => setSaveMsg(prev => ({ ...prev, [u.id]: '' })), 2000)
    } else {
      setSaveMsg(prev => ({ ...prev, [u.id]: j.error ?? 'Failed' }))
    }
  }

  const permKeys = Object.keys(POS_PERMISSIONS) as PosPermissionKey[]

  return (
    <div className="p-6 max-w-5xl space-y-6" style={{ color: 'var(--text-primary, #E8EDE7)' }}>
      <header>
        <h1 className="text-2xl font-medium">POS Users &amp; Permissions</h1>
        <p className="text-sm mt-1" style={{ color: 'var(--text-secondary, #A8B5A8)' }}>
          Manage granular permissions and manager PIN overrides for each POS staff member.
        </p>
        <p className="text-sm mt-1"><a href="/pos/settings/users" style={{ color: 'var(--team-accent, #7FB897)', display: 'inline-flex', alignItems: 'center', minHeight: 44 }}>Add or remove a till login</a></p>
      </header>

      {loading ? (
        <p className="text-sm py-8" style={{ color: 'var(--text-secondary)' }}>Loading…</p>
      ) : users.length === 0 ? (
        <p className="text-sm py-8" style={{ color: 'var(--text-secondary)' }}>No POS users found for this business.</p>
      ) : (
        <div className="space-y-3">
          {users.map(u => {
            const draft = getDraft(u)
            const isExpanded = expanded === u.id
            const isManagerOrOwner = ['owner', 'manager'].includes(u.role)
            return (
              <div key={u.id} className="rounded-xl overflow-hidden" style={{ border: '1px solid var(--divider, rgba(232,237,231,0.08))' }}>
                {/* Header row */}
                <button
                  onClick={() => setExpanded(isExpanded ? null : u.id)}
                  className="w-full flex items-center justify-between px-5 py-4 text-left"
                  style={{ background: 'var(--bg-elevated, #1A2620)' }}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full flex items-center justify-center text-[color:var(--team-on-accent,#fff)] text-sm font-medium"
                      style={{ background: 'var(--team-accent, #2D5240)' }}>
                      {u.name[0]?.toUpperCase()}
                    </div>
                    <div>
                      <div className="font-medium text-sm">{u.name}</div>
                      <div className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                        Last login: {u.last_login_at ? new Date(u.last_login_at).toLocaleDateString('en-AU') : 'Never'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={`text-xs px-2 py-0.5 rounded capitalize ${ROLE_COLOR[u.role] ?? 'bg-[var(--team-up,rgba(255,255,255,0.1))] text-[color:var(--team-quiet,rgba(255,255,255,0.6))]'}`}>
                      {u.role}
                    </span>
                    <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>{isExpanded ? '▲' : '▼'}</span>
                  </div>
                </button>

                {/* Expanded permissions panel */}
                {isExpanded && (
                  <div className="p-5 space-y-5" style={{ background: 'var(--bg-surface, #0E1812)' }}>
                    {/* Role defaults + save controls */}
                    <div className="flex items-center justify-between flex-wrap gap-3">
                      <button
                        onClick={() => applyRoleDefaults(u)}
                        className="text-xs px-3 py-1.5 rounded-lg"
                        style={{ background: 'var(--team-accent-soft, rgba(45,82,64,0.3))', border: '1px solid var(--team-line, rgba(127,184,151,0.3))', color: 'var(--team-accent, #7FB897)' }}
                      >
                        Apply {u.role} defaults
                      </button>
                      <div className="flex items-center gap-3">
                        {saveMsg[u.id] && (
                          <span className="text-xs" style={{ color: saveMsg[u.id] === 'Saved' ? 'var(--team-accent, #7FB897)' : 'var(--team-bad, #ef4444)' }}>
                            {saveMsg[u.id]}
                          </span>
                        )}
                        <button
                          onClick={() => save(u)}
                          disabled={saving === u.id}
                          className="text-xs px-4 py-1.5 rounded-lg font-medium disabled:opacity-50"
                          style={{ background: 'var(--team-accent, #2D5240)', color: 'var(--team-on-accent, #9AD0B2)' }}
                        >
                          {saving === u.id ? 'Saving…' : 'Save permissions'}
                        </button>
                      </div>
                    </div>

                    {/* Manager PIN — only for manager/owner roles */}
                    {isManagerOrOwner && (
                      <div className="flex items-center gap-3">
                        <label className="text-xs font-medium w-36" style={{ color: 'var(--text-secondary)' }}>Manager PIN</label>
                        <input
                          type="text"
                          maxLength={6}
                          value={draft.manager_pin}
                          onChange={e => setDrafts(prev => ({
                            ...prev,
                            [u.id]: { ...getDraftById(u.id, prev), manager_pin: e.target.value.replace(/\D/g, '') },
                          }))}
                          placeholder="4–6 digits"
                          className="w-32 px-3 py-1.5 rounded-lg text-sm"
                          style={{ background: 'var(--bg-elevated, #1A2620)', border: '1px solid var(--team-line, rgba(127,184,151,0.3))', color: 'var(--text-primary)' }}
                        />
                        <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>Used to approve override actions at the POS terminal</span>
                      </div>
                    )}

                    {/* Permission toggles grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {permKeys.map(key => {
                        const enabled = draft.permissions[key] ?? false
                        return (
                          <label key={key} className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg cursor-pointer"
                            style={{ background: 'var(--bg-elevated, #1A2620)', border: '1px solid var(--divider, rgba(232,237,231,0.06))' }}>
                            <span className="text-xs" style={{ color: enabled ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                              {PERMISSION_LABELS[key]}
                            </span>
                            <button
                              onClick={() => setPermFlag(u.id, key, !enabled)}
                              className={`relative w-9 h-5 rounded-full transition-colors flex-shrink-0 ${enabled ? 'bg-[var(--team-accent,#2D5240)]' : 'bg-[var(--team-track,rgba(255,255,255,0.1))]'}`}
                            >
                              <span className={`absolute top-0.5 w-4 h-4 rounded-full transition-transform bg-[var(--team-on-accent,#fff)] ${enabled ? 'left-4' : 'left-0.5'}`} />
                            </button>
                          </label>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
