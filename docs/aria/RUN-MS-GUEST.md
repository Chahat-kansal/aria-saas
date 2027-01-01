# RUN-MS-GUEST — small rows: initials, the customer app, thanks, staff posts, hires (M84-2, M97d/f/g, M150, M180c/e, M169) — 1 Jan 2027

**In one breath:** a shop with no logo shows its initials everywhere the logo shows. Its own app shows this week's challenge, "bring a friend" and, when the owner chooses, shops nearby. Staff can thank one person and draft a post that waits for the owner. The owner can look back on a hire. No database change.

## Done
- **Initials (M84-2).** One component, `components/brand/ShopLogo.tsx`. It replaced some 25 hand-made first-letter tiles. Black or white, whichever reads on the colour behind it (checked over the whole colour range, 4.5 to 1 or better). An uploaded logo always wins. Also the app icon on a phone. An emoji the owner chose for the menu still wins on the menu.
- **This week's challenge (M97d).** On Home and Rewards in `/[slug]`. Rewards used to list challenges that had ended or that the owner had switched off. The app's sign-in is not the loyalty page's, so it has its own read of the same rows. A new set is made at most once a week for each member.
- **Shops nearby (M97f).** On the customer's wallet page. New switch in Customer app, off by default. Both shops must have it on. Within 5 km, or the same postcode when a position is missing; a distance is said only when known. "Let customers join from your hub link" was not used as consent: it says nothing about being listed.
- **Bring a friend (M97g).** The link the loyalty page already gives, with the owner's own points.
- **Thanks (M150).** "Say thanks" existed and told everyone. It can now be for one person, and starts on that. The owner sees thanks between staff on the Team chat page and can remove one; nothing else staff write to each other is shown. Still one a day.
- **Years here (M150).** On the staff home page for a week from the day. Each person can switch theirs off in My details. No points, no ranking.
- **Staff post drafts (M180c).** Inbox, "Draft a post": a photo and words. Stored as Aria's own drafts are, with who drafted it. The owner gets an in-app message and approves on the Social page through the existing route. Five waiting at most. Staff have no way to approve, schedule or publish.
- **Words from what it sold (M180e).** On the Social page and in the staff form. One Haiku call on a press, 30 a day for a business. Counts come from the till. Any sentence with a number, a price, an allergen or diet word, or a claim the item's record does not make is dropped; "best seller" only when it is. Staff are not shown the counts.
- **Look back (M169).** On a hire's card under Closed: what the owner wrote, beside shifts rostered, worked, late, no clock-in, hours, and still here or not, for the first 13 weeks. Owner only, one person at a time, nothing stored, nothing shown on applicants.

## Found on the way
- **Fixed:** Rewards said 0 points when a person had two records here, while Home said the real number.
- **Fixed (second pass):** on the Social page, picking a picture from search for a draft also approved it. It now sets the picture only, through `api/social/posts`. The approve route is unchanged; its two other callers, Approve and Skip, work as before.
- **Fixed (second pass):** loyalty challenges never ask for, show or count an 18+ item, by the till's own rule (`licence/alcohol.ts`). One that cannot be checked is hidden too. A name or category with both kinds counts the others only; a spending challenge leaves 18+ items out. A running one on alcohol is hidden, earns nothing and runs out; Loyalty settings names it and says why. "Visit twice" still counts any visit. Breaks: 4 of 4 red. Not opened in a browser.

## Not done
- Removing a thank-you is the owner's only. There is no permission for a manager to do it, and adding one is an owner decision.
- The "Draft a post" page and My details are in English only, like the pages beside them. New staff-app words elsewhere are in all six languages, machine-made.
- Receipts on paper and emails with no logo still show the name in type.
- No logo mark inside shared QR codes.

## Cost
Words for a post: +$0.0005/business/day (high 0.027). Weekly challenge reached from the app: +$0.0026 (high 0.026). Both in `scripts/ai-cost-model.json`.

## Deliberate breaks, each turned a test red
Initials over an uploaded logo · wrong letter colour · an unlisted shop shown · an ended challenge shown · referral shown when off · private thanks told to all · owner reading private chat · years told when switched off · a staff draft approved · a false best seller · a price let through · a look back on an applicant: 12 of 12.

## Seen working
`scripts/phone-pass/guest-flow.mjs`, 384 wide, pretend shop, development server: 23 steps, all passed, pictures looked at. Not seen in a picture: the five figures in the look back, which sat behind Aria's own helper card. They are tested.

## A person must check
- One real "Suggest words" press: no real model call was made.
- One real staff photo: that the public `pos-images` bucket takes it under `staff-posts/`. The address is public but cannot be guessed, and it exists before the owner approves.
- Who is asked before a photo with people in it is posted: the form only reminds.
