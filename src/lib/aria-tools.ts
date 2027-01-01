import { readHealth } from '@/lib/aria/health-read'
import { isOvernight } from '@/lib/trading-hours'
import { bookingStatus } from '@/lib/bookings/no-show'
import { readAll, readAllFor, allRows, allRowsFor } from '@/lib/pos/read-all';
import { localWallClock } from '@/lib/staff/award-pay';
import type { Tool } from '@anthropic-ai/sdk/resources/messages';
import { sendSMS } from '@/lib/clicksend'
import { supabaseAdmin } from '@/lib/supabase-admin';
import { looksBackCalculatedCost, resolveCostBatch } from '@/lib/inventory/resolve-cost';

// SUBSTRATE move 1 — a pos_products row whose cost_price is exactly price × 0.4 (73 of Sip's 95
// products, live 19 Dec 2026) carries a back-calculated figure, not a recorded cost. Ask Aria's tools
// return it as null (unknown) so the model cannot present a fabricated 60% margin as real.
function withholdFabricatedCost<T>(row: T): T {
  const r = row as unknown as { price?: unknown; cost_price?: unknown };
  return r && looksBackCalculatedCost(r.price, r.cost_price) ? ({ ...(row as object), cost_price: null } as T) : row;
}
import { todayAEST, toAESTStart, toAESTEnd, startOfWeekAEST, businessNow } from '@/lib/date-au';
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone';

// BRAIN-2B P3 — every sales tool reads the VENUE's calendar. The bench (npm run eval:ask, lane tools)
// found query_sales and compare_periods bounding days with zone-less "YYYY-MM-DDT00:00:00" strings —
// a UTC day in Postgres — so a Melbourne café's "today" lost every sale before 11 am, and get_summary /
// get_top read "today" and "this month" on Melbourne's clock for every venue (a Fremantle shop at
// 10:30 pm Sunday got Monday's $0). Boundaries now come from date-au in the business's own zone
// (resolveBusinessTimezone: cached, Melbourne only as the documented fallback), and every grouping key
// is the sale's venue-local date.
const venueDate = (iso: string, tz: string) => businessNow(tz, new Date(iso)).date;
import * as XLSX from 'xlsx';
import { randomUUID } from 'crypto';

export const ARIA_POS_TOOLS: Tool[] = [
  {
    name: 'query_sales',
    description: 'Fetch and group sales data from pos_sales for a date range.',
    input_schema: {
      type: 'object',
      properties: {
        date_from: { type: 'string', description: 'ISO date string YYYY-MM-DD' },
        date_to: { type: 'string', description: 'ISO date string YYYY-MM-DD' },
        group_by: {
          type: 'string',
          enum: ['day', 'week', 'month', 'product', 'cashier', 'payment_method', 'day_of_week'],
          description: 'Use day_of_week to get normalized average revenue per day-of-week name (Monday, Tuesday, etc.). This is the correct option for "busiest day" or "slowest day" questions — it normalizes by how many of each weekday occurred in the period, not raw totals.',
        },
        limit: { type: 'number' },
      },
      required: ['date_from', 'date_to'],
    },
  },
  {
    name: 'query_inventory',
    description: 'Fetch inventory data from pos_products. Supports low-stock and dead-stock filters.',
    input_schema: {
      type: 'object',
      properties: {
        low_stock_only: { type: 'boolean' },
        dead_stock_only: { type: 'boolean' },
        limit: { type: 'number' },
      },
    },
  },
  {
    name: 'query_customers',
    description: 'Fetch customer data from pos_customers with optional segment, sort, and search.',
    input_schema: {
      type: 'object',
      properties: {
        segment: { type: 'string' },
        sort_by: { type: 'string', enum: ['ltv', 'recency', 'frequency'] },
        limit: { type: 'number' },
        search: { type: 'string' },
      },
    },
  },
  {
    name: 'compare_periods',
    description: 'Compare a metric across two date periods and return percent change.',
    input_schema: {
      type: 'object',
      properties: {
        metric: { type: 'string', enum: ['revenue', 'transactions', 'avg_order'] },
        period_a: {
          type: 'object',
          properties: { from: { type: 'string' }, to: { type: 'string' } },
          required: ['from', 'to'],
        },
        period_b: {
          type: 'object',
          properties: { from: { type: 'string' }, to: { type: 'string' } },
          required: ['from', 'to'],
        },
      },
      required: ['metric', 'period_a', 'period_b'],
    },
  },
  {
    name: 'generate_chart',
    description: 'Generate a chart specification for the visualisation canvas.',
    input_schema: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['line', 'bar', 'area', 'pie', 'stacked-bar'] },
        data: { type: 'array', items: { type: 'object' } },
        x_field: { type: 'string' },
        y_field: { type: 'string' },
        series_field: { type: 'string' },
        title: { type: 'string' },
      },
      required: ['type', 'data', 'x_field', 'y_field', 'title'],
    },
  },
  {
    name: 'query_bookings',
    description: 'Query booking data — count, no-show rate, busiest days, upcoming bookings for a time period.',
    input_schema: {
      type: 'object',
      properties: {
        period: { type: 'string', enum: ['today', 'week', 'month'], description: 'Time period' },
      },
      required: ['period'],
    },
  },
  {
    // I7 TOOL-USE — read-only calendar: trading hours + upcoming bookings + staff on leave.
    name: 'query_calendar',
    description: 'Look ahead at the schedule: trading hours, upcoming bookings, and staff on leave over the next N days. Read-only. Use when the owner asks "what\'s coming up", who is rostered/away, or whether they\'re open on a day.',
    input_schema: {
      type: 'object',
      properties: {
        days_ahead: { type: 'integer', minimum: 1, maximum: 90, description: 'How many days ahead to look (default 14).' },
      },
    },
  },
  {
    // I11 COUNTERFACTUAL — live "what if" simulation grounded in this business's real 30-day data.
    name: 'counterfactual_simulate',
    description: 'Run a live "what if" simulation for a SPECIFIC action the owner is weighing (e.g. "what would happen if I ran a Tuesday lunch bundle", "should I raise coffee prices 5%", "what if I opened an hour earlier"). Returns a grounded prediction: predicted dollar impact, confidence, and risk, and saves it as a testable hypothesis. Use ONLY for concrete hypothetical / should-I / what-would-happen questions about an action.',
    input_schema: {
      type: 'object',
      properties: {
        scenario: { type: 'string', description: 'The concrete action/scenario to simulate, in plain language (e.g. "introduce a $12 Tuesday lunch bundle").' },
      },
      required: ['scenario'],
    },
  },
  {
    name: 'query_online_orders',
    description: 'Query online order data — count, revenue, fulfilment type, avg order value for a time period.',
    input_schema: {
      type: 'object',
      properties: {
        period: { type: 'string', enum: ['today', 'week', 'month'], description: 'Time period' },
        status: { type: 'string', description: 'Filter by status (pending/completed/all)' },
      },
      required: ['period'],
    },
  },
  {
    name: 'suggest_promotion',
    description: 'Generate a promotion rule TEMPLATE for review — does NOT save to the database. Use this to show the owner what a promotion would look like. If they want to actually create it, the Act on it button handles the real write.',
    input_schema: {
      type: 'object',
      properties: {
        goal: { type: 'string', enum: ['clear-stock', 'boost-margin', 'attract-new', 'retain-loyal'] },
        product_ids: { type: 'array', items: { type: 'string' }, description: 'The products it would cover, if known. They are checked for margin, stock and other offers.' },
        constraints: { type: 'string' },
      },
      required: ['goal'],
    },
  },
  {
    name: 'query_business_data',
    description: `Query the business database for any entity. Returns up-to-date rows.

Available entities and their REAL column names:
- products: id, name, sku, barcode, price (selling price in AUD), cost_price, stock_quantity, current_stock, category, brand, is_active, description
- sales: id, total_amount, payment_method, created_at, status, customer_id, customer_name, sale_number, subtotal, tax_amount (GST recorded on the sale — use this), tax_total (legacy, never populated — always 0), discount_total
- customers: id, name, phone, email, total_spent (canonical spend column — ORDER BY total_spent DESC for best customers), visit_count, last_visit, loyalty_points, segment
- staff: id, first_name, last_name, position, department, employment_type, pay_rate_cents (cents), status
- suppliers: id, name, contact_name, email, phone, address, notes
- reviews: id, reviewer_name, rating, comment, review_date, has_reply, sentiment
- inventory: id, item_id, movement_type, quantity_added, new_stock, notes, scanned_at
- actions: id, title, category, priority, status, recommendation, expected_impact

IMPORTANT FILTERS supported:
- {since: "2025-01-01"} / {until: "2025-12-31"} — date range
- {name_starts_with: "z"} — name starts with single letter/string
- {name_starts_with_any: ["x", "z"]} — name starts with ANY of these (use for "products starting with X and Z")
- {name_contains: "coffee"} — name contains substring
- {category: "drinks"} / {status: "active"} — exact match on any column

NEVER give up on column errors — system will auto-fall-back. Just try the query.
Returns max 200 rows. For larger exports use generate_report.`,
    input_schema: {
      type: 'object',
      properties: {
        entity: { type: 'string', enum: ['sales', 'products', 'customers', 'staff', 'suppliers', 'reviews', 'inventory', 'actions'] },
        filters: { type: 'object', description: 'Filter criteria. See description for available filter keys.' },
        order_by: { type: 'string', description: 'Column to sort by (use real column names)' },
        order_direction: { type: 'string', enum: ['asc', 'desc'] },
        limit: { type: 'number', description: 'Max 200' },
      },
      required: ['entity'],
    },
  },
  {
    name: 'generate_report',
    description: `Create a downloadable Excel (.xlsx) or CSV file. Use whenever the user wants "in excel", "as a report", "export", "create a file", "csv", "download".

Use the SAME entity names and filters as query_business_data. For products use column "price" (not selling_price).
Columns parameter selects which columns appear in the export.

Example: "csv of products starting with X and Z with selling price":
{title: "Products X-Z", entity: "products", columns: ["name", "sku", "price"], filters: {name_starts_with_any: ["x", "z"]}}

NEVER refuse on schema errors — system has self-healing fallback.`,
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Report title and filename' },
        entity: { type: 'string', enum: ['sales', 'products', 'customers', 'staff', 'suppliers', 'reviews', 'inventory'] },
        columns: { type: 'array', items: { type: 'string' }, description: 'Real column names (e.g. ["name", "price", "cost_price"])' },
        filters: { type: 'object', description: 'Same filters as query_business_data — supports name_starts_with_any: ["x","z"]' },
        order_by: { type: 'string' },
        limit: { type: 'number', description: 'Max 10000' },
        format: { type: 'string', enum: ['xlsx', 'csv'] },
      },
      required: ['title', 'entity'],
    },
  },
  {
    name: 'build_spreadsheet',
    description: `Build an Excel workbook with LIVE formulas: a cash-flow forecast, roster cost, recipe costing, pricing or break-even model. Use when the owner wants a model, template, budget, forecast or calculator in a spreadsheet. For a plain list of records use generate_report.
Read the real figures with your tools FIRST. Row 1 is the headers, so the first data row is row 2. A cell is a number, text, null (unknown: never invent it) or a formula such as "=B2*C2", "=SUM(D2:D8)", "=Inputs!B2". Allowed: + - * / comparisons, SUM AVERAGE MIN MAX COUNT ROUND ABS IF SUMPRODUCT. Put anything the owner may change in its own cell and refer to it. notes must say where every typed-in number came from.`,
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        sheets: { type: 'array', items: { type: 'object', properties: {
          name: { type: 'string' },
          columns: { type: 'array', items: { type: 'object', properties: { header: { type: 'string' }, format: { type: 'string', enum: ['money', 'number', 'percent', 'text'] } }, required: ['header'] } },
          rows: { type: 'array', items: { type: 'array', items: {} } },
        }, required: ['name', 'columns', 'rows'] } },
        notes: { type: 'array', items: { type: 'string' }, description: 'One line per source or assumption' },
      },
      required: ['title', 'sheets', 'notes'],
    },
  },
  {
    name: 'fetch_url',
    description: 'Fetch the FULL content of any web page. Use after web_search to read a specific result in depth, or when the user gives a URL. Returns full text, not just a snippet.',
    input_schema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'Full URL including https://' },
        extract: { type: 'string', enum: ['full_text', 'main_content', 'links', 'tables'], description: 'What to extract: full_text = entire page, main_content = first 8000 chars (default), links = all URLs on page, tables = table data only' },
      },
      required: ['url'],
    },
  },
  {
    name: 'web_search',
    description: 'Search the live web for current market data, competitor pricing, industry benchmarks, news, regulations, or any external information. Use for: industry average revenue/margins, competitor prices, Fair Work award rates, current events, market trends, pricing comparisons, any benchmarking question. Returns up to 8 results each with title, URL, and snippet (plus a short cited summary when available) — cite EACH fact inline as [Source: Title](URL). Use search_depth "advanced" for deep research, "basic" for quick facts. DO NOT use web_search for questions about this business\'s own data — use query_business_data or query_sales for that.',
    input_schema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query — be specific, include location and year if relevant (e.g. "cafe average revenue Melbourne 2025")' },
        search_depth: { type: 'string', enum: ['basic', 'advanced'], description: 'basic = fast/quick facts (default), advanced = deeper research for complex questions' },
      },
      required: ['query'],
    },
  },
  {
    name: 'send_email_now',
    description: 'Send an email via Resend. Use ONLY when user explicitly says "send an email" or "email X". Always confirm recipient first.',
    input_schema: {
      type: 'object',
      properties: {
        to: { type: 'string' },
        subject: { type: 'string' },
        body: { type: 'string', description: 'HTML body' },
      },
      required: ['to', 'subject', 'body'],
    },
  },
  {
    name: 'send_sms_now',
    description: 'Send an SMS via ClickSend. Use ONLY when user explicitly asks. Australian numbers (0412... or +61412...).',
    input_schema: {
      type: 'object',
      properties: {
        to: { type: 'string' },
        message: { type: 'string' },
      },
      required: ['to', 'message'],
    },
  },
  {
    name: 'update_product_price',
    description: 'Change the selling price of a product. Use only when user explicitly asks to change price.',
    input_schema: {
      type: 'object',
      properties: {
        product_id: { type: 'string' },
        new_price: { type: 'number', description: 'New price in dollars' },
      },
      required: ['product_id', 'new_price'],
    },
  },
  {
    name: 'generate_image',
    description: 'Generate an image from a text description using DALL-E 3. Use for: posters, social media graphics, "Now Open" signs, menu illustrations, product mockups, marketing visuals. Returns a download URL. Costs ~$0.04 per image — use only when user explicitly asks for an image.',
    input_schema: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'Detailed description of the image to generate. Be specific about style, mood, colours, composition.' },
        size: { type: 'string', enum: ['1024x1024', '1792x1024', '1024x1792'], description: 'Image dimensions. Square for social, landscape for headers, portrait for posters.' },
        style: { type: 'string', enum: ['vivid', 'natural'], description: 'vivid = hyper-realistic dramatic, natural = more subtle realistic. Default vivid.' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'run_calculation',
    description: 'Run a precise mathematical calculation using mathjs. Use for: compound interest, percentages, GST calculations, profit margins, currency conversion, statistical analysis. Returns exact numerical answer.',
    input_schema: {
      type: 'object',
      properties: {
        expression: { type: 'string', description: 'Math expression. Examples: "50000 * (1.052)^7", "1250 * 0.10", "(85 - 32) / 32 * 100" for percentage change, "mean([12, 18, 24, 30])" for stats' },
        explanation: { type: 'string', description: 'Brief description of what is being calculated' },
      },
      required: ['expression'],
    },
  },
  {
    name: 'generate_pdf',
    description: 'Create a downloadable PDF document from structured content (reports, invoices, contracts, agreements). Returns download URL. Use when user asks for "as PDF", "PDF report", or formal documents.',
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        sections: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              heading: { type: 'string' },
              content: { type: 'string', description: 'Markdown-formatted content' },
            },
          },
          description: 'Array of sections, each with a heading and markdown content',
        },
      },
      required: ['title', 'sections'],
    },
  },
  {
    name: 'get_hourly_sales',
    description: 'Get total sales grouped by hour of day and day of week — for heatmaps and time analysis. Returns a 2D grid of revenue totals.',
    input_schema: {
      type: 'object',
      properties: {
        date_range: { type: 'string', enum: ['last_7_days', 'last_30_days', 'this_month', 'last_month'], description: 'The time window to analyse' },
      },
      required: ['date_range'],
    },
  },
  {
    name: 'get_product_sales_detail',
    description: 'Get sales quantity and revenue for every product — for charts and comparisons. Returns each product with total units sold and total revenue.',
    input_schema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Max products to return (default 20)' },
        date_range: { type: 'string', enum: ['last_7_days', 'last_30_days', 'this_month', 'last_month'], description: 'The time window' },
      },
    },
  },
  {
    name: 'get_cashier_performance',
    description: 'Get sales and metrics per cashier — for leaderboards and comparisons. Returns each cashier with total sales, transaction count, and avg basket.',
    input_schema: {
      type: 'object',
      properties: {
        date_range: { type: 'string', enum: ['last_7_days', 'last_30_days', 'this_month', 'last_month'], description: 'The time window' },
      },
    },
  },
  {
    name: 'query_bank_balance',
    description: 'Get real Australian bank balances and recent transactions via Basiq. Use when owner asks about cash balance, available money, recent large transactions, income vs expenses, or runway. Returns {connected:false} if Basiq is not set up — do not call if owner has not linked their bank.',
    input_schema: {
      type: 'object',
      properties: {
        metric: { type: 'string', enum: ['balance', 'transactions', 'summary', 'cashflow'], description: 'balance = total + per account, transactions = last 10, summary = month income/expenses/net, cashflow = top expense categories' },
      },
      required: ['metric'],
    },
  },
  {
    name: 'save_extracted_receipt',
    description: 'After analysing a receipt or invoice image, save it as a business expense. Use immediately after extracting receipt data from an image to save the owner time.',
    input_schema: {
      type: 'object',
      properties: {
        vendor: { type: 'string', description: 'Vendor/supplier name from the receipt' },
        total: { type: 'number', description: 'Total amount in dollars (not cents)' },
        date: { type: 'string', description: 'Date of the receipt (YYYY-MM-DD)' },
        category: { type: 'string', description: 'Expense category (e.g. supplies, food, equipment, utilities)' },
        line_items: { type: 'array', items: { type: 'object' }, description: 'Individual line items if visible' },
      },
      required: ['vendor', 'total', 'date'],
    },
  },
  {
    name: 'get_business_profile',
    description: 'Get this business\'s profile: name, location, hours, contact, rating. ALWAYS call this first if the user asks about location, address, suburb, city, hours, phone, or any business detail. Returns null_fields listing fields NOT set — NEVER guess or invent values for null fields.',
    input_schema: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'get_top',
    description: 'SQL-computed ranked list for a subject. Use for "best", "top", "most popular", "highest-spending" questions. For staff: if served_by data is absent returns {available:false} — tell the user, never guess names.',
    input_schema: {
      type: 'object',
      properties: {
        subject: { type: 'string', enum: ['products', 'customers', 'staff', 'payment_methods', 'categories'], description: 'What to rank' },
        period: { type: 'string', enum: ['today', '7d', '30d', 'month', '90d', 'year'], description: 'Time period' },
        limit: { type: 'number', description: 'How many to return (default 5)' },
      },
      required: ['subject', 'period'],
    },
  },
  {
    name: 'get_sales_list',
    description: 'Individual sales with what was in each one: items, quantities, prices, payment, customer, who served. Newest first, or one sale by its number. Use for "what was my last sale", "what did they buy", "show sale POS-1828", or to look inside a day.',
    input_schema: {
      type: 'object',
      properties: {
        sale_number: { type: 'string', description: 'One sale, e.g. POS-1828' },
        date_from: { type: 'string', description: 'YYYY-MM-DD, the shop\'s own day' },
        date_to: { type: 'string', description: 'YYYY-MM-DD' },
        limit: { type: 'number', description: 'How many sales, at most 50. Default 10' },
      },
      required: [],
    },
  },
  // MS-MONEY — the Made today card's own figure. The same function, so the chat and the card cannot disagree.
  {
    name: 'get_money_made',
    description: 'What the business MADE (profit): sales less GST, cost of goods, wages, super, the day\'s share of monthly costs and card fees. Gives today so far, yesterday, this week so far and the same weekday last week, each with its lines and sources, how many days the cash lasts, bills due, super to keep aside and what is safe to spend. Use for "how much did I make", "did we make money today", "profit today/yesterday/this week", "can I afford", "safe to spend", "how long will my cash last". Repeat `headline` exactly, including "at most", "at least" or "not known yet", and name what is missing. NEVER work out a profit yourself from other tools.',
    input_schema: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'get_summary',
    description: 'Business performance summary for a period: total revenue, sale count, average ticket, unique customers. Also `business_health`: the health score out of 100 now and what it is made of; repeat its line, never work one out. Use for overview, "how did we do" or "how healthy is my business" questions.',
    input_schema: {
      type: 'object',
      properties: {
        period: { type: 'string', enum: ['today', '7d', '30d', 'month', '90d', 'year'], description: 'Time period' },
      },
      required: ['period'],
    },
  },
  {
    name: 'get_reviews',
    description: 'Customer review data: count, average rating, unanswered count, breakdown by rating and platform, recent snippets. Use for reputation or review questions.',
    input_schema: {
      type: 'object',
      properties: {
        period: { type: 'string', enum: ['today', '7d', '30d', 'month', '90d', 'year'], description: 'Time period' },
      },
      required: ['period'],
    },
  },
  {
    name: 'get_profit_leaks',
    description: 'Identified profit leaks for this business with monthly loss amounts and recommendations. Use for "where am I losing money" or profit leak questions.',
    input_schema: { type: 'object', properties: {}, required: [] },
  },
  // FEAT-186 (#38) — the owner's shares of sales beside the tax office's published range for shops like theirs.
  {
    name: 'compare_with_similar',
    description: 'How this shop compares with Australian shops of its kind and size: cost of goods, wages and rent as a share of sales, beside the range the Australian Taxation Office publishes. Use for "am I normal", "are my wages too high", "how do I compare with other cafés". A null share is not known: say what is missing. Name the ATO as the source.',
    input_schema: { type: 'object', properties: {}, required: [] },
  },
  // PARITY-10 P1 — a built-in JOB SKILL, run by code (src/lib/aria/skills/runners.ts): the same runner
  // the owner's `/bas`, `/order`… invoke. Returns the filled template + its figures. Never sends, posts,
  // publishes or changes a price, roster or stock level; the supplier order is saved as DRAFT POs only.
  {
    name: 'run_skill',
    description: 'Run one of Aria\'s built-in job skills and return its finished result: bas (BAS prep — GST totals for the quarter), order (draft this week\'s supplier order as draft POs, nothing sent), roster (next week\'s roster rolled forward and priced against the award — a proposal, not saved), menu (menu costing and margin review), close (today\'s end-of-day summary), reviews (draft replies to unanswered Google reviews — drafts only), saved (money found: what changed after approved actions; "saved by Aria" stays unknown without a holdout), regulars (walk-in regulars for today: usual order, days since last visit). Quote its text and figures exactly.',
    input_schema: {
      type: 'object',
      properties: {
        skill: { type: 'string', enum: ['bas', 'order', 'roster', 'menu', 'close', 'reviews', 'saved', 'regulars'], description: 'Which job skill to run' },
      },
      required: ['skill'],
    },
  },
];

function getWeekKey(dateStr: string): string {
  const d = new Date(dateStr);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(d.setDate(diff));
  return monday.toISOString().slice(0, 10);
}

function getMonthKey(dateStr: string): string {
  return dateStr.slice(0, 7);
}

function getPeriodStart(period: string, tz?: string | null): string {
  const now = new Date();
  switch (period) {
    case 'today': return toAESTStart(todayAEST(tz), tz); // BRAIN-2B P3: the VENUE's midnight
    case '7d': return new Date(now.getTime() - 7 * 86400000).toISOString();
    case '30d': return new Date(now.getTime() - 30 * 86400000).toISOString();
    case 'month': return toAESTStart(todayAEST(tz).slice(0, 7) + '-01', tz); // BRAIN-2B P3: venue month start
    case '90d': return new Date(now.getTime() - 90 * 86400000).toISOString();
    case 'year': return toAESTStart(todayAEST(tz).slice(0, 4) + '-01-01', tz); // BRAIN-2B P3: was the server's local 1 Jan
    default: return new Date(now.getTime() - 30 * 86400000).toISOString();
  }
}

/**
 * MIND-3 (24 Dec 2026) — EVERY SALE, NOT THE FIRST THOUSAND. The database returns at most 1,000 rows and says nothing
 * about the rest, so Aria told the founder May was $6,650 from 320 sales (it was $19,144 from 966) and that June to
 * August had none. Each look-up now reads every page, and throws when one cannot be read.
 */
async function allSales<T>(page: (a: number, b: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>, who = 'query_sales'): Promise<T[]> {
  try { return await readAll<T>(page) } catch (e) { throw new Error(who + ': sales read failed: ' + (e as Error).message) }
}
async function allItems<T>(ids: string[], page: (ids: string[], a: number, b: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>, who = 'query_sales'): Promise<T[]> {
  try { return await readAllFor<T>(ids, page) } catch (e) { throw new Error(who + ': sale items read failed: ' + (e as Error).message) }
}

async function querySales(
  input: {
    date_from: string;
    date_to: string;
    group_by?: string;
    limit?: number;
  },
  businessId: string
): Promise<unknown> {
  const supabase = supabaseAdmin;
  const tz = await resolveBusinessTimezone(businessId);
  const rows = await allSales<{ id: string; total_amount: number | null; payment_method: string | null; served_by: string | null; created_at: string; status: string }>((a, b) => supabase
    .from('pos_sales')
    .select('id, total_amount, payment_method, served_by, created_at, status')
    .eq('business_id', businessId)
    // I7 TOOL-USE revenue rule: completed sales only (dollars). 'completed' is a strict subset of
    // non-voided that also excludes refunded — a refunded sale must NOT count as revenue. Matches the
    // WIRE-4 P&L convention. (CLAUDE.md RULE 6's `!= voided` is the looser anti-void guard.)
    .eq('status', 'completed')
    .gte('created_at', toAESTStart(input.date_from, tz))
    .lte('created_at', toAESTEnd(input.date_to, tz))
    .order('created_at').order('id').range(a, b));

  if (input.group_by === 'product') {
    const saleIds = rows.map(r => r.id);
    if (saleIds.length === 0) {
      return { rows: [], total_revenue: 0, total_transactions: 0 };
    }
    const items = await allItems<{ product_id: string; product_name: string; quantity: number | null; unit_price: number | null; sale_id: string }>(saleIds, (ids, a, b) => supabase
      .from('pos_sale_items')
      .select('product_id, product_name, quantity, unit_price, sale_id')
      .in('sale_id', ids).order('id').range(a, b));

    const grouped: Record<string, { product_id: string; product_name: string; quantity: number; revenue: number }> = {};
    for (const item of items ?? []) {
      const key = item.product_id ?? item.product_name ?? 'unknown';
      if (!grouped[key]) {
        grouped[key] = { product_id: item.product_id, product_name: item.product_name, quantity: 0, revenue: 0 };
      }
      grouped[key].quantity += item.quantity ?? 0;
      grouped[key].revenue += (item.quantity ?? 0) * (item.unit_price ?? 0);
    }
    const productRows = Object.values(grouped).sort((a, b) => b.revenue - a.revenue);
    const limited = input.limit ? productRows.slice(0, input.limit) : productRows;
    return {
      rows: limited,
      total_revenue: (Array.isArray(rows) ? rows : []).reduce((s: number, r: {total_amount?: number|null}) => s + (r.total_amount ?? 0), 0),
      total_transactions: Array.isArray(rows) ? rows.length : 0,
    };
  }

  // day_of_week: normalize by number of occurrences so 6-Fridays vs 5-Sundays is fair
  if (input.group_by === 'day_of_week') {
    const DAYS = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
    const dowMap: Record<string, { revenue: number; transactions: number; dates: Set<string> }> = {};
    for (const row of rows) {
      const dateStr = venueDate(row.created_at, tz);
      const dayName = DAYS[new Date(dateStr + 'T12:00:00Z').getUTCDay()];
      if (!dowMap[dayName]) dowMap[dayName] = { revenue: 0, transactions: 0, dates: new Set() };
      dowMap[dayName].revenue += row.total_amount ?? 0;
      dowMap[dayName].transactions += 1;
      dowMap[dayName].dates.add(dateStr);
    }
    const dowRows = Object.entries(dowMap).map(([day, v]) => ({
      key: day,
      total_revenue: Math.round(v.revenue * 100) / 100,
      transactions: v.transactions,
      day_count: v.dates.size,
      avg_revenue_per_day: v.dates.size > 0 ? Math.round((v.revenue / v.dates.size) * 100) / 100 : 0,
    })).sort((a, b) => b.avg_revenue_per_day - a.avg_revenue_per_day);
    return {
      rows: dowRows,
      note: 'avg_revenue_per_day is normalized by how many of that weekday occurred in the period — use this value for ranking, not total_revenue.',
      total_revenue: (Array.isArray(rows) ? rows : []).reduce((s: number, r: {total_amount?: number|null}) => s + (r.total_amount ?? 0), 0),
      total_transactions: Array.isArray(rows) ? rows.length : 0,
    };
  }

  const grouped: Record<string, { key: string; revenue: number; transactions: number }> = {};
  for (const row of rows) {
    let key: string;
    if (input.group_by === 'day') key = venueDate(row.created_at, tz);
    else if (input.group_by === 'week') key = getWeekKey(venueDate(row.created_at, tz));
    else if (input.group_by === 'month') key = getMonthKey(venueDate(row.created_at, tz));
    else if (input.group_by === 'cashier') key = row.served_by ?? 'unknown';
    else if (input.group_by === 'payment_method') key = row.payment_method ?? 'unknown';
    else key = venueDate(row.created_at, tz);

    if (!grouped[key]) grouped[key] = { key, revenue: 0, transactions: 0 };
    grouped[key].revenue += row.total_amount ?? 0;
    grouped[key].transactions += 1;
  }

  const result = Object.values(grouped).sort((a, b) => a.key.localeCompare(b.key));
  const limited = input.limit ? result.slice(0, input.limit) : result;

  return {
    rows: limited,
    total_revenue: (Array.isArray(rows) ? rows : []).reduce((s: number, r: {total_amount?: number|null}) => s + (r.total_amount ?? 0), 0),
    total_transactions: Array.isArray(rows) ? rows.length : 0,
  };
}

async function queryInventory(
  input: { low_stock_only?: boolean; dead_stock_only?: boolean; limit?: number },
  businessId: string
): Promise<unknown> {
  const supabase = supabaseAdmin;
  const query = supabase
    .from('pos_products')
    .select('id, name, sku, stock_quantity, reorder_point, price, category')
    .eq('business_id', businessId)
    .eq('is_active', true)
    .eq('track_stock', true).not('track_inventory', 'is', false);

  // ROWS-1 — "what is low?" looked only at the 200 products with the least stock, so a fast seller with 300 left and a
  // reorder point of 400 was never named, and dead stock, which sits in the products with the most left, was looked for in the wrong end of the list.
  const { data: products } = input.low_stock_only || input.dead_stock_only ? await allRows(query.order('stock_quantity').order('id')) : await query.order('stock_quantity').limit(input.limit ?? 200);
  const rows = products ?? [];

  let filtered = rows;

  if (input.low_stock_only) {
    filtered = rows.filter(p => (p.stock_quantity ?? 0) <= (p.reorder_point ?? 0));
  }

  if (input.dead_stock_only) {
    const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const productIds = rows.map(p => p.id);
    if (productIds.length > 0) {
      const { data: recentItems, error: recentErr } = await allRowsFor(productIds, some => supabase
        .from('pos_sale_items')
        .select('product_id')
        .in('product_id', some)
        .gte('created_at', cutoff).order('id'));
      if (recentErr) return { error: 'Recent sales could not be read, so what has not sold is unknown: ' + recentErr.message }; // unread, every product looked unsold
      const activeSet = new Set((recentItems ?? []).map(i => i.product_id));
      filtered = rows.filter(p => !activeSet.has(p.id));
    }
  }

  const shown = input.limit ? filtered.slice(0, input.limit) : filtered;
  const costs = await resolveCostBatch(supabase, businessId, null, shown.map(p => p.id as string)); // M112 — null is "no cost on file"
  const limited = shown.map(p => ({ ...p, cost_price: costs.get(p.id as string)?.cost ?? null }));
  return { products: limited, count: limited.length };
}

async function queryCustomers(
  input: { segment?: string; sort_by?: string; limit?: number; search?: string },
  businessId: string
): Promise<unknown> {
  const supabase = supabaseAdmin;
  let query = supabase
    .from('pos_customers')
    .select('id, name, email, phone, total_spent, last_visit_at, last_visit, visit_count, segment, rfm_score_total, days_since_visit, created_at')
    .eq('business_id', businessId);

  if (input.segment) query = query.eq('segment', input.segment);
  if (input.search) {
    query = query.or(
      `name.ilike.%${input.search}%,email.ilike.%${input.search}%,phone.ilike.%${input.search}%`
    );
  }

  const sortCol =
    input.sort_by === 'ltv' ? 'total_spent' :
    input.sort_by === 'recency' ? 'last_visit_at' :
    input.sort_by === 'frequency' ? 'visit_count' :
    'rfm_score_total';

  const { data: customers } = await query
    .order(sortCol, { ascending: false })
    .limit(input.limit ?? 50);

  return { customers: customers ?? [], count: (customers ?? []).length };
}

async function comparePeriods(
  input: {
    metric: string;
    period_a: { from: string; to: string };
    period_b: { from: string; to: string };
  },
  businessId: string
): Promise<unknown> {
  const supabase = supabaseAdmin;
  const tz = await resolveBusinessTimezone(businessId);

  async function fetchPeriodSales(from: string, to: string) {
    // OUTPUT-URGENT-1 ITEM 2 — RULE 6: real sales are status='completed' (not != 'voided', which
    // counts drafts and refunds); a failed read throws instead of comparing against [].
    return allSales<{ total_amount: number }>((a, b) => supabase
      .from('pos_sales')
      .select('total_amount, status')
      .eq('business_id', businessId)
      .eq('status', 'completed')
      .gte('created_at', toAESTStart(from, tz))
      .lte('created_at', toAESTEnd(to, tz)).order('id').range(a, b), 'compare_periods');
  }

  function computeMetric(rows: { total_amount: number }[], metric: string): number {
    const total = rows.reduce((s, r) => s + (r.total_amount ?? 0), 0);
    if (metric === 'revenue') return total;
    if (metric === 'transactions') return rows.length;
    if (metric === 'avg_order') return rows.length ? total / rows.length : 0;
    return 0;
  }

  const [rowsA, rowsB] = await Promise.all([
    fetchPeriodSales(input.period_a.from, input.period_a.to),
    fetchPeriodSales(input.period_b.from, input.period_b.to),
  ]);

  const valA = computeMetric(rowsA, input.metric);
  const valB = computeMetric(rowsB, input.metric);
  const changePct = valA === 0 ? null : ((valB - valA) / valA) * 100;

  return {
    period_a: { from: input.period_a.from, to: input.period_a.to, value: valA },
    period_b: { from: input.period_b.from, to: input.period_b.to, value: valB },
    metric: input.metric,
    change_pct: changePct !== null ? parseFloat(changePct.toFixed(2)) : null,
    direction: changePct === null ? 'unknown' : changePct > 0 ? 'up' : changePct < 0 ? 'down' : 'flat',
  };
}

function suggestPromotion(input: { goal: string; constraints?: string }): unknown {
  const promotions: Record<string, { type: string; discount_pct: number; expiry_days: number; applies_to: string }> = {
    'clear-stock': { type: 'clearance', discount_pct: 30, expiry_days: 14, applies_to: 'dead_stock_products' },
    'boost-margin': { type: 'bundle', discount_pct: 10, expiry_days: 30, applies_to: 'high_margin_products' },
    'attract-new': { type: 'first_purchase', discount_pct: 15, expiry_days: 60, applies_to: 'all_products' },
    'retain-loyal': { type: 'loyalty_reward', discount_pct: 20, expiry_days: 30, applies_to: 'top_customers' },
  };

  const rule = promotions[input.goal] ?? { type: 'general', discount_pct: 10, expiry_days: 30, applies_to: 'all_products' };

  return {
    goal: input.goal,
    constraints: input.constraints ?? null,
    rule_jsonb: rule,
  };
}

// ─── New autonomous tools ─────────────────────────────────────────────────

// Schema-aware entity mapping with REAL column names from the database
const ENTITY_TABLES: Record<string, { table: string; defaultColumns: string[]; defaultOrder: string; columnAliases?: Record<string, string> }> = {
  sales:     {
    table: 'pos_sales',
    // SUBSTRATE move 1 — tax_amount added: it is the column every sale writer fills (1,777 of 1,808
    // completed sales, = total/11); tax_total is never written (0 of 1,808 > 0). Kept for compatibility.
    defaultColumns: ['id','total_amount','payment_method','created_at','status','customer_id','customer_name','sale_number','subtotal','tax_amount','tax_total','discount_total'],
    defaultOrder: 'created_at',
  },
  products:  {
    table: 'pos_products',
    defaultColumns: ['id','name','sku','barcode','price','cost_price','stock_quantity','current_stock','category','brand','is_active','description'],
    defaultOrder: 'name',
    columnAliases: { selling_price: 'price', sell_price: 'price', retail_price: 'price', stock: 'stock_quantity', inventory: 'stock_quantity' },
  },
  customers: {
    table: 'pos_customers',
    defaultColumns: ['id','name','phone','email','total_spent','visit_count','last_visit','loyalty_points','segment'],
    defaultOrder: 'total_spent',
  },
  staff:     {
    table: 'staff_members',
    defaultColumns: ['id','first_name','last_name','position','department','employment_type','pay_rate_cents','status','start_date'],
    defaultOrder: 'first_name',
  },
  suppliers: {
    table: 'pos_suppliers',
    defaultColumns: ['id','name','contact_name','email','phone','address','notes'],
    defaultOrder: 'name',
  },
  reviews:   {
    table: 'google_reviews',
    defaultColumns: ['id','reviewer_name','rating','comment','review_date','has_reply','sentiment','reply_text'],
    defaultOrder: 'review_date',
  },
  inventory: {
    table: 'stock_movements',
    defaultColumns: ['id','item_id','movement_type','quantity_added','new_stock','notes','scanned_at'],
    defaultOrder: 'scanned_at',
    columnAliases: { product_id: 'item_id', quantity_change: 'quantity_added', reason: 'notes' },
  },
  actions:   {
    table: 'aria_actions',
    defaultColumns: ['id','title','category','priority','status','recommendation','expected_impact','created_at'],
    defaultOrder: 'created_at',
  },
};

// Map user-friendly column names to actual DB column names
function resolveColumn(entity: string, col: string): string {
  const cfg = ENTITY_TABLES[entity];
  if (!cfg) return col;
  return cfg.columnAliases?.[col] ?? col;
}

// SQL-GUARD-1: fire-and-forget guard-event log — never blocks or fails the query
function logGuardEvent(businessId: string, summary: string, signal: string): void {
  void (async () => {
    try {
      await supabaseAdmin.from('aria_ai_calls').insert({
        business_id: businessId,
        agent_key: 'sql_guard',
        provider: 'other',
        role: 'other',
        success: true,
        request_summary: summary.slice(0, 200),
        learning_signal: signal,
      });
    } catch { /* non-fatal */ }
  })();
}

// SQL-GUARD-1 Guard 3: closest known columns for a bad column name (shared 4-char prefix either way)
function similarColumns(badCol: string, entity: string): string[] {
  const cfg = ENTITY_TABLES[entity];
  if (!cfg) return [];
  const all = [...cfg.defaultColumns, ...Object.keys(cfg.columnAliases ?? {})];
  return all.filter(c => c.includes(badCol.slice(0, 4)) || badCol.includes(c.slice(0, 4))).slice(0, 5);
}

async function queryBusinessData(input: Record<string, unknown>, businessId: string): Promise<unknown> {
  const entity = String(input.entity ?? '');
  const cfg = ENTITY_TABLES[entity];
  if (!cfg) return { error: `Unknown entity: ${entity}. Available: ${Object.keys(ENTITY_TABLES).join(', ')}` };

  const filters = (input.filters ?? {}) as Record<string, unknown>;
  // Resolve column aliases (e.g. selling_price → price)
  const rawOrderBy = String(input.order_by ?? cfg.defaultOrder);
  const orderBy = resolveColumn(entity, rawOrderBy);
  const ascending = input.order_direction === 'asc';
  const limit = Math.min(Number(input.limit ?? 20), 200);

  let query = supabaseAdmin.from(cfg.table).select(cfg.defaultColumns.join(',')).eq('business_id', businessId);

  for (const [key, value] of Object.entries(filters)) {
    if (value == null) continue;
    const resolved = resolveColumn(entity, key);
    if (key === 'since' && typeof value === 'string') {
      const col = entity === 'inventory' ? 'scanned_at' : 'created_at';
      query = query.gte(col, value);
    } else if (key === 'until' && typeof value === 'string') {
      const col = entity === 'inventory' ? 'scanned_at' : 'created_at';
      query = query.lte(col, value);
    } else if (key === 'min_amount' && typeof value === 'number') {
      query = query.gte('total_amount', value);
    } else if (key === 'name_starts_with' && typeof value === 'string') {
      query = query.ilike('name', `${value}%`);
    } else if (key === 'name_starts_with_any' && Array.isArray(value)) {
      // Handle array of prefixes (e.g. ['x','z'])
      const orFilter = (value as unknown[]).map(v => `name.ilike.${String(v)}%`).join(',');
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      query = (query as any).or(orFilter);
    } else if (key === 'name_contains' && typeof value === 'string') {
      query = query.ilike('name', `%${value}%`);
    } else {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      query = query.eq(resolved, value as any);
    }
  }

  // SQL-GUARD-1 Guard 2: inject a status filter ONLY when no explicit status filter was provided
  // (previously unconditional — an explicit status filter, e.g. status='voided', was contradicted by the neq)
  // FIX-ROUND-6 P1 (RULE 6) — the injected default is now status='completed' (was neq 'voided', which
  // handed the model held carts, open tabs and refund rows as "sales"). An explicit status still wins.
  if (entity === 'sales') {
    if (!('status' in filters)) {
      query = query.eq('status', 'completed');
      logGuardEvent(businessId, 'completed filter injected on pos_sales (no status filter in query)', 'guard_fired:completed_filter_injected');
    }
  }
  if (entity === 'products' && !filters.is_active && !filters.status) query = query.neq('is_active', false);

  query = query.order(orderBy, { ascending }).limit(limit);

  const { data, error } = await query;
  if (error) {
    // Self-healing: if column not found, retry with a relaxed query
    if (error.message.includes('column') && error.message.includes('does not exist')) {
      // SQL-GUARD-1 Guard 3: schema-aware hint so the LLM's next tool call can self-correct
      const colMatch = error.message.match(/column "?(?:[a-z_]+\.)?([a-zA-Z_]+)"? does not exist/i);
      const badCol = colMatch?.[1] ?? '';
      const candidates = badCol ? similarColumns(badCol, entity) : [];
      const hint = badCol
        ? `Column "${badCol}" does not exist on table "${cfg.table}". Did you mean one of: ${(candidates.length > 0 ? candidates : cfg.defaultColumns.slice(0, 8)).join(', ')}?`
        : undefined;
      if (hint) logGuardEvent(businessId, `schema hint: ${badCol} on ${cfg.table}`, 'guard_fired:schema_hint');
      const { data: fallback, error: fbErr } = await supabaseAdmin
        .from(cfg.table)
        .select(cfg.defaultColumns.join(','))
        .eq('business_id', businessId)
        .order(cfg.defaultOrder, { ascending })
        .limit(limit);
      if (fbErr) {
        return {
          error: 'column_not_found',
          requested_column: badCol || undefined,
          table: cfg.table,
          available_similar_columns: candidates,
          hint: hint ?? fbErr.message,
          rows: [],
        };
      }
      return { entity, count: (fallback ?? []).length, rows: entity === 'products' ? (fallback ?? []).map(withholdFabricatedCost) : fallback ?? [], note: 'Filter was ignored due to schema mismatch — returning default sort' + (hint ? '. ' + hint : '') };
    }
    return { error: error.message, rows: [] };
  }

  // SQL-GUARD-1 Guard 1: entity 'customers' maps to pos_customers — if that table is EMPTY for this
  // business, transparently fall back to the legacy customers table so Aria never reports zero customers
  // for a business whose records live in the other table.
  if (entity === 'customers' && (data ?? []).length === 0) {
    const { count: posCount } = await supabaseAdmin.from('pos_customers').select('id', { count: 'exact', head: true }).eq('business_id', businessId);
    if ((posCount ?? 0) === 0) {
      const { data: legacy, error: legacyErr } = await supabaseAdmin
        .from('customers')
        .select('id,name,phone,email,total_spent,visit_count,last_visit,customer_segment,churn_risk')
        .eq('business_id', businessId)
        .order('total_spent', { ascending: false, nullsFirst: false })
        .limit(limit);
      if (!legacyErr && (legacy ?? []).length > 0) {
        logGuardEvent(businessId, 'customers entity: pos_customers empty, returned legacy customers rows', 'guard_fired:customers_empty_rewrite');
        return { entity, count: (legacy ?? []).length, rows: legacy ?? [], note: 'pos_customers is empty for this business — rows returned from the customers table instead' };
      }
    }
  }

  return { entity, count: (data ?? []).length, rows: entity === 'products' ? (data ?? []).map(withholdFabricatedCost) : data ?? [] };
}

async function generateReport(input: Record<string, unknown>, businessId: string): Promise<unknown> {
  const title = String(input.title ?? 'Aria Report');
  const entity = String(input.entity ?? 'products');
  const format = input.format === 'csv' ? 'csv' : 'xlsx';
  const cols = Array.isArray(input.columns) ? input.columns.map(String) : [];
  const limit = Math.min(Number(input.limit ?? 1000), 10000);

  const data = await queryBusinessData({ ...input, limit, entity }, businessId) as { rows?: unknown[]; error?: string };
  if (data.error) return { error: data.error };
  const rows = data.rows ?? [];
  if (rows.length === 0) return { error: 'No data found to export' };

  const filtered = cols.length > 0
    ? rows.map(r => {
        const row = r as Record<string, unknown>;
        const out: Record<string, unknown> = {};
        for (const c of cols) out[c] = row[c];
        return out;
      })
    : rows;

  const ts = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
  const safeName = title.replace(/[^a-zA-Z0-9-]/g, '_').slice(0, 50);
  const filename = `${safeName}_${ts}.${format}`;

  let buf: Buffer;
  let mime: string;
  if (format === 'csv') {
    const ws = XLSX.utils.json_to_sheet(filtered);
    buf = Buffer.from(XLSX.utils.sheet_to_csv(ws), 'utf-8');
    mime = 'text/csv';
  } else {
    // GAPS-1 (D4) — typed columns, frozen headers and live SUM / value formulas (was values only).
    const { exportWorkbook } = await import('@/lib/aria/spreadsheet/workbook');
    buf = await exportWorkbook(title, filtered as Array<Record<string, unknown>>);
    mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }

  const path = `aria-reports/${businessId}/${randomUUID()}_${filename}`;
  const { error: uploadErr } = await supabaseAdmin.storage.from('reports').upload(path, buf, { contentType: mime, upsert: false });

  if (uploadErr) {
    return { error: 'Upload failed: ' + uploadErr.message, inline_data: filtered.slice(0, 20) };
  }

  const { data: signed } = await supabaseAdmin.storage.from('reports').createSignedUrl(path, 3600);
  return { ok: true, filename, rows: filtered.length, download_url: signed?.signedUrl, format, preview: filtered.slice(0, 5) };
}

/** GAPS-1 (C5) — a workbook of the cells and formulas Aria proposes, every formula checked and worked out in code. */
async function buildSpreadsheet(input: Record<string, unknown>, businessId: string): Promise<unknown> {
  const { readModel, modelWorkbook } = await import('@/lib/aria/spreadsheet/workbook');
  const model = readModel(input);
  if ('error' in model) return { error: model.error };
  let built: Awaited<ReturnType<typeof modelWorkbook>>;
  try { built = await modelWorkbook(model); } catch (e) { return { error: 'Not built. ' + (e as Error).message + '. Fix it and call this again.' }; }
  const filename = (model.title.replace(/[^a-zA-Z0-9-]+/g, '_').slice(0, 50) || 'Spreadsheet') + '.xlsx';
  const path = `aria-reports/${businessId}/${randomUUID()}_${filename}`;
  const { error } = await supabaseAdmin.storage.from('reports').upload(path, built.buffer, { contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', upsert: false });
  if (error) return { error: 'The file could not be saved: ' + error.message };
  const { data: signed, error: signErr } = await supabaseAdmin.storage.from('reports').createSignedUrl(path, 3600);
  if (signErr || !signed) return { error: 'The file was made but no download link could be created. Ask again.' };
  const rows = model.sheets.reduce((n, x) => n + x.rows.length, 0);
  // The worked-out values go back so the answer quotes the workbook's own results, not a guess at them.
  return { ok: true, filename, rows, format: 'xlsx', download_url: signed.signedUrl, formulas: built.formulas, results: model.sheets.map((x, i) => ({ sheet: x.name, last_rows: built.values[i].slice(-4) })) };
}

async function saveExtractedReceipt(input: Record<string, unknown>, businessId: string): Promise<unknown> {
  const vendor = String(input.vendor ?? '').trim();
  const total = Number(input.total ?? 0);
  const date = String(input.date ?? '').trim();
  const category = String(input.category ?? 'general').trim();
  if (!vendor || total <= 0 || !date) return { error: 'vendor, total (>0), and date are required' };

  const { data, error } = await supabaseAdmin.from('business_expenses').insert({
    business_id: businessId,
    label: vendor,
    amount: total,
    sort_order: 0,
    created_at: new Date(new Date(date).setUTCHours(0, 0, 0, 0)).toISOString(), // midnight on its own day is how a receipt is told from a monthly cost (isMonthly)
  }).select('id').single();

  if (error) return { error: error.message };
  return { ok: true, id: (data as Record<string, unknown>)?.id, vendor, amount: total, date, category };
}

async function fetchUrl(input: Record<string, unknown>): Promise<unknown> {
  const url = String(input.url ?? '');
  const extract = String(input.extract ?? 'main_content');
  if (!url) return { error: 'url required' };
  if (!/^https?:\/\//.test(url)) return { error: 'Invalid URL — must start with https://' };

  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-AU,en;q=0.9',
        'Cache-Control': 'no-cache',
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate',
        'Upgrade-Insecure-Requests': '1',
      },
      signal: AbortSignal.timeout(10_000),
      redirect: 'follow',
    });

    if (!res.ok) {
      if (res.status === 403 || res.status === 429 || res.status === 503) {
        return {
          error: `Site blocks automated access (HTTP ${res.status}). Use web_search with the site name instead.`,
          blocked: true,
          status: res.status,
        };
      }
      return { error: `Page returned ${res.status}` };
    }

    const html = await res.text();

    if (extract === 'links') {
      const links = [...html.matchAll(/href="(https?:\/\/[^"]+)"/g)].map(m => m[1]).slice(0, 50);
      return { url, links, count: links.length };
    }

    if (extract === 'tables') {
      const tables = [...html.matchAll(/<table[\s\S]*?<\/table>/gi)].map(m =>
        m[0].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
      ).slice(0, 10);
      return { url, tables };
    }

    const cleaned = html
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/\s+/g, ' ')
      .trim();

    const text = extract === 'full_text' ? cleaned : cleaned.slice(0, 8000);
    return { url, content: text, length: cleaned.length, truncated: cleaned.length > text.length };
  } catch (e) {
    return { error: `Failed to fetch: ${(e as Error).message}` };
  }
}

async function sendEmailNow(input: Record<string, unknown>): Promise<unknown> {
  const to = String(input.to ?? '');
  const subject = String(input.subject ?? '');
  const body = String(input.body ?? '');
  if (!to || !subject || !body) return { error: 'to, subject, body required' };
  if (!process.env.RESEND_API_KEY) {
    console.error('[aria-tool/send_email_now] RESEND_API_KEY missing');
    return { error: 'Email sending requires RESEND_API_KEY in env vars' };
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: 'Aria <aria@ariaos.site>', to, subject, html: body }),
  });
  if (!res.ok) return { error: 'Send failed: ' + (await res.text().catch(() => '')).slice(0, 200) };
  const d = await res.json();
  return { ok: true, id: (d as Record<string, unknown>).id, to, subject };
}

async function sendSmsNow(input: Record<string, unknown>): Promise<unknown> {
  const to = String(input.to ?? '');
  const message = String(input.message ?? '');
  if (!to || !message) return { error: 'to, message required' };
  const phone = to.replace(/\s/g, '').replace(/^0/, '+61');
  const smsResult = await sendSMS(phone, message);
  if (!smsResult.ok) {
    return { error: smsResult.error ?? 'SMS failed' };
  }
  return { ok: true, to: phone, message };
}

async function updateProductPrice(input: Record<string, unknown>, businessId: string): Promise<unknown> {
  const productId = String(input.product_id ?? '');
  const newPrice = Number(input.new_price ?? 0);
  if (!productId || newPrice <= 0) return { error: 'product_id and positive new_price required' };
  // ASK-ARIA-CONSOLIDATE-2 (RC6): self-gate (defence in depth). Even if a caller bypasses the route's
  // GATED_TOOL_WRITES wrapper, a price change does not execute without an explicit confirmed:true flag.
  if (input.confirmed !== true) {
    return { requires_confirmation: true, not_executed: true, tool: 'update_product_price', message: 'Price change needs explicit confirmation — re-call with confirmed:true once the owner approves.' };
  }

  const { data: existing } = await supabaseAdmin.from('pos_products')
    .select('id, name, price').eq('id', productId).eq('business_id', businessId).maybeSingle();
  if (!existing) return { error: 'Product not found' };

  const { error } = await supabaseAdmin.from('pos_products')
    .update({ price: newPrice }).eq('id', productId).eq('business_id', businessId);
  if (error) return { error: error.message };
  return { ok: true, product: existing.name, old_price: (existing as Record<string, unknown>).price, new_price: newPrice };
}

async function generateImage(input: Record<string, unknown>, businessId: string): Promise<unknown> {
  const prompt = String(input.prompt ?? '');
  const size = String(input.size ?? '1024x1024');
  if (!prompt) return { error: 'prompt required' };
  if (!process.env.OPENAI_API_KEY) {
    console.error('[aria-tool/generate_image] OPENAI_API_KEY not set in env');
    return { error: 'Image generation requires OPENAI_API_KEY in Vercel environment variables (admin setup needed)' };
  }

  // Try strategies in order — gpt-image-1 first (current), fall back to dall-e-3 if needed
  // Image generation strategies - ordered by reliability
  // gpt-image-1 first (confirmed working on this OpenAI account)
  // Imagen 3 second (cheaper but may have quota issues)
  const GEMINI_KEY = process.env.GEMINI_API_KEY;
  const OPENAI_KEY = process.env.OPENAI_API_KEY;

  // Imagen 3 is FASTEST (~8-12s vs gpt-image-1 ~15-30s) — put it first
  // The previous 504s were caused by the Gemini INTENT CLASSIFIER (now fixed, uses Haiku)
  // not by Imagen itself. Imagen 3 actually works fine.
  const strategies = [
    { name: 'imagen-3-gemini', provider: 'gemini' },
    { name: 'gpt-image-1', provider: 'openai' },
    { name: 'gpt-image-1-mini', provider: 'openai-mini' },
  ];

  let lastError = '';
  for (const strategy of strategies) {
    try {
      console.log('[aria-tool/generate_image] trying strategy:', strategy.name);

      if (strategy.provider === 'gemini' && GEMINI_KEY) {
        // Google Imagen 3 via Gemini API
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/imagen-3.0-generate-002:predict?key=${GEMINI_KEY}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              instances: [{ prompt }],
              parameters: { sampleCount: 1, aspectRatio: '1:1', safetyFilterLevel: 'block_few' },
            }),
            signal: AbortSignal.timeout(15_000),
          }
        );
        if (!res.ok) {
          const err = await res.text();
          console.error('[aria-tool/generate_image] Imagen failed:', res.status, err.slice(0, 300));
          lastError = `imagen: ${res.status} ${err.slice(0, 150)}`;
          continue;
        }
        const d = await res.json() as { predictions?: Array<{ bytesBase64Encoded?: string; mimeType?: string }> };
        const b64 = d.predictions?.[0]?.bytesBase64Encoded;
        if (!b64) { lastError = 'Imagen: no image in response'; continue; }
        const buf = Buffer.from(b64, 'base64');
        const filename = `image_${Date.now()}.png`;
        const path = `aria-images/${businessId}/${filename}`;
        const { error: upErr } = await supabaseAdmin.storage.from('reports').upload(path, buf, { contentType: 'image/png' });
        if (upErr) return { error: 'Storage upload failed: ' + upErr.message };
        const { data: signed } = await supabaseAdmin.storage.from('reports').createSignedUrl(path, 86400);
        console.log('[aria-tool/generate_image] success with', strategy.name);
        return { ok: true, filename, download_url: signed?.signedUrl, format: 'png', strategy: strategy.name };

      } else if ((strategy.provider === 'openai' || strategy.provider === 'openai-mini') && OPENAI_KEY) {
        const model = strategy.provider === 'openai-mini' ? 'gpt-image-1-mini' : 'gpt-image-1';
        const imgT0 = Date.now();
        console.log('[generate_image] calling', model, 'prompt:', prompt.slice(0, 80));
        const res = await fetch('https://api.openai.com/v1/images/generations', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${OPENAI_KEY}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, prompt, n: 1, size: '1024x1024' }),
          signal: AbortSignal.timeout(28_000),
        });
        console.log('[generate_image]', model, 'response in', Date.now()-imgT0, 'ms status:', res.status);
        if (!res.ok) {
          const err = await res.text();
          console.error('[aria-tool/generate_image] OpenAI', model, 'failed:', res.status, err.slice(0, 300));
          lastError = `${model}: ${res.status} ${err.slice(0, 150)}`;
          continue;
        }
        const d = await res.json() as { data?: Array<{ b64_json?: string; url?: string }> };
        const item = d.data?.[0];
        const b64 = item?.b64_json;
        const url = item?.url;
        let buf: Buffer;
        if (b64) {
          buf = Buffer.from(b64, 'base64');
        } else if (url) {
          const imgRes = await fetch(url);
          if (!imgRes.ok) { lastError = 'URL fetch failed'; continue; }
          buf = Buffer.from(await imgRes.arrayBuffer());
        } else { lastError = 'no image data'; continue; }
        const filename = `image_${Date.now()}.png`;
        const path = `aria-images/${businessId}/${filename}`;
        const { error: upErr } = await supabaseAdmin.storage.from('reports').upload(path, buf, { contentType: 'image/png' });
        if (upErr) return { error: 'Storage upload failed: ' + upErr.message };
        const { data: signed } = await supabaseAdmin.storage.from('reports').createSignedUrl(path, 86400);
        console.log('[aria-tool/generate_image] success with', strategy.name);
        return { ok: true, filename, download_url: signed?.signedUrl, format: 'png', strategy: strategy.name };
      }
    } catch (e) {
      lastError = String(e);
      console.error('[aria-tool/generate_image] exception in', strategy.name, ':', lastError);
    }
  }

  return { error: 'Image generation failed. Last error: ' + lastError + '. Keys set: gemini=' + !!GEMINI_KEY + ' openai=' + !!OPENAI_KEY };
}

async function runCalculation(input: Record<string, unknown>): Promise<unknown> {
  const expression = String(input.expression ?? '');
  const explanation = String(input.explanation ?? '');
  if (!expression) return { error: 'expression required' };

  try {
    const math = await import('mathjs');
    const result = math.evaluate(expression);
    return {
      ok: true,
      expression,
      result: typeof result === 'number' ? result : String(result),
      formatted: typeof result === 'number' ? result.toLocaleString('en-AU', { maximumFractionDigits: 4 }) : String(result),
      explanation,
    };
  } catch (e) {
    return { error: 'Calculation failed: ' + String(e) };
  }
}

async function generatePdf(input: Record<string, unknown>, businessId: string): Promise<unknown> {
  const title = String(input.title ?? 'Aria Report');
  const sections = Array.isArray(input.sections) ? input.sections : [];
  if (sections.length === 0) return { error: 'No sections provided' };

  try {
    // Generate as styled HTML that users can print-to-PDF in browser
    // Native pdf library has font/asset issues in Vercel — HTML is more reliable
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title>
<style>
  @page { margin: 2cm; }
  body { font-family: -apple-system, Inter, Arial, sans-serif; max-width: 720px; margin: 40px auto; padding: 0 20px; color: #1a1a1a; line-height: 1.6; }
  h1 { color: #2D5240; border-bottom: 2px solid #7FB897; padding-bottom: 8px; margin-bottom: 24px; }
  h2 { color: #2D5240; margin-top: 32px; font-size: 18px; }
  .section-content { white-space: pre-wrap; }
  footer { margin-top: 48px; padding-top: 16px; border-top: 1px solid #eee; color: #888; font-size: 11px; }
  .print-hint { position: fixed; top: 12px; right: 12px; padding: 10px 16px; background: #2D5240; color: #7FB897; border-radius: 8px; font-size: 12px; }
  @media print { .print-hint { display: none; } }
</style></head><body>
<div class="print-hint">Press Cmd/Ctrl+P → Save as PDF</div>
<h1>${title}</h1>
${sections.map(s => {
  const sec = s as Record<string, unknown>;
  return `<h2>${String(sec.heading ?? '')}</h2><div class="section-content">${String(sec.content ?? '').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</div>`;
}).join('')}
<footer>Generated by Aria · ${new Date().toLocaleDateString('en-AU', { dateStyle: 'long' })}</footer>
</body></html>`;

    const buf = Buffer.from(html, 'utf-8');
    const filename = `${title.replace(/[^a-z0-9]/gi, '_').slice(0, 50)}.html`;
    const path = `aria-reports/${businessId}/${randomUUID()}_${filename}`;
    const { error: upErr } = await supabaseAdmin.storage.from('reports').upload(path, buf, { contentType: 'text/html' });
    if (upErr) return { error: 'Upload failed: ' + upErr.message };

    const { data: signed } = await supabaseAdmin.storage.from('reports').createSignedUrl(path, 3600);
    return { ok: true, filename, download_url: signed?.signedUrl, format: 'html', note: 'Open the file and press Cmd/Ctrl+P to save as PDF' };
  } catch (e) {
    return { error: String(e) };
  }
}

interface BankTxnRow { amount: number | null; transaction_date: string | null; description: string | null; category: string | null }

async function queryBankBalance(input: { metric?: string }, businessId: string): Promise<unknown> {
  const metric = input.metric ?? 'summary';
  const { data: connectedAccts } = await supabaseAdmin.from('bank_accounts').select('id').eq('business_id', businessId).eq('is_active', true).limit(1);
  if (!connectedAccts?.length) return { connected: false, message: 'Bank not connected. Go to Settings → Integrations to connect via Basiq.' };

  if (metric === 'balance') {
    const { data: accounts } = await supabaseAdmin.from('bank_accounts')
      .select('account_name, institution_name, balance, available_balance, currency, last_synced_at')
      .eq('business_id', businessId).eq('is_active', true);
    const total = (accounts ?? []).reduce((a, x) => a + Number(x.balance ?? 0), 0);
    return { total_balance: Math.round(total * 100) / 100, accounts: accounts ?? [] };
  }

  if (metric === 'transactions') {
    const { data: txns } = await supabaseAdmin.from('bank_transactions')
      .select('amount, transaction_date, description, category')
      .eq('business_id', businessId).order('transaction_date', { ascending: false }).limit(10);
    return { recent: txns ?? [] };
  }

  // TZ-1: AEST month start (transaction_date is a date column — use the AEST calendar date)
  const monthStartDate = todayAEST(await resolveBusinessTimezone(businessId)).slice(0, 7) + '-01'; // BRAIN-2B P3: venue month
  const { data: rows, error: bankErr } = await allRows(supabaseAdmin.from('bank_transactions')
    .select('amount, transaction_date, description, category')
    .eq('business_id', businessId)
    .gte('transaction_date', monthStartDate).order('id'));
  if (bankErr) return { error: 'The bank transactions could not be read, so no total is given: ' + bankErr.message };
  const list = (rows ?? []) as BankTxnRow[];
  const income = list.filter(r => Number(r.amount ?? 0) > 0).reduce((a, r) => a + Number(r.amount ?? 0), 0);
  const expenses = list.filter(r => Number(r.amount ?? 0) < 0).reduce((a, r) => a + Math.abs(Number(r.amount ?? 0)), 0);

  if (metric === 'cashflow') {
    const cats: Record<string, number> = {};
    for (const r of list) {
      const amt = Number(r.amount ?? 0);
      if (amt >= 0) continue;
      const c = r.category ?? 'Uncategorised';
      cats[c] = (cats[c] ?? 0) + Math.abs(amt);
    }
    const top = Object.entries(cats).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([category, amount]) => ({ category, amount: Math.round(amount * 100) / 100 }));
    return { top_expense_categories: top };
  }

  // summary (default)
  const { data: accounts } = await supabaseAdmin.from('bank_accounts').select('balance').eq('business_id', businessId).eq('is_active', true);
  const total = (accounts ?? []).reduce((a, x) => a + Number(x.balance ?? 0), 0);
  return {
    total_balance: Math.round(total * 100) / 100,
    month_income: Math.round(income * 100) / 100,
    month_expenses: Math.round(expenses * 100) / 100,
    month_net: Math.round((income - expenses) * 100) / 100,
  };
}

async function getBusinessProfile(businessId: string): Promise<unknown> {
  const { data: biz, error: bizErr } = await supabaseAdmin
    .from('businesses')
    .select('id, name, type:industry, city, suburb, address, phone, timezone, closing_hour_local, google_average_rating, google_total_reviews')
    .eq('id', businessId)
    .maybeSingle();
  if (bizErr) return { error: 'Business profile could not be read: ' + bizErr.message };
  if (!biz) return { error: 'Business not found' };
  const b = biz as Record<string, unknown>;
  const trackFields = ['city', 'suburb', 'address', 'phone', 'closing_hour_local', 'timezone'];
  const nullFields = trackFields.filter(f => b[f] == null || b[f] === '');
  return {
    ...b,
    null_fields: nullFields,
    instruction: nullFields.length > 0
      ? 'DO NOT guess or invent values for: ' + nullFields.join(', ') + '. If asked, say these are not set in the system.'
      : 'All core profile fields are populated.',
  };
}

async function getTop(
  input: { subject: string; period: string; limit?: number },
  businessId: string
): Promise<unknown> {
  const limit = input.limit ?? 5;
  const from = getPeriodStart(input.period, await resolveBusinessTimezone(businessId));

  if (input.subject === 'products') {
    // OUTPUT-URGENT-1 ITEM 2 — RULE 6 canonical filter + RULE 7 error read (every getTop subject).
    const saleIds = (await allSales<{ id: string }>((a, b) => supabaseAdmin
      .from('pos_sales').select('id').eq('business_id', businessId).eq('status', 'completed').gte('created_at', from).order('id').range(a, b), 'get_top')).map(s => s.id);
    if (!saleIds.length) return { subject: 'products', rows: [], period: input.period };
    const items = await allItems<Record<string, unknown>>(saleIds, (ids, a, b) => supabaseAdmin
      .from('pos_sale_items').select('product_name, quantity, line_total').in('sale_id', ids).order('id').range(a, b), 'get_top');
    const map: Record<string, { name: string; qty: number; revenue: number }> = {};
    for (const item of items ?? []) {
      const key = (item as Record<string, unknown>).product_name as string ?? 'Unknown';
      if (!map[key]) map[key] = { name: key, qty: 0, revenue: 0 };
      map[key].qty += Number((item as Record<string, unknown>).quantity ?? 1);
      map[key].revenue += Number((item as Record<string, unknown>).line_total ?? 0);
    }
    const rows = Object.values(map).sort((a, b) => b.revenue - a.revenue).slice(0, limit)
      .map(r => ({ ...r, revenue: Math.round(r.revenue * 100) / 100 }));
    return { subject: 'products', rows, period: input.period };
  }

  if (input.subject === 'customers') {
    const { data } = await supabaseAdmin
      .from('pos_customers').select('id, name, total_spent, visit_count, last_visit_at')
      .eq('business_id', businessId).order('total_spent', { ascending: false }).limit(limit);
    const rows = (data ?? []).map(c => ({ ...c, total_spent: Math.round(Number((c as Record<string, unknown>).total_spent ?? 0) * 100) / 100 }));
    return { subject: 'customers', rows, period: input.period };
  }

  if (input.subject === 'staff') {
    // Fetch attributed and total sales to compute completeness % (must be surfaced as caveat)
    const [attributedData, { count: totalCount, error: countErr }] = await Promise.all([
      allSales<Record<string, unknown>>((a, b) => supabaseAdmin.from('pos_sales').select('served_by, total_amount').eq('business_id', businessId)
        .eq('status', 'completed').gte('created_at', from).not('served_by', 'is', null).order('id').range(a, b), 'get_top'),
      supabaseAdmin.from('pos_sales').select('*', { count: 'exact', head: true })
        .eq('business_id', businessId).eq('status', 'completed').gte('created_at', from),
    ])
    if (countErr) throw new Error('get_top: pos_sales count failed: ' + countErr.message)
    if (!attributedData?.length) {
      return { subject: 'staff', available: false, reason: 'No staff tracking data in this period — served_by is not recorded for sales at this business.', period: input.period };
    }
    const totalSales = totalCount ?? 0
    const attributedCount = attributedData.length
    const completenessPercent = totalSales > 0 ? Math.round((attributedCount / totalSales) * 100) : 0
    const completeness_caveat = `Based on ${completenessPercent}% of sales with staff recorded (${attributedCount}/${totalSales} sales). Rankings are partial — you MUST state this caveat.`
    const map: Record<string, { name: string; sales: number; transactions: number }> = {};
    for (const row of attributedData) {
      const r = row as Record<string, unknown>;
      const key = r.served_by as string ?? 'Unknown';
      if (!map[key]) map[key] = { name: key, sales: 0, transactions: 0 };
      map[key].sales += Number(r.total_amount ?? 0);
      map[key].transactions += 1;
    }
    const rows = Object.values(map).sort((a, b) => b.sales - a.sales).slice(0, limit)
      .map(r => ({ ...r, sales: Math.round(r.sales * 100) / 100, avg_basket: r.transactions > 0 ? Math.round((r.sales / r.transactions) * 100) / 100 : 0 }));
    return { subject: 'staff', rows, period: input.period, completeness_caveat };
  }

  if (input.subject === 'payment_methods') {
    const data = await allSales<Record<string, unknown>>((a, b) => supabaseAdmin
      .from('pos_sales').select('payment_method, total_amount').eq('business_id', businessId)
      .eq('status', 'completed').gte('created_at', from).order('id').range(a, b), 'get_top');
    const map: Record<string, { method: string; revenue: number; transactions: number }> = {};
    for (const row of data ?? []) {
      const r = row as Record<string, unknown>;
      const key = r.payment_method as string ?? 'unknown';
      if (!map[key]) map[key] = { method: key, revenue: 0, transactions: 0 };
      map[key].revenue += Number(r.total_amount ?? 0);
      map[key].transactions += 1;
    }
    const rows = Object.values(map).sort((a, b) => b.revenue - a.revenue).slice(0, limit)
      .map(r => ({ ...r, revenue: Math.round(r.revenue * 100) / 100 }));
    return { subject: 'payment_methods', rows, period: input.period };
  }

  if (input.subject === 'categories') {
    const saleIds = (await allSales<{ id: string }>((a, b) => supabaseAdmin
      .from('pos_sales').select('id').eq('business_id', businessId).eq('status', 'completed').gte('created_at', from).order('id').range(a, b), 'get_top')).map(s => s.id);
    if (!saleIds.length) return { subject: 'categories', rows: [], period: input.period };
    const items = await allItems<Record<string, unknown>>(saleIds, (ids, a, b) => supabaseAdmin
      .from('pos_sale_items').select('product_name, quantity, line_total').in('sale_id', ids).order('id').range(a, b), 'get_top');
    const productNames = [...new Set((items ?? []).map(i => (i as Record<string, unknown>).product_name as string).filter(Boolean))];
    const { data: products } = await allRowsFor(productNames, some => supabaseAdmin
      .from('pos_products').select('name, category').eq('business_id', businessId)
      .in('name', some).order('id'));
    const catMap: Record<string, string> = {};
    for (const p of products ?? []) catMap[(p as Record<string, unknown>).name as string ?? ''] = (p as Record<string, unknown>).category as string ?? 'Uncategorised';
    const map: Record<string, { category: string; revenue: number; qty: number }> = {};
    for (const item of items ?? []) {
      const i = item as Record<string, unknown>;
      const cat = catMap[i.product_name as string ?? ''] ?? 'Uncategorised';
      if (!map[cat]) map[cat] = { category: cat, revenue: 0, qty: 0 };
      map[cat].revenue += Number(i.line_total ?? 0);
      map[cat].qty += Number(i.quantity ?? 1);
    }
    const rows = Object.values(map).sort((a, b) => b.revenue - a.revenue).slice(0, limit)
      .map(r => ({ ...r, revenue: Math.round(r.revenue * 100) / 100 }));
    return { subject: 'categories', rows, period: input.period };
  }

  return { error: 'Unknown subject: ' + input.subject + '. Valid: products, customers, staff, payment_methods, categories' };
}

/** MIND-4 — Aria could total sales but not open one, and told the owner a sale of three items had none. */
async function getSalesList(input: { sale_number?: string; date_from?: string; date_to?: string; limit?: number }, businessId: string): Promise<unknown> {
  const tz = await resolveBusinessTimezone(businessId);
  let q = supabaseAdmin.from('pos_sales')
    .select('id, sale_number, status, total_amount, payment_method, served_by, customer_id, created_at')
    .eq('business_id', businessId);
  q = input.sale_number ? q.eq('sale_number', input.sale_number.trim().toUpperCase()) : q.eq('status', 'completed');
  if (input.date_from) q = q.gte('created_at', toAESTStart(input.date_from, tz));
  if (input.date_to) q = q.lte('created_at', toAESTEnd(input.date_to, tz));
  const { data, error } = await q.order('created_at', { ascending: false }).limit(Math.min(50, Math.max(1, Math.round(input.limit ?? 10))));
  if (error) throw new Error('get_sales_list: read failed: ' + error.message);
  const sales = data ?? [];
  if (!sales.length) return { sales: [], note: 'No sale matches.' };
  const items = await allItems<{ sale_id: string; product_name: string | null; quantity: number | null; unit_price: number | null; line_total: number | null }>(sales.map(s => s.id), (ids, a, b) => supabaseAdmin
    .from('pos_sale_items').select('sale_id, product_name, quantity, unit_price, line_total').in('sale_id', ids).order('id').range(a, b), 'get_sales_list');
  const who = [...new Set(sales.map(s => s.customer_id).filter((x): x is string => !!x))];
  const names: Record<string, string> = {};
  if (who.length) {
    const { data: cs, error: cErr } = await allRowsFor(who, some => supabaseAdmin.from('pos_customers').select('id, name').eq('business_id', businessId).in('id', some).order('id'));
    if (cErr) throw new Error('get_sales_list: customers read failed: ' + cErr.message);
    for (const c of cs ?? []) names[c.id] = c.name ?? '';
  }
  return {
    sales: sales.map(s => ({
      sale_number: s.sale_number, when: localWallClock(s.created_at, tz), status: s.status, total: Number(s.total_amount) || 0,
      payment: s.payment_method, served_by: s.served_by, customer: s.customer_id ? names[s.customer_id] || null : null,
      items: items.filter(i => i.sale_id === s.id).map(i => ({ item: i.product_name, quantity: Number(i.quantity) || 0, price: Number(i.unit_price) || 0, line_total: Number(i.line_total) || 0 })),
    })),
  };
}

async function getSummary(input: { period: string }, businessId: string): Promise<unknown> {
  const from = getPeriodStart(input.period, await resolveBusinessTimezone(businessId));
  // OUTPUT-URGENT-1 ITEM 2 — RULE 6 canonical filter + RULE 7 error read.
  const rows = await allSales<{ total_amount: number | null; customer_id: string | null }>((a, b) => supabaseAdmin
    .from('pos_sales').select('total_amount, customer_id').eq('business_id', businessId)
    .eq('status', 'completed').gte('created_at', from).order('id').range(a, b), 'get_summary');
  const total_revenue = rows.reduce((s, r) => s + Number(r.total_amount ?? 0), 0);
  const sale_count = rows.length;
  const avg_ticket = sale_count > 0 ? total_revenue / sale_count : 0;
  const health = await readHealth(supabaseAdmin, businessId).catch(() => null);
  const unique_customers = new Set(rows.filter(r => r.customer_id).map(r => r.customer_id)).size;
  return {
    period: input.period,
    from,
    total_revenue: Math.round(total_revenue * 100) / 100,
    sale_count,
    avg_ticket: Math.round(avg_ticket * 100) / 100,
    unique_customers,
    business_health: health && { score: health.score, line: health.line, parts: health.parts.map(p => ({ part: p.label, points_off: p.points_off, found: p.text })) },
  };
}

async function getReviews(input: { period: string }, businessId: string): Promise<unknown> {
  const from = getPeriodStart(input.period, await resolveBusinessTimezone(businessId));
  const { data } = await supabaseAdmin
    .from('business_reviews').select('rating, review_text, response_status, review_date')
    .eq('business_id', businessId).gte('review_date', from.slice(0, 10))
    .order('review_date', { ascending: false }).limit(100);
  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const total_count = rows.length;
  const avg_rating = total_count > 0 ? rows.reduce((s, r) => s + Number(r.rating ?? 0), 0) / total_count : null;
  const unanswered_count = rows.filter(r => r.response_status === 'unanswered' || r.response_status == null).length;
  const by_rating: Record<number, number> = {};
  for (const r of rows) { const rat = Number(r.rating ?? 0); by_rating[rat] = (by_rating[rat] ?? 0) + 1; }
  return {
    period: input.period,
    total_count,
    avg_rating: avg_rating !== null ? Math.round(avg_rating * 10) / 10 : null,
    unanswered_count,
    by_rating,
    recent: rows.slice(0, 5).map(r => ({
      rating: r.rating,
      snippet: String(r.review_text ?? '').slice(0, 120),
      status: r.response_status,
      date: r.review_date,
    })),
  };
}

async function getProfitLeaks(businessId: string): Promise<unknown> {
  const { data } = await supabaseAdmin
    .from('profit_leaks').select('id, title, category, monthly_loss, recommendation, status')
    .eq('business_id', businessId).order('monthly_loss', { ascending: false }).limit(20);
  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const total_monthly_loss = rows.reduce((s, r) => s + Number(r.monthly_loss ?? 0), 0);
  return {
    leaks: rows.map(r => ({ ...r, monthly_loss: Math.round(Number(r.monthly_loss ?? 0) * 100) / 100 })),
    count: rows.length,
    total_monthly_loss: Math.round(total_monthly_loss * 100) / 100,
  };
}

export async function executePOSTool(name: string, input: unknown, businessId: string): Promise<unknown> {
  const inp = input as Record<string, unknown>;

  // PARITY-11 P3 — connected outside services (Gmail, Calendar, Xero, Drive…). Every call goes through
  // the connector broker: per-tool permission, writes become owner proposals, one audit row per call.
  if (name === 'connector_search' || name === 'connector_call') {
    const { handleConnectorAskTool } = await import('@/lib/connectors/ask-tools')
    return handleConnectorAskTool(name, input, businessId)
  }

  switch (name) {
    case 'query_sales':
      return querySales(inp as Parameters<typeof querySales>[0], businessId);
    case 'query_inventory':
      return queryInventory(inp as Parameters<typeof queryInventory>[0], businessId);
    case 'query_customers':
      return queryCustomers(inp as Parameters<typeof queryCustomers>[0], businessId);
    case 'compare_periods':
      return comparePeriods(inp as Parameters<typeof comparePeriods>[0], businessId);
    case 'generate_chart':
      return { chart_spec: inp };
    case 'suggest_promotion':
    {
      const idea = suggestPromotion(inp as Parameters<typeof suggestPromotion>[0]) as Record<string, unknown>
      const { checkPromoDraft } = await import('@/lib/promotions/promo-check-load')
      const products = Array.isArray(inp.product_ids) ? inp.product_ids.map(String) : null, rule = idea.rule_jsonb as { discount_pct: number }
      return { ...idea, check: await checkPromoDraft(businessId, { product_ids: products, percent_off: rule.discount_pct }), note: 'Show every line of check.says with the idea.' }
    }
    case 'query_business_data':
      return queryBusinessData(inp, businessId);
    case 'build_spreadsheet':
      return buildSpreadsheet(inp, businessId);
    case 'generate_report':
      return generateReport(inp, businessId);
    case 'fetch_url': {
      // PARITY-RESEARCH P1 — routed: Anthropic web_fetch by default (robots.txt + private-address
      // refusal, logged to aria_ai_calls as search:fetch), this file's direct fetchUrl for links/tables,
      // for ARIA_FETCH_PROVIDER=direct, and as the fallback when the Anthropic call cannot run.
      const { runFetchTool } = await import('@/lib/aria/search')
      return runFetchTool(inp, businessId, fetchUrl);
    }
    case 'send_email_now':
      return sendEmailNow(inp);
    case 'send_sms_now':
      return sendSmsNow(inp);
    case 'update_product_price':
      return updateProductPrice(inp, businessId);
    case 'generate_image':
      return generateImage(inp, businessId);
    case 'run_calculation':
      return runCalculation(inp);
    case 'generate_pdf':
      return generatePdf(inp, businessId);
    case 'get_money_made': {
      const { loadPhoneMoney } = await import('@/lib/money/load')
      const m = await loadPhoneMoney(businessId), say = (p: typeof m.today) => ({ when: p.label, from: p.from, to: p.to, headline: p.headline, made: p.made, certain: p.certain, lines: p.lines, missing: p.missing.map(x => ({ says: x.says, fix: x.fix })), notes: p.notes })
      return { today: say(m.today), yesterday: say(m.yesterday), this_week: say(m.week), same_day_last_week: say(m.last_week), day_note: m.day_note, shops: m.shops.map(s => ({ shop: s.name, before_monthly_costs: s.today.headline })), cash: m.cash, cash_lasts: m.cash_days, bills_due_14_days: m.parts.bills_due, bills: m.bills.slice(0, 10), super_to_keep_aside: m.super_aside, super_next: m.super_next, safe_to_spend: m.safe, page: '/dashboard/cash-flow' }
    }
    case 'query_bank_balance':
      return queryBankBalance(inp as { metric?: string }, businessId);
    case 'query_bookings': {
      const { period } = inp as { period: string }
      // BRAIN-2B P3 — booking_date is a VENUE calendar date; "today" was the UTC date (yesterday for
      // a Melbourne venue until 11 am) and "month" the server's local 1st.
      const bTz = await resolveBusinessTimezone(businessId)
      const bToday = todayAEST(bTz)
      const fromDate = period === 'today'
        ? bToday
        : period === 'week'
        ? businessNow(bTz, new Date(Date.now() - 7 * 86400000)).date
        : bToday.slice(0, 7) + '-01'
      const { data: bRows, error: bErr } = await allRows(supabaseAdmin.from('bookings').select('booking_date,booking_time,party_size,status,cancellation_reason').eq('business_id', businessId).gte('booking_date', fromDate).order('id'))
      if (bErr) return { error: 'The bookings could not be read, so no count is given: ' + bErr.message }
      const rows = bRows ?? []
      const total = rows.length
      const noShows = rows.filter(r => bookingStatus(r) === 'no_show').length
      const confirmed = rows.filter(r => (r as Record<string,unknown>).status === 'confirmed').length
      const totalGuests = rows.reduce((s, r) => s + (Number((r as Record<string,unknown>).party_size) || 1), 0)
      return { total_bookings: total, confirmed, no_shows: noShows, no_show_rate: total > 0 ? `${Math.round(noShows/total*100)}%` : '0%', total_guests: totalGuests, period }
    }
    case 'query_calendar': {
      // I7 TOOL-USE — READ-ONLY. business_id-scoped on every query; selects only, never writes.
      const daysAhead = Math.max(1, Math.min(90, Math.round(Number((inp as { days_ahead?: number }).days_ahead ?? 14))))
      const calTz = await resolveBusinessTimezone(businessId) // BRAIN-2B P3: the venue's calendar
      const today = todayAEST(calTz)
      const until = businessNow(calTz, new Date(Date.now() + daysAhead * 86400000)).date
      const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
      const [hoursRes, bookingsRes, leaveRes] = await Promise.all([
        supabaseAdmin.from('business_hours').select('day_of_week, open_time, close_time, is_closed').eq('business_id', businessId).order('day_of_week'),
        supabaseAdmin.from('bookings').select('booking_date, status, customer_name, party_size').eq('business_id', businessId).gte('booking_date', today).lte('booking_date', until).order('booking_date').limit(50),
        supabaseAdmin.from('staff_leave').select('staff_name, leave_type, start_date, end_date, status').eq('business_id', businessId).lte('start_date', until).gte('end_date', today).limit(50),
      ])
      const trading_hours = (hoursRes.data ?? []).map(h => {
        const hr = h as Record<string, unknown>
        return { day: DOW[Number(hr.day_of_week) % 7] ?? String(hr.day_of_week), closed: !!hr.is_closed, open: hr.is_closed ? null : hr.open_time, close: hr.is_closed ? null : hr.close_time, ...(isOvernight(hr as { open_time: string | null; close_time: string | null; is_closed: boolean | null }) ? { closes_next_morning: true } : {}) }
      })
      const upcoming_bookings = (bookingsRes.data ?? []).map(b => {
        const br = b as Record<string, unknown>
        return { date: br.booking_date, status: br.status, customer: br.customer_name ?? null, party_size: br.party_size ?? null }
      })
      const staff_on_leave = (leaveRes.data ?? []).map(l => {
        const lr = l as Record<string, unknown>
        return { staff: lr.staff_name ?? null, type: lr.leave_type, from: lr.start_date, to: lr.end_date, status: lr.status }
      })
      // Fire-and-forget audit (agent_key=tool name, role 'data', provider 'other') — matches logGuardEvent.
      void (async () => {
        try {
          await supabaseAdmin.from('aria_ai_calls').insert({
            business_id: businessId, agent_key: 'query_calendar', provider: 'other', role: 'data', success: true,
            request_summary: `days_ahead:${daysAhead}`,
            response_summary: JSON.stringify({ hours: trading_hours.length, bookings: upcoming_bookings.length, on_leave: staff_on_leave.length }).slice(0, 200),
          })
        } catch { /* non-blocking */ }
      })()
      return { days_ahead: daysAhead, from: today, until, trading_hours, upcoming_bookings, staff_on_leave }
    }
    case 'counterfactual_simulate': {
      // I11 COUNTERFACTUAL — delegate to the grounded simulator (logs agent_key='counterfactual'
      // role='forecast' via callAnthropic; inserts a testable aria_hypotheses row, status='active').
      const scenario = String((inp as { scenario?: string }).scenario ?? '').trim()
      if (!scenario) return { error: 'scenario required: describe the what-if action to simulate' }
      const { simulateCounterfactual } = await import('@/lib/aria/hypothesis/counterfactual')
      return simulateCounterfactual(businessId, scenario.slice(0, 500))
    }
    case 'query_online_orders': {
      const { period, status } = inp as { period: string; status?: string }
      // BRAIN-2B P3 — the venue's midnight / Monday / 1st (were Melbourne's for every venue).
      const oTz = await resolveBusinessTimezone(businessId)
      const from = period === 'today'
        ? toAESTStart(todayAEST(oTz), oTz)
        : period === 'week'
        ? toAESTStart(startOfWeekAEST(oTz).toISOString().slice(0, 10), oTz)
        : toAESTStart(todayAEST(oTz).slice(0, 7) + '-01', oTz)
      let q = supabaseAdmin.from('pos_online_orders').select('total, fulfillment_type, status').eq('business_id', businessId).gte('created_at', from)
      if (status && status !== 'all') q = (q as typeof q).eq('status', status)
      const { data, error: oErr } = await allRows(q.order('id'))
      if (oErr) return { error: 'The online orders could not be read, so no total is given: ' + oErr.message }
      const rows = data ?? []
      const total_revenue = rows.reduce((s, r) => s + (Number((r as Record<string,unknown>).total) || 0), 0)
      const avg = rows.length > 0 ? total_revenue / rows.length : 0
      const pickup  = rows.filter(r => (r as Record<string,unknown>).fulfillment_type === 'pickup').length
      const delivery = rows.filter(r => (r as Record<string,unknown>).fulfillment_type === 'delivery').length
      return { count: rows.length, total_revenue: total_revenue.toFixed(2), avg_order_value: avg.toFixed(2), pickup_count: pickup, delivery_count: delivery, period }
    }
    case 'get_hourly_sales': {
      const { date_range = 'last_30_days' } = inp as { date_range?: string }
      const now = new Date()
      const from = date_range === 'last_7_days' ? new Date(Date.now() - 7 * 86400000).toISOString()
        : date_range === 'this_month' ? new Date(now.getFullYear(), now.getMonth(), 1).toISOString()
        : date_range === 'last_month' ? new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString()
        : new Date(Date.now() - 30 * 86400000).toISOString()
      const to = date_range === 'last_month' ? new Date(now.getFullYear(), now.getMonth(), 1).toISOString() : now.toISOString()
      // OUTPUT-URGENT-1 ITEM 2 — RULE 6 canonical filter + RULE 7 error read.
      const tz = await resolveBusinessTimezone(businessId)
      const data = await allSales<{ total_amount: number | null; created_at: string }>((a, b) => supabaseAdmin.from('pos_sales').select('total_amount, created_at').eq('business_id', businessId).eq('status', 'completed').gte('created_at', from).lte('created_at', to).order('id').range(a, b), 'get_hourly_sales')
      const grid: Record<number, Record<number, number>> = {}
      for (const row of (data ?? [])) {
        // The shop's own day and hour. It was the server's, so a 7 am coffee in Melbourne showed at 8 or 9 pm the day before.
        const wall = localWallClock(row.created_at, tz)
        const dow = new Date(wall.slice(0, 10) + 'T12:00:00Z').getUTCDay()
        const hour = Number(wall.slice(11, 13))
        if (!grid[dow]) grid[dow] = {}
        grid[dow][hour] = (grid[dow][hour] ?? 0) + Number(row.total_amount ?? 0)
      }
      const days = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat']
      const result = days.map((day, dow) => ({
        day,
        hours: Array.from({ length: 24 }, (_, h) => ({ hour: h, revenue: Math.round((grid[dow]?.[h] ?? 0) * 100) / 100 })),
      }))
      return { date_range, heatmap: result, total_rows: (data ?? []).length }
    }

    case 'get_product_sales_detail': {
      const { limit = 20, date_range = 'last_30_days' } = inp as { limit?: number; date_range?: string }
      const now = new Date()
      const from = date_range === 'last_7_days' ? new Date(Date.now() - 7 * 86400000).toISOString()
        : date_range === 'this_month' ? new Date(now.getFullYear(), now.getMonth(), 1).toISOString()
        : date_range === 'last_month' ? new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString()
        : new Date(Date.now() - 30 * 86400000).toISOString()
      const data = await allSales<{ product_name: string | null; quantity: number | null; line_total: number | null }>((a, b) => supabaseAdmin.from('pos_sale_items').select('product_name, quantity, line_total, pos_sales!inner(business_id, created_at, status)').eq('pos_sales.business_id', businessId).eq('pos_sales.status', 'completed').gte('pos_sales.created_at', from).order('id').range(a, b), 'get_product_sales_detail')
      const map: Record<string, { name: string; qty: number; revenue: number }> = {}
      for (const row of (data ?? []) as Array<{ product_name: string | null; quantity: number | null; line_total: number | null }>) {
        const name = row.product_name ?? 'Unknown'
        if (!map[name]) map[name] = { name, qty: 0, revenue: 0 }
        map[name].qty += Number(row.quantity ?? 1)
        map[name].revenue += Number(row.line_total ?? 0)
      }
      const products = Object.values(map).sort((a, b) => b.revenue - a.revenue).slice(0, limit).map(p => ({ ...p, revenue: Math.round(p.revenue * 100) / 100 }))
      return { date_range, products, total_products: products.length }
    }

    case 'get_cashier_performance': {
      const { date_range = 'last_30_days' } = inp as { date_range?: string }
      const now = new Date()
      const from = date_range === 'last_7_days' ? new Date(Date.now() - 7 * 86400000).toISOString()
        : date_range === 'this_month' ? new Date(now.getFullYear(), now.getMonth(), 1).toISOString()
        : date_range === 'last_month' ? new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString()
        : new Date(Date.now() - 30 * 86400000).toISOString()
      const data = await allSales<{ served_by: string | null; total_amount: number | null }>((a, b) => supabaseAdmin.from('pos_sales').select('served_by, total_amount').eq('business_id', businessId).eq('status', 'completed').gte('created_at', from).order('id').range(a, b), 'get_cashier_performance')
      const allRows = (data ?? []) as Array<{ served_by: string | null; total_amount: number | null }>
      const totalCount = allRows.length
      const attributedCount = allRows.filter(r => r.served_by != null).length
      const completenessPercent = totalCount > 0 ? Math.round((attributedCount / totalCount) * 100) : 0
      const completeness_caveat = `Based on ${completenessPercent}% of sales with staff recorded (${attributedCount}/${totalCount} sales). You MUST state this caveat when reporting rankings.`
      const map: Record<string, { name: string; sales: number; transactions: number }> = {}
      for (const row of allRows.filter(r => r.served_by != null)) {
        const name = row.served_by ?? 'Unknown'
        if (!map[name]) map[name] = { name, sales: 0, transactions: 0 }
        map[name].sales += Number(row.total_amount ?? 0)
        map[name].transactions += 1
      }
      const cashiers = Object.values(map).sort((a, b) => b.sales - a.sales).map(c => ({
        name: c.name, total_sales: Math.round(c.sales * 100) / 100,
        transactions: c.transactions, avg_basket: c.transactions > 0 ? Math.round((c.sales / c.transactions) * 100) / 100 : 0,
      }))
      return { date_range, cashiers, total_cashiers: cashiers.length, completeness_caveat }
    }

    case 'save_extracted_receipt':
      return saveExtractedReceipt(inp, businessId);
    case 'get_business_profile':
      return getBusinessProfile(businessId);
    case 'get_top':
      return getTop(inp as { subject: string; period: string; limit?: number }, businessId);
    case 'get_sales_list':
      return getSalesList(inp as { sale_number?: string; date_from?: string; date_to?: string; limit?: number }, businessId);
    case 'get_summary':
      return getSummary(inp as { period: string }, businessId);
    case 'get_reviews':
      return getReviews(inp as { period: string }, businessId);
    case 'get_profit_leaks':
      return getProfitLeaks(businessId);

    case 'compare_with_similar': {
      const { loadComparison } = await import('@/lib/aria/similar/load')
      const c = await loadComparison(businessId)
      return { ...c, page: '/dashboard/compare', note: 'Shares are percent of sales without GST. Costs and wages are the last 28 days; turnover is a year.' }
    }

    case 'run_skill': {
      // PARITY-10 P1 — the same runner the `skill` lane calls; the business id is the server's, never the model's.
      const { findJobSkill } = await import('@/lib/aria/skills/registry')
      const { runJobSkill } = await import('@/lib/aria/ask/strategies/skill')
      const skill = findJobSkill(String((inp as { skill?: unknown }).skill ?? ''))
      if (!skill) return { error: 'unknown skill', available: ['bas', 'order', 'roster', 'menu', 'close', 'reviews', 'saved', 'regulars'] }
      const out = await runJobSkill(skill, businessId, '/' + skill.slash)
      return { skill: skill.id, name: skill.name, text: out.text, figures: Object.fromEntries(out.figures.map(f => [f.key, f.value])), unknown: out.unknown, next_step: out.proposal ?? null }
    }

    case 'web_search': {
      // PARITY-RESEARCH P1 — one entry point for every web search: provider by env (Anthropic's
      // web_search_20260318 by default; the Tavily request this case used to make is kept verbatim in
      // src/lib/aria/search/tavily.ts), the per-business daily cap checked BEFORE the paid call, and
      // one aria_ai_calls row per search (cost_tag 'search:web', real cost in cost_usd_micros).
      const { query, search_depth = 'basic' } = inp as { query: string; search_depth?: string }
      const { runWebSearch } = await import('@/lib/aria/search')
      return runWebSearch({ businessId, query, searchDepth: search_depth })
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}
