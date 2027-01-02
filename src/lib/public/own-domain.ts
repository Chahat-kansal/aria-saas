/** M208 — pointing a web address the shop already owns at its page. PURE, client-safe. Nothing is saved or changed: it is done where the address was bought. */
export const readDomain = (typed: string): string | null => {
  const d = typed.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/?#].*$/, '').replace(/^www\./, '').replace(/\.$/, '')
  return /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(d) && !/(^|\.)ariaos\.site$/.test(d) ? d : null
}
export const domainSteps = (domain: string, page: string): string[] => [
  `Sign in where you bought ${domain} (the company you pay for it each year).`,
  'Find "Forwarding" or "Redirect" in its settings.',
  `Forward ${domain} to ${page}`,
  `Do the same for www.${domain}.`,
  'Choose "permanent" (301), and leave "masking" off. With masking, signing in and paying can fail.',
  `Wait up to a day, then open ${domain} on your phone. Your page should open.`,
]
export const DOMAIN_LIMIT = 'People can type your address and land on your page. The address bar then shows ariaos.site. Keeping your own name in the address bar is not connected yet.'
