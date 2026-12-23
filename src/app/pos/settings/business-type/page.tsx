'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useBusinessContext } from '@/components/providers/BusinessProvider'
import FeatureSwitches from '@/components/pos/FeatureSwitches'
import { POS_FEATURES, TYPE_CHOICES, businessType, type BusinessType } from '@/lib/industry/business-type'
import {
  Coffee, UtensilsCrossed, Cookie, Wine, ShoppingBag, ShoppingCart,
  Shirt, Gift, Pill, Smartphone, Scissors, Store, Check,
} from 'lucide-react'

interface Option {
  id: string         // matches POS Industry type
  label: string
  description: string
  Icon: typeof Coffee
  features: string[]
}

// POS-1 — the types, their names and what each switches on come from the one list (lib/industry/business-type).
const ICONS: Record<BusinessType, typeof Coffee> = {
  cafe: Coffee, restaurant: UtensilsCrossed, bakery: Cookie, liquor: Wine, convenience: ShoppingBag, grocery: ShoppingCart,
  clothing: Shirt, gift: Gift, pharmacy: Pill, electronics: Smartphone, beauty: Scissors, retail: Store,
}
const INDUSTRIES: Option[] = TYPE_CHOICES.map(t => ({
  id: t.key, label: t.pick, description: t.about, Icon: ICONS[t.key], features: t.on.map(f => POS_FEATURES[f].label),
}))

const C = {
  bg:    'var(--bg-base)',
  card:  'var(--bg-surface)',
  text:  'var(--text-primary)',
  muted: 'var(--text-secondary)',
  dim:   'var(--text-tertiary)',
  violet: '#006AFF',
  green:  '#00B140',
  border: 'rgba(255,255,255,0.08)',
}

export default function BusinessTypePage() {
  const router = useRouter()
  const { refreshBusiness } = useBusinessContext()
  const [currentIndustry, setCurrentIndustry] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving]   = useState(false)
  const [saved, setSaved]     = useState(false)

  useEffect(() => {
    fetch('/api/settings/business')
      .then(r => r.json())
      .then((d: { business?: { industry?: string | null } }) => {
        const raw = d.business?.industry ?? null
        // Normalize legacy industry values to POS industry IDs
        const normalized = normalizeIndustryClient(raw)
        setCurrentIndustry(normalized)
        setSelected(normalized)
      })
      .finally(() => setLoading(false))
  }, [])

  async function save() {
    if (!selected || selected === currentIndustry) return
    setSaving(true)
    try {
      const res = await fetch('/api/settings/business', {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ industry: selected }),
      })
      if (!res.ok) throw new Error('Save failed')
      setCurrentIndustry(selected)
      setSaved(true)
      setTimeout(() => setSaved(false), 2500)
      // Reload BusinessProvider so sidebar picks up new industry
      await refreshBusiness()
      // Force a hard reload after 800ms so sidebar re-renders with new industry
      // router.refresh() causes server re-render which resets client state — avoid it
      setTimeout(() => { window.location.reload() }, 800)
    } catch {
      alert('Could not save business type — please try again.')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div style={{ minHeight: '100%', background: C.bg, color: C.text, padding: 40, fontFamily: "'Manrope',sans-serif" }}>
        <p style={{ color: C.muted, fontSize: 13 }}>Loading…</p>
      </div>
    )
  }

  return (
    <div style={{ minHeight: '100%', background: C.bg, color: C.text, fontFamily: "'Manrope',sans-serif", padding: '24px 32px', maxWidth: 1100, margin: '0 auto' }}>
      {/* Header */}
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: 4 }}>Business type</h1>
        <p style={{ fontSize: 13, color: C.muted, lineHeight: 1.5 }}>
          Aria tailors the POS to your business. Pick the type that best matches what you sell — the sidebar, AI suggestions, and reports will adapt.
        </p>
      </div>

      {/* Current indicator */}
      {currentIndustry && (
        <div style={{
          display: 'inline-flex', alignItems: 'center', gap: 8,
          padding: '8px 14px', borderRadius: 999,
          background: 'rgba(139,92,246,0.08)', border: '1px solid rgba(139,92,246,0.2)',
          marginBottom: 20,
        }}>
          <span style={{ fontSize: 11, color: C.muted, fontWeight: 600 }}>Currently set as</span>
          <span style={{ fontSize: 12, color: C.violet, fontWeight: 700 }}>
            {INDUSTRIES.find(i => i.id === currentIndustry)?.label ?? currentIndustry}
          </span>
        </div>
      )}

      {/* Grid */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
        gap: 14,
        marginBottom: 24,
      }}>
        {INDUSTRIES.map(opt => {
          const isSelected = selected === opt.id
          const isCurrent  = currentIndustry === opt.id
          const Icon = opt.Icon
          return (
            <button
              key={opt.id}
              onClick={() => setSelected(opt.id)}
              style={{
                textAlign: 'left',
                padding: 16,
                borderRadius: 14,
                background: isSelected ? 'rgba(139,92,246,0.08)' : C.card,
                border: `1px solid ${isSelected ? 'rgba(139,92,246,0.5)' : C.border}`,
                color: C.text,
                cursor: 'pointer',
                transition: 'border-color 120ms, background 120ms, transform 120ms',
                fontFamily: 'inherit',
                position: 'relative',
              }}
              onMouseEnter={e => { if (!isSelected) e.currentTarget.style.borderColor = 'rgba(255,255,255,0.18)' }}
              onMouseLeave={e => { if (!isSelected) e.currentTarget.style.borderColor = C.border }}
            >
              {isCurrent && (
                <span style={{
                  position: 'absolute', top: 12, right: 12,
                  fontSize: 9, fontWeight: 700, padding: '3px 8px',
                  borderRadius: 999, background: 'rgba(34,197,94,0.12)', color: C.green,
                  letterSpacing: '0.04em', textTransform: 'uppercase',
                }}>
                  Active
                </span>
              )}
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 10 }}>
                <div style={{
                  width: 36, height: 36, borderRadius: 10,
                  background: isSelected ? 'rgba(139,92,246,0.18)' : '#FAFAFA',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                  <Icon size={18} color={isSelected ? C.violet : C.muted} />
                </div>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700 }}>{opt.label}</div>
                  <div style={{ fontSize: 11, color: C.muted, lineHeight: 1.4 }}>{opt.description}</div>
                </div>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {opt.features.map(f => (
                  <span key={f} style={{
                    fontSize: 10, padding: '3px 8px', borderRadius: 999,
                    background: '#FAFAFA', color: C.dim,
                    border: '1px solid rgba(255,255,255,0.05)',
                  }}>{f}</span>
                ))}
              </div>
              {isSelected && !isCurrent && (
                <div style={{
                  position: 'absolute', top: 12, right: 12,
                  width: 22, height: 22, borderRadius: '50%',
                  background: C.violet, display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                  <Check size={13} color="#fff" strokeWidth={3} />
                </div>
              )}
            </button>
          )
        })}
      </div>

      <FeatureSwitches key={currentIndustry ?? 'none'} onChanged={() => { void refreshBusiness() }} />

      {/* Save bar */}
      <div style={{
        position: 'sticky', bottom: 16,
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        gap: 12, padding: '12px 16px', borderRadius: 12,
        background: 'var(--bg-elevated, #1a1525)', border: `1px solid ${C.border}`,
        backdropFilter: 'blur(12px)',
      }}>
        <div style={{ fontSize: 12, color: C.muted }}>
          {selected && selected !== currentIndustry
            ? <>Switching from <strong style={{ color: C.text }}>{INDUSTRIES.find(i => i.id === currentIndustry)?.label ?? '—'}</strong> to <strong style={{ color: C.violet }}>{INDUSTRIES.find(i => i.id === selected)?.label}</strong>. Sidebar updates after save.</>
            : 'Pick a business type to see what changes.'}
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          {saved && <span style={{ fontSize: 12, color: C.green, fontWeight: 600 }}>Saved</span>}
          <button
            onClick={save}
            disabled={saving || !selected || selected === currentIndustry}
            style={{
              padding: '9px 22px', borderRadius: 9, border: 'none',
              background: selected && selected !== currentIndustry ? C.violet : 'rgba(139,92,246,0.2)',
              color: '#fff', fontSize: 13, fontWeight: 700,
              cursor: selected && selected !== currentIndustry && !saving ? 'pointer' : 'not-allowed',
              fontFamily: 'inherit',
              opacity: saving ? 0.6 : 1,
            }}
          >
            {saving ? 'Saving…' : 'Save business type'}
          </button>
        </div>
      </div>
    </div>
  )
}

// Any saved value, read the one way the whole POS reads it.
function normalizeIndustryClient(raw: string | null | undefined): string {
  return businessType(raw)
}
