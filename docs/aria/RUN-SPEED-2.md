# RUN: SPEED-2 (27 Dec 2026)

Founder: "aria is been loading really slow".

## What was measured, live, 26 Dec
- 11:01pm: the dashboard's requests took 10 to 39 seconds. One database read waited 25.7 seconds.
- 11:50pm: the roster took 8.6 to 10.6 seconds. The same requests took under half a second moments later.
- Single reads are quick (a sales read is about 20 ms). The database is small, and hundreds of reads arrived in the same second.

## Why
- The dashboard read the whole picture of the business (about 60 reads) three times at once: remark, briefing, activity.
- Pages with no remark, like the roster, did those 60 reads and then answered nothing. "Nothing" was not remembered, so it happened on every visit.
- Home asked for its sales a week at a time, nine requests for a month, from when the report stopped at 1,000 rows.
- A shop with two sites loaded its whole roster twice.

## What changed
- `lib/db/slow-lane.ts`: Aria's background reads go 4 at a time per server. The owner's own reads and every write go straight through.
- `lib/aria/shared-business-context.ts`: one picture of the business for every card that asks within 5 minutes. Ask Aria still reads afresh.
- page-insight answers "nothing" before it reads, and reads only when a remark will be written. The strip waits for the page and remembers "nothing" for 10 minutes.
- Home asks once. The roster opens on the site looked at last.

## Reads to open a page, pretend shop, remarks on (`scripts/phone-pass/count-reads.mjs`)
| page | before | after |
|---|---|---|
| Home | 384 | 244 first time, 198 within 5 minutes |
| Roster | 375 | 263 |

## Checked
7 tests in `speed-2.test.ts`. Mutation: lane opened, 2 red.

## Not done
- Each request still looks up who and which business (about 50 reads on the roster).
- The database itself is the small one: 60 connections, 224 MB of buffers. A bigger one is the founder's call.
- Live times after this change: only real use shows them.

No new LLM call; fewer remarks are asked for twice: +$0.0000/business/day
