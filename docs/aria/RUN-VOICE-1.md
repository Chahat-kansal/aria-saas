# RUN-VOICE-1 — server voice, hands-busy mode, phone line, "Connect voice"

Branch `voice-1` (worktree `/home/claude/wt/voice`, from `main` @ `c51d1bb`). Autonomous (RULE 20).
**Not pushed** (sprint instruction: never push). No DDL. No secrets printed.

Founder's instruction (verbatim): *"Build the feature don't pick anything just build it in such a way
that you just need to connect the account and that's it."*

## SUMMARY (read this first)

**Phases done: 5 of 5. Parked: none. Commits (branch `voice-1`, NOT pushed):** `f00655b` P1 ·
`189e506` P2 · `15b3993` P3 · `9d3c108` P4 · `f963349` P5 · `bcd5cc7` merge of main (brain-1-3,
clean, no shared files) · `e14c60b` route-exports fix found by the full suite on the merged tree.

**Everything is inert until a key is added. With no keys, nothing a user sees changes** — the 🎙️ and
🙌 buttons render nothing, the mic and read-aloud are the browser's own as today, the phone routes
answer 404. The only new visible thing is Settings → **Voice**, which explains how to connect.

**The three things to know:**
1. **To switch voice on, add ONE provider's env vars in Vercel and redeploy** — recommended
   `DEEPGRAM_API_KEY` (dictation in all 7 languages + 2 Australian voices). Add `ELEVENLABS_API_KEY`
   too if staff need Punjabi/Arabic read-aloud. Azure (`AZURE_SPEECH_KEY` + `AZURE_SPEECH_REGION=
   australiaeast`) if audio must stay in Australia. Then Settings → Voice → **Test voice**.
2. **Phone line:** `PLIVO_AUTH_ID`, `PLIVO_AUTH_TOKEN`, `PLIVO_NUMBER_MAP` (`{"+61…":"<business id>"}`),
   optional `PLIVO_FROM_NUMBER` for outbound; set the Plivo app's Answer URL to
   `/api/voice/plivo/answer`. Callers get the **website-chat brain** (guarded; needs website chat
   enabled), never the owner brain. **Call recording is OFF and cannot be switched on** until AU
   consent law is reviewed — that is your decision to make, recorded here.
3. **Not verified in a browser or against live providers** (no keys, no session, cloud browser and
   build excluded by the sprint). Proven by 100+ unit/route tests with providers mocked and 11
   mutation checks (two of which failed to fail first time — both findings fixed, see P4). Request
   shapes were read live from the docs; points the docs did not settle are marked UNVERIFIED in code.

**Gates on the merged tree:** vitest 4718/4721 — the 3 others: 2 load timeouts in
`authz-sweep-p3.test.ts` (pass alone; untouched files) + route-exports (fixed in `e14c60b`, then
green). Canon rail: pass. eslint on changed files: clean. Full tsc: see final line below.


---

## PREFLIGHT

**What already existed (RULE 16 #3 — reports understate):**

| piece | where | state |
|---|---|---|
| Mic button | `src/components/aria/VoiceInput.tsx` | Web Speech API only, en-AU, returns `null` where the browser has no recogniser (Firefox). Used by the default Ask surface (2×) and the classic page. |
| Read-aloud | `src/lib/aria/headTTSBridge.ts` → `AriaTalkingHead` | `window.speechSynthesis` only (kokoro worker disabled in `initVoice`). Lip-sync by viseme schedule. |
| Per-device mute | `src/lib/aria/avatar-mute.ts` + `AskAriaTransition.tsx` | Built in ASK-PARITY-1 P5. Muted → the avatar is handed `''`. |
| Approval path | `src/lib/aria/action-approval.ts` + `ActionApprovalCard` | approve = `POST /api/aria/ask {message:'confirm'}`; reject = `/api/aria/ask/action {intent:'cancel'}`; `proposeOnly` cards offer no Approve. |
| ElevenLabs | `src/app/api/social/generate-voiceover/route.ts` | Social voiceovers only; reads `ELEVENLABS_API_KEY`. Its default voice id is reused, not copied into a second constant. |
| Twilio | `src/app/api/twilio/webhook/route.ts` | Retired (410). SMS is ClickSend. Untouched. |
| Customer-facing brain | `src/app/api/public/widget/chat/route.ts` | Guarded public chat: dietary questions answered by code, prices/stock rendered from structured fields (`public-chat-guard.ts`). |
| Decisions | `createDecision()` + `/api/owner/decisions` | Approve only flips status ("EXECUTE HOOK: <kind>" seam). |
| `aria-voice-guide.ts` | protected (RULE 5) | NOT touched. It is a system prompt, unrelated to speech. |

**Tables touched (read live 20 Dec 2026, project `nxfzippunqvqsvkmwtjv`):**
- `aria_ai_calls` — `provider` CHECK has no speech vendor → rows use `provider='other'`, vendor in
  `model_provider` (unconstrained). `role` CHECK includes `other`. `cost_tag` regex
  `^[a-z0-9][a-z0-9_:.-]{0,63}$`. `cost_usd_micros ≥ 0 or NULL`.
- `aria_autopilot_actions` — status CHECK `pending|approved|rejected|executed|dismissed|expired|superseded`;
  domain CHECK `money|people|growth|supply|compliance`; priority `urgent|important|routine`.
- `widget_configs` — read only (chat_token, enabled, allowed_domain).
- **No voice/call/phone table exists.** Nothing here needs one to work; see PARKED for what a table
  would add.

**Docs read live for request shapes (WebFetch, 20 Dec 2026)** — Deepgram listen/speak/auth-grant/
tts-models/websocket-auth; Azure short-audio STT + TTS REST; ElevenLabs STT/TTS-stream/tokens/models;
Plivo GetInput/Speak/make-a-call/signature-validation (+ the plivo-node SDK's `v3Security.js` source,
ported because the docs page contradicts itself). Every point the docs did not settle is marked
UNVERIFIED in the adapter that depends on it.

---

## PHASES

### GATE NOTE — read before trusting any "tsc 0" below

Full-project `npx tsc --noEmit` was **OOM-killed (exit 137) on every attempt** during the phases:
this 8 GB host runs several agents' tsc/vitest at once, and the kernel kills the largest process
(ours, ~3.2 GB RSS at death) whenever available memory dips. It never reported an error — it never
finished. Per phase the type gate was therefore a **subset project** (`tsconfig.voice-check.json`,
not committed): every new voice file + every file that imports a changed module
(AskAriaTransition, classic/ax/ask-aria pages, AriaTalkingHead, AriaFloatingPanel, TalkToAria,
settings page) and their transitive imports — 0 errors. The full-project result on the final merged
tree is recorded in the SUMMARY. `npm run build` skipped (sprint instruction).

### PHASE 1 — provider-agnostic speech layer (`src/lib/voice/`)
- **Files:** types, languages, select, pricing, log, status, speakable, providers/{deepgram,azure,
  elevenlabs,shared}, telephony/{status,recording-consent}; routes `/api/voice/{status,token,stt,tts}`;
  tests select/providers/pricing + `api/voice/voice-routes.test.ts`; `scripts/ai-cost-model.json`
  (+2 nonAiCosts rows, $0 while inert).
- **Selection:** `VOICE_PROVIDER` override (`browser` = off-switch) → else first configured of
  Deepgram → Azure → ElevenLabs → per language, first that supports it → none = `null` = the
  existing browser path. Presence only; values never leave the adapter's own header.
- **Ledger:** every call writes `aria_ai_calls` with `provider='other'`, vendor in `model_provider`
  (the live `provider` CHECK has no speech vendor), `cost_tag voice:*`, `cost_usd_micros` from dated
  list prices — NULL when duration unknown, never 0.
- **Reused, not copied:** `cleanForSpeech` (headTTSBridge) for server text; the ElevenLabs default
  voice id already used by social voiceovers; `withBusinessContext` (owner auth, canonical resolver).
- **Sweep:** `grep -rlE "deepgram|AZURE_SPEECH|single-use-token|/v1/speak"` outside src/lib/voice → 0.
  ElevenLabs direct callers outside the layer: 1 (`social/generate-voiceover`, voiceover-to-storage,
  different job — left alone, listed).
- **Mutation:** made selection ignore env presence → **10 tests red** (incl. the route "inert without
  keys" test). Restored.
- **RULE 11:** `npx tsx scripts/ai-cost-model.ts` → AI $1.2191/biz/day unchanged; voice rows
  $0.0000/biz/day (inert). When connected (estimates in the json basis): Deepgram $0.356/day,
  Azure $0.468/day, ElevenLabs $0.427/day, Plivo $0.195/day + unknown speech-recognition charge.
- **UNVERIFIED (marked in code):** Deepgram raw-audio Content-Type; Deepgram JWT on a browser socket;
  Azure regional STT host + voices/list + `riff-16khz-16bit-mono-pcm`; ElevenLabs speed field,
  voices shape, realtime socket URL, Scribe language list.

### PHASE 2 — wired into Ask: server dictation, server read-aloud, voice settings
- **VoiceInput** (additive): when `/api/voice/status` says an STT serves the device's dictation
  language, the mic records ONE 16 kHz WAV take (ends on a pause or a second tap) → `/api/voice/stt`
  → composer. Works in Firefox now (it rendered nothing there before when a provider exists). A
  server failure flips the button back to the browser recogniser for the visit and says why in its
  title. No provider → byte-identical browser behaviour, except `recognition.lang` now follows the
  device's language pref (default still en-AU).
- **Read-aloud:** `headTTSBridge.configureServerVoice()` — when set, `speakAriaText` fetches server
  audio, decodes it, plays it through the bridge's own AudioContext source (so `stopAriaSpeech`/mute
  stop it), and scales the existing viseme schedule to the real duration (lip-sync kept). Any failure
  → speechSynthesis. Mute is untouched: the surface still hands the avatar '' when muted.
- **VoiceSettings** popover (🎙️ next to 🔊): dictation language (en-AU, hi, pa, zh, vi, ar, ko),
  voice (provider list via `/api/voice/voices`), speed 0.7–1.5. Per device (localStorage). Renders
  nothing without a provider.
- **Mutation:** deleted the server branch → **2 red**. Inverting the guard leaves "inert" green —
  by design, `serverSpeak()` re-checks the config and falls back (inert path protected twice).

### PHASE 3 — hands-busy voice mode
- `src/lib/voice/hands-busy.ts` (pure) + `HandsBusyVoice.tsx` (🙌). Talk → Ask → reply spoken →
  a proposed action is READ BACK (title, count, `actionMoneyLines` — the card's own figures, never
  recomputed) → listens for a **strict** yes/no (≤ 6 words; "yes but…", "no, yes", "yes actually wait"
  → nothing). Yes → the existing `approveProposal` (POST /api/aria/ask `confirm`, every server gate).
  No → the existing `rejectProposal`. Two unclear answers → "I'll leave it on screen for you to tap."
  **Propose-only actions are never offered a spoken yes. Muted → no spoken yes either** (the read-back
  was not heard). Three silent takes → the mode switches itself off. Nothing auto-executes.
- While on, the mode owns speech and the avatar is handed '' (no double speaking). Two surface tests
  pinned the old literal `avatarText` line — rewritten to allow the guard, with the reason in each
  test file (standing table: rewrite, never delete).
- **Mutation:** removed the "amend" guard → **3 red**; removed propose-only from
  `canApproveByVoice` → **1 red**.
- **Not done:** lip-sync while hands-busy speaks (it uses an <audio> element, not the avatar bridge);
  voice-to-artifact (M4) and live staff translation (M5) — not in this sprint's P1–P5.

### PHASE 4 — telephony (Plivo; Telnyx/Twilio voice stubs; SMS stays ClickSend)
- **Inbound:** `POST /api/voice/plivo/answer` → greeting by business name → `<GetInput inputType="speech"
  language="en-AU">` → `POST /api/voice/plivo/turn` per caller sentence (max 12 turns; "bye" ends it).
  Business = the dialled number via `PLIVO_NUMBER_MAP` (re-derived every turn, never from the query).
  Every request must carry a valid **X-Plivo-Signature-V3** (ported from the plivo-node SDK source —
  the docs page contradicts itself) or it gets 403. No Plivo keys → 404, nothing happens.
- **The brain on the phone — DECISION (standing table, "two plausible implementations"):** a caller is
  an unauthenticated stranger (caller ID is spoofable), so calls go to the **guarded website-chat
  brain** (`api/public/widget/chat`, called in-process like api/owner/decisions does for hypotheses),
  NOT the owner brain. Allergen/dietary answers are written by code from structured fields, prices
  and stock rendered from the catalogue, its rate limits + ledger rows apply. Speech → text → that
  route → text → `<Speak>`: no speech-to-speech model anywhere. The caller's number is never stored
  as the visitor id (sha256-derived `phone:…`). No website chat enabled → "not set up yet", hang up.
- **Recording — FOUNDER DECISION RECORDED:** OFF. `RECORDING_LEGAL_CONFIRMED = false` is a code
  constant (not env, not a toggle) because AU state call-recording consent law was not researched.
  No XML contains `<Record>` (tested); the settings switch is shown disabled with that reason.
  **To turn it on:** legal advice first, then a reviewed commit flipping the constant AND building the
  consent announcement — the XML builder throws if the constant flips without it.
- **Outbound = approval-gated, three steps:** propose (`POST /api/voice/calls` → PENDING
  `voice_outbound_call` decision via `createDecision`, `requires_stepup: true`, owner's exact script
  in action_data) → approve in Decisions (unchanged route) → place (`POST /api/voice/calls/:id/place`,
  APPROVED only, atomic claim on `executed_at`, success → `executed`, failure releases the claim and
  records why). The connected call speaks the owner's script verbatim, never model text.
- **Sweep:** ClickSend/SMS paths touched: 0. `api/twilio/webhook` (410) untouched. Other callers of
  `widget/chat` POST: 1 new (phone-brain).
- **Mutations:** (a) removed signature check → **1 red**. (b) removed `.is('executed_at', null)` from
  the claim → **0 red — FINDING**: the sequential double-tap test was also stopped by the status
  re-read, and the fake DB returned live row objects, so a later write leaked into an earlier read and
  hid the race. Fixed the fake (reads return copies, like a database) and added a SIMULTANEOUS
  double-tap test → **1 red**. (c) removed the pending check → **0 red — FINDING**: the claim's
  `status='approved'` filter is a second guard; removing both → **1 red**.
- **UNVERIFIED:** raw HTTP Basic on the Call API (docs show SDK only); Plivo's GetInput speech
  recognition price (BilledAmount exists, rate not researched); behaviour against a live Plivo call
  (no account) — signature port verified against the SDK's code, not a live request.

### PHASE 5 — "Connect voice" settings card + Test button
- **Settings → Voice** (new tab appended at index 5; every existing tab keeps its index) renders
  `ConnectVoiceCard`: overall state; per provider — connected/not, the exact env var NAMES with
  set/not set, console link, what it does, why you'd pick it, dated monthly estimate; the language
  routing table; **Test voice**; Plivo status (env vars, numbers mapped, the Answer URL to paste,
  disabled "Record calls" switch with the legal reason, stub notes); outbound calls (form → approval,
  list, "Place call" on approved ones).
- **Test voice** (`POST /api/voice/test`, 10/hour): speaks a fixed sentence (16 kHz WAV where the
  provider offers it), transcribes it with the connected STT, reports both halves (provider, ms,
  bytes, what was heard); `passed` only if the words came back. Both calls ledgered (cost_tag voice:test).
- **Mutation:** `passed` ignoring what was heard → **1 red** ("garbled transcript").
- **Measurement error of my own (RULE 16 #5), retracted:** I first wrote a test for an
  "ElevenLabs speech + Azure dictation" pair. That pair cannot occur for en-AU (Azure speaks en-AU
  itself, and with VOICE_PROVIDER=elevenlabs ElevenLabs also takes dictation). The test was wrong,
  not the code; replaced by an ElevenLabs-only round trip. The format-skip branch stays as a guard.
- **NOT verified in a browser:** no dev server/session was run (sprint said no cloud browser, skip
  build). The card, the popover, the mic and hands-busy mode are proven by unit/route tests and
  typecheck only. **Founder check after keys:** Settings → Voice → Test voice must show "✓ Voice
  works end to end"; then in Ask: 🎙️ appears, the mic dictates, 🙌 answers aloud.

**FULL-PROJECT tsc on the merged tree (after `e14c60b`): exit 0, 0 errors** — run once host memory
was free (earlier attempts OOM-killed, see the gate note). Not pushed (sprint instruction).
