/** The record kinds an @-mention can carry. Client-safe: no server imports. */
export const MENTION_TYPES = ['product', 'staff', 'supplier', 'customer'] as const
export type MentionType = (typeof MENTION_TYPES)[number]
export interface MentionRef { type: MentionType; id: string }
