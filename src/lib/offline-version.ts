/**
 * M78 — the version on everything a device keeps until the server has it.
 *
 * Every entry says which shape it was written in (`v`). No version = kept before this existed: the shape it has always had, used as it is.
 * A version this build does not know was written by a newer Aria (an old page still open after an update, or an update taken back). It is
 * never sent, because half of it might be lost on the way, and never removed: it stays where it is and the screen says what to do.
 * Raise a number here only together with the code that reads the one before it.
 */
export const QUEUE_VERSION = {
  /** Till sales: unsaved-sales.ts */ sale: 1,
  /** Phone till sales: pos-offline.ts. 1 was the flat shape, 2 is the request itself. */ phone_sale: 2,
  /** Table orders: bill-outbox.ts */ bill_order: 1,
  /** Register opened, closed, and notes: register-outbox.ts */ register: 1,
  /** Stock app: inventory/offline-queue.ts */ stock: 1,
  /** Clock taps: staff/offline-clock.ts, and public/staff-sw.js which reads the same store */ clock: 1,
  /** Food checks: food/keep.ts */ food: 1,
  /** Owner's yes and no: owner-app/offline-queue.ts */ decision: 1,
} as const
export type QueueName = keyof typeof QUEUE_VERSION

export const isNewer = (queue: QueueName, row: unknown): boolean => {
  const v = (row as { v?: unknown } | null)?.v
  return v !== undefined && v !== null && !(typeof v === 'number' && v <= QUEUE_VERSION[queue])
}
export const NEWER_SAID = 'It was kept by a newer version of Aria. Close this page and open it again, and it will be sent. It is still on this device.'
export const UNREADABLE_SAID = 'It is still on this device, but this page cannot read it. Do not clear this browser. Show this to support.'
