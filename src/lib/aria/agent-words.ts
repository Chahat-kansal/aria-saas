/** What each agent is called where the owner reads about it. One list, no server imports. */
export const AGENT_WORDS: Record<string, string> = {
  reorder: 'Reorder agent', pricing: 'Pricing agent', schedule: 'Roster agent', menu_engineering: 'Menu agent', flash_revenue: 'Quiet times agent', clv: 'Regulars agent', labour_optimisation: 'Labour agent',
  waste_elimination: 'Waste agent', supplier_negotiation: 'Supplier agent', social_posts: 'Scheduled posts', bas_compliance: 'BAS agent', reputation_defence: 'Reviews agent', reconciliation: 'Bank match agent',
  customer_acquisition: 'New customers agent', inventory_financing: 'Stock finance agent', council: 'Council', connector_broker: 'Aria', aria_mcp_server: 'Your own AI',
}
export const agentWord = (t: unknown): string => AGENT_WORDS[String(t ?? '')] ?? 'Aria'
