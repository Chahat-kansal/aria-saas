# RUN-MS-NOTICE — a record's history, unspent customer money, rules from answers, help on each screen

Branch ms-notice, not pushed. No LLM call added: +$0.0000/business/day. No database change was needed, so there is no draft 36.

## What the code said first
| Row | True? |
|---|---|
| M53 no history strip | Yes. Also: a price or cost changed on the product page was written down nowhere |
| M30 no owner view of idle balances | Yes. The gift card page had one total and no ages; prepaid had nothing |
| M87 rules only from thumbs-down | Yes. Switching a rule off (Pause, What Aria remembers) was already built |
| M90-2 no searchable help | Yes |
| M91-2 support only in the new menu | Yes. Also: the page had no way to ask a question, and on a phone a question could not be opened usefully |

## Research, and what was taken
- Shopify's help page on its Timeline: a history kept on the order or customer itself, internal only. Taken: it sits on the record. Shopify's page does not list products; ours has them.
- Xero ("History & Notes") and Square's help turned up in search by title only; the pages were not read, so nothing is claimed from them.

## Done
- **M53.** A "History" button beside "Ask Aria" on product, customer (till and marketing), supplier, sale, supplier order and online order. One reader (`lib/record-history`), run only when opened. Says what, who, when, why Aria suggested it, the answer, and how it went. "Nothing recorded before <date>"; a list that is longer or unreadable says so instead. Undo for the owner, for an hour, where lib/undo kept it. A manager, or whoever is signed in on the till, sees only what their permissions allow. Price and cost edits are written down from now on.
- **M30.** Gift cards, "Not spent yet": how much, how old, whose. One reminder draft in Marketing, `{balance}` read again at the moment of sending. Nothing is sent without the owner's Send, and only to people who agreed to texts.
- **M87.** Three of the same answer in a row propose a rule, off until the owner says yes, with the three cases. Only from a list of suggestion kinds: never from warnings; a "yes" never for prices, orders or rosters. Words that remove the owner are refused. No gate reads a house rule.
- **M90-2, M91-2.** "How does this work?" at the top of 31 main screens: answer, setting, search, support. A test fails when a quoted button no longer exists. Support can be written to and works at 384. Menus untouched.

## Not done
- The full-screen till has no help line (no room); its help is on the till's home page and in search.
- Gift cards are not tied to a customer when sold, so the reminder reaches prepaid holders only.
- No Undo for a price saved on the product edit page: it writes two tables and lib/undo puts back one.
- The marketing list's own customers show only what is recorded against their id.

## Found, not touched
- The support page still shows support's staff controls (status, priority, "Admin reply") to the owner.
- `api/marketing/campaigns`, `api/aria/memory` and `api/aria/ask/escalate` trust `user_active_business` without checking ownership; `getBid` does check.

## Gates
Types 0. Canon rail clean. Full suite 10406 of 10406. 19 deliberate breaks, 19 red. `scripts/phone-pass/notice-flow.mjs` at 384 on the pretend shop: every step passed, over several runs because the development server restarts when it runs out of memory; pictures looked at. The help box on the till pages opened in the corner; it was centred after that, and the restart stopped that one picture being taken again. No production build (told not to).

## A person must check
- One product with real history on the live site: that the lists read well and quickly.
- The help sentences, read once by the founder.
