'use client';
// STUDIO-SPEND-GATE — unlock paid Studio video one business at a time.
import { useEffect, useState } from 'react';
import { useReader } from '@/lib/query/use-read';
import { saveFetch } from '@/lib/api/save-fetch';

const C = { card: 'var(--bg-surface)', border: 'rgba(0,229,255,0.08)', text: 'var(--text-primary)', muted: 'var(--text-secondary)', green: '#22C55E', red: '#EF4444' };
type Row = { id: string; name: string | null; unlocked: boolean };

export default function StudioUnlock() {
  const read = useReader();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    read<{ all_unlocked: boolean; businesses: Row[] }>('/api/admin/studio-unlock')
      .then(d => { setRows(d.businesses); setAll(d.all_unlocked); })
      .catch(e => setError(e instanceof Error ? e.message : 'Could not load'));
  }, [read]);

  async function toggle(row: Row) {
    setBusy(row.id); setError('');
    try {
      const r = await saveFetch('/api/admin/studio-unlock', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: row.id, unlocked: !row.unlocked }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'Not saved');
      setRows(prev => (prev ?? []).map(x => x.id === row.id ? { ...x, unlocked: d.unlocked } : x));
    } catch (e) { setError(e instanceof Error ? e.message : 'Not saved'); }
    setBusy(null);
  }

  return (
    <section style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 16, padding: 18, marginBottom: 24 }}>
      <h2 style={{ fontSize: 15, fontWeight: 700, color: C.text, marginBottom: 4 }}>Studio AI video</h2>
      <p style={{ fontSize: 13, color: C.muted, marginBottom: 12 }}>Each video is charged to Aria. Every business is locked until you unlock it here.{all ? ' It is currently on for everyone.' : ''}</p>
      {error && <p role="alert" style={{ fontSize: 13, color: C.red, marginBottom: 10 }}>{error}</p>}
      {!rows ? (!error && <p style={{ fontSize: 13, color: C.muted }}>Loading…</p>) : rows.map(row => (
        <div key={row.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '8px 0', borderTop: `1px solid ${C.border}` }}>
          <span style={{ fontSize: 13, color: C.text, minWidth: 0, maxWidth: '100%', overflowWrap: 'break-word' }}>{row.name || 'Unnamed business'}<span style={{ color: row.unlocked ? C.green : C.muted }}>{row.unlocked ? ' · Unlocked' : ' · Locked'}</span></span>
          <button type="button" disabled={busy !== null} onClick={() => toggle(row)}
            style={{ minHeight: 40, padding: '6px 16px', borderRadius: 99, border: `1px solid ${row.unlocked ? C.red : C.green}`, background: 'transparent', color: row.unlocked ? C.red : C.green, fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0 }}>
            {busy === row.id ? 'Saving…' : row.unlocked ? 'Lock' : 'Unlock'}
          </button>
        </div>
      ))}
    </section>
  );
}
