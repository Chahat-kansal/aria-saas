import { ShopLogo } from '@/components/brand/ShopLogo'
import type { PickupProps } from './FlipBoard'

/** The two plain lists. This was the pickup screen before the flip board, and any screen can go back to it. */
export default function PickupList({ bizName, logo, now, problem, preparing, ready, change }: PickupProps) {
  return (
    <div style={{ minHeight: '100vh', background: '#0f1a26', fontFamily: "'Manrope',system-ui,sans-serif", padding: 0, userSelect: 'none' }}>
      {/* Header */}
      <div style={{ background: '#162030', padding: '18px clamp(14px, 3vw, 32px)', gap: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '2px solid rgba(127,184,151,0.2)' }}>
        <span style={{ fontSize: 28, fontWeight: 900, color: '#7FB897', display: 'flex', alignItems: 'center', gap: 14 }}><ShopLogo name={bizName} on="#000000" src={logo} size={48} />{bizName}</span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 16 }}>{change}<span style={{ fontSize: 22, fontWeight: 700, color: 'rgba(255,255,255,0.5)', fontVariantNumeric: 'tabular-nums' }}>{now}</span></span>
      </div>

      {problem && <p role="alert" style={{ margin: 0, padding: '10px 32px', background: '#7c2d12', color: '#fff', fontSize: 18, fontWeight: 700 }}>{problem}</p>}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', minHeight: 'calc(100vh - 74px)' }}>
        {/* Preparing column */}
        <div style={{ padding: 'clamp(12px, 2.5vw, 24px)', minWidth: 0, borderRight: '2px solid rgba(255,255,255,0.07)' }}>
          <div style={{ fontSize: 16, fontWeight: 800, color: '#F59E0B', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 20, display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ width: 12, height: 12, borderRadius: '50%', background: '#F59E0B', display: 'inline-block', animation: 'pulse 1.5s infinite' }} />
            Preparing
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {preparing.length === 0
              ? <p style={{ color: 'rgba(255,255,255,0.55)', fontSize: 18, textAlign: 'center', marginTop: 48 }}>Nothing waiting right now</p>
              : preparing.map(o => (
                <div key={o.id} style={{ background: 'rgba(245,158,11,0.08)', border: '2px solid rgba(245,158,11,0.3)', borderRadius: 16, padding: 'clamp(10px, 2vw, 18px) clamp(10px, 2vw, 24px)' }}>
                  <div style={{ fontSize: 'clamp(20px, 4vw, 36px)', overflowWrap: 'anywhere', fontWeight: 900, color: '#F59E0B', letterSpacing: '-0.02em' }}>{o.order_number}</div>
                  <div style={{ fontSize: 18, color: 'rgba(255,255,255,0.7)', marginTop: 4 }}>{o.customer_name}</div>
                </div>
              ))
            }
          </div>
        </div>

        {/* Ready column */}
        <div style={{ padding: 'clamp(12px, 2.5vw, 24px)', minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 800, color: '#7FB897', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 20, display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ width: 12, height: 12, borderRadius: '50%', background: '#7FB897', display: 'inline-block' }} />
            Ready for collection
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {ready.length === 0
              ? <p style={{ color: 'rgba(255,255,255,0.55)', fontSize: 18, textAlign: 'center', marginTop: 48 }}>Nothing ready yet</p>
              : ready.map(o => (
                <div key={o.id} style={{ background: 'rgba(127,184,151,0.1)', border: '2px solid rgba(127,184,151,0.4)', borderRadius: 16, padding: 'clamp(10px, 2vw, 18px) clamp(10px, 2vw, 24px)', boxShadow: '0 0 24px rgba(127,184,151,0.15)' }}>
                  <div style={{ fontSize: 'clamp(20px, 4vw, 36px)', overflowWrap: 'anywhere', fontWeight: 900, color: '#7FB897', letterSpacing: '-0.02em' }}>{o.order_number}</div>
                  <div style={{ fontSize: 18, color: '#e8f4f8', marginTop: 4, fontWeight: 700 }}>{o.customer_name} ✓</div>
                </div>
              ))
            }
          </div>
        </div>
      </div>
    </div>
  )
}
