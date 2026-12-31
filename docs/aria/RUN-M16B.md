# RUN M16B: one page and one list of what Aria decides (1 Jan 2027)

**In one screen.** Two chats built M16. The live one (`RUN-M16.md`) keeps its address, `/dashboard/compliance/decisions`, its place in Everything, the privacy page and the approved words. The list behind it is now the tested one, `src/lib/aria/decides.ts`, with each switch as it is now: 35 decisions. The second page, route and list are gone. Aria capabilities links to the one page.

- **Brought in from the live list:** its nine approved sentences and the information each one names, word for word; age in early pay; what the person sees when a request is over the limit; that a held-back roster says why; that the owner can put a stopped shift in; that a loyalty flag takes nothing away; the test that a new automatic switch cannot appear unnoticed.
- **New rows for the lanes now joined:** the age check on 18+ orders, and refusing alcohol outside the licence hours. The no-show row already said the new rule.
- **Scheduled posts have a switch**: Agents, "Scheduled Posts". It saves `social_posts`, the name the post job asks. No row means on, as before.
- **A switch that cannot be read:** its row says "Could not check", and no policy words are shown, because leaving one out would read as "we do not do this".
- **Two small differences:** the hiring sentence appears when the owner has turned AI help on, not when a job exists. The page says the words cover 9 of the 35.

## How the two drafts differ from the approved words
The drafts (`DRAFT-NOTICE-ADM-BUSINESS.md`, `DRAFT-NOTICE-ADM-ARIA.md`) are still drafts and nothing publishes them.

| | Approved, live | Drafts |
|---|---|---|
| Customers | loyalty flags only | also groups, points and tiers, points running out, promotions, review requests, birthday, win-back and personal offers, no-shows, held points, blocked chat messages, replies to messages |
| Things Aria does with no switch turned on | not named. It says the owner stays in control unless they choose something automatic | listed first, by themselves: groups, tiers, review requests, no-shows, quiz marks |
| Staff | timesheets, swaps, early pay, publishing, stopped shifts, drafted rosters | also open shifts, who is asked to cover, pay, timesheet questions, training quizzes |
| Owners of an Aria account | not named | plan limits, PIN locks, sign-in warnings |
| Information used | one sentence | by customer, staff and applicant, with pay rate, birthday, purchases and bookings |

Neither names the two new rows (age check, alcohol hours). For the founder and a lawyer: whether the live words should also name what Aria does to customers without a switch.

## Checks
- Mutations E1 to E6, all red: words shown when a switch is unread, a drafted roster named while publishing, alcohol hours, the post switch's name, the page's unread message, an unlisted automatic switch.
- Type check 0 errors. Full suite 9,785 of 9,786: the one was an animation timing test (`catch-render`) under load; alone it passed three times out of three.
- Not run: `npm run build`, `scripts/phone-pass/decisions-flow.mjs` (updated for the one list), a signed-in browser.

---

# What the first M16 run found and read (26 Dec 2026)
The page, route and file names below are as they were then.

**In one screen.** Since 10 December 2026 the privacy policy of a covered business has to say when computer programs make, or largely help make, decisions that could significantly affect people. Most businesses turning over $3 million or less are not covered. This run lists every such decision in Aria from the code, shows the owner that list with their own switches, and drafts two notices. **Neither notice is published, and no customer or staff wording changed.**

- **Where the owner sees it:** Settings, Aria capabilities, "What Aria decides and what you decide". No menu change.
- **Drafts:** `DRAFT-NOTICE-ADM-BUSINESS.md` (for each business) and `DRAFT-NOTICE-ADM-ARIA.md` (for Aria).
- **Four things the list turned up that need a decision:** see "Found" below. The first matters most: turning an agent off on the Agents page does nothing.

## What was read, 26 Dec 2026
| What | Where |
|---|---|
| The Act: Schedule 1 Part 15. Item 88 adds APP 1.7, 1.8, 1.9. Item 89: applies to decisions made after it began, even if the program or the information is older. Began 10 December 2026. Item 87 makes a breach of APP 1.7 one that can bring a civil penalty | https://legislation.gov.au/C2024A00128/asmade/2024-12-10/text/original/epub/OEBPS/document_1/document_1.html |
| Regulator's fact sheet | https://www.oaic.gov.au/__data/assets/pdf_file/0021/269013/APP-1.7-1.9-Transparency-Obligation-Fact-Sheet.PDF |
| APP Guidelines, chapter 1 | https://www.oaic.gov.au/privacy/australian-privacy-principles/australian-privacy-principles-guidelines/chapter-1-app-1-open-and-transparent-management-of-personal-information |
| News, 10 Dec 2026 (examples: loans, visas, job screening, a higher price at checkout) | https://www.oaic.gov.au/news/media-centre/new-ai-transparency-rule-gives-australians-greater-control-over-their-data |
| Small business | https://www.oaic.gov.au/privacy/privacy-guidance-for-organisations-and-government-agencies/organisations/small-business |
| Employee records | https://www.oaic.gov.au/privacy/privacy-guidance-for-organisations-and-government-agencies/organisations/employee-records-exemption |

In plain words:
- **It applies when all three are true:** a program was set up to make a decision or do a large part of it; the decision could reasonably be expected to significantly affect someone, for better or worse; and it uses their personal information. Not deciding counts too.
- **The privacy policy must say** the kinds of information used, the kinds of decisions programs make alone, and the kinds they largely help with. A person checking at the end does not by itself take it out.
- **Small businesses:** $3 million or less a year is mostly outside the Privacy Act. Not outside: health services, businesses that sell or swap personal information, some others. The page read mentions no change coming.
- **Staff records:** a private employer's own records about its own staff are mostly exempt. Applicants, contractors and volunteers are not.
- **Who tells people:** generally the business using the software. Vendors should give it clear information.

## The list: 32 decisions
The list is `src/lib/aria/decides.ts`. Each row names the file that does it and words from that file. A test opens every one, and fails if a new timed job or agent messages customers without a row.

| | By itself, always | By itself, only if switched on | Helps, a person decides |
|---|---|---|---|
| Staff | training quiz marks | publish a roster, first-who-fits, swaps, hard stops, timesheets, early pay limit, early pay approval, early finish texts | rosters, cover order, timesheet flags, late alert, pay, sales by person |
| Applicants | | | hiring summaries (no score, no ranking) |
| Customers | groups, tier and points, points expiry, who a discount applies to, no-shows, abusive messages, daily review requests | review after a sale, birthday, win-back, value offers, quiet-time offers, agents in Auto, inbox replies | campaigns, loyalty flags |

Looked at and left out, because nobody is chosen or judged: booking times (hours and tables only), the community email digest, answers from Ask Aria and the website chat, prices that are the same for everyone, reorder and waste agents.

## Found
**27 Dec: 1 (the off button), 2 and 4 are fixed in RUN-MS-OFF-SWITCH.md. The list now has 33 rows.** What follows is as it was found.

1. **Review requests go out every day without anyone switching them on.** `reputation-defence-agent.ts` texts or emails recent customers who agreed to marketing, unless the agent is off. **And the owner's off button does not work, for any agent:** the button on the Agents page (`dashboard/agents/page.tsx`, `toggleAgent`) saves `config.enabled`, while `base-agent.ts` and `proposal-council.ts` read the `enabled` column. Small to fix: have `api/agents/council/settings` write the column too. Not changed here, because it alters what is sent to customers and sits in another part of the app. If the shop has no Google place saved, the message goes out with no link in it. Not changed: it is customer contact.
2. **A guest who came can be marked a no-show.** Every night any booking still "confirmed" 30 minutes after its end is marked. If staff do not mark arrivals, everybody is a no-show. Not changed.
3. **Two sentences on Aria's pages are not true today.** `src/app/privacy/page.tsx` says AI content is "always a suggestion". `api/aria/autonomy` says every action waits for approval. Not changed: the first is legal wording.
4. **The loyalty "auto-hold" setting holds nothing.** It adds a word to the flag; the member can still spend points (`loyalty/fraud.ts` says so).

Also: points expire after 12 months for a business that never set it.

## Built
| Part | Where |
|---|---|
| The list | `src/lib/aria/decides.ts` |
| Each switch as it is now. A setting that cannot be read says "Could not check", never "off" | `src/lib/aria/decides-load.ts`, `GET /api/aria/decides` (owner only) |
| The page, in the white Board look | `src/components/settings/WhatAriaDecides.tsx`, `/dashboard/settings/capabilities/decisions`, linked from Aria capabilities |

## Checks
- Mutations: 14 (D1 to D14). 13 went red the first time. D2 (a sender without its row) stayed green because the file I took off one row was also on another. Repeated with a file that is on one row only, it went red.
- Gates: tsc 0, eslint clean. Full suite with both sprints in: 9,560 of 9,562. The two were a rule against reads that can be cut short (the reminder) and a list of pages (the new page). Both fixed, and those groups run again: 526 of 526. `npm run build` was not run here.
- The first draft of the switch reader looked for open shifts under the wrong name and missed that early pay can approve itself. Both came out while checking it against the code that acts.
- Looked at: drawn with made-up data at 390 and 900 wide, on the white look, nothing runs off the side. Not seen in a signed-in browser.
- `areas.ts` lists the page as one opened from its own page, which a test asks for. The menu is the same.

## For an adviser
1. Is this business, and is Aria itself, covered? Turnover and the exceptions.
2. Which rows "significantly affect" someone.
3. Whether staff decisions belong in the notice, given the employee records exemption, and what applies to contractors and applicants.
4. The wording of both drafts, and where they go.
5. Whether the promise that a person will look again can be kept.

No LLM call was added: +$0.0000/business/day. No database change.
