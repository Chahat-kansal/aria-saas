/** The shop on the Register screen: lit with its sign turned to Open while the register is open, dark and Closed when it is not. Every figure in it is a real one. */
const Pend = ({ x, on, g }: { x: number; on: boolean; g: string }) => <>
  <path d={`M${x} 176v26`} stroke={on ? '#5B3A1A' : '#0A1013'} strokeWidth="1.5" /><path d={`M${x - 13} 214a13 12 0 0 1 26 0z`} fill={on ? '#3C2412' : '#0B1215'} />
  {on && <><circle cx={x} cy="215" r="4" fill="#FFF6DA" /><circle cx={x} cy="218" r="26" fill={`url(#${g})`} /></>}
</>
const SHELF = [[17, '#6B3A1C'], [22, '#36503A'], [14, '#8A5A26'], [20, '#2F4A55'], [24, '#5A2E22'], [15, '#7C6A2C'], [21, '#36503A'], [18, '#6B3A1C'], [23, '#4B3B62']] as const
/** Letters that must fit: big when few, smaller when many. */
const fit = (text: string, width: number, most: number, each = 0.5) => Math.min(most, width / (Math.max(1, text.length) * each))

export interface SceneProps { name: string; open: boolean; day: boolean; food: boolean; since: string | null; revenue: string; sales: string; low: number }
export default function ShopScene({ name, open: on, day, food, since, revenue, sales, low }: SceneProps) {
  const pick = <T,>(d: T, n: T, off: T) => (!on ? (day ? off : off) : day ? d : n)
  const wall = pick('#2F5D4A', '#1C3B2F', '#10201A'), wall2 = pick('#274F3F', '#163026', '#0C1914'), trim = pick('#F3EBD8', '#D8C9A6', '#3B4640'), cream = pick('#FBF5E6', '#EFE3C8', '#4A544E'), green = pick('#6E8F1F', '#5E7D1C', '#1D2A1C')
  const glass = pick(['#FFE9BD', '#F2C583'], ['#FFDF9E', '#E08E3C'], ['#16232B', '#0E171C']), sky = day ? (on ? ['#A9CBE0', '#E9EBE2'] : ['#7F93A3', '#C9CEC8']) : ['#0A1420', '#1B2A35'], pave = day ? '#C9C6BA' : '#15191B', iron = day ? '#1F3F33' : '#66756C'
  return (
    <svg className="shopf-scene" viewBox="0 0 390 384" role="img" aria-label={on ? `${name} is open. ${revenue} this session, ${sales}.` : `${name} is closed`}>
      <defs>
        <linearGradient id="sf-sky" x1="0" y1="0" x2="0" y2="1"><stop stopColor={sky[0]} /><stop offset="1" stopColor={sky[1]} /></linearGradient>
        <linearGradient id="sf-glass" x1="0" y1="0" x2="0" y2="1"><stop stopColor={glass[0]} /><stop offset="1" stopColor={glass[1]} /></linearGradient>
        <radialGradient id="sf-glow"><stop stopColor="#FFF2C4" stopOpacity=".75" /><stop offset="1" stopColor="#FFF2C4" stopOpacity="0" /></radialGradient>
        <linearGradient id="sf-lamp" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#FFE6A8" stopOpacity=".42" /><stop offset="1" stopColor="#FFE6A8" stopOpacity="0" /></linearGradient>
        <linearGradient id="sf-spill" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#F6B25E" stopOpacity=".5" /><stop offset="1" stopColor="#F6B25E" stopOpacity="0" /></linearGradient>
      </defs>
      <rect x="-800" width="1990" height="384" fill="url(#sf-sky)" />
      <g transform="translate(0 -56)">
        {day ? on && <circle cx="334" cy="72" r="12" fill="#FFF7DC" /> : [[40, 70], [96, 62], [210, 66], [352, 78], [372, 120], [14, 130], [-60, 90], [-140, 130], [450, 84], [520, 120]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="1.1" fill="#CFE0EA" opacity=".7" />)}
        <path d="M-800 150H26v240H-800zM366 128h824v262H366z" fill={day ? '#B9BDB1' : '#0E161B'} />
        <rect x="14" y="80" width="362" height="312" fill={wall} /><rect x="8" y="74" width="374" height="10" rx="2" fill={wall2} />
        <rect x="26" y="92" width="338" height="42" rx="3" fill={wall2} stroke={trim} strokeOpacity=".5" />
        <text x="195" y="121" textAnchor="middle" className="shopf-serif" fontSize={fit(name, 316, 27, 0.48)} fill={pick('#FFF8E6', '#FFEFC9', '#77837B')}>{name}</text>
        {[70, 180, 290].map(x => <g key={x}><path d={`M${x} 74c0-14 18-14 18 0`} fill="none" stroke={iron} strokeWidth="2.5" /><path d={`M${x + 9} 82l9-10 9 10z`} fill={iron} />{on && !day && <path className="shopf-lit" d={`M${x + 10} 83h16l26 46h-68z`} fill="url(#sf-lamp)" />}</g>)}
        <rect x="34" y="150" width="208" height="178" fill={trim} />
        <g className={on ? 'shopf-lit' : undefined}>
          <rect x="40" y="156" width="196" height="166" fill="url(#sf-glass)" />
          {on && <><rect x="104" y="246" width="126" height="4" fill="#6B4220" />{SHELF.map(([h, c], i) => <rect key={i} x={110 + i * 13} y={246 - h} width="8" height={h} rx="2" fill={c} />)}</>}
          {[78, 132, 186].map(x => <Pend key={x} x={x} on={on} g="sf-glow" />)}
          <rect x="40" y="290" width="196" height="32" fill={on ? '#5A3417' : '#0A1114'} /><rect x="40" y="286" width="196" height="6" fill={on ? '#8A5526' : '#111B20'} />
          {on && (food
            ? <><path d="M196 270h26v6a10 10 0 0 1-10 10h-6a10 10 0 0 1-10-10z" fill="#FBF5E6" /><path d="M222 272h3a5 5 0 0 1 0 9h-4" fill="none" stroke="#FBF5E6" strokeWidth="2.5" /><path d="M203 265c-3-4 3-6 0-10M212 265c-3-4 3-6 0-10" fill="none" stroke="#fff" strokeOpacity=".6" strokeWidth="1.6" strokeLinecap="round" /><path d="M150 284c2-12 12-19 21-17s13 9 13 17c-6-4-10-5-16-5s-12 1-18 5z" fill="#C97B2A" /><path d="M160 279l4-10M168 278l2-11M176 280l1-10" stroke="#8E4F17" strokeWidth="1.6" strokeLinecap="round" /></>
            : <><rect x="152" y="258" width="26" height="28" rx="2" fill="#C99A5B" /><path d="M158 258c0-9 14-9 14 0" fill="none" stroke="#8E6530" strokeWidth="2" /><rect x="190" y="248" width="11" height="38" rx="3" fill="#2F4A3A" /><rect x="193" y="240" width="5" height="10" fill="#2F4A3A" /><rect x="190" y="262" width="11" height="13" fill="#F6EBD0" /><rect x="208" y="264" width="18" height="22" rx="2" fill="#A3452E" /></>)}
        </g>
        <path d="M138 156v166" stroke={trim} strokeWidth="4" />
        <rect x="30" y="328" width="216" height="9" fill={wall2} />
        {Array.from({ length: 10 }, (_, i) => <path key={i} d={`M${36 + i * 21} 142h17.5L${51 + i * 21} 184a10.5 10.5 0 0 1-21 0z`} fill={i % 2 ? cream : green} />)}
        <rect x="32" y="138" width="214" height="6" rx="2" fill={wall2} />
        <rect x="262" y="146" width="92" height="246" fill={trim} /><rect x="268" y="152" width="80" height="240" fill={wall2} /><rect x="276" y="162" width="64" height="152" rx="2" fill="url(#sf-glass)" className={on ? 'shopf-lit' : undefined} /><rect x="276" y="326" width="64" height="52" rx="2" fill="none" stroke={trim} strokeOpacity=".35" /><rect x="280" y="296" width="4" height="44" rx="2" fill="#C9A24A" />
        <g className="shopf-sign">
          <path d="M284 196l24-18 24 18" fill="none" stroke={day ? '#6B4A20' : '#8A6B3A'} strokeWidth="1.5" /><rect x="273" y="195" width="70" height="48" rx="6" fill={on ? '#D9F54E' : '#A3331F'} />
          <text x="308" y={on && since ? 217 : 225} textAnchor="middle" fontWeight="700" fontSize="17" fill={on ? '#11140A' : '#FFF1EA'}>{on ? 'Open' : 'Closed'}</text>
          {on && since && <text x="308" y="233" textAnchor="middle" fontWeight="500" fontSize="10" fill="#11140A">{since}</text>}
        </g>
        <rect x="-800" y="392" width="1990" height="48" fill={pave} /><path d="M-800 392h1990" stroke={day ? '#A7A497' : '#23292B'} strokeWidth="2" />
        {on && !day && <g className="shopf-lit"><path d="M40 392h200l30 48H0z" fill="url(#sf-spill)" /><path d="M272 392h74l22 48h-112z" fill="url(#sf-spill)" /></g>}
        {on && <g>
          <path d="M46 432l12-134h112l12 134z" fill="#7A5230" /><path d="M57 424l10-116h94l10 116z" fill="#1D211E" />
          <text x="114" y="332" textAnchor="middle" fontSize="12" fill="#CFD6CC">This session</text>
          <text x="114" y="371" textAnchor="middle" className="shopf-serif" fontSize={fit(revenue, 86, 32, 0.56)} fill="#fff">{revenue}</text>
          <path d="M80 382h68" stroke="#D9F54E" strokeWidth="2" strokeLinecap="round" /><text x="114" y="402" textAnchor="middle" fontSize={fit(sales, 92, 12.5, 0.52)} fill="#CFD6CC">{sales}</text>
        </g>}
        {on && low > 0 && <a href="/dashboard/reorder" aria-label={`${low} product${low > 1 ? 's' : ''} need reordering. Review`} className="shopf-crate"><g transform="translate(290 352)">
          <rect y="16" width="78" height="56" rx="3" fill="#B07A3F" /><path d="M0 34h78M0 53h78" stroke="#8A5C2B" strokeWidth="2.5" /><path d="M8 16v56M70 16v56" stroke="#8A5C2B" strokeWidth="3" /><rect x="11" y="26" width="56" height="34" rx="4" fill="#FFF3DF" />
          <text x="39" y="41" textAnchor="middle" fontWeight="700" fontSize="13" fill="#8A4B08">{low} low</text><text x="39" y="54" textAnchor="middle" fontWeight="600" fontSize="10.5" fill="#8A4B08">Reorder</text>
        </g></a>}
      </g>
    </svg>
  )
}
