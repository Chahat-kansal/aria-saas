import { kindOf } from './words'

/** A drawing for a product without a photo, picked from its name and category. */
const ART: Record<string, JSX.Element> = {
  cup: <><path d="M14 26h32v22a12 12 0 0 1-12 12h-8a12 12 0 0 1-12-12z" fill="#F4EBD5" stroke="#CDBE9C" /><path d="M46 31h4a7 7 0 0 1 0 15h-5" fill="none" stroke="#E4D8BC" strokeWidth="4" /><path d="M14 26h32v5H14z" fill="#6B3E1E" /></>,
  pastry: <><path d="M6 56c2-22 14-32 26-30s22 13 22 30c-9-7-15-9-23-9S14 50 6 56z" fill="#D08A35" /><path d="M20 44l4-16M33 41l3-16M44 46l1-14" stroke="#935414" strokeWidth="3" strokeLinecap="round" /></>,
  bottle: <><path d="M25 4h10v14c0 6 7 8 7 16v26H18V34c0-8 7-10 7-16z" fill="#3C7560" /><path d="M18 38h24v14H18z" fill="#F4EBD5" /><path d="M25 4h10v6H25z" fill="#C9A24A" /></>,
  bag: <><path d="M12 16h36v44H12z" fill="#B98149" /><path d="M12 16l5-8h26l5 8z" fill="#9A6733" /><path d="M19 30h22v16H19z" fill="#F4EBD5" /></>,
  loaf: <><path d="M6 40c0-14 10-18 24-18s24 4 24 18v20H6z" fill="#C98B4B" /><path d="M17 26l5 12M29 24l5 12M41 26l5 12" stroke="#8E5A25" strokeWidth="3" strokeLinecap="round" /></>,
  jar: <><path d="M16 18h28v42H16z" fill="#A9C1B2" /><path d="M14 10h32v9H14z" fill="#A3452E" /><path d="M16 32h28v14H16z" fill="#F4EBD5" /></>,
  box: <><path d="M8 24h44v36H8z" fill="#5C7FA3" /><path d="M8 24h44v9H8z" fill="#46678A" /><path d="M18 40h24v12H18z" fill="#F4EBD5" /></>,
  can: <><path d="M18 14h24v46H18z" fill="#B9CF45" /><path d="M18 14h24v5H18zM18 55h24v5H18z" fill="#B8C4BA" /><path d="M18 30h24v12H18z" fill="#14180F" /></>,
}
export default function Goods({ name, category, image, size = 72, gone }: { name: string; category?: string | null; image?: string | null; size?: number; gone?: boolean }) {
  if (gone) return <svg data-own="" aria-hidden width={size} height={size} viewBox="0 0 60 60"><path d="M12 58h36" stroke="#9A7A50" strokeWidth="3" strokeDasharray="5 5" /></svg>
  // eslint-disable-next-line @next/next/no-img-element
  if (image) return <img src={image} alt="" loading="lazy" className="sp-photo" style={{ width: size, height: size }} />
  return <svg data-own="" aria-hidden width={size} height={size} viewBox="0 0 60 60">{ART[kindOf(name, category)]}</svg>
}
