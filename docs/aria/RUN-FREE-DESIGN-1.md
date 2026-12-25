# RUN-FREE-DESIGN-1 — files that do not all look the same, and an editor that works (26 Dec 2026)

Founder: "aria is using the same design everywhere and also open and edit button doesn't even work also a few more features on ask aria doesn't work".

## What was true
- **One template.** Every report, menu, letter, deck and poster was poured into `render/html.ts` (one cover band, one circle, one row of cards). Free design existed (`writeSourceHtml`) but only behind `ARIA_SANDBOX=1`, which is off. Switching it on would still have failed: the Anthropic client gives up at 35 s whatever timeout the caller asks for.
- **No change was ever saved.** 0 of 5 versions in production had an `edit_instruction`; the logs show no edit request in the minutes after the founder's catalogue was made. The exact press that failed for him was not reproduced: in Chrome the pane opened. Four faults around it were, all fixed below.
- **"Category is null".** The file maker read `pos_products.category` (0 of 74 filled) instead of `pos_categories` (72 of 74). 74 of 74 products have a photo and none could be used.

## What changed
- `design/free.ts`, `writer.writeDesign`: the model writes the page; code fills every figure, row, bar, chart, photo and logo from the ledger. Different starting points each time, avoiding the shop's last six looks. Word, PowerPoint and charts take the page's colours and faces.
- Changes: words the owner retypes are placed by code (no model). Anything else is a small patch. "New look" designs it again. Old versions stay.
- `PageFrame` + `DocPane`: whole page in proportion, taps read by our page (Safari never calls listeners inside a script-less frame), a change box that is always there (a voucher is a picture and had no words to tap), zoom.
- Ask Aria: a chat started before the shop's details finished loading was reopened over itself and could drop to the welcome screen. A reopened chat could also come back empty. Both fixed.
- Under a file card: the dead "Chart" button is gone, "PDF" opens its tab on the tap itself (phones block a late one), "Refresh figures" no longer runs off a phone screen, the job strip can no longer push the chat out.

## Safety — a decision to know about
BRAIN-8 rendered model-written HTML only in the sealed sandbox. It now also prints in-process, with: parsed and stripped of anything that runs or loads, a no-network rule written into the page, page JavaScript off, previews with no `allow-scripts`. `ARIA_FREE_DESIGN=0` goes back to the templates.

## Not done / not checked
- The live model has not drawn a page yet: no key here. The path was proved with stand-in pages, the founder's real 74 products and a real browser.
- Reels, live numbers, boards and tools keep their own designs.
- Safari itself was not run; the change removes the thing it does not support.

Cost: +$0.08/business/day at the mid estimate; about 10 to 13 US cents a new file (was 3 to 8), about 2 a change, 0 for retyped words.
