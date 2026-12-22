# RUN-PHONE-PASS: every owner screen on a 384px phone

## SUMMARY (23 Dec 2026)

Branch `phone-pass`, worktree `/home/claude/wt/phone`, local main merged in. Not pushed. No DDL, no production write, nothing sent.
118 screens (every page under `src/app/dashboard` except the parked warehouse, plus the owner app) were opened in Chromium
at 384px with the real app, real routes and a pretend database, measured, and looked at in batches.

**Three things to know**
1. **Many of your "dead" buttons were real.** Twelve called addresses that do not exist, about 290 never looked at the
   answer, and several lists never read back the column on screen. A refused save is now always said, and the screen no
   longer changes when the save failed.
2. **Two are left for you to decide** because they touch money and customers: recording a payment on a customer tab, and
   emailing a statement. Both have never worked. They now say so instead of doing nothing.
3. **URGENT, not changed:** payroll falls back to 11.5% super when a person has no rate saved, and the page says 11.5%.
   The ATO lists the final increase to the super guarantee from 1 July 2025 (12%). Check the runs already made.

## How to repeat it

    TURBO=1 bash scripts/phone-pass/start.sh           # the app + a pretend Supabase. No key set: nothing can be sent
    node scripts/phone-pass/walk.mjs --out /tmp/pp     # every page at 384 and 1280px: picture + measurements
    node scripts/phone-pass/walk.mjs --out /tmp/pp --click Timesheets /dashboard/staff      # a tab
    node scripts/phone-pass/walk.mjs --out /tmp/pp --mode empty|error                       # nothing yet / every read fails

The pretend database returns only the columns a route selects, refuses a column the live table lacks, a value its CHECK
refuses and a missing required value, and keeps writes. That is what exposed the lists that never read back.
TURBO needs a real `node_modules` folder, not a symlink. It needs about 3 GB free.

## Faults found and fixed

**One rule instead of one fix per screen (globals.css, 640px and under)**
- Titles printed a letter per line beside their buttons: the row holding an `h1` now wraps. Cards use `m-card-row`.
- Tables wider than the phone become one labelled card per row (`PhoneTables` + `lib/ui/phone-tables.ts`). Marked
  `data-keep-table` to opt out.
- Buttons, selects and fields are at least 40px tall. Switches keep their shape.
- White text under 50% strength (measured 1.9 to 4.4 to 1) raised above 4.5 on about 130 files; grey, green-on-green and
  white-on-pale-green labels too.

**Screens that were unreadable:** Autopilot, payroll runs, inventory top products and par levels, bookings week, missed
demand, dynamic pricing, recipes, invoices, compliance, settings and messages tabs, shift reports, daily briefing,
customers (the amount was pushed off the card), wholesale order. Timesheets and Team are cards with Approve in view.
"Make", boards, live numbers and tools had dark words on the dark dashboard, and white on white on one button.

**Buttons and lists that did nothing**
- Stocktake: opening one, saving a count and finishing it had no routes; every date said Invalid Date. Now wired to the
  counting engine, unchanged (a count never overwrites stock).
- Till loyalty settings never saved. Run-an-agent said "Done" whatever happened. Compare prices, write-a-post and Tag
  segment did nothing. The post calendar was always empty.
- Payroll list never sent the tax withheld ($NaN, and a $0.00 total). Cash flow showed "Supplier, Pay now" with no name or
  amount, for every order including received ones, and dropped the minus sign from negative money.
- Win-back and 20%-off buttons on Intelligence and the briefing sent a request the route always refuses: they now open
  the page where you write the message or set the price.
- A crash on wholesale when Aria's insight could not load. Three links to pages that do not exist.
- Staff labour cost used a guessed $25 an hour when a person had no rate. It now leaves them out and says how many.

**Times in UTC**
- A manual timesheet typed 9 am was stored as 9 am UTC and came back as 8 pm. Existing rows are not changed.
- The timesheet week was cut at UTC midnight, so Monday morning shifts sat in the week before.
- Scheduled campaigns, posts and promotions typed as 9 am would have run 10 or 11 hours late.
- Staff portal hours, "today" on Home, invoices, shift reports, locations and Xero used the UTC day.

## Rails (tests that stop it coming back)

`src/lib/ui/phone-pass.test.ts` (unread saves, faint text, raw time slices, server-drawn dates), `src/lib/api/screen-calls.test.ts`
(every address a screen calls exists and answers that method), plus tests for the new helpers. Seven mutations red.

## PARKED, needs a decision

- `customer-tabs`: PATCH `/api/pos/customers/[id]/balance` (how a tab payment is recorded, and where) and POST
  `/statement` (emails a customer about a debt). No routes exist.
- Super fallback 11.5% (`lib/staff/payroll.ts`) and the 2024-25 tax tables named on the page.
- Approving a timesheet recalculates pay and takes a PAID break off the hours (`api/staff/timesheets/[id]`); adding one does not.
- Timesheets typed in by hand before this change hold the wrong hour. Not touched.
- Same number three times on Home (Live revenue, Revenue today, Today so far) and two tiles twice. Removing a card is yours.
- POS: `/api/pos/setup`, DELETE `/api/pos/customers`, `/pos/customers/[id]/edit`, `/pos/reports/customers`,
  `/pos/settings/outlets` do not exist. The payslip prints without the business name.

## NOT DONE

- The final fixes to payroll, wholesale order, roster and the Staff / Inventory / Loyalty / Settings inner tabs were not
  photographed again: the box ran out of memory each time. They are covered by tests or are layout classes already seen
  working elsewhere. **Look at Payroll and Inventory > Reorder first.**
- 1280px and the all-reads-fail walk were not completed. Desktop rules are unchanged except text colours, shrinkable grid
  columns and the edits listed above.
- Ask rooms render only under the slower bundler here; ASK-LOOK-2 covered them. Warehouse is parked.
- Left as measured: red words on a red tint at 4.0 to 4.4 to 1, small text links under 40px, chart areas (Chart.js comes
  from a CDN that is blocked here), and server-made report and receipt times in `src/lib` (inventory reports, POS print).
- `npm run build`, `test:smoke`, `check:live`: not run (standing instruction / no session).
