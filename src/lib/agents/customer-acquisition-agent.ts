import { supabaseAdmin } from '@/lib/supabase-admin'
import { BaseAgent } from './base-agent'
import type { AgentType, AgentRunResult, AgentDecisionInput } from './types'

interface GBPDetails {
  name?: string
  formatted_address?: string
  formatted_phone_number?: string
  website?: string
  opening_hours?: { weekday_text?: string[] }
  photos?: unknown[]
  rating?: number
  user_ratings_total?: number
  price_level?: number
}

/** The one weighting of the three stored parts (the table has no overall column). */
export const overallAeoScore = (p: { google_business_score?: number | null; review_velocity_score?: number | null; content_freshness_score?: number | null }): number =>
  Math.round(Number(p.google_business_score ?? 0) * 0.4 + Number(p.review_velocity_score ?? 0) * 0.35 + Number(p.content_freshness_score ?? 0) * 0.25)

export class CustomerAcquisitionAgent extends BaseAgent {
  type: AgentType = 'customer_acquisition'

  async run(business_id: string, opts: { ownerAsked?: boolean } = {}): Promise<AgentRunResult> {
    const start = Date.now()
    const decisions: AgentDecisionInput[] = []
    const errors: Error[] = []

    try {
      const settings = await this.getSettings(business_id)
      if (!settings.enabled) return { decisions: [], errors: [], duration_ms: Date.now() - start }
      // COLUMN-TRUTH — OFF UNTIL THE OWNER TURNS IT ON. This agent read a column that does not exist, so it has never
      // run for anyone. Working, it would pay for up to four AI calls a week per business and save written FAQs and
      // posts on its own. agent_settings.config.website_writing = true is the switch for the weekly run;
      // the owner pressing "Run AEO Analysis" runs it once.
      if (!opts.ownerAsked && settings.config.website_writing !== true) return { decisions: [], errors: [], duration_ms: Date.now() - start }
      const autoMode = String(settings.config.response_mode ?? 'suggest') === 'auto'

      const { data: bizRow, error: bizErr } = await supabaseAdmin
        .from('businesses')
        .select('name,industry,city,address,phone,website,google_place_id,google_average_rating,google_total_reviews')
        .eq('id', business_id)
        .maybeSingle()
      if (bizErr) throw new Error('business could not be read: ' + bizErr.message)
      if (!bizRow) return { decisions: [], errors: [], duration_ms: Date.now() - start }
      // businesses has no description column: the latest one this agent wrote is kept with its other pieces.
      const { data: written, error: writtenErr } = await supabaseAdmin
        .from('aeo_content_pieces').select('content')
        .eq('business_id', business_id).eq('content_type', 'business_description')
        .order('created_at', { ascending: false }).limit(1)
      if (writtenErr) throw new Error('written pieces could not be read: ' + writtenErr.message)
      const biz = { ...bizRow, description: (written?.[0]?.content as string | undefined) ?? null }

      // STEP 1: Build AEO profile
      let gbpDetails: GBPDetails = {}
      if (biz.google_place_id && process.env.GOOGLE_PLACES_API_KEY) {
        try {
          const fields = 'name,formatted_address,formatted_phone_number,website,opening_hours,photos,rating,user_ratings_total,price_level'
          const url = 'https://maps.googleapis.com/maps/api/place/details/json?place_id=' + String(biz.google_place_id) + '&fields=' + fields + '&key=' + process.env.GOOGLE_PLACES_API_KEY
          const res = await fetch(url)
          const data = await res.json() as { result?: GBPDetails }
          gbpDetails = data.result ?? {}
        } catch (e) { console.error('[non-fatal]', e) }
      }

      // Score: google_business_score (max 40 in weighted formula but scored out of 100)
      let gbpScore = 0
      if (gbpDetails.name ?? biz.name) gbpScore += 10
      if (gbpDetails.formatted_address ?? biz.address) gbpScore += 10
      if (gbpDetails.formatted_phone_number ?? biz.phone) gbpScore += 10
      if (gbpDetails.website ?? biz.website) gbpScore += 10
      const hoursCount = (gbpDetails.opening_hours?.weekday_text ?? []).length
      if (hoursCount >= 7) gbpScore += 15
      else if (hoursCount > 0) gbpScore += 7
      const photoCount = (gbpDetails.photos ?? []).length
      gbpScore += Math.min(15, photoCount)
      if (biz.description && String(biz.description).length > 100) gbpScore += 10
      gbpScore = Math.min(100, gbpScore)

      // Review velocity score
      const rating = Number(gbpDetails.rating ?? biz.google_average_rating ?? 0)
      const reviewCount = Number(gbpDetails.user_ratings_total ?? biz.google_total_reviews ?? 0)
      let reviewScore = 0
      if (rating >= 4.0) reviewScore += 30
      else if (rating >= 3.5) reviewScore += 15
      if (reviewCount >= 100) reviewScore += 30
      else if (reviewCount >= 50) reviewScore += 20
      else if (reviewCount >= 20) reviewScore += 10

      // Check response rate
      const { count: totalReviews } = await supabaseAdmin
        .from('business_reviews').select('id', { count: 'exact', head: true }).eq('business_id', business_id)
      const { count: respondedReviews } = await supabaseAdmin
        .from('business_reviews').select('id', { count: 'exact', head: true }).eq('business_id', business_id).eq('response_status', 'posted')
      const responseRate = (totalReviews ?? 0) > 0 ? ((respondedReviews ?? 0) / (totalReviews ?? 1)) * 100 : 0
      if (responseRate >= 80) reviewScore += 20
      else if (responseRate >= 50) reviewScore += 10
      reviewScore = Math.min(100, reviewScore)

      // Content freshness score
      const d7 = new Date(Date.now() - 7 * 86400000).toISOString()
      const d30 = new Date(Date.now() - 30 * 86400000).toISOString()
      const d90 = new Date(Date.now() - 90 * 86400000).toISOString()
      let contentScore = 0

      const { count: recentGBPPost } = await supabaseAdmin
        .from('aeo_content_pieces').select('id', { count: 'exact', head: true })
        .eq('business_id', business_id).eq('content_type', 'google_post').gte('created_at', d7)
        .then(r => r, () => ({ count: 0 }))
      if ((recentGBPPost ?? 0) > 0) contentScore += 30
      else {
        const { count: recentGBPPost30 } = await supabaseAdmin
          .from('aeo_content_pieces').select('id', { count: 'exact', head: true })
          .eq('business_id', business_id).eq('content_type', 'google_post').gte('created_at', d30)
          .then(r => r, () => ({ count: 0 }))
        if ((recentGBPPost30 ?? 0) > 0) contentScore += 15
      }

      const { count: recentComPost } = await supabaseAdmin
        .from('aeo_content_pieces').select('id', { count: 'exact', head: true })
        .eq('business_id', business_id).eq('content_type', 'community_post').gte('created_at', d7)
        .then(r => r, () => ({ count: 0 }))
      if ((recentComPost ?? 0) > 0) contentScore += 20

      const { count: updatedProducts } = await supabaseAdmin
        .from('pos_products').select('id', { count: 'exact', head: true })
        .eq('business_id', business_id).gte('updated_at', d90).not('description', 'is', null)
        .then(r => r, () => ({ count: 0 }))
      if ((updatedProducts ?? 0) >= 5) contentScore += 30
      else if ((updatedProducts ?? 0) > 0) contentScore += 15
      contentScore = Math.min(100, contentScore)

      const overall_aeo_score = overallAeoScore({ google_business_score: gbpScore, review_velocity_score: reviewScore, content_freshness_score: contentScore })

      // GBP completeness checklist with per-field impact weighting
      // `weight` only orders the list. These were dollar amounts nobody had measured, shown to the owner as money.
      interface GBPCheckItem { field: string; present: boolean; weight: number; fix: string }
      const gbpChecklist: GBPCheckItem[] = [
        { field: 'physical_address', present: !!(biz.address || gbpDetails.formatted_address), weight: 80, fix: 'Add full street address to Google Business Profile' },
        { field: 'phone_number', present: !!(biz.phone || gbpDetails.formatted_phone_number), weight: 50, fix: 'Add local phone number to GBP' },
        { field: 'website', present: !!(biz.website || gbpDetails.website), weight: 60, fix: 'Link your website to GBP' },
        { field: 'business_description_150+', present: !!(biz.description && String(biz.description).length >= 150), weight: 70, fix: 'Write a 150+ word keyword-rich business description' },
        { field: 'opening_hours_all_7_days', present: hoursCount >= 7, weight: 40, fix: 'Set opening hours for all 7 days in GBP' },
        { field: 'photos_5_plus', present: photoCount >= 5, weight: 55, fix: 'Upload 5+ high-quality photos to GBP' },
        { field: 'photos_20_plus', present: photoCount >= 20, weight: 35, fix: 'Upload 20+ photos' },
        { field: 'min_20_reviews', present: reviewCount >= 20, weight: 100, fix: 'Reach 20 Google reviews to appear in local AI results' },
        { field: 'min_50_reviews', present: reviewCount >= 50, weight: 80, fix: 'Reach 50 Google reviews for strong local pack ranking' },
        { field: 'rating_4_plus', present: rating >= 4.0, weight: 120, fix: 'Improve rating to 4.0+ by resolving top complaint themes' },
      ]
      const missingFields = gbpChecklist.filter(c => !c.present).map(c => c.field)

      // STEP 2: Gap analysis via Sonnet
      let recommendations: Array<{ field: string; action: string; impact: string; effort: string; priority: number }> = []
      try {
        const recs = await this.claudeStructured<{ recommendations: typeof recommendations }>({
          system: 'You are an AEO (Answer Engine Optimisation) expert for Australian SMBs. Return JSON only.',
          user: 'Business: "' + String(biz.name) + '", ' + String(biz.industry ?? 'retail') + ' in ' + String(biz.city ?? 'Australia') + '.\n' +
            'AEO Score: ' + String(overall_aeo_score) + '/100. Missing: ' + missingFields.join(', ') + '.\n' +
            'Reviews: ' + String(reviewCount) + ' total, rating ' + String(rating.toFixed(1)) + '.\n' +
            'Identify top 5 specific AEO improvements for ChatGPT/Perplexity/Google AI visibility.\n' +
            'Return JSON: { "recommendations": [{ "field": "...", "action": "...", "impact": "high|medium|low", "effort": "minutes|hours|days", "priority": 1-5 }] }',
          maxTokens: 600,
          agent_key: 'customer_acquisition',
          role: 'competitor',
          business_id,
        })
        if (recs?.recommendations) recommendations = recs.recommendations
      } catch (e) { console.error('[non-fatal]', e) }

      // Upsert AEO profile
      const priceLevel = gbpDetails.price_level
      const priceRange = priceLevel === 1 ? '$' : priceLevel === 2 ? '$$' : priceLevel === 3 ? '$$$' : null
      const { error: profileErr } = await supabaseAdmin.from('business_aeo_profiles').upsert({
        business_id,
        google_business_score: gbpScore,
        review_velocity_score: reviewScore,
        content_freshness_score: contentScore,
        known_name: gbpDetails.name ?? biz.name,
        known_address: gbpDetails.formatted_address ?? biz.address,
        known_phone: gbpDetails.formatted_phone_number ?? biz.phone,
        known_website: gbpDetails.website ?? biz.website,
        known_hours: gbpDetails.opening_hours?.weekday_text ? gbpDetails.opening_hours.weekday_text : null,
        known_price_range: priceRange,
        missing_fields: missingFields,
        improvement_recommendations: recommendations,
        last_updated: new Date().toISOString(),
      }, { onConflict: 'business_id' })
      if (profileErr) throw new Error('profile was not saved: ' + profileErr.message)

      // STEP 3: Auto-fix — generate description if missing/short
      const descLen = String(biz.description ?? '').length
      if (descLen < 150) {
        const { data: topProducts } = await supabaseAdmin
          .from('pos_products').select('name').eq('business_id', business_id).eq('is_active', true).limit(5)
        const productNames = (topProducts ?? []).map(p => String(p.name)).join(', ')
        const desc = await this.claudeReason({
          system: 'Write factual, specific business descriptions for AI search engines. 150-200 words.',
          user: 'Write a description for "' + String(biz.name) + '", an Australian ' + String(biz.industry ?? 'business') + ' in ' + String(biz.city ?? 'Australia') + '. Top items: ' + (productNames || 'various products') + '. Include suburb name, what makes them special. Factual and specific for AI search.',
          maxTokens: 250,
          agent_key: 'customer_acquisition',
          role: 'narrative',
          business_id,
        })
        if (desc) {
          const { error: descErr } = await supabaseAdmin.from('aeo_content_pieces').insert({
            business_id,
            content_type: 'business_description',
            title: 'Business description for ' + String(biz.name),
            content: desc,
            target_queries: ['best ' + String(biz.industry) + ' in ' + String(biz.city ?? ''), String(biz.name) + ' review'],
            created_by: 'agent',
          })
          if (descErr) errors.push(new Error('description was not saved: ' + descErr.message))
        }
      }

      // Generate FAQ content
      const { count: faqCount } = await supabaseAdmin
        .from('aeo_content_pieces').select('id', { count: 'exact', head: true })
        .eq('business_id', business_id).eq('content_type', 'faq_entry')
        .then(r => r, () => ({ count: 0 }))

      if ((faqCount ?? 0) < 3) {
        const faqs = await this.claudeStructured<Array<{ q: string; a: string }>>({
          system: 'Generate Q&A FAQ entries that answer common AI assistant queries about a business. Use only the facts given. If a fact is not given, leave that question out. Never answer about allergens or dietary safety. Return JSON array.',
          user: 'Generate up to 5 FAQ Q&A pairs for "' + String(biz.name) + '", a ' + String(biz.industry ?? 'business') + ' in ' + String(biz.city ?? 'Australia') + '. Facts: ' + JSON.stringify({ address: gbpDetails.formatted_address ?? biz.address, phone: gbpDetails.formatted_phone_number ?? biz.phone, website: gbpDetails.website ?? biz.website, opening_hours: gbpDetails.opening_hours?.weekday_text ?? null }) + '. Return: [{ "q": "...", "a": "..." }]',
          maxTokens: 400,
          agent_key: 'customer_acquisition',
          role: 'customer',
          business_id,
        })
        if (faqs && faqs.length > 0) {
          for (const faq of faqs.slice(0, 5)) {
            const { error: faqErr } = await supabaseAdmin.from('aeo_content_pieces').insert({
              business_id,
              content_type: 'faq_entry',
              title: faq.q,
              content: faq.a,
              target_queries: [faq.q],
              created_by: 'agent',
            })
            if (faqErr) errors.push(new Error('FAQ was not saved: ' + faqErr.message))
          }
        }
      }

      // STEP 4: Weekly content — Google Post + Community Post
      const { count: recentPost7d } = await supabaseAdmin
        .from('aeo_content_pieces').select('id', { count: 'exact', head: true })
        .eq('business_id', business_id).in('content_type', ['google_post', 'community_post']).gte('created_at', d7)
        .then(r => r, () => ({ count: 0 }))

      if ((recentPost7d ?? 0) === 0) {
        const suburb = String(biz.city ?? '').split(',')[0].trim()
        const postContent = await this.claudeReason({
          system: 'Write AI-citation-optimised social posts for local businesses. First sentence answers a question. Include location, hours, price.',
          user: 'Write a 100-word Google Business Post for "' + String(biz.name) + '" in ' + suburb + '. Start with a factual statement answering "where to find good ' + String(biz.industry) + ' in ' + suburb + '". Include address, hours if known, 1-2 signature items with prices if known.',
          maxTokens: 180,
          agent_key: 'customer_acquisition',
          role: 'social',
          business_id,
        })
        if (postContent) {
          const { error: postErr } = await supabaseAdmin.from('aeo_content_pieces').insert({
            business_id,
            content_type: 'google_post',
            title: 'Weekly spotlight — ' + String(biz.name),
            content: postContent,
            target_queries: ['best ' + String(biz.industry) + ' in ' + suburb, String(biz.industry) + ' near me ' + suburb],
            created_by: 'agent',
          })
          if (postErr) errors.push(new Error('post was not saved: ' + postErr.message))
        }
      }

      // STEP 5: Competitor AEO comparison + query/topic gap analysis
      const { data: watches, error: watchErr } = await supabaseAdmin
        .from('aria_competitor_watches')
        .select('id,competitor_name')
        .eq('business_id', business_id)
        .eq('is_active', true)
        .limit(3)
      if (watchErr) errors.push(new Error('competitors could not be read: ' + watchErr.message))
      // Ratings and review counts are kept per check in competitor_snapshots (cron/competitor-monitor).
      const competitors: Array<{ competitor_name: string; competitor_data: Record<string, unknown> | null }> = []
      for (const w of watches ?? []) {
        const { data: snap, error: snapErr } = await supabaseAdmin.from('competitor_snapshots')
          .select('rating,review_count').eq('competitor_watch_id', w.id)
          .order('snapshot_date', { ascending: false }).limit(1).maybeSingle()
        if (snapErr) { errors.push(new Error('a competitor check could not be read: ' + snapErr.message)); continue }
        if (snap) competitors.push({ competitor_name: String(w.competitor_name), competitor_data: snap })
      }

      // Own target queries from existing content pieces
      const { data: ownContent } = await supabaseAdmin
        .from('aeo_content_pieces')
        .select('target_queries')
        .eq('business_id', business_id)
        .limit(30)
        .then(r => r, () => ({ data: null }))
      const ownQueries = new Set<string>(
        (ownContent ?? []).flatMap(c => Array.isArray(c.target_queries) ? c.target_queries as string[] : []).map(q => String(q).toLowerCase())
      )

      if (competitors.length > 0) {
        for (const compData of competitors) {
          const compInfo = compData.competitor_data
          const compRating = Number(compInfo?.rating ?? 0)
          const compReviews = Number(compInfo?.user_ratings_total ?? compInfo?.review_count ?? 0)
          const compQueries: string[] = Array.isArray(compInfo?.target_queries) ? (compInfo.target_queries as string[]).map(String) : []

          // Query/topic gaps — topics competitor covers that we don't
          const queryGaps = compQueries.filter(q => !ownQueries.has(q.toLowerCase()))

          if (compRating > rating || compReviews > reviewCount || queryGaps.length > 0) {
            decisions.push({
              agent_type: 'customer_acquisition',
              business_id,
              decision_data: {
                your_score: overall_aeo_score,
                competitor: String(compData.competitor_name),
                your_rating: rating,
                comp_rating: compRating,
                your_reviews: reviewCount,
                comp_reviews: compReviews,
                query_gaps: queryGaps.slice(0, 5),
              },
              reasoning: 'Competitor "' + String(compData.competitor_name) + '" leads with ' + String(compReviews) + ' reviews (' + String(compRating.toFixed(1)) + '★) vs your ' + String(reviewCount) + ' (' + String(rating.toFixed(1)) + '★)' +
                (queryGaps.length > 0 ? '; missing ' + String(queryGaps.length) + ' topic gaps: ' + queryGaps.slice(0, 3).join(', ') : '') + '.',
              confidence_score: 0.82,
              projected_impact_cents: null, // not measured
              expires_at: new Date(Date.now() + 30 * 86400000).toISOString(),
              status: 'pending',
            })
          }
        }
      }

      // GBP checklist decision when total gap impact is significant
      const topGbpGaps = gbpChecklist.filter(c => !c.present).sort((a, b) => b.weight - a.weight).slice(0, 3)
      if (topGbpGaps.length > 0) {
        decisions.push({
          agent_type: 'customer_acquisition',
          business_id,
          decision_data: {
            type: 'gbp_completeness',
            checklist_gaps: topGbpGaps.map(c => ({ field: c.field, fix: c.fix })),
            gbp_score: gbpScore,
          },
          reasoning: 'GBP profile is ' + String(gbpScore) + '% complete — fixing top ' + String(topGbpGaps.length) + ' gaps: ' + topGbpGaps.map(c => c.field).join(', ') + '.',
          confidence_score: 0.85,
          projected_impact_cents: null,
          expires_at: new Date(Date.now() + 14 * 86400000).toISOString(),
          status: 'pending',
        })
      }

      // STEP 6: Top 3 recommendations as decisions
      for (const rec of recommendations.slice(0, 3)) {
        decisions.push({
          agent_type: 'customer_acquisition',
          business_id,
          decision_data: { field: rec.field, action: rec.action, impact: rec.impact, effort: rec.effort },
          reasoning: 'AEO improvement (' + rec.impact + ' impact, ' + rec.effort + '): ' + rec.action,
          confidence_score: rec.impact === 'high' ? 0.9 : 0.7,
          projected_impact_cents: null,
          expires_at: new Date(Date.now() + 30 * 86400000).toISOString(),
          status: 'pending',
        })
      }
      void autoMode

    } catch (e) {
      errors.push(e instanceof Error ? e : new Error(String(e)))
    }

    const savedDecisions = decisions.length > 0 ? await this.saveDecisions(decisions) : []
    const result: AgentRunResult = { decisions: savedDecisions, errors, duration_ms: Date.now() - start }
    await this.logRun(business_id, result)
    return result
  }
}
