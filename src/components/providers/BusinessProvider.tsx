'use client';
import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { QueryProvider } from './QueryProvider';
import { getEffectivePlan, trialEndingSoon as calcTrialEndingSoon, type Plan } from '@/lib/plans/resolve-plan';

// SS — client mirror of the feature_flags → plan mapping (server is the source of truth;
// this lets the UI show lock badges without a round-trip). Server still enforces via requireFeature.
const PLAN_FEATURES: Record<Plan, string[]> = {
  starter: ['pos_terminal'],
  growth:  ['pos_terminal', 'social_media', 'winback_sms', 'weekly_orders', 'mobile_scanner', 'ai_receipt'],
  pro:     ['pos_terminal', 'social_media', 'winback_sms', 'weekly_orders', 'mobile_scanner', 'ai_receipt', 'warehouse', 'competitor_analysis', 'advanced_reports', 'custom_features'],
};

export interface Business {
  id: string;
  user_id: string;
  name: string;
  owner_name: string | null;
  industry: string | null;
  industry_subtype: string | null;
  address: string | null;
  city: string | null;
  phone: string | null;
  email: string | null;
  staff_count: string | null;
  monthly_revenue: string | null;
  biggest_challenge: string | null;
  google_business_url: string | null;
  google_rating: number | null;
  google_review_count: number | null;
  plan: string;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  trial_ends_at: string | null;
  onboarding_complete: boolean | null;
  created_at: string;
  logo_url: string | null;
  abn: string | null;
  website: string | null;
  is_active: boolean | null;
  subscription_status: string | null;
  data_source: string | null;
  square_connected: boolean | null;
  pos_enabled: boolean | null;
  business_model: string | null;
  /** IANA zone, e.g. Australia/Melbourne. Null means Melbourne (lib/date-au DEFAULT_TZ). */
  timezone?: string | null;
}

interface BusinessContextType {
  business: Business | null;
  allBusinesses: Business[];
  loading: boolean;
  effectivePlan: Plan;
  hasFlag: (flagKey: string) => boolean;
  trialEndingSoon: boolean;
  switchBusiness: (id: string) => Promise<void>;
  refreshBusiness: () => Promise<void>;
  refreshAllBusinesses: () => Promise<void>;
}

const BusinessContext = createContext<BusinessContextType>({
  business: null,
  allBusinesses: [],
  loading: true,
  effectivePlan: 'starter',
  hasFlag: () => false,
  trialEndingSoon: false,
  switchBusiness: async () => {},
  refreshBusiness: async () => {},
  refreshAllBusinesses: async () => {},
});

export function BusinessProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [business, setBusiness] = useState<Business | null>(null);
  const [allBusinesses, setAllBusinesses] = useState<Business[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchBusinessesOf = useCallback(async (userId: string): Promise<Business[]> => {
    const { data, error } = await supabase
      .from('businesses')
      .select('*')
      .eq('user_id', userId)
      .or('is_active.eq.true,is_active.is.null')
      .order('created_at', { ascending: true });
    if (error) {
      console.error('Error fetching businesses:', error);
      return [];
    }
    return data || [];
  }, []);

  const fetchAllBusinesses = useCallback(async (): Promise<Business[]> => {
    const { data: { user } } = await supabase.auth.getUser();
    return user ? fetchBusinessesOf(user.id) : [];
  }, [fetchBusinessesOf]);

  const loadBusinesses = useCallback(async () => {
    setLoading(true);
    try {
      // SPEED-1 — the whole dashboard waits for this. It was four calls in a row (user, businesses, the
      // same user again, active business); the user is read once and the other two go together.
      const { data: { user } } = await supabase.auth.getUser();
      const [businesses, active] = await Promise.all([
        user ? fetchBusinessesOf(user.id) : Promise.resolve<Business[]>([]),
        user
          ? supabase.from('user_active_business').select('business_id').eq('user_id', user.id).maybeSingle()
          : Promise.resolve(null),
      ]);
      setAllBusinesses(businesses);
      if (businesses.length === 0) { setBusiness(null); setLoading(false); return; }

      // ── Reconcile: DB is source of truth ──
      let activeId: string | null = null;
      if (user) {
        const dbActive = active?.data;
        if (dbActive?.business_id && businesses.some(b => b.id === dbActive.business_id)) {
          activeId = dbActive.business_id;
        }
      }
      // If DB has no active or active doesn't exist in user's businesses, fall back
      if (!activeId) {
        const savedId = typeof window !== 'undefined' ? localStorage.getItem('aria_active_business_id') : null;
        const savedExists = savedId && businesses.some(b => b.id === savedId);
        activeId = savedExists ? savedId : businesses[0].id;
        // Persist this fallback so future loads agree
        if (user) {
          await supabase.from('user_active_business').upsert(
            { user_id: user.id, business_id: activeId, updated_at: new Date().toISOString() },
            { onConflict: 'user_id' }
          );
        }
      }
      const activeBusiness = businesses.find(b => b.id === activeId) || businesses[0];
      setBusiness(activeBusiness);
      if (typeof window !== 'undefined') {
        localStorage.setItem('aria_active_business_id', activeBusiness.id);
      }
    } catch (err) {
      console.error('BusinessProvider error:', err);
    } finally {
      setLoading(false);
    }
  }, [fetchBusinessesOf]);

  useEffect(() => {
    loadBusinesses();
  }, [loadBusinesses]);

  const switchBusiness = useCallback(async (id: string) => {
    const target = allBusinesses.find(b => b.id === id);
    if (!target) return;
    const previousId = business?.id;
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    // DB FIRST — single source of truth
    const { error } = await supabase.from('user_active_business').upsert(
      { user_id: user.id, business_id: id, updated_at: new Date().toISOString() },
      { onConflict: 'user_id' }
    );
    if (error) {
      console.error('switchBusiness DB upsert failed:', error);
      return; // do NOT update local state if DB failed
    }
    // Only after DB success: update local state + localStorage
    setBusiness(target);
    if (typeof window !== 'undefined') {
      localStorage.setItem('aria_active_business_id', id);
      // Clear cart so it doesn't bleed into the new business
      sessionStorage.removeItem('aria_pos_cart_v1');
      // Broadcast — all listeners (terminal, product list) reset
      window.dispatchEvent(new CustomEvent('aria:business-changed', {
        detail: { previousId, newId: id }
      }));
    }
  }, [allBusinesses, business?.id]);

  // M23 — the business was switched in another tab. The server answers for the new one from that moment, so this tab
  // would show the old name over the new figures, and save into the wrong business. It follows. Not on the till: a sale
  // may be on it, and it keeps its own business.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== 'aria_active_business_id' || !e.newValue || e.newValue === business?.id || window.location.pathname.startsWith('/pos')) return;
      const target = allBusinesses.find(b => b.id === e.newValue);
      if (target) { setBusiness(target); router.refresh(); } // the parts the server drew are the old business's too
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [allBusinesses, business?.id, router]);

  const refreshBusiness = useCallback(async () => {
    if (!business) return;
    const { data } = await supabase.from('businesses').select('*').eq('id', business.id).single();
    if (data) setBusiness(data);
  }, [business]);

  const refreshAllBusinesses = useCallback(async () => {
    const businesses = await fetchAllBusinesses();
    setAllBusinesses(businesses);
  }, [fetchAllBusinesses]);

  // SS — effective plan + flag access for client gating (server still enforces).
  const effectivePlan: Plan = getEffectivePlan(business ?? undefined);
  const hasFlag = useCallback(
    (flagKey: string) => (PLAN_FEATURES[effectivePlan] ?? []).includes(flagKey),
    [effectivePlan]
  );
  const trialEndingSoon = calcTrialEndingSoon(business ?? undefined);

  return (
    <BusinessContext.Provider value={{
      business, allBusinesses, loading,
      effectivePlan, hasFlag, trialEndingSoon,
      switchBusiness, refreshBusiness, refreshAllBusinesses,
    }}>
      <QueryProvider businessId={business?.id ?? null}>{children}</QueryProvider>
    </BusinessContext.Provider>
  );
}

/** SS — convenience hooks for client gating. */
export function useEffectivePlan(): Plan {
  return useContext(BusinessContext).effectivePlan;
}
export function useFeatureFlag(flagKey: string): boolean {
  return useContext(BusinessContext).hasFlag(flagKey);
}

export function useBusiness(): Business | null {
  return useContext(BusinessContext).business;
}

export function useBusinessContext(): BusinessContextType {
  return useContext(BusinessContext);
}