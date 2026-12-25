'use client'
/** Promotions as posters in the shop window, with everything the list says and the same three buttons. */
export interface Poster { id: string; name: string; type: string; offer: string; uses: string; starts: string | null; ends: string | null; active: boolean }
export default function Posters({ posters, onToggle, onEdit, onRemove, onAdd }: { posters: Poster[]; onToggle: (id: string, now: boolean) => void; onEdit: (id: string) => void; onRemove: (id: string) => void; onAdd: () => void }) {
  return (
    <ul className="sp-window" data-own="">
      {posters.map((p, i) => <li key={p.id} data-ink={i % 4} data-off={!p.active || undefined}>
        <h2 data-long={p.offer.length > 9 || undefined}>{p.offer === '—' ? p.type : p.offer}</h2><b>{p.name}</b>
        <small>{p.type}, {p.uses}</small><small>{p.starts || p.ends ? [p.starts && `From ${p.starts}`, p.ends && `until ${p.ends}`].filter(Boolean).join(' ') : 'No end date'}</small>
        <footer><button type="button" role="switch" aria-checked={p.active} aria-label={p.name} onClick={() => onToggle(p.id, p.active)}>{p.active ? 'On' : 'Off'}</button><button type="button" onClick={() => onEdit(p.id)}>Edit</button><button type="button" aria-label={'Delete ' + p.name} onClick={() => onRemove(p.id)}>Delete</button></footer>
      </li>)}
      <li data-new=""><button type="button" onClick={onAdd}>{posters.length ? 'Put up another poster' : 'Put up your first poster'}</button></li>
    </ul>
  )
}
