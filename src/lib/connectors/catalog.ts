/**
 * PARITY-11 P1 — THE CONNECTOR DIRECTORY (I1, I2, I4, I8, D8, E8).
 *
 * One list of every service an owner can connect to Aria, what Aria may read or do in it (in plain
 * words), and the tools each one hands to Ask. Pure data + pure helpers: no I/O, so the directory
 * page, the broker, tool search and the tests all read the SAME definition.
 *
 * HONEST STATES. A connector is only connectable when its app credentials are configured on the
 * server (env names below). Otherwise the card says "needs setup" and names nothing secret. Delivery
 * platforms (Deliveroo / Uber Eats / DoorDash) only open their order APIs to approved partners, so
 * their cards say exactly that and offer no button — not a stub, the real state of those APIs.
 *
 * REUSE, NOT A FOURTH COPY. Square, Shopify and Slack already have connect flows and token stores
 * (src/app/api/integrations/{square,shopify,slack}); their cards link to those flows and the broker
 * reads their existing tokens. New OAuth connectors (Google, Microsoft, Xero, MYOB) use the vault.
 */

export type ToolAccess = 'read' | 'write'
export type DecisionDomain = 'money' | 'people' | 'growth' | 'supply' | 'compliance'

export interface ConnectorTool {
  name: string
  connector: string
  access: ToolAccess
  /** Plain-words label for the permissions list, e.g. "Read your calendar". */
  label: string
  /** What the model reads in tool search. */
  description: string
  input_schema: { type: 'object'; properties: Record<string, unknown>; required?: string[] }
  /** Writes only: which owner-app decisions tab the proposal lands in. */
  domain?: DecisionDomain
  /** Writes only: never eligible for "Always allow" (money, sending, personal data — G4 TRUST-LADDER). */
  sensitive?: boolean
}

export type OAuthProvider = 'google' | 'microsoft' | 'xero' | 'myob'

export type ConnectMethod =
  | { kind: 'oauth'; provider: OAuthProvider; scopes: string[] }
  | { kind: 'existing'; href: string; tokenSource: 'square' | 'shopify' | 'slack' }
  | { kind: 'partner'; note: string }
  | { kind: 'custom_mcp' }

export interface ConnectorDef {
  key: string
  /** Row key in pos_oauth_integrations. */
  integrationKey: string
  name: string
  category: 'Accounting' | 'Email' | 'Calendar' | 'Files' | 'Sales & orders' | 'Delivery' | 'Team chat' | 'Advanced'
  blurb: string
  trust: 'verified' | 'external_unverified'
  connect: ConnectMethod
  /** Server env vars that must be set before the Connect button works (names only). */
  env: string[]
  /** What Aria may read / do, in plain words, shown on the card. */
  reads: string[]
  does: string[]
  tools: ConnectorTool[]
}

const obj = (properties: Record<string, unknown>, required?: string[]) => ({ type: 'object' as const, properties, ...(required ? { required } : {}) })
const str = (description: string) => ({ type: 'string', description })
const num = (description: string) => ({ type: 'number', description })

const GOOGLE_ENV = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET']
const MS_ENV = ['MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET']

export const CONNECTORS: ConnectorDef[] = [
  {
    key: 'xero', integrationKey: 'conn_xero', name: 'Xero', category: 'Accounting', trust: 'verified',
    blurb: 'Invoices, bills and contacts from your Xero file.',
    connect: { kind: 'oauth', provider: 'xero', scopes: ['openid', 'profile', 'email', 'offline_access', 'accounting.transactions', 'accounting.contacts.read'] },
    env: ['XERO_CLIENT_ID', 'XERO_CLIENT_SECRET'],
    reads: ['Your invoices and bills, and who owes what', 'Your contacts (suppliers and customers)'],
    does: ['Draft an invoice — saved as a DRAFT in Xero, only after you approve'],
    tools: [
      { name: 'xero_list_invoices', connector: 'xero', access: 'read', label: 'Read invoices and bills',
        description: 'List Xero invoices. status: "unpaid" (authorised, money still owing), "overdue", "draft", "paid" or "all". type: "sales" (ACCREC, owed to you) or "bills" (ACCPAY, you owe).',
        input_schema: obj({ status: str('unpaid | overdue | draft | paid | all'), type: str('sales | bills'), limit: num('max rows, default 20') }) },
      { name: 'xero_find_contact', connector: 'xero', access: 'read', label: 'Read contacts',
        description: 'Find a Xero contact (supplier or customer) by name.', input_schema: obj({ name: str('name or part of it') }, ['name']) },
      { name: 'xero_draft_invoice', connector: 'xero', access: 'write', label: 'Draft an invoice', domain: 'money', sensitive: true,
        description: 'Propose a DRAFT sales invoice in Xero (never authorised or sent). Needs the owner\'s approval.',
        input_schema: obj({ contact_name: str('who the invoice is for'), lines: { type: 'array', items: obj({ description: str('line'), quantity: num('qty'), unit_amount: num('AUD each, ex GST') }) }, due_date: str('YYYY-MM-DD') }, ['contact_name', 'lines']) },
    ],
  },
  {
    key: 'myob', integrationKey: 'conn_myob', name: 'MYOB', category: 'Accounting', trust: 'verified',
    blurb: 'Sales invoices from your MYOB Business / AccountRight file.',
    connect: { kind: 'oauth', provider: 'myob', scopes: ['CompanyFile'] },
    env: ['MYOB_CLIENT_ID', 'MYOB_CLIENT_SECRET'],
    reads: ['Your company files', 'Your open sales invoices'],
    does: [],
    tools: [
      { name: 'myob_list_invoices', connector: 'myob', access: 'read', label: 'Read sales invoices',
        description: 'List open (unpaid) sales invoices from the first MYOB company file.', input_schema: obj({ limit: num('max rows, default 20') }) },
    ],
  },
  {
    key: 'gmail', integrationKey: 'conn_gmail', name: 'Gmail', category: 'Email', trust: 'verified',
    blurb: 'Find supplier emails and attachments; draft replies for you to approve.',
    connect: { kind: 'oauth', provider: 'google', scopes: ['https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/gmail.send', 'openid', 'email'] },
    env: GOOGLE_ENV,
    reads: ['Search your inbox and read a message', 'Open an attachment into Ask'],
    does: ['Send an email — only after you approve the exact wording'],
    tools: [
      { name: 'gmail_search', connector: 'gmail', access: 'read', label: 'Search and read email',
        description: 'Search Gmail with Gmail search syntax (e.g. "from:supplier milk newer_than:30d"). Returns sender, subject, date, snippet and attachment names.',
        input_schema: obj({ query: str('Gmail search query'), limit: num('max messages, default 10') }, ['query']) },
      { name: 'gmail_read', connector: 'gmail', access: 'read', label: 'Search and read email',
        description: 'Read one Gmail message body by id (from gmail_search).', input_schema: obj({ message_id: str('id') }, ['message_id']) },
      { name: 'gmail_get_attachment', connector: 'gmail', access: 'read', label: 'Open attachments',
        description: 'Bring a Gmail attachment into Ask as text (PDF/CSV/text). Use message_id + attachment name from gmail_search.',
        input_schema: obj({ message_id: str('id'), filename: str('attachment name') }, ['message_id', 'filename']) },
      { name: 'gmail_send', connector: 'gmail', access: 'write', label: 'Send email', domain: 'growth', sensitive: true,
        description: 'Propose sending an email from the owner\'s Gmail. Never sent until the owner approves.',
        input_schema: obj({ to: str('recipient email'), subject: str('subject'), body: str('plain text body') }, ['to', 'subject', 'body']) },
    ],
  },
  {
    key: 'google_calendar', integrationKey: 'conn_gcal', name: 'Google Calendar', category: 'Calendar', trust: 'verified',
    blurb: 'What is on, and adding events you approve.',
    connect: { kind: 'oauth', provider: 'google', scopes: ['https://www.googleapis.com/auth/calendar.events', 'openid', 'email'] },
    env: GOOGLE_ENV,
    reads: ['Your events on your main calendar'],
    does: ['Add an event — only after you approve'],
    tools: [
      { name: 'gcal_list_events', connector: 'google_calendar', access: 'read', label: 'Read your calendar',
        description: 'List Google Calendar events between two dates (YYYY-MM-DD, venue local).', input_schema: obj({ from: str('YYYY-MM-DD'), to: str('YYYY-MM-DD inclusive') }, ['from']) },
      { name: 'gcal_add_event', connector: 'google_calendar', access: 'write', label: 'Add events', domain: 'people',
        description: 'Propose adding an event to Google Calendar.', input_schema: obj({ title: str('title'), start: str('ISO date-time'), end: str('ISO date-time'), description: str('notes') }, ['title', 'start', 'end']) },
    ],
  },
  {
    key: 'google_drive', integrationKey: 'conn_gdrive', name: 'Google Drive', category: 'Files', trust: 'verified',
    blurb: 'Open Drive files in Ask; save Aria documents to Drive as Google Docs or Sheets.',
    // drive.file = only files Aria creates or the owner opens with it; drive.readonly lets search find existing files.
    connect: { kind: 'oauth', provider: 'google', scopes: ['https://www.googleapis.com/auth/drive.readonly', 'https://www.googleapis.com/auth/drive.file', 'openid', 'email'] },
    env: GOOGLE_ENV,
    reads: ['Search your Drive and open a file into Ask'],
    does: ['Save a document to Drive as a Google Doc or Sheet — only after you approve'],
    tools: [
      { name: 'gdrive_search', connector: 'google_drive', access: 'read', label: 'Search and open files',
        description: 'Search Google Drive file names/contents. Returns id, name, type, modified date.', input_schema: obj({ query: str('words to find'), limit: num('default 10') }, ['query']) },
      { name: 'gdrive_get_file', connector: 'google_drive', access: 'read', label: 'Search and open files',
        description: 'Bring a Drive file into Ask as text (Docs → text, Sheets → CSV, text/CSV files as-is).', input_schema: obj({ file_id: str('id from gdrive_search') }, ['file_id']) },
      { name: 'gdrive_save_doc', connector: 'google_drive', access: 'write', label: 'Save files to Drive', domain: 'compliance',
        description: 'Propose saving content to Drive. format "doc" (Google Doc from markdown/plain text) or "sheet" (Google Sheet from CSV).',
        input_schema: obj({ name: str('file name'), format: str('doc | sheet'), content: str('markdown/plain text, or CSV for a sheet') }, ['name', 'content']) },
    ],
  },
  {
    key: 'outlook', integrationKey: 'conn_outlook', name: 'Outlook / Microsoft 365', category: 'Email', trust: 'verified',
    blurb: 'Outlook mail, calendar and OneDrive.',
    connect: { kind: 'oauth', provider: 'microsoft', scopes: ['offline_access', 'User.Read', 'Mail.Read', 'Mail.Send', 'Calendars.ReadWrite', 'Files.Read'] },
    env: MS_ENV,
    reads: ['Search your mail', 'Your calendar', 'Search your OneDrive files'],
    does: ['Send an email, add an event — only after you approve'],
    tools: [
      { name: 'outlook_search_mail', connector: 'outlook', access: 'read', label: 'Search and read email',
        description: 'Search Outlook mail by words. Returns sender, subject, date, preview.', input_schema: obj({ query: str('words'), limit: num('default 10') }, ['query']) },
      { name: 'outlook_list_events', connector: 'outlook', access: 'read', label: 'Read your calendar',
        description: 'List Outlook calendar events between two dates (YYYY-MM-DD).', input_schema: obj({ from: str('YYYY-MM-DD'), to: str('YYYY-MM-DD inclusive') }, ['from']) },
      { name: 'onedrive_search', connector: 'outlook', access: 'read', label: 'Search files',
        description: 'Search OneDrive files by name/content.', input_schema: obj({ query: str('words') }, ['query']) },
      { name: 'outlook_send_mail', connector: 'outlook', access: 'write', label: 'Send email', domain: 'growth', sensitive: true,
        description: 'Propose sending an email from Outlook.', input_schema: obj({ to: str('email'), subject: str('subject'), body: str('plain text') }, ['to', 'subject', 'body']) },
      { name: 'outlook_add_event', connector: 'outlook', access: 'write', label: 'Add events', domain: 'people',
        description: 'Propose adding an Outlook calendar event.', input_schema: obj({ title: str('title'), start: str('ISO date-time'), end: str('ISO date-time') }, ['title', 'start', 'end']) },
    ],
  },
  {
    key: 'shopify', integrationKey: 'shopify', name: 'Shopify', category: 'Sales & orders', trust: 'verified',
    blurb: 'Online store orders and products.',
    connect: { kind: 'existing', href: '/dashboard/integrations', tokenSource: 'shopify' },
    env: ['SHOPIFY_CLIENT_ID', 'SHOPIFY_CLIENT_SECRET'],
    reads: ['Your recent online orders', 'Your products'],
    does: [],
    tools: [
      { name: 'shopify_recent_orders', connector: 'shopify', access: 'read', label: 'Read orders',
        description: 'Recent Shopify orders with totals and fulfilment status.', input_schema: obj({ limit: num('default 20') }) },
    ],
  },
  {
    key: 'square', integrationKey: 'square', name: 'Square', category: 'Sales & orders', trust: 'verified',
    blurb: 'Keep Square — Aria reads your Square payments (read-only).',
    connect: { kind: 'existing', href: '/dashboard/integrations', tokenSource: 'square' },
    env: ['SQUARE_APPLICATION_ID', 'SQUARE_APPLICATION_SECRET'],
    reads: ['Your recent Square payments'],
    does: [],
    tools: [
      { name: 'square_recent_payments', connector: 'square', access: 'read', label: 'Read payments',
        description: 'Recent Square payments (amount, time, status).', input_schema: obj({ limit: num('default 20') }) },
    ],
  },
  {
    key: 'slack', integrationKey: 'slack', name: 'Slack', category: 'Team chat', trust: 'verified',
    blurb: 'Post to your team channel when you approve.',
    connect: { kind: 'existing', href: '/dashboard/integrations', tokenSource: 'slack' },
    env: ['SLACK_CLIENT_ID', 'SLACK_CLIENT_SECRET'],
    reads: ['Your channel names'],
    does: ['Post a message — only after you approve'],
    tools: [
      { name: 'slack_list_channels', connector: 'slack', access: 'read', label: 'Read channel names',
        description: 'List Slack channels Aria can post in.', input_schema: obj({}) },
      { name: 'slack_post', connector: 'slack', access: 'write', label: 'Post messages', domain: 'people', sensitive: true,
        description: 'Propose posting a message to a Slack channel.', input_schema: obj({ channel_id: str('channel id'), text: str('message') }, ['channel_id', 'text']) },
    ],
  },
  ...(['deliveroo', 'uber_eats', 'doordash'] as const).map((k): ConnectorDef => ({
    key: k, integrationKey: 'conn_' + k,
    name: k === 'deliveroo' ? 'Deliveroo' : k === 'uber_eats' ? 'Uber Eats' : 'DoorDash',
    category: 'Delivery', trust: 'verified',
    blurb: 'Delivery orders in your daily numbers.',
    connect: { kind: 'partner', note: 'This platform only opens its order API to approved technology partners. Aria can connect once Aria\'s partner application is approved — there is nothing to set up on your side yet.' },
    env: [], reads: [], does: [], tools: [],
  })),
  {
    key: 'custom_mcp', integrationKey: 'mcp_custom', name: 'Custom connector (MCP URL)', category: 'Advanced', trust: 'external_unverified',
    blurb: 'Add any MCP server by URL. Not checked by Aria — every tool starts at "Ask each time".',
    connect: { kind: 'custom_mcp' }, env: [],
    reads: ['Whatever tools that server offers — you choose each one'],
    does: ['Anything it can change becomes a proposal you approve'],
    tools: [],
  },
]

export function connectorByKey(key: string): ConnectorDef | undefined {
  return CONNECTORS.find(c => c.key === key)
}

/** Custom MCP rows are stored as `mcp_custom_<slug>`; everything else maps 1:1. */
export function connectorForIntegrationKey(integrationKey: string): ConnectorDef | undefined {
  if (integrationKey.startsWith('mcp_custom_')) return connectorByKey('custom_mcp')
  return CONNECTORS.find(c => c.integrationKey === integrationKey)
}

export function toolByName(name: string): ConnectorTool | undefined {
  for (const c of CONNECTORS) for (const t of c.tools) if (t.name === name) return t
  return undefined
}

/** Which env names are missing for this connector (names only — never values). */
export function missingEnv(def: ConnectorDef, env: Record<string, string | undefined> = process.env): string[] {
  return def.env.filter(n => !env[n])
}

/** Every integration key the broker/tool search should look for in pos_oauth_integrations. */
export function knownIntegrationKeys(): string[] {
  return CONNECTORS.filter(c => c.connect.kind !== 'partner' && c.connect.kind !== 'custom_mcp').map(c => c.integrationKey)
}
