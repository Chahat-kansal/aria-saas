# RUN — TEAM-5, batch 2, part 1: the roster that builds itself (25 December 2026)

Branch `team-5`, from ship-4 (`ba3207f4`). Not pushed. No database change. No message sent. No LLM call. No new dependency.

## The three things to know
1. **Aria can build the week by itself, on a day you pick.** It is off until you switch it on, and what it makes is a draft only you can see.
2. **Every shift and every gap says why.** Tap a shift on the roster to read it.
3. **Publishing by itself is a second switch, also off.** It tells staff by email and text, so it waits for you if you changed the week, hours are short, or the roster check finds anything.

## The seven points
| | What was built |
|---|---|
| 1. Builds itself | Roster rules, Auto-built week. Pick the day, and next week or the one after. From 5 am on the shop's clock, each site in turn. A week with anything on it is left alone. The screen says when it runs next, and warns when that is less notice than the award asks to change a roster |
| 2. Reasons | Who and what for on each shift; who was looked at and what stopped them on each gap. A reason disappears once the person or the times change |
| 3. Jobs sales don't show | Cleaning, deliveries, prep and so on: days, times, people, job. On top of who the shop needs, and can fall outside opening hours. A closed day stays closed, and says the job was left out |
| 4. Steady hours | Contracted hours typed per person come first and are reached even in a quiet week. "Start from last week" keeps the same days where they still fit. Hours people asked for were already used |
| 5. What Aria noticed | The same change in at least three weeks, and three weeks in four: taking someone off a day, putting someone on, adding or removing a person. Shown always, used only if switched on, and each one can be refused |
| 6. Owner approves | Draft by default. Publishing uses the same step as the Publish button |
| 7. Staff | The shift says Aria drafted it and a manager published it, or that Aria did both, with "Ask someone about it", which starts a message. Staff never see the reason, because it can mention pay |

"Needs you" on Today lists a week Aria built that is still waiting.

## Also fixed
- **Tapping a shift on the grid opened a blank "Add shift" form**, so an edit made a second shift. Found in the browser pass.
- People, Logins: the newest login, then "and 3 more".
- The roster on a phone: the rarer buttons open from "Views, rules and more", so the week shows on the first screen.
- The older nightly roster agent stands aside once an owner picks a day, so two never draft the same week. It is on by default for everyone, as before.

## Mutation checks
20 of 20 turned `auto-roster.test.ts` red. The first run left five green. Two sit behind a second guard and went red once both were removed. Three were gaps in the tests, now closed: contracted hours on a covered week, telling staff twice, and a change that was not recorded.
A real fault came out of the tests: the roster check always lists "your award is not confirmed" for some shops, which would have held every roster back for good. Those general notes no longer count.

## Not done, not tested
- The schedule, shift tools, patterns and time off are next.
- No real email or text was sent; publishing by itself was tested with a stand-in.
- "What Aria noticed" was tested on made-up weeks. The live shop has one published roster, so nothing will show there for some weeks.
- Contracted hours are typed on this screen; they are not read from a signed contract.
- Award notice days come from `award-rules.ts`. The official pages were opened again today but clause 15 was not in the parts returned, so the figures were not re-checked.

## Gates
Types clean, 800 test files and 7,868 tests pass, build passes, lint and canon rail clean. After the full test run, one line changed in `roster-publish.ts` (an unread database error is now logged), while the build was running; types, lint and the team tests were run again on the final code, the full test run was not.
Browser (`scripts/phone-pass/team5b-flow.mjs`, pretend database): 11 of 11 steps at 384px and at 1280px, in one run each. The real job built both made-up sites: 29 shifts with no gaps, and 22 shifts with 7 gaps named.
