# RUN-MS-TILL (26 and 27 Dec 2026)

M66 POS-HARDWARE and M62 POS-OFFLINE. Branch `ms-till` from `origin/main` b2cbd31e. Not pushed. No LLM call added. No database change made; one draft
(`ddl-pack/31_one_open_register.sql`). No real printer, drawer, message, payment or live row was touched.

## Was it true? Each claim checked in the code first
| claim | found |
|---|---|
| the drawer code has no caller | true. Its pulse also broke Epson's own rule: the rest must be longer than the pulse; it was equal |
| the printer is chosen again for every receipt | true: every press opened the browser's list |
| no kitchen printer | true. A byte builder with no caller, which never used the paper width |
| "Open Drawer" on the close page does nothing | true: a button with no action |
| opening and closing need a signal | true |

## Found on the way, and fixed
- **"Switch cashier" closed the register on the server.** It sends only a name; the route closed whatever it was sent. The till went on selling.
- **A second close was answered "ok" and thrown away**; on the end-of-day page it wrote over the first count.
- **A sale made offline whose register was closed before it arrived** went to whichever register was open, or none, so both counts were wrong.
- **Docket, Counter and Tiles did not open with no signal.** Only the current till's page was kept on the device.
- **"Test" on the Hardware page sent nothing and recorded a success** ("Online"). Editing a network device was always refused by the database.
- **The close page always said "All sales uploaded".** It counts now.
- Network printing posted to a route that never existed. A web page cannot reach a printer on the shop's network by itself, so it says that.
- A long item name was cut off on the thermal receipt; "é" and "ñ" went out as two wrong letters.

## M66: what staff can do now
- Settings, Hardware, "Printers on this till": pick the printer once per till (USB, or serial and Bluetooth serial). It is found again without asking. Epson
  or Star, 80 or 58 mm, test page, drawer test, "print after every sale".
- The drawer opens on a cash sale, the cash part of a split, and a cash refund. "Open drawer" (till tools and close page) asks why. The reason is
  on the device before the drawer moves, then in `pos_audit_log` and the audit page, once. A person whose drawer permission is off needs a manager PIN.
- Kitchen dockets follow the kitchen screen's own tickets and areas: sales, tables, held courses, online orders, CANCEL. Once each. If a print
  stopped half way, the next one says it is printed again. A note with letters the printer does not have says so on the docket.
- Out of paper, cover open, off, busy: said in words, with "Print again". Never in the way of a sale. "Print last receipt", and sales history can print too.
- iPhone, iPad, Safari, Firefox: told plainly that they can only use the print window, and cannot open a drawer.

## M62: no signal
- Opening, sales and closing are kept on the till and sent in that order. A close waits until its sales are in, so the count is right. An
  opening has its own id and a close its own moment, so a lost answer never makes two. The real times are kept.
- Questions a person answers, with nothing changed before that: already open elsewhere ("same cash drawer?"); already closed elsewhere (which count?);
  sales that came in after a close (correct what was expected, or leave it). Changing a finished count takes a manager PIN and keeps the old figures.

## Proof
- `till-printers.test.ts` (bytes copied from the makers' lists), `kitchen-dockets.test.ts`, `register-offline.test.ts` (the real queues and routes on a database that remembers).
- 16 deliberate breaks, 16 red. One test first failed one run in two: two closes in the same thousandth of a second were taken for one. Real, fixed.
- Till replay against main: 66 of 66 (3 new scenarios). Docket, Counter, Tiles against the current till: 66 of 66 each.
- `till-offline-check.mjs`: both till pages open with no signal; with the old worker the second fails.
- Bytes checked against: Epson ESC/POS reference (ESC p, GS V, DLE EOT, ESC !); STAR Line Mode Command Specifications rev 0.70; TSP600/700/800 Programmer's Manual.
- The real app on the pretend shop (`scripts/phone-pass/till-hardware-flow.mjs`, a pretend USB printer): Counter and Tiles at 1280, 11 of 11 steps. At 384, the current till and Docket: 11 of 11 each on the merged tree. Earlier runs on a busy
  machine missed the kitchen docket inside the 20 second wait several times; three repeats with the ticket watched all printed it, and the last runs wait for the ticket first. The cause of the misses was not found. It showed one wrong message ("closed on
  another till" when this till had just opened its own); fixed, with a test.

## Only a real printer can show
1. That it prints, cuts and is readable, on an Epson and on a Star; the width on 58 mm.
2. That the drawer opens (some need the other pin; only pin 2 is sent).
3. Paper out, cover open and power off are noticed. A cheap printer may never answer; then only a stuck print is noticed.
4. Windows: Chrome cannot take a USB printer that Windows' own driver holds. It says so; such a printer needs the WinUSB driver or a serial port.
5. Star printers set to StarPRNT mode, not Star Line: the cut, drawer and sizes should be the same; not checked against that list.

## Not done, and why
- **Kitchen dockets with no signal.** The tickets are written by the server, so a docket for an offline sale prints when the signal is back. The till
  says it has to be online. Printing from the till itself risks two dockets for one meal; it needs its own design.
- **Network printers directly** (Epson ePOS, Star webPRNT). They need a certificate on the printer and a looser security header on the site: a decision, not a fix.
- One kitchen printer per till. A second one can hang on another till.
- The close and end-of-day PAGES still need a signal. The till's own "Close register" does not.
- The till does not check the "may open or close the register" permission: the app never sent who is asking. As before.
