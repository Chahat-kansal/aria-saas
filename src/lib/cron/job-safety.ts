/**
 * M24 PHASE 3 — EVERY SCHEDULED JOB, AND WHETHER IT MAY BE TRIED AGAIN.
 *
 * NOTHING READS THIS LIST YET. The part of phase 3 that hands the jobs to the engine is on branch `m24`, not here: it made the Vercel build run out
 * of memory. Today the dispatchers run every job once, as they always have (docs/aria/RUN-M24.md).
 *
 * `again: true` means: run it a second time straight after a first run that stopped anywhere at all, and nobody can tell. The same rows end up with
 * the same values, no message goes out twice, no money moves twice, no model is paid twice. It also means the job tells us when it failed (a thrown
 * error or a 4xx/5xx), because otherwise there is nothing to retry on.
 *
 * Everything else is `again: false`: tried once, and never again, whatever happened. That is what all of them did before M24, so `false` is never a
 * loss, and it is the answer whenever the code did not make the other one obvious. A new job is added here with `false` until somebody has read it.
 *
 * Read from the code of each route on 26 Dec 2026. `job-safety.test.ts` fails if a dispatcher runs a job that is not listed here.
 */
export interface JobSafety { again: boolean; why: string }

const yes = (why: string): JobSafety => ({ again: true, why })
const once = (why: string): JobSafety => ({ again: false, why })

export const JOB_SAFETY: Record<string, JobSafety> = {
  // ── may be tried again ────────────────────────────────────────────────────────────────────────
  'goal-check': once('puts at most one suggestion a week in front of the owner; two runs at the same moment could put two'),
  'data-checks': yes('only reads the shop’s records and replaces its own last result'),
  'send-scheduled-reports': yes('only hands the reports to a run of their own, named by the hour; each report is claimed on its row before it is sent'),
  'leave-accrual': yes('works out what the balance should be and writes that number; a second run finds it already right'),
  'rfm-daily': yes('writes each customer’s score over the old one, keyed by customer'),
  'industry-benchmarks': yes('writes over the same row for the same industry, metric and date'),
  'peer-figures': yes('works out each sharing shop’s figures and writes them over its own last ones'),
  'expire-checkout-carts': yes('one update that only touches finished carts past their time; a second run finds none'),
  'notify-ready': yes('one update that archives orders cancelled a day ago; tells nobody anything, despite its name'),
  'purge-incognito': yes('removes private chats and files already past their date; a second run finds them gone'),
  'decision-expiry-sweep': yes('one update that only touches pending decisions past their date, and it fails before it has touched any'),
  'sync-engagement': yes('reads likes and reach from the platforms and writes the current numbers over the old ones'),

  // ── once: they send something to a person ─────────────────────────────────────────────────────
  'booking-reminders': once('texts and emails guests; the row is marked only after the message has gone'),
  'send-scheduled-campaigns': once('sends campaign texts; the rows are marked sent in one go at the end'),
  'mark-overdue': once('emails overdue, due-soon and final notices about invoices'),
  'invoices-recurring': once('creates an invoice and emails it; the next date is moved on only afterwards'),
  'trial-warnings': once('emails the owner and keeps no record that it did'),
  'loyalty-birthday': once('gives points and sends a message'),
  'loyalty-winback': once('gives points and sends a message'),
  'reputation-requests': once('texts customers asking for a review'),
  'labour-optimisation': once('texts staff'),
  'till-drafts': once('adds a post draft; the next morning is the retry'),
  'waste-noon-check': once('the waste agent can text and can create a promotion'),
  'waste-prep-guide': once('the waste agent can text, and adds a prediction row each time'),
  'waste-reconcile': once('the waste agent can text and writes the day’s waste'),
  'sync-reviews': once('emails about new reviews and calls the weekly digest'),
  'weekly-report': once('emails the weekly report'),
  'reconciliation': once('emails, and adds a row for each odd expense it finds'),
  'proactive-tick': once('messages owners and starts inbox automations; it comes round again next hour anyway'),
  'decision-notify-sweep': once('sends push messages to owners'),
  'aria-intelligence': once('emails reports and pays for model calls'),
  'aria-health-monitor': once('raises alerts and support tickets'),
  'ai-failover-alert-check': once('sends an alert, and marks it only afterwards'),
  'silent-blank-check': once('sends an alert and keeps no record that it did'),

  // ── once: money, prices, pay, books ───────────────────────────────────────────────────────────
  'timed-prices': once('changes shelf prices; it has its own schedule every five minutes, which is the retry'),
  'price-schedules': once('changes shelf prices and adds a note about it each time'),
  'loyalty-expiry': once('takes points off customers and writes the ledger in a second step'),
  'invoice-chase': once('texts and emails customers about overdue invoices; each step is claimed first, and a missed one goes the next day'),
  'xero-auto-sync': once('posts a journal to Xero; a second one would be a second entry in the books'),
  'xero-sync': once('queues the day’s figures for Xero'),
  'timesheet-auto-approve': once('approves hours that become pay'),
  'market-price-refresh': once('pays for a search per product, and clears each product’s prices before writing new ones'),
  'bas-monitor': once('raises a decision for the owner about tax'),
  'inventory-financing': once('adds an offer row each time'),

  // ── once: they pay for a model, or hand a batch to one ────────────────────────────────────────
  'daily-briefing-submit': once('submits a paid batch; a second run would submit a second one'),
  'daily-briefing-poll': once('writes a cost row for each result before the batch is closed'),
  'hypothesis-engine-batch-submit': once('submits a paid batch; a second run would submit a second one'),
  'hypothesis-engine-batch-poll': once('writes a cost row and new ideas before the batch is closed'),
  'council-session': once('holds a paid model session and adds its proposals'),
  'standing-jobs-scan': once('marks a job as run and then runs it, with a model; a second run could not finish the first'),
  'reliability-eval': once('pays for a set of test questions'),
  'memory-extract': once('pays a model to read conversations and adds what it learned'),
  'causal-analysis': once('pays a model and adds a memory row'),
  'pattern-memory': once('adds a memory row and retires the old one in a second step'),
  'memory-consolidate': once('raises a memory that led to something, and would raise it twice'),
  'outcome-check': once('pays a model and raises new decisions'),
  'aria-brain': once('pays a model and can push a message to the owner'),
  'parcel-insights': once('pays a model for each parcel'),
  'aeo-weekly': once('pays a model, adds a snapshot and raises a decision'),
  'nightly-sync': once('calls a dozen other routes, some of which pay a model or publish a post'),

  // ── once: they add a row each time, or publish ────────────────────────────────────────────────
  'publish-scheduled': once('publishes posts to social media'),
  'marketing-automations': once('creates campaigns and their recipient lists'),
  'customer-acquisition': once('adds pieces of content each time'),
  'supplier-negotiation': once('adds a draft each time'),
  'menu-engineering': once('changes products and adds an action row each time'),
  'signal-engine': once('raises signals and decisions; not proven harmless when repeated'),
  'customer-scoring': once('adds win-back suggestions as well as scores'),
  'competitor-monitor': once('adds a snapshot and an alert each time'),
  'seo-crawl': once('adds a crawl with all its pages and issues each time'),
  'seo-keyword-check': once('adds a history row each time'),
  'seo-verify-fixes': once('adds its note to the end of the issue’s text each time'),
  'kiosk-token-rotate': once('makes a new kiosk code each time'),
  'parcel-sync': once('raises actions about parcels; not proven harmless when repeated'),
  'roster-patterns': once('adds draft shifts, person by person; a half-done week is left for tomorrow’s run rather than guessed at'),
  'data-exports': once('builds large files; an export left half built is picked up by its own rule after 15 minutes'),
}

/** Unknown means once. */
export const mayTryAgain = (job: string): boolean => JOB_SAFETY[job]?.again === true
