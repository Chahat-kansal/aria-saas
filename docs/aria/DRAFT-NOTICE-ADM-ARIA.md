# DRAFT. Not legal advice. Not published. For Aria's own privacy policy, once a privacy adviser has approved it.

**What this is.** Wording for Aria itself, about decisions its programs make or help with. It would replace section 3 of `src/app/privacy/page.tsx`. That page has not been changed.

**Why section 3 needs a look.** It says today: "AI-generated content is always a suggestion" and that the owner stays in control of all decisions. The code does some things without asking, such as customer groups, review requests and no-shows. The list is in `src/lib/aria/decides.ts`.

---

## Decisions made with computer programs

### About people whose details a business keeps in Aria

Businesses use Aria to run their shop. The business decides what Aria is used for, and its own privacy policy should tell you about it. If you are a customer, a staff member or an applicant, please ask the business first.

Programs in Aria, some of which use AI, do the following for a business.

**By themselves:**
- put customers in groups by how often and how much they buy, and work out loyalty points and tiers
- choose recent customers to be asked for a review
- apply a promotion only to the customers it is meant for
- mark a booking as a no-show, on a day when the business recorded other guests arriving and not that one
- stop chat messages that look abusive
- mark staff training quizzes

**By themselves, only if the business has turned it on:**
- publish a roster, give out an open shift, and approve a swap, a timesheet or an early pay request inside limits the business set
- refuse a shift that breaks a rule the business set
- hold a member's loyalty points while a flag is open
- send birthday, win-back and personal offers
- answer messages from customers

**As help for a person who decides:**
- draft rosters, list who is free to cover a shift, and work out pay
- raise questions about a timesheet or about loyalty points
- point to what a job applicant wrote about each thing the business is looking for, with no score and no ranking
- predict which customers may stop coming, and draft campaigns

### About you as an account owner

- **By themselves:** programs limit how much AI your plan can use in a day, limit repeated requests, lock a PIN for a while after wrong tries, and change what you can open when a trial or plan ends.
- **To warn you:** they tell you about a sign-in from a new device or place. They do not lock your account for it.

### The personal information used

- **Customers of a business:** name, contact details, birthday, purchases, visits, points, referrals, bookings, messages and marketing consent.
- **Staff:** shifts, availability, leave, clock times, distance from work when clocking in if the business turned that on, pay details, date of birth, skills, certificates and training.
- **Applicants:** what they write in the application. The name and contact boxes are not sent to the AI.
- **Account owners:** sign-in device and region, plan and use of the service.

### If you think a decision is wrong

Write to privacy@ariaos.site.

---

## For the adviser
1. **Is Aria covered?** It depends on Aria's turnover and on the exceptions to the small business rule, such as trading in personal information. That is for the founder and the adviser. It was not worked out here.
2. **Who has to tell people?** The regulator's guidance says the business using the software is generally responsible, and that vendors should give clear information. `DRAFT-NOTICE-ADM-BUSINESS.md` is that help.
3. **The employee records exemption** probably does not help Aria with another employer's staff records. This is a reading, not a finding.
4. **Predictions about customers** (likely spend, likely to stop coming): do these affect people enough to be in scope?
5. **"The name and contact boxes are not sent to the AI"** is true of hiring summaries in the code, though a person can type their name in an answer. Have it checked again before it is published.
6. Section 6 of the same page says data is stored in the United States. That was not checked in this job.

Sources and dates: see `RUN-M16.md`.
