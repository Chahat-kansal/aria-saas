# RUN-PARITY-3-13 — input everywhere & voice

Branch `parity-3-13-input-voice` (worktree `/home/claude/wt/inputvoice`, from `main` @ `1ae9b49`).
Autonomous (RULE 20). **Not pushed** (sprint brief: never push). No DDL. No secrets printed.

## SUMMARY (read this first)

**Phases done: 4 of 4. Parked: 1 item (a staff-profile editor for `preferred_language` — personal data).
Commits (branch `parity-3-13-input-voice`, NOT pushed):** `d5acb88` P1 · `7df8f15` P2 · `a099ce6` P3 ·
`a86a9cd` P4 · this summary commit.

**The three things to know:**
1. **A photo never changes stock or cost.** A docket photo (🧾, or 📎 + "we got this delivery") becomes a
   *proposed* stock receipt with the supplier cost changes it implies; a shelf photo ("count this shelf")
   becomes a *proposed* count. Both are propose-only types the executor refuses — the card offers "Save
   as plan", never Approve. Costs come from the canonical resolver, never the fabricated `cost_price`.
   Short PDFs are now read natively (tables and charts); spreadsheet totals are computed in code from
   every row and the model is told to quote them.
2. **In hands-busy voice mode, money needs the tap.** A spoken "yes, confirm" only arms a money action
   (promotion, invoice, PO, discount, docket receipt, or any unknown type); the on-screen Approve tap
   sends it. Non-money actions keep the spoken yes. Voice / speed / language are now on Settings → Voice.
3. **Aria replies in the owner's language and translates for staff.** A question written in Hindi,
   Punjabi, Chinese, Korean, Arabic or Vietnamese gets a reply in that language (decided in code; romanised
   Hindi is not detected). Staff messages have 🌐 Translate for staff (Haiku, ~$0.001 each) — allergen or
   dietary text is refused before any model call. Spoken "make a poster for Friday's special" now reaches
   the artifact maker as a printable poster.

**What to switch on (env names only):** nothing new is required. Already-existing keys light these up:
`GEMINI_API_KEY` (docket + shelf photo reader — without it the photo says it could not be read and
proposes nothing), `ANTHROPIC_API_KEY` (native PDF, translation), and VOICE-1's `DEEPGRAM_API_KEY` /
`ELEVENLABS_API_KEY` / `AZURE_SPEECH_KEY`+`AZURE_SPEECH_REGION` for server dictation and hands-busy mode.

**Gates:** scoped `tsc -p` over every changed file and its import graph = 0 each phase. **Full-project
`tsc --noEmit` could not complete in this sandbox — OOM-killed (137) five times, including with 7 GB
free; Vercel's build is the first full typecheck.** vitest in four chunks: 5,246 tests green (app 748,
components 60, lib/aria 2,324, rest 2,114). eslint clean on changed files. canon-rail-guard pass.
eval:ask **374/394** (362 baseline + 12 new, all 12 pass). Cost: **+$0.0109/business/day** mid.

**NOT verified in a browser or against live providers** (no cloud browser, no build, no keys used): the
photo routes, the translate route and the UI were proven by unit/route tests with the model and DB
mocked, plus the Ask eval's real-lane prompt checks. The founder should try on a phone: 🧾 → photo of a
real docket → card lines; 📎 + photo + "count this shelf"; Hindi question → Hindi reply; staff message →
🌐 Translate; hands-busy → "make a promotion…" → "yes, confirm" → tap.

---

## PREFLIGHT — what already existed (RULE 16 #3: the parity report understated it)

| row | parity report said | live code (21 Dec 2026) |
|---|---|---|
| E1 attach any file | Partial | **Done** (ASK-PARITY-1 P3): 📎 takes images, PDF, xlsx/xls/csv, txt/md/json, 5 max → multipart to `/api/aria/ask` |
| E5 paste / drag-drop | Missing | **Done** (ASK-PARITY-1 P3): `onPasteFiles` on both composers, `onDrop` on the surface |
| E7 project knowledge files | Missing | Files library exists (PARITY-FEAT-1 P3: 📁 + `?attach=`); RAG is PARITY-4's job — not this sprint |
| E8 files to/from connected apps | Missing | PARITY-11 (Drive/Gmail into Ask, save to Drive) — not this sprint |
| E6 code execution | = BRAIN-7 | `src/lib/sandbox/*` exists (BRAIN-7) — not this sprint |
| M1 dictation | Partial | **Done** (VOICE-1 P2): server STT when a key is set, browser speech otherwise, in the Ask composer |
| M2 two-way voice | Missing | **Done** (VOICE-1 P3): hands-busy mode with spoken read-back; **gap: a spoken yes approved money actions alone** |
| M3 voice choice / speed | Partial | **Done** in the Ask popover (VOICE-1 P2); **gap: not on the Settings page** |
| E2 native PDF | Partial | text only (pdf-parse) — **gap** |
| E3 spreadsheet maths in code | Partial | raw CSV text to the model — **gap** |
| E4 photo → proposed receipt | Partial | receipt reader summarises only — **gap**; shelf count — **gap** |
| M4 voice → artifact | Missing | **gap** |
| M5/M6 translation, multilingual | Missing | **gap** (`staff_members.preferred_language` exists, all 6 rows null, no UI reads it) |
| M7 dictate into any field | Missing | `VoiceInput` is reusable (`onTranscript`), used only in Ask |

Tables (read live, project `nxfzippunqvqsvkmwtjv`): `aria_tenant_files` **applied** (ddl-pack 04);
`pos_products` (id, name, sku, barcode, supplier_sku, supplier_barcode, cost_price, deleted_at …);
`pos_outlet_inventory.items_on_hand`; `staff_members.preferred_language` (text, all null);
`aria_conversations.pending_action`. No schema needed by this sprint.

---

## PHASE 1 — Inputs (E2, E3, E4)

**Changes**
- `src/lib/aria/attachments.ts` — PDFs ≤ 10 pages and ≤ 10 MB are sent as a native `document` block
  (Anthropic PDF support, read live 21 Dec: base64 `{type:'document',source:{type:'base64',media_type:'application/pdf',data}}`;
  text + page images, ≤1,568 image tokens/page). Their text is not pasted a second time. Longer PDFs
  keep the map-reduce path unchanged; `extracted_text` is still kept for every other consumer.
  Spreadsheets: every row is analysed in code and the facts lead the attachment text.
- `src/lib/aria/files/sheet-analysis.ts` (new) — AU money parsing, per-column totals/means/min/max,
  group totals (text × numeric), "COMPUTED BY CODE … never re-add a column yourself". Junk cells are
  counted as non-numeric, never as zero.
- `src/lib/aria/input/photo-proposal.ts` (new) — `photoProposalKind`, product matching (barcode/SKU,
  then an untied name ≥ 0.6), `buildDeliveryProposal` (`receive_delivery`: lines, supplier cost
  changes, unmatched lines, "no cost on file"), `buildShelfProposal` (`stock_count` vs the system
  figure; unknown stays unknown).
- `src/lib/aria/input/shelf-vision.ts` (new) — shelf counts via the SAME vision path the docket
  reader uses (callGemini gemini-2.5-flash, agentKey `document_vision`). Inert without `GEMINI_API_KEY`.
- `src/app/api/aria/ask/photo-proposal/route.ts` (new) — photo → proposal, staged as
  `pending_action` like every Ask action. **Writes only the conversation turn and the pending action.**
- `action-planner.ts` — `receive_delivery`, `stock_count` added to `ActionType` and to
  `PROPOSE_ONLY_ACTION_TYPES` (NOT to `PLANNABLE_TYPES`). The executor already refuses propose-only
  types before its switch, `/api/aria/ask/action` confirm saves them as a plan, the pending-action
  lane does the same. `action-executor.ts` / `works/capabilities.ts` — the two exhaustive records
  gained the two types (capability gate `propose_only`, reason `money`).
- `action-approval.ts` — money lines for `receive_delivery`: the PRINTED docket total (or "Not known"),
  and the number of supplier cost changes. `ActionApprovalCard.tsx` — the propose-only note says
  stock/costs never change from a photo.
- `AskAriaTransition.tsx` — 🧾 now posts photos to the proposal route (same reader, same summary,
  plus the card); one photo + "we got this delivery" / "count this shelf" in the 📎 composer takes
  the same path (not in a private chat). The 🧾 input accepts images (it only ever read images).
- Tests: `photo-proposal.test.ts`, `sheet-analysis.test.ts`. Rewritten (old behaviour asserted, new
  behaviour now): `ask-parity.test.ts` (reader kept → via the proposal route), `works/plan.test.ts`
  (11 → 13 writes, explained in the file).
- Evals: `tasks-inputvoice.ts` (+5, subject `inputvoice`, `lib/aria/input/eval-compute.ts`), wired by
  one import + one spread + one case in `ask.eval.ts`, one union member in `tasks.ts`.
- Cost: `scripts/ai-cost-model.json` +2 components (native PDF mid $0.01, shelf vision mid $0.0003).

**Sweep** — `ActionType` exhaustive records: 2 found (executor categories, capabilities), both
updated. `/api/aria/ask/upload` callers: 1 (the 🧾 button) — now behind the image check; route kept.
`parseAttachment` consumers: 3 (ask route, main strategy, connectors/providers.ts) — the new fields are
additive; connectors still read `extracted_text`.

**Mutation checks** — (a) removed the two types from `PROPOSE_ONLY_ACTION_TYPES` → 2 tests red.
(b) disabled the native `document` block → 1 test red. Restored, green.

**Gates** — tsc: the full-project run was OOM-killed twice (exit 137 — other agents' tsc processes
share the 8 GB box); a scoped `tsc -p` over every changed file and its import graph = **0**. vitest on
works / ask / action-approval / ask-aria-ax / input / files: 598 → green after the two rewrites.
eslint on changed files: clean. canon-rail-guard: pass. eval:ask **367/387** (362 + 5 new, all pass).

**Not done** — mobile share-sheet (Web Share Target needs a service-worker POST handler; the phone's
file picker already offers the camera through 📎 and 🧾). Applying a saved receipt/count is the
owner's own step (Inventory); there is deliberately no executor.

## PHASE 2 — Dictation (M1 verified, M7 built)

**Already done, skipped (RULE 20):** M1 server dictation + browser fallback in the Ask composer, on
phone and desktop — VOICE-1 P2 (`VoiceInput` → `/api/voice/stt` when `serverSttFor` says a provider
covers the device language; Web Speech otherwise; renders nothing where neither exists).

**Changes (M7 — dictate into any Aria field)**
- `src/lib/voice/dictation.ts` (new) — `appendDictation`: a field APPENDS what was said (the Ask
  composer keeps replacing — a question is one utterance).
- `src/components/voice/DictateInto.tsx` (new) — the SAME `VoiceInput`, appending, 44px target.
- Wired into the staff message body (`dashboard/staff/messages`) and the announcement body
  (`dashboard/staff/announcements`) — the two owner→staff free-text fields.

**Sweep** — `<textarea` in dashboard/components with staff/roster/note/message names: 5 files; 2 wired
(the two owner→staff bodies). Not wired: staff/training, staff/[id], inbox — listed, not taken (a
mic on every textarea is a design call; the component makes each one a two-line change).

**Mutation** — `appendDictation` returning only the new words → 1 test red. Restored, green.

**Gates** — scoped tsc 0 · vitest dictation 2/2 · eslint clean.

## PHASE 3 — Hands-busy voice: money needs the tap; voice choice and speed in Settings

**Already done (VOICE-1 P3):** talk → answer aloud; a proposed action is read back (title, count, the
card's own money lines); propose-only never takes a spoken yes; muted never listens for one.

**The gap found:** a clear spoken "yes" called `onApprove` for EVERY action, money included.

**Changes**
- `src/lib/voice/hands-busy.ts` — `needsTapToApprove(p)`: money is read from the ONE place that
  already decides it, the capability registry's `gate_reason: 'money'` (works/capabilities.ts), or a
  dollar line the card shows (`actionMoneyLines`); an UNKNOWN type counts as money.
  `parseSpokenMoneyConfirm`: for money only "confirm"/"approve" (e.g. "yes, confirm") arms it — a bare
  "yeah"/"ok" does not. `readBackScript` asks money actions for "yes, confirm — then tap Approve".
- `HandsBusyVoice.tsx` — for money, a spoken confirm calls `onArmMoney` (never `onApprove`) and says
  "tap Approve on the screen to finish". Non-money actions keep the spoken yes (VOICE-1 behaviour).
- `AskAriaTransition.tsx` — `onArmMoney` puts "Confirmed by voice — tap Approve to finish. Nothing has
  run." on the card. The tap is the existing approve path.
- `dashboard/settings/page.tsx` — Voice tab now also shows the per-device voice / speed / dictation
  language control (`VoiceSettings`, the same prefs the Ask 🎙️ writes). Renders nothing without a provider.

**Decision (standing table: two plausible implementations)** — the tap stays sufficient ON ITS OWN
outside voice mode (that is the card's existing behaviour; RULE 0). Inside voice mode a money action
needs both: the spoken confirm (arms) and the tap (sends).

**Test rewritten** — `hands-busy.test.ts` read-back expectation for a promotion (now money wording),
reason written in the file; +4 tests. **Mutation** — `gate_reason === 'money'` → `return false`:
2 tests red. Restored, green. **Evals** +4 (money needs the tap ×3, a non-money control) → 371/391.

**Gates** — scoped tsc 0 · vitest src/lib/voice 93/93 · eslint clean.

## PHASE 4 — Voice → artifact, multilingual replies, staff translation (M4, M5, M6)

**Changes**
- `src/lib/voice/spoken-request.ts` (new) — `spokenToRequest`: strips speech filler and the wake word
  ("um, okay Aria, …") so BRAIN-8's `detectArtifactRequest` sees the request as typed; a SPOKEN
  poster/flyer/sign (no image/photo/picture word) becomes a *printable* poster — BRAIN-8 lays it out
  as PDF + PNG + HTML. Used only on hands-busy voice turns (`AskAriaTransition` `onAsk`); the owner's
  bubble shows what was actually said.
- `src/lib/aria/language/reply-language.ts` (new) — language decided IN CODE from the question's
  script (Devanagari→Hindi, Gurmukhi→Punjabi, Han→Chinese, Hangul→Korean, Arabic, Vietnamese tone
  marks), ≥ a third of the letters (a foreign product name does not switch it). VOICE-1's language
  list, not a copy. `replyLanguageFact` appended to the main lane (`strategies/main.ts`, after the
  feedback fact) and the general lane (`strategies/general.ts`). English adds nothing.
- `src/lib/aria/language/staff-translate.ts` + `src/app/api/aria/translate/route.ts` (new) — translate
  a staff message into the staff member's saved language (`staff_members.preferred_language`) or one
  the owner picks; Haiku via the gateway (`agent_key staff_translate`, logged to aria_ai_calls); body
  via `validateBody` (M21). **Allergen/dietary content is refused whole (422) before any model call**
  (RULE 6). Sends nothing, stores nothing. `src/components/staff/StaffTranslateHelper.tsx` on the
  staff message composer: 🌐 Translate for staff → shown for the owner to check → "Add to message"
  keeps the English and adds the translation under it.
- `types.ts`/`agents.ts`/`router.ts` — `staff_translate` added to the AgentKey union and its two
  exhaustive records (category `staff`, model haiku).

**P1 fix found here (canon rail `direct-cost-read`, only visible once P1 was committed):** the photo
route read `pos_products.cost_price` directly — a price×0.4 back-calculation on most rows. It now
uses the canonical `resolveCostBatch` (outlet → last delivery → PO → catalogue, unknown as null) and
the card names a non-outlet tier ("current cost is a catalogue figure"). Also: the 🧾 fetch was
split into two literal `fetch()` calls so `no-fake-controls.test.ts` (route-existence guard) sees
both routes — it went red on the ternary.

**Evals** +3 PROMPT tasks that run the REAL main and general lanes and grade the captured prompt
(Hindi → "write the whole reply in Hindi" in both; English → no language block) → **374/394**.
**Mutation** — (a) main-lane fact removed → eval `inputvoice.lang.main-hindi` FAILED (373/394);
(b) allergen guard disabled → route test red (the model was called). Restored, green.

**Parked (standing table: personal data)** — an editor for `staff_members.preferred_language` on the
staff profile. The column exists (all 6 live rows null) but the profile PATCH whitelist does not
include it; adding a personal-data field to a staff record is the founder's call. Until then the
helper says "<name> has no language set — pick the language" and the owner picks per message.

**Not detected (honest limit):** romanised Hindi/Punjabi ("kal kitna bika?") is Latin script →
answered in English.

**Gates** — scoped tsc 0 (changed files + import graph) · vitest chunks: src/app 748/748,
src/components 60/60, src/lib/aria 2324/2324, everything else 2114/2114 after the M21 fix · eslint
clean · eval 374/394.
