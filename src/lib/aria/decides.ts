/**
 * M16 ADM-DISCLOSURE — every decision about a PERSON that Aria makes or helps with, and where a human decides. Pure and client-safe.
 *
 * WRITTEN FROM THE CODE, NOT FROM PROMISES. Each row names the file that does it and a piece of that file (`code`); decides.test.ts opens every
 * one, and fails if a new file starts messaging customers without a row here. Change the behaviour, change the row.
 * This is the one list, behind /dashboard/compliance/decisions. Nothing here says whether the law applies to a business: that is for the owner and their adviser.
 */
export type Who = 'staff' | 'applicants' | 'customers'
/**
 * alone    — Aria does it by itself, with no switch the owner turned on first.
 * switch   — by itself, but only once the owner has switched it on.
 * suggests — Aria works something out or drafts it; a person decides.
 */
export type How = 'alone' | 'switch' | 'suggests'
/** What decidesNow (decides-load.ts) reads to say whether a row is on for this business. */
export type SwitchKey = 'roster_build' | 'roster_publish' | 'open_first' | 'swap_auto' | 'sheet_auto' | 'late_alert' | 'hard_stops' | 'early_pay' | 'early_pay_auto' | 'early_finish_text' | 'hiring_ai' | 'review_requests' | 'review_after_sale' | 'birthday' | 'winback' | 'points_expiry' | 'clv_auto' | 'flash_auto' | 'council_auto' | 'inbox_reply' | 'loyalty_hold' | 'loyalty' | 'alcohol_hours'
export interface Decides {
  id: string; who: Who; how: How
  /** What is decided. */ what: string
  /** What Aria does, in one or two sentences. */ aria: string
  /** What the person at the business does. */ you: string
  /** The kinds of personal information it uses. */ uses: string[]
  switch?: SwitchKey
  /** The sentence and the information for the owner's own privacy policy, word for word as the founder approved them on 1 Jan 2027. `at` = its place in the paragraph. */
  policy?: { at: number; words: string; uses: string[] }
  /** Where the owner sees or changes it. */ page?: { href: string; label: string }
  code: Array<{ file: string; has: string }>
}

export const DECIDES: Decides[] = [
  // ── Staff
  { id: 'roster', who: 'staff', how: 'suggests', what: 'Who works which shift',
    aria: 'Drafts a roster when you ask, and a draft for next week overnight if that week is empty. Staff do not see a draft.',
    you: 'You change it and publish it.',
    uses: ['when they can work', 'leave', 'agreed hours', 'jobs and skills', 'pay rate', 'past shifts'], page: { href: '/dashboard/staff/roster', label: 'Roster' },
    policy: { at: 7, words: 'drafting the staff roster, which a manager checks and publishes', uses: ['availability', 'approved leave', 'contract hours', 'job and training', 'past shifts'] },
    code: [{ file: 'src/lib/agents/schedule-agent.ts', has: 'It never publishes' }, { file: 'src/lib/staff/auto-roster-run.ts', has: 'staff see nothing until the owner publishes' }] },
  { id: 'roster-publish', who: 'staff', how: 'switch', switch: 'roster_publish', what: 'Publishing a roster by itself',
    aria: 'Publishes the week it built, so shifts are given without anyone looking first. It holds back if you touched the week, hours are short or a check finds something, and tells you why.',
    you: 'You switch it on, and can change any shift after.',
    uses: ['when they can work', 'leave', 'agreed hours', 'jobs and skills', 'pay rate'], page: { href: '/dashboard/staff/roster', label: 'Roster' },
    policy: { at: 5, words: 'deciding who is rostered to work, and when', uses: ['availability', 'approved leave', 'contract hours', 'job and training', 'past shifts'] },
    code: [{ file: 'src/lib/staff/auto-roster-run.ts', has: 'Publishing by itself is a second switch' }] },
  { id: 'cover', who: 'staff', how: 'suggests', what: 'Who is asked first to cover a shift',
    aria: 'Lists the team in order: free first, then has the skill, then under 38 hours, then fits the hours they asked for, then lowest cost, then fewest hours that week.',
    you: 'You pick, in any order you like. Aria puts nobody on and messages nobody.',
    uses: ['shifts', 'leave', 'when they can work', 'skills', 'pay rate', 'hours that week'], page: { href: '/dashboard/staff', label: 'Team' },
    code: [{ file: 'src/lib/staff/cover.ts', has: 'export function rankCandidates' }, { file: 'src/lib/staff/cover-plan.ts', has: 'nobody is put on' }] },
  { id: 'open-first', who: 'staff', how: 'switch', switch: 'open_first', what: 'Who gets an open shift',
    aria: 'On a shift you marked “first who fits”, gives it to the first person who asks and passes your rules. Anyone missing a skill or certificate you asked for cannot ask.',
    you: 'You set the rules on each shift. Anyone under 18, over 38 hours, or with an unknown age, rate or certificate comes to you.',
    uses: ['skills', 'certificates', 'date of birth', 'hours that week', 'pay rate'], page: { href: '/dashboard/staff', label: 'Team' },
    code: [{ file: 'src/lib/staff/open-rules.ts', has: 'First who fits' }, { file: 'src/lib/staff/open-rules-store.ts', has: 'export async function whyOwnerDecides' }] },
  { id: 'swap', who: 'staff', how: 'switch', switch: 'swap_auto', what: 'Approving a shift swap',
    aria: 'Approves a swap both people agreed to, when the extra wages are inside your limit, nobody passes 38 hours and both can do the job.',
    you: 'You set the limit. Everything else waits for you.',
    uses: ['shifts', 'hours that week', 'pay rate', 'jobs and skills'], page: { href: '/dashboard/staff/rules', label: 'Team rules' },
    policy: { at: 2, words: 'approving a shift swap that both staff members have agreed to', uses: ['rostered shifts', 'pay rates', 'weekly hours', 'job'] },
    code: [{ file: 'src/lib/staff/swap-auto.ts', has: 'if (!rules.swap_auto) return false' }] },
  { id: 'hard-stops', who: 'staff', how: 'switch', switch: 'hard_stops', what: 'Stopping someone being rostered',
    aria: 'Refuses a shift, swap or publish for someone with a lapsed certificate, too little rest, over 38 hours or unfinished training, for each rule you turned on.',
    you: 'You choose which rules stop people. You can change a rule, or put the shift in yourself.',
    uses: ['certificates', 'shifts', 'hours that week', 'training'], page: { href: '/dashboard/staff/rules', label: 'Team rules' },
    policy: { at: 6, words: 'refusing a shift swap or an open shift that would break a rest, hours, certificate or training rule', uses: ['rostered shifts', 'rest between shifts', 'weekly hours', 'certificates and training'] },
    code: [{ file: 'src/lib/staff/team-rules.ts', has: 'block_lapsed: boolean' }, { file: 'src/lib/staff/roster-publish.ts', has: 'block_' }] },
  { id: 'timesheet-auto', who: 'staff', how: 'switch', switch: 'sheet_auto', what: 'Approving a timesheet',
    aria: 'Approves a timesheet that matches the published shift inside your tolerance with nothing wrong on it. Overtime always waits. It never changes the hours.',
    you: 'You set the tolerance and approve the rest.',
    uses: ['clock times', 'breaks', 'shifts', 'pay rate'], page: { href: '/dashboard/staff/rules', label: 'Team rules' },
    policy: { at: 1, words: 'approving a staff timesheet, when the hours worked match the roster closely', uses: ['rostered shifts', 'clock-in and clock-out times', 'breaks'] },
    code: [{ file: 'src/lib/staff/timesheet-check.ts', has: 'export function autoApprovable' }, { file: 'src/lib/staff/timesheet-auto.ts', has: 'OFF until the owner switches it on' }] },
  { id: 'timesheet-flags', who: 'staff', how: 'suggests', what: 'Flags on a timesheet',
    aria: 'Marks late starts, long shifts and missed breaks, and asks a question where two people clocked in seconds apart on one phone, far from the shop, or always on the exact minute.',
    you: 'You decide what a flag means. Aria never says anyone did something wrong.',
    uses: ['clock times', 'breaks', 'distance from the shop, if you turned that on', 'which phone was used'], page: { href: '/dashboard/staff/timesheets', label: 'Timesheets' },
    code: [{ file: 'src/lib/staff/clock-checks.ts', has: 'export function buddySignals' }, { file: 'src/lib/staff/timesheet-check.ts', has: 'export function checkSheet' }] },
  { id: 'late-alert', who: 'staff', how: 'suggests', switch: 'late_alert', what: 'Telling you someone is late',
    aria: 'Sends one alert to your phone when a rostered person has not clocked in.',
    you: 'You decide what to do. Nothing goes to them.',
    uses: ['shifts', 'clock times'], page: { href: '/dashboard/staff/rules', label: 'Team rules' },
    code: [{ file: 'src/lib/staff/late-alert.ts', has: 'OFF until the owner switches it on' }] },
  { id: 'pay', who: 'staff', how: 'suggests', what: 'What someone is paid',
    aria: 'Works out hours, award rates, penalties, tax, super and leave for each pay run.',
    you: 'You check and approve the run, and you pay it. Aria moves no money.',
    uses: ['timesheets', 'date of birth', 'employment type', 'level', 'pay rate', 'leave', 'deductions'], page: { href: '/dashboard/staff/payroll', label: 'Payroll' },
    code: [{ file: 'src/lib/staff/payroll.ts', has: 'applyPenaltyRates' }, { file: 'src/lib/staff/pay-tax.ts', has: 'export function superRateFor' }] },
  { id: 'early-pay', who: 'staff', how: 'switch', switch: 'early_pay', what: 'How much early pay someone can ask for',
    aria: 'Works out the most they can ask for from hours already worked, shows them that amount, and turns a request away when it is over that, too close to pay day, or a rate or age is missing.',
    you: 'You set and change the share and the limits, and you pay each one.',
    uses: ['hours worked', 'pay rate', 'date of birth', 'early pay already taken'], page: { href: '/dashboard/staff/payroll', label: 'Payroll' },
    policy: { at: 4, words: 'refusing a staff request for early pay that is over limits we set', uses: ['hours worked', 'pay already earned', 'early pay already taken', 'age'] },
    code: [{ file: 'src/lib/staff/early-pay.ts', has: 'OFF for every venue until the owner switches it on' }] },
  { id: 'early-pay-yes', who: 'staff', how: 'switch', switch: 'early_pay_auto', what: 'Approving early pay',
    aria: 'Approves a request inside your limits by itself.',
    you: 'You switch it on. You still pay it yourself. With it off, each request waits for you.',
    uses: ['hours worked', 'pay rate', 'date of birth', 'early pay already taken'], page: { href: '/dashboard/staff/payroll', label: 'Payroll' },
    policy: { at: 3, words: 'approving a staff request to be paid early for wages already earned, inside limits we set', uses: ['hours worked', 'pay already earned', 'early pay already taken', 'age'] },
    code: [{ file: 'src/lib/staff/early-pay-store.ts', has: "doc.settings.auto_approve ? 'approved' : 'waiting'" }] },
  { id: 'early-finish', who: 'staff', how: 'switch', what: 'Who is offered an early finish',
    aria: 'When a day looks overstaffed, names the person with the most hours that week and drafts a message. Nothing is sent to them while texting is off, as it is unless somebody changed that setting.',
    you: 'You decide whether to offer it.',
    uses: ['shifts', 'hours that week', 'pay rate'], switch: 'early_finish_text', page: { href: '/dashboard/agents', label: 'Agents' },
    code: [{ file: 'src/lib/agents/labour-optimisation-agent.ts', has: 'There is no score of anyone to go by' }] },
  { id: 'performance', who: 'staff', how: 'suggests', what: 'Sales for each person',
    aria: 'Lists sales and hours by person, highest sales an hour first. It gives no rating and makes no recommendation.',
    you: 'You decide what, if anything, it means.',
    uses: ['sales they rang up', 'hours worked'], page: { href: '/dashboard/staff/performance', label: 'Performance' },
    code: [{ file: 'src/lib/staff/performance.ts', has: 'export function combine' }] },
  { id: 'training', who: 'staff', how: 'alone', what: 'Passing or failing a training quiz',
    aria: 'Marks the quiz against the answers and the pass mark on the course, and gives the certificate when everything is passed.',
    you: 'You set the answers and the pass mark, and can give the course again.',
    uses: ['quiz answers', 'courses given'], page: { href: '/dashboard/staff/training', label: 'Training' },
    code: [{ file: 'src/app/api/staff/portal/training/route.ts', has: 'Pass = score% ≥ course.pass_mark' }] },
  // ── People applying for a job
  { id: 'hiring', who: 'applicants', how: 'suggests', switch: 'hiring_ai', what: 'Who you interview or hire',
    aria: 'With AI help on, and only when you press the button, points to what an applicant wrote about each thing on your own list. No score, no ranking, no recommendation.',
    you: 'You read the applications, in the order they came, and take every step. Nobody is turned down by Aria.',
    uses: ['what they wrote in the application'], page: { href: '/dashboard/staff/hiring', label: 'Hiring' },
    policy: { at: 8, words: 'picking out what a job applicant wrote about the things we are looking for, which a person reads before deciding', uses: ['what they wrote in the application'] },
    code: [{ file: 'src/lib/staff/hiring.ts', has: 'no scores, no ranking' }, { file: 'src/lib/staff/hiring-store.ts', has: 'You never rate, score, rank' }] },
  // ── Customers
  { id: 'groups', who: 'customers', how: 'alone', what: 'Which group a customer is in',
    aria: 'Sorts customers overnight by how recently, how often and how much they buy, and labels who may be drifting away. The groups are used to choose who gets an offer.',
    you: 'You choose which group a campaign goes to.',
    uses: ['purchases', 'visit dates', 'amount spent'], page: { href: '/dashboard/customers', label: 'Customers' },
    code: [{ file: 'src/app/api/cron/rfm-daily/route.ts', has: 'churn_risk' }, { file: 'src/lib/aria/rfm-engine.ts', has: 'at_risk' }, { file: 'src/lib/agents/clv-agent.ts', has: 'clv_tier' }] },
  { id: 'campaigns', who: 'customers', how: 'suggests', what: 'Who gets a campaign',
    aria: 'Drafts birthday and review messages and suggests a group. Once you send a series, it leaves out anyone who has already come back.',
    you: 'You send it. Only customers who agreed to marketing get it.',
    uses: ['purchases', 'visit dates', 'birthday', 'phone and email', 'marketing consent'], page: { href: '/dashboard/marketing', label: 'Marketing' },
    code: [{ file: 'src/app/api/cron/marketing-automations/route.ts', has: 'waiting for the owner to send it' }, { file: 'src/app/api/cron/send-scheduled-campaigns/route.ts', has: 'customer_returned' }] },
  { id: 'review-nightly', who: 'customers', how: 'alone', switch: 'review_requests', what: 'Who is asked for a review, each day',
    aria: 'Texts or emails recent customers asking for a Google review, once in 90 days each. It is on from the start.',
    you: 'Nothing: it does not wait for you.',
    uses: ['purchases', 'name', 'phone and email', 'marketing consent'], page: { href: '/dashboard/reviews', label: 'Reviews' },
    code: [{ file: 'src/lib/agents/reputation-defence-agent.ts', has: 'private async sendReviewRequests' }] },
  { id: 'review-sale', who: 'customers', how: 'switch', switch: 'review_after_sale', what: 'Who is asked for a review after a sale',
    aria: 'Texts the customer after a sale over the amount you set, if they agreed to marketing and were not asked lately.',
    you: 'You switch it on and set the amount.',
    uses: ['the sale', 'name', 'phone', 'marketing consent'], page: { href: '/dashboard/reviews', label: 'Reviews' },
    code: [{ file: 'src/app/api/reviews/auto-request/route.ts', has: 'review_auto_request_enabled' }] },
  { id: 'birthday', who: 'customers', how: 'switch', switch: 'birthday', what: 'Birthday rewards',
    aria: 'Gives the reward you set and sends the message, once a year for each member.',
    you: 'You switch it on and set the reward.',
    uses: ['birthday', 'phone and email', 'marketing consent'], page: { href: '/dashboard/loyalty', label: 'Loyalty' },
    code: [{ file: 'src/app/api/cron/loyalty-birthday/route.ts', has: 'birthday_enabled' }, { file: 'src/lib/loyalty/lifecycle.ts', has: "category: 'marketing'" }] },
  { id: 'winback', who: 'customers', how: 'switch', switch: 'winback', what: 'Rewards for members who stopped coming',
    aria: 'Finds members with no purchase for the days you set, gives the reward and sends the message.',
    you: 'You switch it on and set the days and the reward.',
    uses: ['purchases', 'phone and email', 'marketing consent'], page: { href: '/dashboard/loyalty', label: 'Loyalty' },
    code: [{ file: 'src/app/api/cron/loyalty-winback/route.ts', has: 'winback_enabled' }] },
  { id: 'tiers', who: 'customers', how: 'alone', what: 'Loyalty tier and points',
    aria: 'Adds points for each sale and puts members in silver, gold or platinum at the point levels you set. A tier can earn points faster.',
    you: 'You set the levels and can change a balance.',
    uses: ['purchases', 'points'], page: { href: '/dashboard/loyalty', label: 'Loyalty' },
    code: [{ file: 'src/lib/loyalty/tiers.ts', has: 'tier_gold_points' }] },
  { id: 'points-expiry', who: 'customers', how: 'alone', switch: 'points_expiry', what: 'Taking points away after no visits',
    aria: 'Sets a member’s points to zero after the months you set with no visit. If you never set it, that is 12 months.',
    you: 'You set the months. Set 0 and points never expire.',
    uses: ['visit dates', 'points'], page: { href: '/dashboard/loyalty', label: 'Loyalty' },
    code: [{ file: 'src/app/api/cron/loyalty-expiry/route.ts', has: 'loyalty_points_expiry_months ?? 12' }] },
  { id: 'loyalty-flags', who: 'customers', how: 'suggests', switch: 'loyalty', what: 'Flags on unusual loyalty use',
    aria: 'When you run a check, flags very fast earning, big jumps, many redemptions, many referrals, or one phone or email on several memberships. A flag by itself takes nothing away.',
    you: 'You decide what a flag means.',
    uses: ['points history', 'referrals', 'phone and email'], page: { href: '/dashboard/loyalty', label: 'Loyalty' },
    policy: { at: 9, words: 'flagging unusual activity on a loyalty account, which a person looks into', uses: ['points earned and used', 'referrals', 'contact details shared between accounts'] },
    code: [{ file: 'src/lib/loyalty/fraud.ts', has: 'NEVER silently block' }] },
  { id: 'loyalty-hold', who: 'customers', how: 'switch', switch: 'loyalty_hold', what: 'Holding a flagged member’s points',
    aria: 'While a flag is open, that member cannot spend points or stamps. They still earn.',
    you: 'You switch it on, and resolve the flag to release them. With it off, a flag stops nothing.',
    uses: ['points history', 'referrals', 'phone and email'], page: { href: '/dashboard/loyalty', label: 'Loyalty' },
    code: [{ file: 'src/lib/loyalty/hold.ts', has: 'export async function whyHeld' }] },
  { id: 'discounts', who: 'customers', how: 'alone', what: 'Who gets a discount at the till',
    aria: 'Applies a promotion only to customers in the group, or over the spend or visits, that the promotion names.',
    you: 'You write the promotion and its limits.',
    uses: ['customer group', 'amount spent', 'number of visits', 'offers already used'], page: { href: '/dashboard/promotions', label: 'Promotions' },
    code: [{ file: 'src/lib/pos/discount-engine.ts', has: 'function meetsCustomerConditions' }] },
  { id: 'value-offers', who: 'customers', how: 'switch', switch: 'clv_auto', what: 'Personal offers by predicted value',
    aria: 'Predicts what each customer may spend and writes an offer for those worth most or drifting away. In Auto it sends up to 50 a run without asking.',
    you: 'In Suggest, which is how it starts, you send each one.',
    uses: ['purchases', 'visit dates', 'discounts used', 'phone and email', 'marketing consent'], page: { href: '/dashboard/agents', label: 'Agents' },
    code: [{ file: 'src/lib/agents/clv-agent.ts', has: "if (mode === 'auto')" }] },
  { id: 'flash-offers', who: 'customers', how: 'switch', switch: 'flash_auto', what: 'Who gets a quiet-time offer',
    aria: 'On a slow day, picks an offer and a group, such as people who have not been in for 30 days or who spend the most. In Auto it sends it without asking.',
    you: 'In Suggest, which is how it starts, you say yes first.',
    uses: ['visit dates', 'amount spent', 'phone', 'marketing consent'], page: { href: '/dashboard/agents', label: 'Agents' },
    code: [{ file: 'src/lib/agents/flash-revenue-agent.ts', has: "if (mode === 'auto')" }] },
  { id: 'council', who: 'customers', how: 'suggests', switch: 'council_auto', what: 'What Aria’s agents propose',
    aria: 'The agents meet each night and propose campaigns, offers and roster changes.',
    you: 'Nothing happens until you press the button on it. That is so in Auto too: today Auto carries out none of them.',
    uses: ['customer groups', 'phone', 'shifts'], page: { href: '/dashboard/agents', label: 'Agents' },
    code: [{ file: 'src/lib/agents/proposal-council.ts', has: "if (mode === 'auto')" }, { file: 'src/lib/agents/council-executor.ts', has: "case 'send_campaign'" }] },
  { id: 'no-show', who: 'customers', how: 'alone', what: 'Marking a booking as a no-show',
    aria: 'On a day when you marked at least one guest as arrived, marks bookings still “confirmed” 30 minutes after their end as no-shows. On any other day it marks nobody and asks you.',
    you: 'You mark guests as they arrive, or answer in “Needs you”, and can change it after.',
    uses: ['booking time and status'], page: { href: '/dashboard/bookings', label: 'Bookings' },
    code: [{ file: 'src/app/api/cron/booking-reminders/route.ts', has: 'No-show detection' }, { file: 'src/lib/bookings/no-show.ts', has: 'export function noShowUpdate' }] },
  { id: 'age-check', who: 'customers', how: 'alone', what: 'Whether someone can order 18+ items online',
    aria: 'Asks for a date of birth before an online order with 18+ items, and refuses the order when it says they are under 18. The date is compared with today and not kept. That an order was refused is kept.',
    you: 'Your staff check ID at the hand-over and press ID checked or Refused. Until then the order cannot be finished.',
    uses: ['date of birth', 'what is in the order'], page: { href: '/dashboard/compliance/refused', label: 'Refused sales' },
    code: [{ file: 'src/lib/licence/age.ts', has: 'THE BIRTH DATE IS NEVER KEPT' }, { file: 'src/app/api/public/place-order/[business_id]/route.ts', has: 'is18(' }] },
  { id: 'alcohol-hours', who: 'customers', how: 'switch', switch: 'alcohol_hours', what: 'Refusing alcohol outside your licence hours',
    aria: 'Takes alcohol off online ordering and refuses an order for it. At the till it asks first or stops the sale, whichever you chose. It is the same for everybody.',
    you: 'You set the hours. With none set, nothing is stopped.',
    uses: ['the time', 'what is in the order'], page: { href: '/dashboard/compliance', label: 'Compliance' },
    code: [{ file: 'src/lib/licence/alcohol.ts', has: 'NO HOURS SET = NOTHING CHANGES' }, { file: 'src/app/api/public/place-order/[business_id]/route.ts', has: 'outsideHours(' }] },
  { id: 'chat-block', who: 'customers', how: 'alone', what: 'Blocking an abusive message',
    aria: 'Stops a community chat message with slurs, threats or abuse, and slows down people who send very many. After three flagged messages in a day an AI model also reads the next ones.',
    you: 'You can block a visitor yourself.',
    uses: ['the message', 'how many they sent'], page: { href: '/dashboard/community', label: 'Community' },
    code: [{ file: 'src/lib/community/abuse-guard.ts', has: 'export async function checkAbuseFull' }] },
  { id: 'inbox-reply', who: 'customers', how: 'switch', switch: 'inbox_reply', what: 'Answering a customer’s message',
    aria: 'Replies by itself on the channels you turned on, from what you told it. It hands over when someone asks for a person.',
    you: 'You choose the channels, and can step in at any time.',
    uses: ['the message', 'name and contact details'], page: { href: '/dashboard/inbox', label: 'Inbox' },
    code: [{ file: 'src/lib/inbox/after-ingest.ts', has: 'OFF on every channel by default' }] },
]

export const WHO_WORDS: Record<Who, string> = { staff: 'Your staff', applicants: 'People applying for a job', customers: 'Your customers' }
export type Now = 'on' | 'off' | 'unknown'
/** The one word on a row, from what it is and whether it is on. `now` is undefined where there is no switch. */
export function standing(d: Pick<Decides, 'how'>, now?: Now): { label: string; decides: 'aria' | 'you' | 'unknown' } {
  if (d.how === 'suggests') return { label: 'You decide', decides: 'you' }   // whether or not the help is on
  if (now === 'unknown') return { label: 'Could not check', decides: 'unknown' }
  if (now === 'off') return { label: d.how === 'switch' ? 'Off: you decide' : 'Off', decides: 'you' }
  return { label: 'Aria decides', decides: 'aria' }
}

type NowMap = Partial<Record<SwitchKey, Now>>
/** Does a row belong in the owner's policy today? A drafted roster is named only while Aria drafts by itself and does not publish. */
const inPolicy = (d: Decides, now: NowMap): Now => {
  if (d.id === 'roster') return now.roster_build === 'unknown' ? 'unknown' : now.roster_build === 'on' && now.roster_publish !== 'on' ? 'on' : 'off'
  return d.switch ? now[d.switch] ?? 'unknown' : 'on'
}
const list = (a: string[]) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])
/**
 * A paragraph the owner can start their own policy from. Only what is switched on. '' = nothing to say; null = a switch could not be read, and leaving
 * it out would read as "we do not do this".
 */
export function policyWords(now: NowMap, business: string, contact: string | null): string | null {
  const rows = DECIDES.filter(d => d.policy).sort((a, b) => a.policy!.at - b.policy!.at), is = rows.map(d => inPolicy(d, now))
  if (is.includes('unknown')) return null
  const on = rows.filter((_, i) => is[i] === 'on'), decides = on.filter(d => d.how !== 'suggests'), helps = on.filter(d => d.how === 'suggests')
  if (!on.length) return ''
  const uses = [...new Set(on.flatMap(d => d.policy!.uses))]
  return [
    'Automated decisions',
    `${business || 'We'} ${business ? 'uses' : 'use'} a computer program called Aria to help run the business.`,
    decides.length ? `The program makes these decisions by itself, following rules we set:\n${decides.map(d => `- ${d.policy!.words}`).join('\n')}` : '',
    helps.length ? `The program helps with these, and a person decides:\n${helps.map(d => `- ${d.policy!.words}`).join('\n')}` : '',
    `To do this it uses ${list(uses)}.`,
    `If one of these decisions affects you, you can ask for a person to look at it again${contact ? `: ${contact}` : ''}.`,
  ].filter(Boolean).join('\n\n')
}
