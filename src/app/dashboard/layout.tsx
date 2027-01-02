import '@/styles/look-next.css';
import { redirect } from 'next/navigation';
import dynamic from 'next/dynamic';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { BusinessProvider } from '@/components/providers/BusinessProvider';
import { DashboardShell } from '@/components/dashboard/DashboardShell';
import { DailyBriefingModal } from '@/components/dashboard/DailyBriefingModal';
import AriaBrainPanel from '@/components/aria/AriaBrainPanel';
import AnnouncementBanner from '@/components/dashboard/AnnouncementBanner';
import ApiErrorToaster from '@/components/dashboard/ApiErrorToaster';
import HowItWorks from '@/components/help/HowItWorks';
import UndoBar from '@/components/ui/UndoBar';
import InstallPrompt from '@/components/InstallPrompt';
import { PhoneHomeBar } from '@/components/owner-phone/PhoneHomeBar';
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

  // SPEED-1 — the two reads below are independent, so they are sent together; each result is still
  // judged in its own block, exactly as before.
  const statusQ = Promise.resolve(supabase
    .from('businesses')
    .select('access_status')
    .eq('user_id', user.id)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle());
  const announcementQ = Promise.resolve(supabase
    .from('announcements')
    .select('*')
    .eq('is_active', true)
    .or('expires_at.is.null,expires_at.gt.' + new Date().toISOString())
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle());
  announcementQ.catch(() => { /* awaited in its own try below */ });

  // Access guard: pending_review and rejected businesses cannot enter the dashboard
  try {
    const { data: bizStatus } = await statusQ;
    if (bizStatus?.access_status === 'pending_review' || bizStatus?.access_status === 'rejected') {
      redirect('/onboarding/holding');
    }
  } catch { /* allow through if query fails */ }

  // Fetch active announcement (plan check is done client-side via BusinessProvider)
  let announcement: any = null;
  try {
    const { data } = await announcementQ;
    announcement = data;
  } catch { /* table may not exist yet */ }

  return (
    <BusinessProvider>
      {announcement && <AnnouncementBanner announcement={announcement as any} />}
      <DashboardShell><HowItWorks />{children}</DashboardShell>
      <DailyBriefingModal />
      <AriaBrainPanel />
      <ApiErrorToaster />
      <UndoBar />
      <WarmupPinger />
      <SignInWatchBeacon />
      <InstallPrompt />
      <SpotlightTour />
      <PhoneHomeBar />
    </BusinessProvider>
  );
}