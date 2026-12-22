/** ASK-LOOK-2 — one set of line icons for Ask's buttons. Emoji drew in their own colours, sizes and baselines. */
const PATHS = {
  send: 'M12 19V5M5.5 11.5 12 5l6.5 6.5',
  stop: 'M7 7h10v10H7z',
  attach: 'M20.5 11.5 12.4 19.6a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.7',
  plus: 'M12 5v14M5 12h14',
  spark: 'M12 3.5 13.9 10 20.5 12l-6.6 2L12 20.5 10.1 14 3.5 12l6.6-2z',
  sound: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11',
  muted: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5M21 9.5l-5 5',
  voice: 'M4 7h9M17 7h3M4 17h3M11 17h9M13 7a2 2 0 1 0 4 0 2 2 0 0 0-4 0M7 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0',
  talk: 'M4 13v-1a8 8 0 0 1 16 0v1M4 13.5h2.5v5H5a1 1 0 0 1-1-1zM20 13.5h-2.5v5H19a1 1 0 0 0 1-1z',
  ear: 'M7 9.5a5 5 0 0 1 10 0c0 3-3 3.7-3 6.5a2.5 2.5 0 0 1-4.6 1.3M10 9.8a2 2 0 0 1 4 0',
  speaking: 'M5 10v4M9 7v10M13 9v6M17 6v12M21 10v4',
  share: 'M12 15V4M8 7.5 12 3.5l4 4M6 11.5v7a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-7',
  save: 'M12 4v11M8 11.5l4 4 4-4M5 19.5h14',
  chats: 'M5 6.5h14M5 12h14M5 17.5h9',
} as const
export type LineIconName = keyof typeof PATHS

export default function LineIcon({ name, size = 19 }: { name: LineIconName; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill={name === 'stop' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={name === 'send' ? 2.2 : 1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: 'block' }}>
      <path d={PATHS[name]} />
    </svg>
  )
}
