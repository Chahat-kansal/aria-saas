/**
 * M92 — every place this database keeps something about a shop's customer, and what removing the person does there.
 * person-parts.test.ts reads the database's own list of columns: a new table with a customer, phone or email in it turns that test red until it is
 * added here, or to NOT_A_CUSTOMER with the reason.
 *   delete  the row is only about them
 *   blank   the row is the shop's own record (a sale, a booking that happened): it stays, without the person
 *   keep    it stays as it is, and `why` is what the owner reads
 */
type Row = Record<string, unknown>
/** customer: pos_customers ids · crm: customers ids · member: community member ids linked to them · identity: their Aria loyalty login */
export type Key = 'customer' | 'crm' | 'phone' | 'email' | 'member' | 'identity'
export interface Part {
  table: string; group: string; label: string
  by: Array<[string, Key]>
  /** The column that says which shop. null: the table has none, and its rows are reached only through ids that belong to this shop. */
  shop?: string | null
  /** Rows of this shop only through another table: [column here, table, that table's shop column]. */
  through?: [string, string, string]
  do: 'delete' | 'blank' | 'keep'
  set?: Row
  /** Empties only the column that is this person, not the other one. */
  only?: boolean
  why?: string
  /** A reason this one row stays as it is for now. */
  stays?: (row: Row, now: number, moneyBack: Set<string>) => string | null
  cols?: string[]
}
export const TAX_YEARS = 5
const TAX = `Tax records are kept for ${TAX_YEARS} years.`
const young = (v: unknown, now: number) => { const t = Date.parse(String(v ?? '')); return !Number.isFinite(t) || now - t < TAX_YEARS * 365.25 * 86_400_000 }
const OPEN_ORDER = new Set(['pending', 'accepted', 'confirmed', 'preparing', 'ready'])
const C = 'Customer record', L = 'Loyalty', B = 'Bookings', M = 'Messages', R = 'Reviews and feedback', CO = 'Community', S = 'Sales and orders', A = 'Accounts and money', X = 'Aria'

export const PARTS: Part[] = [
  // Loyalty
  { table: 'pos_customer_auth', group: L, label: 'Loyalty sign-in for your shop', by: [['customer_id', 'customer']], do: 'delete' },
  { table: 'pos_loyalty_transactions', group: L, label: 'Points and stamps', by: [['customer_id', 'customer']], do: 'delete' },
  { table: 'loyalty_checkins', group: L, label: 'Check-ins', by: [['customer_id', 'customer'], ['loyalty_identity_id', 'identity']], do: 'delete' },
  { table: 'loyalty_card_links', group: L, label: 'Payment cards linked for points', by: [['loyalty_identity_id', 'identity']], do: 'delete' },
  { table: 'loyalty_challenges', group: L, label: 'Challenges', by: [['customer_id', 'customer']], do: 'delete' },
  { table: 'loyalty_rule_awards', group: L, label: 'Rewards given', by: [['customer_id', 'customer']], do: 'delete' },
  { table: 'loyalty_tier_perk_grants', group: L, label: 'Tier perks given', by: [['customer_id', 'customer']], do: 'delete' },
  { table: 'loyalty_fraud_flags', group: L, label: 'Loyalty warnings', by: [['customer_id', 'customer']], do: 'delete' },
  { table: 'loyalty_referrals', group: L, label: 'Referrals', by: [['referrer_customer_id', 'customer'], ['referred_customer_id', 'customer']], do: 'blank', only: true },
  { table: 'community_leaderboard_awards', group: L, label: 'Leaderboard awards', by: [['loyalty_identity_id', 'identity']], do: 'delete' },
  { table: 'community_level_awards', group: L, label: 'Level awards', by: [['loyalty_identity_id', 'identity']], do: 'delete' },
  { table: 'cx_sessions', group: L, label: 'Sign-ins to your customer app', by: [['loyalty_identity_id', 'identity']], do: 'delete' },
  { table: 'cx_favourites', group: L, label: 'Favourites in your customer app', by: [['customer_id', 'customer']], do: 'delete' },
  { table: 'loyalty_identity', group: L, label: 'Their own Aria loyalty login', by: [['id', 'identity']], shop: null, do: 'keep', why: 'It is theirs and works in other shops too. It is no longer linked to yours.' },
  // Bookings
  { table: 'bookings', group: B, label: 'Bookings', by: [['customer_id', 'crm'], ['customer_phone', 'phone'], ['visitor_phone', 'phone'], ['customer_email', 'email'], ['visitor_email', 'email']], do: 'blank', cols: ['booking_date', 'status'],
    set: { customer_id: null, customer_name: null, customer_phone: null, customer_email: null, visitor_name: null, visitor_phone: null, visitor_email: null, notes: null, aria_notes: null, widget_conv_id: null },
    stays: (r, now, back) => back.has(String(r.id)) ? 'You still have their deposit to send back. Do that first.' : (r.status === 'pending' || r.status === 'confirmed') && Date.parse(`${String(r.booking_date).slice(0, 10)}T00:00:00Z`) > now - 2 * 86_400_000 ? 'They have a booking coming up. Cancel it first, or remove them after it.' : null },
  // Messages
  { table: 'pos_customer_communications', group: M, label: 'Messages to and from them', by: [['customer_id', 'customer']], do: 'delete' },
  { table: 'sms_send_log', group: M, label: 'Texts sent', by: [['to_number', 'phone']], do: 'delete' },
  { table: 'email_send_log', group: M, label: 'Emails sent', by: [['to_email', 'email']], do: 'delete' },
  { table: 'email_log', group: M, label: 'Older emails sent', by: [['recipient', 'email']], do: 'delete' },
  { table: 'loyalty_whatsapp_log', group: M, label: 'WhatsApp messages', by: [['customer_id', 'customer'], ['to_number', 'phone']], do: 'delete' },
  { table: 'loyalty_lifecycle_log', group: M, label: 'Birthday and come-back messages', by: [['customer_id', 'customer']], do: 'delete' },
  { table: 'cx_notifications', group: M, label: 'Notices in your customer app', by: [['customer_id', 'customer']], do: 'delete' },
  { table: 'campaign_recipients', group: M, label: 'Campaigns they were sent', by: [['customer_id', 'customer']], do: 'delete' },
  { table: 'campaign_sends', group: M, label: 'Campaign steps', by: [['customer_id', 'customer']], shop: null, do: 'delete' },
  { table: 'pos_campaign_sends', group: M, label: 'Till campaigns they were sent', by: [['customer_id', 'customer'], ['customer_phone', 'phone'], ['customer_email', 'email']], do: 'delete' },
  { table: 'customer_winback_recipients', group: M, label: 'Win-back messages', by: [['customer_id', 'customer']], shop: null, do: 'delete' },
  { table: 'campaigns', group: M, label: 'Messages made for them alone', by: [['customer_id', 'customer'], ['customer_id', 'crm']], do: 'delete' },
  { table: 'widget_conversations', group: M, label: 'Chats on your website', by: [['visitor_phone', 'phone'], ['visitor_email', 'email']], do: 'delete' },
  { table: 'instore_conversations', group: M, label: 'Chats on the in-store screen', by: [['customer_id', 'customer'], ['email_captured', 'email']], do: 'delete' },
  { table: 'sms_suppression', group: M, label: 'Do-not-text list', by: [['phone', 'phone']], do: 'keep', why: 'They asked not to be texted. Without this line they could be texted again.' },
  { table: 'email_suppression', group: M, label: 'Do-not-email list', by: [['email', 'email']], do: 'keep', why: 'They asked not to be emailed. Without this line they could be emailed again.' },
  // Reviews
  { table: 'reviews', group: R, label: 'Reviews left with you', by: [['customer_id', 'crm'], ['phone', 'phone']], do: 'delete' },
  { table: 'nps_responses', group: R, label: 'Scores and comments', by: [['customer_id', 'customer']], do: 'delete' },
  { table: 'pos_review_requests', group: R, label: 'Review requests', by: [['customer_id', 'customer'], ['customer_phone', 'phone'], ['customer_email', 'email']], do: 'delete' },
  { table: 'review_requests', group: R, label: 'Older review requests', by: [['customer_id', 'customer']], do: 'delete' },
  { table: 'review_request_log', group: R, label: 'When a review was asked for', by: [['customer_id', 'customer']], do: 'delete' },
  // Community
  { table: 'community_post_engagement', group: CO, label: 'Likes and comments on your posts', by: [['member_id', 'member']], shop: null, through: ['post_id', 'community_posts', 'business_id'], do: 'delete' },
  { table: 'community_notifications', group: CO, label: 'Notices about your posts', by: [['member_id', 'member']], shop: 'actor_business_id', do: 'delete' },
  { table: 'marketplace_chats', group: CO, label: 'Marketplace chats with you', by: [['member_id', 'member']], do: 'delete' },
  { table: 'community_consent_log', group: CO, label: 'When they said yes to your messages', by: [['member_id', 'member']], do: 'delete' },
  { table: 'community_follows', group: CO, label: 'Following your shop', by: [['member_id', 'member']], do: 'delete' },
  { table: 'community_member_blocks', group: CO, label: 'You blocked them', by: [['member_id', 'member']], do: 'keep', why: 'So that they stay blocked. It holds no name.' },
  { table: 'community_members', group: CO, label: 'Their own community account', by: [['id', 'member']], shop: null, do: 'keep', why: 'It is theirs and works in other shops too. It is no longer linked to yours.' },
  { table: 'community_push_subscriptions', group: CO, label: 'Devices their community account sends notices to', by: [['member_id', 'member']], shop: null, do: 'keep', why: 'Part of their own community account, for every shop they follow.' },
  { table: 'community_member_loyalty_links', group: CO, label: 'Link between community and loyalty', by: [['customer_id', 'customer'], ['member_id', 'member']], do: 'delete' },
  // Sales: they stay for tax, without the person
  { table: 'pos_sales', group: S, label: 'Sales', by: [['customer_id', 'customer'], ['customer_phone', 'phone']], do: 'blank', set: { customer_id: null, customer_name: null, customer_phone: null }, cols: ['status', 'payment_subtype'],
    stays: r => ['open', 'partial_paid', 'pending', 'draft'].includes(String(r.status)) ? 'This bill is not finished.' : null },
  { table: 'pos_sale_items', group: S, label: 'Lines on sales', by: [['customer_id', 'customer']], do: 'blank', set: { customer_id: null, customer_name: null } },
  { table: 'pos_sale_splits', group: S, label: 'Shares of split bills', by: [['customer_id', 'customer'], ['receipt_phone', 'phone'], ['receipt_email', 'email']], do: 'blank', set: { customer_id: null, person_label: null, receipt_email: null, receipt_phone: null }, cols: ['status'], stays: r => r.status === 'unpaid' ? 'This share is not paid.' : null },
  { table: 'pos_online_orders', group: S, label: 'Online orders', by: [['customer_id', 'customer'], ['customer_phone', 'phone'], ['customer_email', 'email']], do: 'blank', set: { customer_id: null, customer_name: 'Removed', customer_phone: null, customer_email: null, delivery_address: null, special_instructions: null, notes: null }, cols: ['status'],
    stays: r => OPEN_ORDER.has(String(r.status)) ? 'This order is not finished.' : null },
  { table: 'third_party_delivery_orders', group: S, label: 'Delivery app orders', by: [['customer_phone', 'phone']], do: 'blank', set: { customer_name: null, customer_phone: null, raw_payload: null }, cols: ['status'], stays: r => OPEN_ORDER.has(String(r.status)) ? 'This order is not finished.' : null },
  { table: 'square_sales', group: S, label: 'Sales copied from Square', by: [['customer_phone', 'phone'], ['customer_email', 'email']], do: 'blank', set: { customer_id: null, customer_name: null, customer_phone: null, customer_email: null } },
  { table: 'pos_promotion_redemptions', group: S, label: 'Promotions used', by: [['customer_id', 'customer']], do: 'blank', set: { customer_id: null } },
  { table: 'pos_parked_sales', group: S, label: 'Parked sales', by: [['customer_id', 'customer']], do: 'blank', set: { customer_id: null, label: null } },
  { table: 'pos_self_checkout_carts', group: S, label: 'Scan and go baskets', by: [['loyalty_customer_id', 'customer']], do: 'blank', set: { loyalty_customer_id: null } },
  { table: 'pos_display_suggestions', group: S, label: 'Suggestions shown at the till', by: [['customer_id', 'customer']], do: 'delete' },
  { table: 'missed_demand', group: S, label: 'Things they asked for', by: [['customer_id', 'customer']], do: 'blank', set: { customer_id: null, customer_note: null } },
  { table: 'deliveries', group: S, label: 'Deliveries', by: [['recipient_phone', 'phone']], do: 'blank', set: { recipient_name: 'Removed', recipient_phone: null, recipient_address: null, notes: null } },
  { table: 'pos_parcel_tracking', group: S, label: 'Parcels', by: [['recipient_phone', 'phone']], do: 'blank', set: { recipient_name: null, recipient_phone: null, recipient_address: null, recipient_city: null, recipient_state: null, recipient_postcode: null, notes: null } },
  { table: 'quotes', group: S, label: 'Quotes', by: [['customer_phone', 'phone'], ['customer_email', 'email']], do: 'blank', set: { customer_name: null, customer_phone: null, customer_email: null, accepted_by_name: null, acceptance_ip: null, notes: null } },
  // Money
  { table: 'invoices', group: A, label: 'Invoices', by: [['customer_id', 'crm'], ['bill_to_email', 'email']], do: 'blank', set: { customer_id: null, bill_to_name: null, bill_to_email: null, bill_to_address: null, signed_by_name: null, notes: null }, cols: ['status', 'issue_date'],
    stays: (r, now) => !['paid', 'void', 'voided', 'cancelled', 'draft'].includes(String(r.status)) ? 'This invoice is not paid.' : young(r.issue_date, now) ? TAX : null },
  { table: 'wholesale_orders', group: A, label: 'Wholesale orders', by: [['customer_id', 'crm']], do: 'blank', set: { customer_id: null, delivery_address: null, delivery_notes: null, notes: null }, cols: ['created_at'], stays: (r, now) => young(r.created_at, now) ? TAX : null },
  { table: 'pos_customer_transactions', group: A, label: 'Lines on their account', by: [['customer_id', 'customer']], do: 'keep', why: 'A money record: lines are never changed. They point at a record with no name on it.' },
  { table: 'pos_store_credits', group: A, label: 'Credit notes', by: [['customer_id', 'customer']], do: 'blank', set: { customer_id: null }, cols: ['balance', 'is_active'], stays: r => r.is_active !== false && Number(r.balance) > 0 ? 'There is money left on it.' : null },
  { table: 'pos_gift_cards', group: A, label: 'Gift cards (each card and its money still work)', by: [['customer_id', 'customer']], do: 'blank', set: { customer_id: null, recipient_name: null, personal_message: null } },
  { table: 'loyalty_preload_accounts', group: A, label: 'Store credit balance', by: [['customer_id', 'customer']], do: 'keep', why: 'A money record. It points at a record with no name on it.' },
  { table: 'loyalty_preload_ledger', group: A, label: 'Store credit, each change', by: [['customer_id', 'customer']], do: 'keep', why: 'A money record. It points at a record with no name on it.' },
  { table: 'pos_laybys', group: A, label: 'Laybys', by: [['customer_id', 'customer']], do: 'keep', why: 'A money record. It points at a record with no name on it.' },
  { table: 'split_group_members', group: A, label: 'Bill-splitting groups', by: [['customer_id', 'customer'], ['phone', 'phone'], ['email', 'email']], do: 'blank', set: { customer_id: null, name: 'Removed', phone: null, email: null }, cols: ['current_balance'], stays: r => Math.abs(Number(r.current_balance) || 0) > 0.005 ? 'Money is still owed inside this group.' : null },
  // What was worked out about them
  { table: 'customer_activity', group: C, label: 'Notes and history', by: [['customer_id', 'customer']], do: 'delete' },
  { table: 'customer_clv_scores', group: C, label: 'What Aria worked out about them', by: [['customer_id', 'customer']], do: 'delete' },
  { table: 'square_customers', group: C, label: 'Copy from Square', by: [['phone', 'phone'], ['email', 'email']], do: 'delete' },
  { table: '_dup_customer_merge_log', group: C, label: 'Old copy from when two records were joined', by: [['id', 'customer'], ['phone', 'phone'], ['email', 'email']], do: 'delete' },
]
/** Last of all, and only when no money is open: while either is there the person can be found, so a removal that stopped half-way can be finished. */
export const RECORDS: Part[] = [
  { table: 'customers', group: C, label: 'Name, contact details and notes (customer list)', by: [['id', 'crm']], do: 'blank', set: { name: 'Removed customer', phone: null, email: null, address: null, city: null, postcode: null, notes: null, tags: null, company: null, ai_summary: null, business_name: null, abn: null, shipping_address: null, billing_address: null, archived: true } },
  { table: 'pos_customers', group: C, label: 'Name, contact details and notes', by: [['id', 'customer']], do: 'blank', set: {
    name: 'Removed customer', email: null, phone: null, notes: null, birthday: null, tags: null, custom_fields: null, abn: null, tax_exempt_certificate: null, account_number: null, referral_code: null, name_enc: null, email_enc: null, phone_enc: null, notes_enc: null,
    square_customer_id: null, shopify_customer_id: null, lightspeed_customer_id: null, loyalty_identity_id: null, loyalty_invite_token: null, marketing_consent: false, sms_consent: false, email_consent: false, whatsapp_consent: false, leaderboard_opt_out: true,
    loyalty_points: 0, points_balance: 0, stamps_count: 0, segment: null, rfm_segment: null, churn_risk_score: null } },
]

/** Text Aria wrote or was told. Nothing in it says whose it is, so it is searched for the full name, the phone number and the email. */
export const TEXTS: Array<{ table: string; label: string; cols: string[]; do: 'delete' | 'scrub' }> = [
  { table: 'aria_business_memory', label: 'What Aria remembers', cols: ['content', 'topic'], do: 'delete' },
  { table: 'aria_agent_memory', label: 'What Aria’s helpers remember', cols: ['memory_key', 'memory_value'], do: 'delete' },
  { table: 'aria_evidence_ledger', label: 'What Aria looked up for an answer', cols: ['params', 'query_text', 'result'], do: 'delete' },
  { table: 'aria_conversations', label: 'Your chats with Aria', cols: ['title', 'content', 'messages', 'pending_action'], do: 'scrub' },
  { table: 'aria_conversation_summaries', label: 'Chat summaries', cols: ['summary', 'key_decisions', 'key_concerns', 'followup_promised'], do: 'scrub' },
  { table: 'aria_autopilot_actions', label: 'Suggestions and decisions', cols: ['title', 'description', 'action_data', 'reasoning', 'message_sent', 'summary', 'outcome_note', 'outcome_data'], do: 'scrub' },
  { table: 'daily_briefings', label: 'Briefings', cols: ['recommendations', 'content', 'data_snapshot'], do: 'scrub' },
  { table: 'aria_daily_briefings', label: 'Briefings', cols: ['content', 'ground_truth'], do: 'scrub' },
  { table: 'pos_daily_briefings', label: 'Briefings', cols: ['summary', 'alerts', 'insights', 'action_items'], do: 'scrub' },
  { table: 'aria_actions', label: 'Suggestions and decisions', cols: ['title', 'recommendation', 'reason', 'payload', 'rollback_data'], do: 'scrub' },
  { table: 'aria_agent_actions', label: 'Suggestions and decisions', cols: ['action_input', 'action_output'], do: 'scrub' },
  { table: 'aria_action_log', label: 'What Aria changed for you', cols: ['before_state', 'after_state', 'message_excerpt'], do: 'scrub' },
  { table: 'aria_task_outputs', label: 'Reports Aria made', cols: ['title', 'task_prompt', 'render_html', 'data_snapshot'], do: 'scrub' },
  { table: 'pos_ai_nudges', label: 'Tips on the till', cols: ['message'], do: 'scrub' },
  { table: 'business_brain_cache', label: 'Answers kept ready', cols: ['result'], do: 'delete' },
  { table: 'council_cache', label: 'Answers kept ready', cols: ['result'], do: 'delete' },
  { table: 'aria_insights_cache', label: 'Answers kept ready', cols: ['bullets'], do: 'delete' },
  { table: 'aria_briefings_cache', label: 'Answers kept ready', cols: ['bullets'], do: 'delete' },
  { table: 'aria_notifications', label: 'Notices to you', cols: ['title', 'message'], do: 'scrub' },
  { table: 'owner_notifications', label: 'Notices to your phone', cols: ['title', 'body'], do: 'scrub' },
  { table: 'split_ious', label: 'Names typed on shared bills', cols: ['to_name'], do: 'scrub' },
  { table: 'pos_fitting_room_sessions', label: 'Names typed on the fitting room list', cols: ['customer_name'], do: 'scrub' },
  { table: 'activity_log', label: 'Activity list', cols: ['description', 'metadata'], do: 'scrub' },
]
export const ARIA_GROUP = X

/** What this cannot reach. Read by the owner before the press. */
export const NOT_REACHED = [
  'Square, Stripe, Xero, Google and your email have their own copies. Ask them, or remove the person there.',
  'The database’s own backups keep their copy until they are replaced.',
  'The log of who did what on your till is never changed. It can hold a name if somebody typed one.',
  'A name typed in a note on a sale, or in a file you uploaded, is not found.',
]

/** Tables with a customer-like column that are not about a shop's customer. */
export const NOT_A_CUSTOMER: Record<string, string> = {
  aria_condition_alerts: 'who in the business is told', aria_scheduled_reports: 'who in the business is told', scheduled_pdf_reports: 'who in the business is told', aria_user_tasks: 'who in the business is told', pos_reorder_schedules: 'who in the business is told', pos_weekly_reports: 'who in the business is told', dashboard_share_links: 'people the owner shared a page with', aria_shares: 'people the owner shared with', aria_share_comments: 'people the owner shared with',
  businesses: 'the business', business_subscriptions: 'the business', business_aeo_profiles: 'the business', pos_outlets: 'the business', pos_settings: 'the business', widget_configs: 'the business', support_tickets: 'the business asking Aria for help', ad_campaigns: 'an advertiser', competitor_businesses: 'another business',
  pos_suppliers: 'a supplier', purchase_order_drafts: 'a supplier', pos_staff: 'staff', labour_optimisation_actions: 'staff',
  cx_otp_codes: 'a sign-in code for any shop, gone in minutes', customer_hub_clicks: 'a made-up visitor number', aria_autopilot_actions: 'searched as text, above',
  google_reviews: 'public on Google under the name they chose there', business_reviews: 'public on another site under the name they chose there', social_inbox: 'public on a social network under the name they chose there',
}
