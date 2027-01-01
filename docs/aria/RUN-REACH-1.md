# RUN — REACH-1 (1 Jan 2027)

Founder's yes, 1 Jan 2027: the four marketing text senders reach everyone who qualifies and has agreed, and show the number before anything sends. No schema change, no LLM call (+$0.0000/business/day).

## Was
Campaign send stopped at 500, marketing campaigns at 200, winback at 1,000, the survey at the customers in 1,000 sales. All sent one at a time inside 60 seconds (winback: the default), so a long list stopped partway and could not go on. The counts on the page included people with only an email and people who had not agreed to texts.

## Now
- `src/lib/marketing/reach.ts`: one audience (agreed to texts and marketing, not opted out, a mobile number, one text per number), five at a time, up to 4 minutes a call, then it carries on.
- No send without `confirm_count` equal to the real number (409). People are written down first; each row is claimed before its text, so nobody is texted twice. A row left "sending" by a crash is not texted again.
- No credit, no account or a refused login stops the run and keeps the rest. Before, every person was marked failed and the campaign was used up.
- `TextPeople.tsx`: the number, who is left out and why, the message, the cost (an emoji makes a text count as two sooner).
- The survey is not sent again within 90 days to people already asked. Pressing twice used to ask everyone twice.
- An email winback was marked "sent" with nobody emailed. It is saved, and says so.

## Checked
`reach-flow.mjs` with 1,300 made-up customers at 390 and 1280: credit ran out at 700, carry on reached 1,299 different numbers, the opted-out one never. Unit tests and mutations.
Mistake in the trial: the first run called the real ClickSend address with a made-up login. All refused (401), nothing sent. `start.sh` now always loads `fake-sms.cjs`.

## Open (founder)
- A campaign planned for later is never sent: nothing reads `campaigns.scheduled_at`. The page now says so and has a Send button. Sending by itself needs a yes.
- Email campaigns are refused with a reason: this route never emailed anyone.
