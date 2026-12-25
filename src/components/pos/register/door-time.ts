/** "Wed 23 Dec at 3:31 pm AEDT" is "Wed 3:31 pm" on the door. Anything it cannot read is left off the sign; the full words are below it. */
export const doorTime = (s: string) => { const d = s.match(/^([A-Za-z]{3})/), t = s.match(/(\d{1,2}:\d{2}\s?[ap]m)/i); return d && t ? `${d[1]} ${t[1]}` : null }
