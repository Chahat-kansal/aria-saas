import { offerBlocked } from '@/lib/promotions/promo-check-load'
import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { isStockTracked } from '@/lib/products/availability'
import { BaseAgent } from './base-agent'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveCostBatch } from '@/lib/inventory/resolve-cost'
import type { AgentType, AgentDecisionInput, AgentRunResult } from './types'

interface ProductRow {
  id: string; name: string; price: number
  /** From the one cost resolver. null = no cost on file, so no margin is claimed. */
  cost: number | null
  category_id: string | null
  grid_position: number | null; agent_hidden: boolean | null
  agent_upsell_product_id: string | null; agent_bundle_product_id: string | null
  agent_bundle_price: number | null; stock_quantity: number | null; track_stock?: boolean | null; track_inventory?: boolean | null
  prep_time_seconds: number | null
}

interface SaleItemRow {
  product_id: string; quantity: number; line_total: number; sale_id: string; created_at: string
}

interface ScoreData {
  product: ProductRow
  velocity_vs_avg: number
  units_sold_this_period: number
  units_sold_baseline: number
  margin_pct: number | null
  margin_dollars_per_unit: number | null
  margin_score: number | null
  halo_score: number
  halo_products: string[]
  halo_avg_copur_margin: number | null
  composite_score: number
  performance_tier: 'star' | 'plowhouse' | 'puzzle' | 'dog' | 'normal'
}

/** Margin %, or null when there is no price or no cost on file. */
const marginOf = (p: ProductRow | undefined): number | null => (p && p.price > 0 && p.cost !== null ? ((p.price - p.cost) / p.price) * 100 : null)
const mean = (xs: number[]): number | null => (xs.length ? xs.reduce((t, x) => t + x, 0) / xs.length : null)
const round = (n: number | null, d: number): number | null => (n === null ? null : Math.round(n * d) / d)

/**
 * LABOUR-TRUTH-1 (24 Dec 2026). The product read asked for prep_time_seconds, which does not exist, so it failed and every run ended with "no
 * products". It also gave anything with no cost a cost of half its price. With both fixed it scores the menu, and that would ALSO have switched on
 * what it does to the till: re-ordering the grid, tier dots, hiding products, bundle prices and 48-hour 20% clearances. Nobody has asked for
 * those, so they stay off unless the agent's config says `apply_menu_changes: true`. Until then it reports what it would do.
 * The live CHECK spells the tier "plowhouse", as do the screens.
 */
export class MenuEngineeringAgent extends BaseAgent {
  type: AgentType = 'menu_engineering'

  async run(business_id: string): Promise<AgentRunResult> {
    const t0 = Date.now()
    const errors: Error[] = []
    const decisions: AgentDecisionInput[] = []

    try {
      const settings = await this.getSettings(business_id)
      if (!settings.enabled) {
        return { decisions: [], errors: [], duration_ms: Date.now() - t0 }
      }

      const cfg = settings.config as Record<string, unknown>
      const learnedWeights = (cfg.learned_weights as Record<string, number> | undefined) ?? {}
      const velocityWeight = Number(learnedWeights.velocity ?? cfg.velocity_weight ?? 0.40)
      const marginWeight   = Number(learnedWeights.margin   ?? cfg.margin_weight   ?? 0.35)
      const haloWeight     = Number(learnedWeights.halo     ?? cfg.halo_weight     ?? 0.25)

      const starVelThreshold = Number(cfg.star_velocity_threshold ?? 1.2)
      const starMarginThreshold = Number(cfg.star_margin_threshold ?? 0.6)
      const dogVelThreshold = Number(cfg.dog_velocity_threshold ?? 0.8)
      const dogMarginThreshold = Number(cfg.dog_margin_threshold ?? 0.4)

      const apply = cfg.apply_menu_changes === true
      const note = (what: string, error: { message: string } | null): boolean => { if (error) { console.error('[menu-engineering] ' + what + ':', error.message); errors.push(new Error(what + ': ' + error.message)) } return !!error }
      const nowUtc = new Date()
      const hour = nowUtc.getUTCHours()
      const dow = nowUtc.getUTCDay() // 0=Sun..6=Sat
      const fourHoursAgo = new Date(nowUtc.getTime() - 4 * 3600000)
      const fourteenDaysAgo = new Date(nowUtc.getTime() - 14 * 86400000)
      const thirtyDaysAgo = new Date(nowUtc.getTime() - 30 * 86400000)

      // STEP 1: FETCH PRODUCTS
      const { data: prodData, error: prodErr } = await allRows(supabaseAdmin.from('pos_products')
        .select('id,name,price,category_id,grid_position,agent_hidden,agent_upsell_product_id,agent_bundle_product_id,agent_bundle_price,stock_quantity,track_stock,track_inventory,prep_time_seconds')
        .eq('business_id', business_id)
        .eq('is_active', true).order('id'))

      note('products could not be read', prodErr)
      const costs = (prodData ?? []).length ? await resolveCostBatch(supabaseAdmin, business_id, null) : new Map()
      const products = ((prodData ?? []) as Array<Omit<ProductRow, 'cost'>>).map(p => ({ ...p, price: Number(p.price ?? 0), cost: costs.get(p.id)?.cost ?? null })) as ProductRow[]
      if (products.length === 0) {
        return { decisions: [], errors, duration_ms: Date.now() - t0 }
      }

      // STEP 2: Fetch business sale IDs to prevent cross-business item contamination
      // (.eq('pos_sales.business_id', ...) on pos_sale_items is not a valid PostgREST filter without !inner join)
      const { data: bizSalesRaw, error: salesErr } = await allRows(supabaseAdmin
        .from('pos_sales')
        .select('id,created_at')
        .eq('business_id', business_id)
        .eq('status', 'completed')
        .gte('created_at', thirtyDaysAgo.toISOString()).order('id'))
      // Scoring a menu on sales that could not be read would call everything a dog.
      if (note('sales could not be read', salesErr)) return { decisions: [], errors, duration_ms: Date.now() - t0 }
      const bizSales = bizSalesRaw ?? []
      const allBizSaleIds = bizSales.map(s => s.id)
      const nowSaleIds = bizSales.filter(s => new Date(s.created_at) >= fourHoursAgo).map(s => s.id)
      const baselineSaleIds = bizSales.filter(s => new Date(s.created_at) < fourHoursAgo).map(s => s.id)
      const fourteenDaySaleIds = bizSales.filter(s => new Date(s.created_at) >= fourteenDaysAgo).map(s => s.id)

      // Helper to fetch items in chunks
      const fetchItems = async (ids: string[]): Promise<SaleItemRow[]> => {
        if (ids.length === 0) return []
        const result: SaleItemRow[] = []
        for (let i = 0; i < ids.length; i += 500) {
          const { data, error } = await allRowsFor(ids.slice(i, i + 500), some => supabaseAdmin.from('pos_sale_items')
            .select('product_id,quantity,line_total,sale_id,created_at')
            .in('sale_id', some).order('id'))
          if (error) throw new Error('sale items could not be read: ' + error.message)
          result.push(...(data ?? []) as SaleItemRow[])
        }
        return result
      }

      const [saleItemsNow, saleItemsBaseline, saleItemsHalo] = await Promise.all([
        fetchItems(nowSaleIds),
        fetchItems(baselineSaleIds),
        fetchItems(fourteenDaySaleIds),
      ])

      // STEP 3: VELOCITY SCORING
      const unitsSoldNow: Record<string, number> = {}
      for (const si of saleItemsNow) {
        unitsSoldNow[si.product_id] = (unitsSoldNow[si.product_id] ?? 0) + Number(si.quantity)
      }

      // Baseline: same time-of-day window in last 30 days (4h window starting at same hour)
      const baselineUnits: Record<string, number[]> = {}
      const nowHour = hour
      for (const si of saleItemsBaseline) {
        const siDate = new Date(si.created_at)
        const siHour = siDate.getUTCHours()
        if (siHour >= nowHour && siHour < nowHour + 4) {
          if (!baselineUnits[si.product_id]) baselineUnits[si.product_id] = []
          baselineUnits[si.product_id].push(Number(si.quantity))
        }
      }

      // STEP 4: MARGIN SCORING
      const margins = products.map(marginOf).filter((m): m is number => m !== null)
      const maxMargin = Math.max(...margins, 0.01)
      const businessAvgMargin = mean(margins)

      // STEP 5: HALO SCORING — build co-purchase map
      const haloBySaleId: Record<string, Array<{ product_id: string; line_total: number }>> = {}
      for (const si of saleItemsHalo) {
        if (!haloBySaleId[si.sale_id]) haloBySaleId[si.sale_id] = []
        haloBySaleId[si.sale_id].push({ product_id: si.product_id, line_total: Number(si.line_total) })
      }

      // STEP 6: Kasavana & Smith category averages
      // K&S Contribution Margin = price - cost (not margin%)
      // HIGH popularity = units_sold_14d >= 0.70 × category_average_units_14d
      // HIGH CM = product_cm >= category_average_cm
      const unitsSold14d: Record<string, number> = {}
      for (const si of saleItemsHalo) {
        unitsSold14d[si.product_id] = (unitsSold14d[si.product_id] ?? 0) + Number(si.quantity)
      }

      const catUnits: Record<string, number[]> = {}
      const catCm: Record<string, number[]> = {}
      for (const p of products) {
        const cat = p.category_id ?? '__none__'
        const units = unitsSold14d[p.id] ?? 0
        if (!catUnits[cat]) { catUnits[cat] = []; catCm[cat] = [] }
        catUnits[cat].push(units)
        if (p.cost !== null) catCm[cat].push(p.price - p.cost)
      }
      const catAvgUnits: Record<string, number> = {}
      const catAvgCm: Record<string, number | null> = {}
      for (const cat of Object.keys(catUnits)) {
        catAvgUnits[cat] = catUnits[cat].reduce((s, v) => s + v, 0) / catUnits[cat].length
        catAvgCm[cat] = mean(catCm[cat])
      }

      // STEP 6: COMPOSITE SCORE + K&S CLASSIFICATION
      const scores: ScoreData[] = products.map(p => {
        // Velocity
        const unitsSold = unitsSoldNow[p.id] ?? 0
        const baselineArr = baselineUnits[p.id] ?? []
        const baselineTotal = baselineArr.reduce((s, v) => s + v, 0)
        const baselineDays = 30
        const baselineAvg = baselineArr.length > 0 ? baselineTotal / baselineDays * (baselineArr.length / baselineDays) : 0
        let velocityVsAvg = 1.0
        if (baselineAvg > 0) velocityVsAvg = unitsSold / baselineAvg
        else if (unitsSold > 0) velocityVsAvg = 2.0
        else velocityVsAvg = 0

        // Margin
        const rawMargin = marginOf(p)
        const marginPerUnit = rawMargin === null ? null : p.price * (rawMargin / 100)
        const marginScore = rawMargin === null ? null : Math.min(1, Math.max(0, rawMargin / maxMargin))

        // Halo
        const coPurchased: Record<string, { count: number; margin: number | null }> = {}
        for (const [, items] of Object.entries(haloBySaleId)) {
          const hasProduct = items.some(i => i.product_id === p.id)
          if (!hasProduct) continue
          for (const item of items) {
            if (item.product_id === p.id) continue
            if (!coPurchased[item.product_id]) coPurchased[item.product_id] = { count: 0, margin: marginOf(products.find(pp => pp.id === item.product_id)) }
            coPurchased[item.product_id].count++
          }
        }

        const topHalo = Object.entries(coPurchased)
          .sort(([, a], [, b]) => b.count - a.count)
          .slice(0, 3)

        const haloProducts = topHalo.map(([pid]) => pid)
        const priced = topHalo.filter(([, v]) => v.margin !== null), pricedCount = priced.reduce((s, [, v]) => s + v.count, 0)
        const haloAvgMargin = pricedCount > 0 ? priced.reduce((s, [, v]) => s + v.margin! * v.count, 0) / pricedCount : businessAvgMargin
        const rawHaloScore = haloAvgMargin !== null && businessAvgMargin !== null && businessAvgMargin > 0 ? haloAvgMargin / businessAvgMargin - 1 : 0
        const haloScore = Math.min(1, Math.max(0, rawHaloScore))

        // No cost on file: ranked on what is known, not marked down as if it made nothing.
        const composite = marginScore === null
          ? (velocityVsAvg * velocityWeight + haloScore * haloWeight) / Math.max(0.01, velocityWeight + haloWeight) * (velocityWeight + marginWeight + haloWeight)
          : velocityVsAvg * velocityWeight + marginScore * marginWeight + haloScore * haloWeight

        // Kasavana & Smith classification
        const cat = p.category_id ?? '__none__'
        const cm = p.cost === null ? null : p.price - p.cost
        const units14 = unitsSold14d[p.id] ?? 0
        const isHighPopularity = catAvgUnits[cat] > 0
          ? units14 >= 0.70 * catAvgUnits[cat]
          : velocityVsAvg >= 1.0
        const avgCm = catAvgCm[cat]
        const isHighCm = cm !== null && avgCm !== null && avgCm > 0 ? cm >= avgCm : (marginScore ?? 0) >= 0.5
        let tier: 'star' | 'plowhouse' | 'puzzle' | 'dog' | 'normal' = 'normal'
        // Every tier but "normal" is a claim about margin, so a product with no cost on file is not put in one.
        if (cm === null) tier = 'normal'
        else if (isHighPopularity && isHighCm) tier = 'star'
        else if (isHighPopularity && !isHighCm) tier = 'plowhouse'
        else if (!isHighPopularity && isHighCm) tier = 'puzzle'
        else tier = 'dog'

        return {
          product: p,
          velocity_vs_avg: velocityVsAvg,
          units_sold_this_period: unitsSold,
          units_sold_baseline: baselineAvg,
          margin_pct: rawMargin,
          margin_dollars_per_unit: marginPerUnit,
          margin_score: marginScore,
          halo_score: haloScore,
          halo_products: haloProducts,
          halo_avg_copur_margin: haloAvgMargin,
          composite_score: composite,
          performance_tier: tier,
        }
      })

      // STEP 7: TIME-OF-DAY MODE SWITCHING
      const isPeak = (dow >= 4 && dow <= 5 && hour >= 8 && hour <= 10) ||
                     (hour >= 1 && hour <= 3 && dow >= 1 && dow <= 5)
      const isQuiet = (dow >= 1 && dow <= 4 && hour >= 4 && hour <= 6)
      let currentMode: 'peak' | 'quiet' | 'normal' = 'normal'
      if (isPeak) currentMode = 'peak'
      else if (isQuiet) currentMode = 'quiet'

      // STEP 8: GRID POSITIONING (compute before domain ops)
      let gridSorted: ScoreData[]
      if (currentMode === 'peak') {
        gridSorted = [...scores].sort((a, b) => {
          const aSpeed = (a.product.prep_time_seconds ?? 0) === 0 ? 0 : 1
          const bSpeed = (b.product.prep_time_seconds ?? 0) === 0 ? 0 : 1
          if (aSpeed !== bSpeed) return aSpeed - bSpeed
          return b.composite_score - a.composite_score
        })
      } else if (currentMode === 'quiet') {
        gridSorted = [...scores].sort((a, b) => (b.margin_score ?? -1) - (a.margin_score ?? -1))
      } else {
        gridSorted = [...scores].sort((a, b) => b.composite_score - a.composite_score)
      }

      const gridActions: Array<{ product_id: string; prev: number | null; next: number }> = []
      for (let i = 0; i < gridSorted.length; i++) {
        const s = gridSorted[i]
        const newPos = i + 1
        if (s.product.grid_position !== newPos) {
          gridActions.push({ product_id: s.product.id, prev: s.product.grid_position, next: newPos })
        }
      }

      // Compute dog products before domain ops (filter only — no DB read)
      const dogProducts = scores.filter(s =>
        s.performance_tier === 'dog' &&
        s.velocity_vs_avg < 0.3 &&
        (!isStockTracked(s.product) || Number(s.product.stock_quantity ?? 0) > 0) &&
        !s.product.agent_hidden
      )
      const starProducts = scores.filter(s => s.performance_tier === 'star')
      const puzzleProducts = scores.filter(s => s.performance_tier === 'puzzle')

      const noCost = products.filter(p => p.cost === null).map(p => p.name)

      // AI reasoning for the decision
      const aiReasoning = await this.claudeStructured<{ reasoning: string; top_recommendation: string }>({
        system: 'You are a menu engineering expert for Australian cafes and restaurants. In 1-2 sentences, summarise the key finding and most important action for the owner.',
        user: JSON.stringify({
          total_products: scores.length,
          stars: starProducts.length,
          dogs: dogProducts.length,
          puzzles: puzzleProducts.length,
          grid_changes: gridActions.length,
          mode: currentMode,
          top_star: starProducts[0]?.product.name,
          top_dog: dogProducts[0]?.product.name,
          data_available: allBizSaleIds.length > 0,
          changes_applied: apply,
          products_with_no_cost_on_file: noCost.length,
        }),
        maxTokens: 150,
        agent_key: 'menu_engineering',
        role: 'analysis',
        business_id,
      });

      // Push decision BEFORE domain ops — ensures it always emits even if DB writes fail
      decisions.push({
        agent_type: 'menu_engineering',
        business_id,
        decision_data: {
          action_type: 'menu_reorder',
          title: 'Menu engineering cycle complete',
          description: 'Scored ' + scores.length + ' products. Stars: ' + starProducts.length + ', Dogs: ' + dogProducts.length + (apply ? ' hidden' : ' (nothing hidden)') + ', Mode: ' + currentMode + (noCost.length ? '. ' + noCost.length + ' not scored on margin: no cost on file' : ''),
          stars: starProducts.length,
          dogs: scores.filter(s => s.performance_tier === 'dog').length,
          puzzles: puzzleProducts.length,
          plowhorses: scores.filter(s => s.performance_tier === 'plowhouse').length,
          grid_changes: gridActions.length,
          changes_applied: apply,
          no_cost_on_file: noCost.slice(0, 20),
          mode: currentMode,
          top_recommendation: aiReasoning?.top_recommendation,
        },
        reasoning: aiReasoning?.reasoning ?? ('Full BCG scoring cycle: ' + gridActions.length + ' grid changes, ' + dogProducts.length + ' products ' + (apply ? 'hidden' : 'that could be hidden. Nothing was changed')),
        confidence_score: 0.8,
        projected_impact_cents: Math.round(starProducts.reduce((s, sc) => s + (sc.margin_dollars_per_unit ?? 0) * sc.units_sold_this_period, 0) * 100),
        expires_at: new Date(nowUtc.getTime() + 4 * 3600000).toISOString(),
      })

      // DOMAIN OPS — each section wrapped so exceptions never kill the decision
      try {
        if (apply && gridActions.length > 0) {
          for (const ga of gridActions) {
            const { error } = await supabaseAdmin.from('pos_products').update({ grid_position: ga.next, last_scored_at: nowUtc.toISOString() }).eq('id', ga.product_id)
            note('a grid position was not saved', error)
          }
          note('an action was not logged', (await supabaseAdmin.from('menu_engineering_actions').insert({
            business_id,
            action_type: 'reorder_grid',
            previous_state: { positions: gridActions.map(g => ({ product_id: g.product_id, position: g.prev })) },
            new_state: { positions: gridActions.map(g => ({ product_id: g.product_id, position: g.next })) },
            reasoning: currentMode + ' mode — sorted ' + gridActions.length + ' products by ' + (currentMode === 'peak' ? 'speed' : currentMode === 'quiet' ? 'margin' : 'composite score'),
          })).error)
          if (currentMode === 'peak') {
            note('an action was not logged', (await supabaseAdmin.from('menu_engineering_actions').insert({ business_id, action_type: 'activate_peak_mode', reasoning: 'Peak hour detected — grid sorted by speed proxy' })).error)
          } else if (currentMode === 'quiet') {
            note('an action was not logged', (await supabaseAdmin.from('menu_engineering_actions').insert({ business_id, action_type: 'activate_quiet_mode', reasoning: 'Quiet period — grid sorted by margin_score DESC' })).error)
          }
        }
      } catch (e) { errors.push(e instanceof Error ? e : new Error(String(e))) }

      // UPSELL WIRING
      try {
        for (const star of apply ? starProducts : []) {
          const xCatPuzzle = puzzleProducts.filter(p => p.product.category_id !== star.product.category_id)
          if (xCatPuzzle.length === 0) continue
          const bestPuzzle = xCatPuzzle.sort((a, b) => (b.margin_score ?? 0) - (a.margin_score ?? 0))[0]
          if (star.product.agent_upsell_product_id !== bestPuzzle.product.id) {
            note('an upsell was not saved', (await supabaseAdmin.from('pos_products').update({ agent_upsell_product_id: bestPuzzle.product.id }).eq('id', star.product.id)).error)
            note('an action was not logged', (await supabaseAdmin.from('menu_engineering_actions').insert({
              business_id,
              action_type: 'set_upsell',
              product_id: star.product.id,
              new_state: { upsell_product_id: bestPuzzle.product.id, upsell_name: bestPuzzle.product.name },
              reasoning: 'Star product ' + star.product.name + ' upsells Puzzle product ' + bestPuzzle.product.name + ' (highest margin, different category)',
            })).error)
          }
        }
      } catch (e) { errors.push(e instanceof Error ? e : new Error(String(e))) }

      // BUNDLE DETECTION
      try {
        for (const s of apply ? scores : []) {
          if (s.halo_products.length === 0) continue
          const topCoPurchased = s.halo_products[0]
          const coProd = scores.find(sc => sc.product.id === topCoPurchased)
          if (!coProd || coProd.performance_tier !== 'puzzle') continue

          const bundlePrice = (s.product.price + coProd.product.price) * 0.90
          if (s.product.cost === null || coProd.product.cost === null) continue   // cannot tell whether the bundle would lose money
          const minProfitable = (s.product.cost + coProd.product.cost) * 1.20
          if (bundlePrice < minProfitable) continue

          if (s.product.agent_bundle_product_id !== coProd.product.id || s.product.agent_bundle_price !== bundlePrice) {
            const { error: bundleErr } = await supabaseAdmin.from('pos_products').update({
              agent_bundle_product_id: coProd.product.id,
              agent_bundle_price: Math.round(bundlePrice * 100) / 100,
            }).eq('id', s.product.id)
            if (note('a bundle was not saved', bundleErr)) continue
            note('an action was not logged', (await supabaseAdmin.from('menu_engineering_actions').insert({
              business_id,
              action_type: 'activate_bundle',
              product_id: s.product.id,
              new_state: { bundle_with: coProd.product.id, bundle_price: bundlePrice },
              reasoning: s.product.name + ' and ' + coProd.product.name + ' co-purchased — bundle at $' + bundlePrice.toFixed(2),
            })).error)
          }
        }
      } catch (e) { errors.push(e instanceof Error ? e : new Error(String(e))) }

      // HIDE DOG PRODUCTS
      try {
        for (const dog of apply ? dogProducts : []) {
          if (note('a product was not hidden', (await supabaseAdmin.from('pos_products').update({ agent_hidden: true, grid_position: 9999 }).eq('id', dog.product.id)).error)) continue
          note('an action was not logged', (await supabaseAdmin.from('menu_engineering_actions').insert({
            business_id,
            action_type: 'hide_product',
            product_id: dog.product.id,
            previous_state: { agent_hidden: false, grid_position: dog.product.grid_position },
            new_state: { agent_hidden: true, grid_position: 9999 },
            reasoning: 'velocity ' + dog.velocity_vs_avg.toFixed(2) + 'x avg, BCG=dog, hiding to reduce menu confusion',
          })).error)
          // Clearance promotion
          if (await offerBlocked(business_id, { product_ids: [dog.product.id], percent_off: 20 })) continue // MB6 — sold out, or already on an offer
          const { error: promoErr } = await supabaseAdmin.from('pos_promotions').insert({
            business_id,
            name: 'Clearance — ' + dog.product.name,
            type: 'percentage',
            discount_type: 'percentage',
            applies_to: 'product',
            discount_percent: 20,
            product_ids: [dog.product.id],
            valid_from: nowUtc.toISOString(),
            valid_until: new Date(nowUtc.getTime() + 48 * 3600000).toISOString(),
            is_active: true,
            created_at: nowUtc.toISOString(),
          })
          note('a clearance was not saved', promoErr)
        }
      } catch (e) { errors.push(e instanceof Error ? e : new Error(String(e))) }

      // LEARNING LOOP
      try {
        const fourHourCheck = new Date(nowUtc.getTime() - 4 * 3600000)
        const eightHoursAgo = new Date(nowUtc.getTime() - 8 * 3600000)
        const { data: oldActions, error: oldErr } = await supabaseAdmin
          .from('menu_engineering_actions')
          .select('id, product_id, action_type, executed_at')
          .eq('business_id', business_id)
          .is('revenue_impact_actual', null)
          .gte('executed_at', eightHoursAgo.toISOString())
          .lt('executed_at', fourHourCheck.toISOString())

        note('earlier actions could not be read', oldErr)
        let weightAdjusted = false
        const positiveMoves: number[] = []
        const negativeMoves: number[] = []

        for (const action of oldActions ?? []) {
          if (!action.product_id) continue
          const execAt = new Date(action.executed_at)
          const endAt = new Date(execAt.getTime() + 4 * 3600000)

          const { data: afterItems, error: afterErr } = await allRows(supabaseAdmin
            .from('pos_sale_items')
            .select('line_total')
            .eq('product_id', action.product_id)
            .gte('created_at', execAt.toISOString())
            .lt('created_at', endAt.toISOString()).order('id'))

          if (note('sales after a change could not be read', afterErr)) continue

          const afterRevenue = (afterItems ?? []).reduce((s: number, i: { line_total: number }) => s + Number(i.line_total), 0)

          const { data: scoreRow, error: scoreErr } = await supabaseAdmin
            .from('product_performance_scores')
            .select('revenue_4h_before_change')
            .eq('business_id', business_id)
            .eq('product_id', action.product_id)
            .order('scored_at', { ascending: false })
            .limit(1)
            .maybeSingle()

          // No figure for before means no figure for the effect. It used to count all of the sales since as the gain.
          if (note('sales before a change could not be read', scoreErr) || scoreRow?.revenue_4h_before_change == null) continue
          const beforeRevenue = Number(scoreRow.revenue_4h_before_change)
          const impact = afterRevenue - beforeRevenue

          const { error: impactErr } = await supabaseAdmin.from('menu_engineering_actions')
            .update({ revenue_impact_actual: impact })
            .eq('id', action.id)
          note('the effect of a change was not saved', impactErr)

          if (action.action_type === 'reorder_grid') {
            if (impact > 0) positiveMoves.push(impact)
            else negativeMoves.push(impact)
          }
        }

        if ((positiveMoves.length > 0 || negativeMoves.length > 0) && !weightAdjusted) {
          const currentVW = velocityWeight
          const currentMW = marginWeight
          const currentHW = haloWeight
          let newVW = currentVW, newMW = currentMW, newHW = currentHW

          if (positiveMoves.length > negativeMoves.length) {
            newVW = Math.min(0.60, currentVW + 0.02)
          } else {
            newHW = Math.max(0.10, currentHW - 0.02)
            newMW = Math.min(0.50, currentMW + 0.02)
          }

          const total = newVW + newMW + newHW
          const { error: weightErr } = await supabaseAdmin.from('agent_settings').upsert({
            business_id,
            agent_type: 'menu_engineering',
            config: {
              ...cfg,
              learned_weights: {
                velocity: Math.round(newVW / total * 100) / 100,
                margin: Math.round(newMW / total * 100) / 100,
                halo: Math.round(newHW / total * 100) / 100,
              },
            },
            updated_at: nowUtc.toISOString(),
          }, { onConflict: 'business_id,agent_type' })
          note('learned weights were not saved', weightErr)
          weightAdjusted = true
        }
      } catch (e) { errors.push(e instanceof Error ? e : new Error(String(e))) }

      // UPSERT PRODUCT PERFORMANCE SCORES
      try {
        const upsertRows = scores.map(s => ({
          business_id,
          product_id: s.product.id,
          scored_at: nowUtc.toISOString(),
          period_hours: 4,
          units_sold_this_period: s.units_sold_this_period,
          units_sold_baseline_same_period: s.units_sold_baseline,
          velocity_vs_avg: Math.round(s.velocity_vs_avg * 1000) / 1000,
          margin_pct: round(s.margin_pct, 100),
          margin_dollars_per_unit: round(s.margin_dollars_per_unit, 100),
          margin_score: round(s.margin_score, 1000),
          halo_score: Math.round(s.halo_score * 1000) / 1000,
          halo_products: s.halo_products,
          halo_avg_copur_margin: round(s.halo_avg_copur_margin, 100),
          composite_score: Math.round(s.composite_score * 1000) / 1000,
          performance_tier: s.performance_tier,
          recommended_grid_position: gridSorted.findIndex(gs => gs.product.id === s.product.id) + 1,
        }))

        const { error: scoresErr } = await supabaseAdmin.from('product_performance_scores').insert(upsertRows)
        note('scores were not saved', scoresErr)

        // The tier shows as a dot on the till, so it is part of the changes the owner switches on.
        for (const s of apply ? scores : []) {
          const { error } = await supabaseAdmin.from('pos_products')
            .update({ performance_tier: s.performance_tier, last_scored_at: nowUtc.toISOString() })
            .eq('id', s.product.id)
          note('a tier was not saved', error)
        }
      } catch (e) { errors.push(e instanceof Error ? e : new Error(String(e))) }

      const savedDecisions = await this.saveDecisions(decisions)
      await this.logRun(business_id, { decisions: savedDecisions, errors, duration_ms: Date.now() - t0 })
      return { decisions: savedDecisions, errors, duration_ms: Date.now() - t0 }
    } catch (e) {
      errors.push(e as Error)
      return { decisions: [], errors, duration_ms: Date.now() - t0 }
    }
  }
}
