type Key = 'marketing_consent' | 'email_consent' | 'sms_consent'
type Flags = Partial<Record<Key, boolean | null>>
/** The three switches a member sees. Offers is the main one: off stops both ways of sending, and picking a way turns it on. */
export function nextConsent(now: Flags, key: Key): Record<Key, boolean> {
  const on = !now[key]
  if (key === 'marketing_consent') return { marketing_consent: on, email_consent: on, sms_consent: on }
  const next = { email_consent: !!now.email_consent, sms_consent: !!now.sms_consent, [key]: on }
  return { ...next, marketing_consent: next.email_consent || next.sms_consent }
}
