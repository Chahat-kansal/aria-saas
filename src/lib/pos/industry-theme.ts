/**
 * Industry-aware POS identity.
 *
 * When the operator switches the active business, the terminal does not
 * just swap the product list — it re-skins itself to match the venue type.
 * A bottle shop, a cafe and a clothing store each get their own accent
 * colour, icon and label, so staff get an instant visual confirmation
 * they are ringing up the RIGHT venue. No competitor POS does this.
 *
 * Pure data — no React, safe to import anywhere.
 */
import { TYPE_CHOICES } from '@/lib/industry/business-type'

export interface IndustryIdentity {
  /** canonical key */
  key: string;
  /** short human label shown on the switcher chip */
  label: string;
  /** emoji used as a fast visual marker */
  icon: string;
  /** accent colour (hex) used for the switcher chip + terminal accent */
  accent: string;
  /** soft background tint for the chip */
  tint: string;
  /** one-line description of the POS mode */
  mode: string;
}

const DEFAULT_IDENTITY: IndustryIdentity = {
  key: 'other',
  label: 'Retail',
  icon: '\u{1F3EA}',
  accent: '#2D5240',
  tint: 'rgba(45,82,64,0.10)',
  mode: 'Scan & sell',
};

const IDENTITY_MAP: Record<string, IndustryIdentity> = {
  // POS-1 — the POS types come from the one list (lib/industry/business-type).
  ...Object.fromEntries(TYPE_CHOICES.map(t => [t.key, { key: t.key, label: t.label, icon: t.icon, accent: t.accent, tint: t.tint, mode: t.mode }])),
  warehouse:   { key: 'warehouse',   label: 'Warehouse',    icon: '\u{1F4E6}', accent: '#5A6470', tint: 'rgba(90,100,112,0.10)', mode: 'Stock & fulfilment' },
  gym:         { key: 'gym',         label: 'Gym',          icon: '\u{1F4AA}', accent: '#3F6F52', tint: 'rgba(63,111,82,0.10)',  mode: 'Memberships & retail' },
};

/** Resolve a business industry string to its POS identity. Always returns a value. */
export function getIndustryIdentity(industry: string | null | undefined): IndustryIdentity {
  if (!industry) return DEFAULT_IDENTITY;
  return IDENTITY_MAP[industry.toLowerCase().trim()] ?? DEFAULT_IDENTITY;
}
