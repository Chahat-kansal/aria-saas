import { redirect } from 'next/navigation';
import dynamic from 'next/dynamic';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { BusinessProvider } from '@/components/providers/BusinessProvider';
import { DashboardShell } from '@/components/dashboard/DashboardShell';
import { DailyBriefingModal } from '@/components/dashboard/DailyBriefingModal';
import AriaBrainPanel from '@/components/aria/AriaBrainPanel';
import AnnouncementBanner from '@/components/dashboard/AnnouncementBanner';
import ApiErrorToaster from '@/components/dashboard/ApiErrorToaster';
import InstallPrompt from '@/components/InstallPrompt';
import type { Metadata } from 'next';
import { PAGE_TITLES } from '@/lib/ui/page-titles';

// FIX-SWEEP-B — the dashboard home's tab title; each section's own layout.tsx overrides it (page-titles.ts).
export const metadata: Metadata = { title: PAGE_TITLES['/dashboard'] };

const WarmupPinger = dynamic(() => import('@/components/dashboard/WarmupPinger'), { ssr: false })
// SCAM-3 — new-device / new-region sign-in watch for the owner (watch-and-warn only).
const SignInWatchBeacon = dynamic(() => import('@/components/dashboard/SignInWatchBeacon'), { ssr: false })

// CX-LEAK-1 — moved from root layout.tsx, which also wraps the customer-facing
// /[slug] CX app and leaked the owner's tour onto customer pages. Mounted here
// (and in pos/layout.tsx, the other owner surface with tour anchors) instead —
// both layouts already gate on supabase.auth.getUser() above.
const SpotlightTour = dynamic(
  () => import('@/components/SpotlightTour').then(m => ({ default: m.SpotlightTour })),
  { ssr: false },
)

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const supabase = createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  // Access guard: pending_review and rejected businesses cannot enter the dashboard
  try {
    const { data: bizStatus } = await supabase
      .from('businesses')
      .select('access_status')
      .eq('user_id', user.id)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();
    if (bizStatus?.access_status === 'pending_review' || bizStatus?.access_status === 'rejected') {
      redirect('/onboarding/holding');
    }
  } catch { /* allow through if query fails */ }

  // Fetch active announcement (plan check is done client-side via BusinessProvider)
  let announcement: any = null;
  try {
    const { data } = await supabase
      .from('announcements')
      .select('*')
      .eq('is_active', true)
      .or('expires_at.is.null,expires_at.gt.' + new Date().toISOString())
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    announcement = data;
  } catch { /* table may not exist yet */ }

  return (
    <BusinessProvider>
      {announcement && <AnnouncementBanner announcement={announcement as any} />}
      <DashboardShell>{children}</DashboardShell>
      <DailyBriefingModal />
      <AriaBrainPanel />
      <ApiErrorToaster />
      <WarmupPinger />
      <SignInWatchBeacon />
      <InstallPrompt />
      <SpotlightTour />
    </BusinessProvider>
  );
}