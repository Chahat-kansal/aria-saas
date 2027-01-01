export const dynamic = 'force-dynamic'
/**
 * TEAM-3 — a business's open jobs, at one address for the window, the receipt and a link. Not found unless the owner has
 * switched hiring on. Each job carries the search engines' own job markup, so it can be found without paying a job board.
 */
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { customerPageMetadata } from '@/lib/public/metadata'
import { publicJobs, type HiringBusiness } from '@/lib/staff/hiring-store'
import type { Job } from '@/lib/staff/hiring'
import { JobsClient } from './JobsClient'

type P = { params: Promise<{ slug: string }> | { slug: string } }
export async function generateMetadata({ params }: P): Promise<Metadata> {
  const d = await publicJobs(decodeURIComponent((await params).slug))
  if (!d) return customerPageMetadata({ title: 'Jobs', description: 'There are no jobs at this address.', noindex: true })
  return customerPageMetadata({ title: 'Jobs at ' + d.business.name, description: d.jobs.length ? `${d.jobs.map(j => j.title).join(', ')}. Apply on your phone.` : `${d.business.name} is not hiring right now.`, path: '/jobs/' + d.business.slug, image: d.business.logo_url, shop: d.business.slug, siteName: d.business.name })
}
const TYPE = { casual: 'PART_TIME', part_time: 'PART_TIME', full_time: 'FULL_TIME' }
/** Only what is known goes in. No street or suburb on file means no markup, because a job with no place is not accepted. */
function markup(b: HiringBusiness, j: Job) {
  if (!b.address.suburb && !b.address.street) return null
  return JSON.stringify({
    '@context': 'https://schema.org/', '@type': 'JobPosting', title: j.title, description: j.about || j.title, datePosted: j.created_at.slice(0, 10), employmentType: TYPE[j.kind], directApply: true,
    hiringOrganization: { '@type': 'Organization', name: b.name },
    jobLocation: { '@type': 'Place', address: { '@type': 'PostalAddress', addressCountry: 'AU', ...(b.address.street ? { streetAddress: b.address.street } : {}), ...(b.address.suburb ? { addressLocality: b.address.suburb } : {}), ...(b.address.state ? { addressRegion: b.address.state } : {}), ...(b.address.postcode ? { postalCode: b.address.postcode } : {}) } },
    ...(j.pay_from_cents ? { baseSalary: { '@type': 'MonetaryAmount', currency: 'AUD', value: { '@type': 'QuantitativeValue', unitText: 'HOUR', minValue: j.pay_from_cents / 100, maxValue: (j.pay_to_cents ?? j.pay_from_cents) / 100 } } } : {}),
  }).replace(/</g, '\\u003c')
}
export default async function JobsPage({ params }: P) {
  const d = await publicJobs(decodeURIComponent((await params).slug))
  if (!d) notFound()
  // What the owner is looking for is shown to the applicant: they are judged on nothing they cannot see.
  return <>
    {d.jobs.map(j => { const m = markup(d.business, j); return m ? <script key={j.id} type="application/ld+json" dangerouslySetInnerHTML={{ __html: m }} /> : null })}
    <JobsClient slug={d.business.slug} business={d.business.name} suburb={d.business.address.suburb} jobs={d.jobs} aiOn={d.ai_on} />
  </>
}
