/** @type {import('next').NextConfig} */
// cache-bust: 2026-05-21T03:09:13.930953
import { withSentryConfig } from '@sentry/nextjs'
import { withWorkflow } from 'workflow/next'

// MONITOR-1 — same value generateBuildId() below already computes per build,
// captured once here so it can ALSO be inlined into the client bundle as
// NEXT_PUBLIC_BUILD_ID (read by the hydration beacon) and read server-side
// by the root layout's <meta name="aria-build"> tag (read by the silent-
// blank synthetic check, no JS execution required). Same source of truth,
// two consumers — not a second build-id mechanism.
const BUILD_ID = `build-${Date.now()}`
process.env.NEXT_PUBLIC_BUILD_ID = BUILD_ID

// TEAM-8 — the very first open of the staff app's Home, on a phone the app's worker does not look after yet, is answered with the person's next shift already in the page
// (src/lib/staff/first-path.ts). Only a browser opening the page itself asks for a "document". Moving about in the app does not, and nor does anything that goes through a worker: that
// matters, because a worker from before this (26 Dec 2026) keeps every page it carries, and must never be handed one with somebody's shifts in it. Measured with that very worker in
// Chromium, Firefox and WebKit. Second barrier: the answer says "Vary: *", which no worker can keep (app/staff-first-answer/send). A browser that does not say what it is opening
// (iPhones before 16.4) gets the plain page.
const FIRST_OPEN = { source: '/staff/portal', has: [{ type: 'header', key: 'sec-fetch-dest', value: 'document' }], missing: [{ type: 'cookie', key: 'aria-staff-app' }, { type: 'query', key: 'plain' }] }

const nextConfig = {
  // M23 — only for counting requests on the test bench (scripts/phone-pass/rq-flow.mjs): never set in Vercel.
  ...(process.env.RQ_NO_STRICT === '1' ? { reactStrictMode: false } : {}),
  // Prevent Node.js-only @huggingface/transformers modules from being bundled
  // in browser chunks (including the kokoro-js Web Worker bundle).
  webpack: (config, { dev, isServer }) => {
    // BUILD-MEM-3 — Next's own advice for builds that run out of memory (nextjs.org/docs, Memory usage): do not write webpack's cache to
    // disk. Packing it held several GB outside the heap at the end of the compile, and a branch with many changed files was killed on
    // Vercel's 16 GB machine on 1 Jan 2027. `next dev` keeps its cache.
    if (config.cache && !dev) config.cache = Object.freeze({ type: 'memory' })
    if (!isServer) {
      // Prevent Node.js-only modules from being bundled in browser chunks
      config.resolve.alias = {
        ...config.resolve.alias,
        'sharp$': false,
        'onnxruntime-node$': false,
      }
    } else {
      // onnxruntime-node is also not needed server-side (we use WASM transforms client-side)
      config.resolve.alias = {
        ...config.resolve.alias,
        'onnxruntime-node$': false,
      }
    }
    // Preserve ESM import.meta semantics for packages like @imgly/background-removal
    // that ship .mjs bundles using import.meta (which Terser rejects in non-module mode)
    config.module.rules.push({
      test: /\.mjs$/,
      include: /node_modules/,
      type: 'javascript/esm',
    })
    return config
  },
  generateBuildId: async () => {
    // Force unique build ID every deployment so Vercel never restores stale CSS cache.
    // Same value as NEXT_PUBLIC_BUILD_ID above (MONITOR-1) — captured once at module
    // load, not recomputed here, so both stay identical.
    return BUILD_ID
  },
  productionBrowserSourceMaps: false,
  experimental: {
    // M29 — src/instrumentation.ts must run on every build, not only on one with a Sentry token: it hides personal details from AI requests.
    instrumentationHook: true,
    workerThreads: false,
    cpus: 2,
    // BUILD-MEM-1 — compile in a worker that exits, so its memory is freed before the
    // lint + type-check stage starts. Next 14 only auto-enables this when there is no
    // custom `webpack` config, and this file has one. See docs/aria/RUN-BUILD-MEM-1.md.
    webpackBuildWorker: true,
    serverComponentsExternalPackages: [
      'mongoose',
      'remotion',
      '@remotion/bundler',
      '@remotion/renderer',
      '@remotion/vercel',
      '@vercel/sandbox',
      '@sparticuz/chromium',
      'puppeteer-core',
      'sharp',
      'ffmpeg-static',
      // M24 — withWorkflow() asks for these three under Next 15's name for this list (`serverExternalPackages`), which Next 14 ignores.
      // Bundled, @vercel/oidc's config reader throws at import and the build fails, so they are named here as well.
      '@vercel/oidc',
      '@vercel/cli-auth',
      '@napi-rs/keyring',
    ],
    serverSourceMaps: false,
    // BUILD-MEM-3 — spare lever: ARIA_SERVER_MINIFY=0 leaves server code unminified, 1.2 GB less at the peak (7.9 against 9.1 GB, measured). Off unless set.
    ...(process.env.ARIA_SERVER_MINIFY === '0' ? { serverMinification: false } : {}),
    outputFileTracingExcludes: {
      '*': [
        './node_modules/puppeteer/**',
        './node_modules/chromium/**',
        './node_modules/@aws-sdk/**',
        './node_modules/canvas/**',
        './node_modules/three/**/*',
        './node_modules/fluent-ffmpeg/**/*',
        './node_modules/@xenova/**/*',
        './node_modules/onnxruntime-node/**/*',
      ],
    },
    outputFileTracingIncludes: {
      '/api/reels/render': ['./src/remotion/**/*'],
      '/api/aria/deliverable-pdf': ['./node_modules/@sparticuz/chromium/bin/**'],
      // PARITY-7 — the size renderer and the reel video need Chromium; the video also needs ffmpeg.
      '/api/aria/artifacts/[id]/sizes': ['./node_modules/@sparticuz/chromium/bin/**'],
      // BROKEN-WRITES-1 (B9) — every other route that prints a PDF in-process. The browser's compressed
      // binaries are read at run time, so the tracer never sees them: without a line here the function
      // ships without a browser. The weekly and scheduled reports RUN inside the h22 and h20 cron
      // dispatchers (lib/cron/dispatch.ts calls the handler in-process), so those need it as well.
      '/api/reports/library/run': ['./node_modules/@sparticuz/chromium/bin/**'],
      '/api/cron/weekly-report': ['./node_modules/@sparticuz/chromium/bin/**'],
      '/api/cron/send-scheduled-reports': ['./node_modules/@sparticuz/chromium/bin/**'],
      // M24 — with the durable engine they run as steps, and every step runs in the one route the queue calls.
      '/.well-known/workflow/v1/flow': ['./node_modules/@sparticuz/chromium/bin/**'],
      '/api/cron/dispatch/h20': ['./node_modules/@sparticuz/chromium/bin/**'],
      '/api/cron/dispatch/h22': ['./node_modules/@sparticuz/chromium/bin/**'],
      '/api/reports/weekly-generate': ['./node_modules/@sparticuz/chromium/bin/**'],
      '/api/invoices/send': ['./node_modules/@sparticuz/chromium/bin/**'],
      '/api/invoices/[id]/pdf': ['./node_modules/@sparticuz/chromium/bin/**'],
      '/api/wholesale/orders/[id]/generate-invoice': ['./node_modules/@sparticuz/chromium/bin/**'],
      '/api/pos/timesheets/export': ['./node_modules/@sparticuz/chromium/bin/**'],
      '/api/pos/menu-pdf': ['./node_modules/@sparticuz/chromium/bin/**'],
      // M267 — "Send again" makes the PDF once more; the page a text opens shares its file with the printer.
      '/api/scheduled-reports/sent': ['./node_modules/@sparticuz/chromium/bin/**'],
      '/api/public/report/[token]': ['./node_modules/@sparticuz/chromium/bin/**'],
      '/api/inventory/reports': ['./node_modules/@sparticuz/chromium/bin/**'],
      '/api/inventory/app/[slug]/report': ['./node_modules/@sparticuz/chromium/bin/**'],
      '/api/canopy/reports': ['./node_modules/@sparticuz/chromium/bin/**'],
      '/api/aria/artifacts/[id]/edit': ['./node_modules/@sparticuz/chromium/bin/**'],
      '/api/aria/deliverable-email': ['./node_modules/@sparticuz/chromium/bin/**'],
      '/api/aria/artifacts/[id]/video': ['./node_modules/@sparticuz/chromium/bin/**', './node_modules/ffmpeg-static/ffmpeg'],
    },
  },
  typescript: {
    ignoreBuildErrors: process.env.BENCH_BUILD === '1',
  },
  eslint: {
    ignoreDuringBuilds: process.env.BENCH_BUILD === '1',
  },
  images: {
    domains: [
      'lh3.googleusercontent.com',
      'avatars.githubusercontent.com',
      'oaidalleapiprodscus.blob.core.windows.net',
    ],
  },
  // TEAM-8 — FIRST_OPEN, above.
  async rewrites() {
    return { beforeFiles: [{ ...FIRST_OPEN, destination: '/staff-first-answer/send' }] }
  },
  async redirects() {
    return [
      { source: '/pos/closures',                    destination: '/pos/reports/closures',            permanent: false },
      { source: '/pos/void-refund',                 destination: '/pos/void',                        permanent: false },
      { source: '/pos/sales-history',               destination: '/pos/history',                     permanent: false },
      { source: '/pos/dead-stock',                  destination: '/pos/inventory/dead-stock',        permanent: false },
      { source: '/pos/stocktake/new',               destination: '/pos/inventory/stocktake/new',     permanent: false },
      { source: '/pos/mobile-scanner',              destination: '/pos/import/scan',                 permanent: false },
      { source: '/pos/customer-segments',           destination: '/pos/customers/segments',          permanent: false },
      { source: '/pos/reorder',                     destination: '/pos/agents/reorder',              permanent: false },
      // TEAM-5 — here as well as on the page: the till's PIN screen would otherwise stand in front of it.
      { source: '/pos/timesheets/roster',           destination: '/dashboard/staff/roster',          permanent: false },
      { source: '/pos/schedule',                    destination: '/pos/agents/schedule',             permanent: false },
      { source: '/pos/customer-display',            destination: '/pos/display',                     permanent: false },
      { source: '/pos/import-products',             destination: '/pos/import',                      permanent: false },
      { source: '/pos/competitor-prices',           destination: '/pos/competitors',                 permanent: false },
      { source: '/pos/settings/sale-keys',          destination: '/pos/sale-keys',                   permanent: false },
      { source: '/pos/settings/barcodes',           destination: '/pos/utilities/barcodes',          permanent: false },
      { source: '/pos/settings/migrate-data',       destination: '/pos/setup/migrate',               permanent: false },
      { source: '/pos/settings/supplier-integrations', destination: '/pos/settings/vendors',         permanent: false },
    ]
  },

  async headers() {
    return [
      {
        source: '/workers/:path*',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store' },
        ],
      },
      {
        source: '/(.*)',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: [
              "default-src 'self'",
              // Scripts: allow CDNs needed for live preview (React, Babel, Tailwind, etc.)
              "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://unpkg.com https://cdn.tailwindcss.com https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://cdn.skypack.dev https://esm.sh https://eu-assets.i.posthog.com https://us-assets.i.posthog.com https://js.stripe.com https://m.stripe.com https://m.stripe.network https://www.gstatic.com https://challenges.cloudflare.com",
              // Styles: allow inline + Google Fonts + CDNs
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.tailwindcss.com https://unpkg.com https://cdnjs.cloudflare.com",
              // Fonts
              "font-src 'self' data: https://fonts.gstatic.com https://unpkg.com https://cdnjs.cloudflare.com",
              // Images: allow everything (previews can load any image)
              "img-src 'self' data: blob: https: http:",
              // Media: blob for voice/audio, Bunny Stream + Cloudflare Stream for Go Live/reels
              "media-src 'self' blob: https://*.supabase.co https://nxfzippunqvqsvkmwtjv.supabase.co https://*.public.blob.vercel-storage.com https://*.b-cdn.net https://*.cloudflarestream.com https://videodelivery.net https://d8j0ntlcm91z4.cloudfront.net https://*.cloudfront.net https://v3.fal.media https://v3b.fal.media",
              // API connections — Bunny/CF Stream for Go Live; Upstash for Redis; external AI/payment APIs are server-side
              // *.cloudfront.net added for Three.js GLB fetch (already trusted in media-src)
              "connect-src 'self' blob: https://www.googleapis.com https://*.supabase.co wss://*.supabase.co https://api.stripe.com https://js.stripe.com https://*.sentry.io https://*.ingest.sentry.io https://*.ingest.us.sentry.io https://*.ingest.de.sentry.io https://eu.i.posthog.com https://us.i.posthog.com https://eu-assets.i.posthog.com https://us-assets.i.posthog.com https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://unpkg.com https://raw.githubusercontent.com https://www.gstatic.com https://*.public.blob.vercel-storage.com https://*.b-cdn.net https://*.cloudflarestream.com https://videodelivery.net https://video.bunnycdn.com https://*.upstash.io https://api.higgsfield.ai https://queue.fal.run https://v3.fal.media https://v3b.fal.media https://huggingface.co https://*.huggingface.co https://*.hf.co https://cdn.img.ly https://*.cloudfront.net",
              // Frames: allow blob + data + any origin for srcdoc previews (Turnstile's widget
              // iframe is already covered by the https: wildcard below; listed explicitly too so
              // it doesn't silently break if that wildcard is ever tightened)
              "frame-src 'self' blob: data: https://challenges.cloudflare.com https: http:",
              // Workers
              "worker-src 'self' blob:",
              "child-src 'self' blob: data:",
            ].join('; '),
          },
          // SEC-H2: the remaining security headers, applied GLOBALLY here (the CSP above already is).
          // They previously lived only in middleware, whose matcher covers ~15 paths, so most routes
          // (most /pos/*, /community/*, public business pages, staff portal, nearly all /api/*) were
          // missing them. next.config headers() on /(.*) covers every route. Values match middleware.
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
          { key: 'X-Frame-Options', value: 'DENY' }, // clickjacking; the one exception is Canopy's own windows, below
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          // camera=(self) keeps POS barcode scanning (getUserMedia) working on same-origin pages.
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=(self)' },
        ],
      },      // CANOPY-OS-1 — Canopy's windows are Aria's own pages in frames. Only a frame that the browser itself says was asked
      // for by one of our own pages gets this answer; every other request is still told DENY, and no other site can frame us.
      {
        source: '/(.*)',
        has: [{ type: 'header', key: 'sec-fetch-dest', value: 'iframe' }, { type: 'header', key: 'sec-fetch-site', value: 'same-origin' }],
        headers: [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }],
      },
    ]
  },
}

const sentryOptions = {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: true,
  widenClientFileUpload: false,
  tunnelRoute: '/monitoring',
  hideSourceMaps: true,
  disableLogger: true,
  sourcemaps: { ignore: ['**/.well-known/**'] }, // M24 — the generated workflow route is not ours to debug
}

// M24 — Vercel Workflows (docs/aria/DURABLE-ENGINE-DECISION.md). This compiles the 'use workflow' / 'use step' files and writes the
// route the queue calls into src/app/.well-known/workflow (ignored by git, made again on every build). It sits INSIDE Sentry's wrap.
// It also sets three keys Next 14 does not know and would warn about; what they ask for is already above.
const workflowConfig = withWorkflow(nextConfig)
const withDurable = async (phase, ctx) => {
  const { serverExternalPackages: _ext, turbopack: _turbo, compiler, ...config } = await workflowConfig(phase, ctx)
  const { runAfterProductionCompile: _after, ...rest } = compiler ?? {}
  return Object.keys(rest).length ? { ...config, compiler: rest } : config
}

// Only wrap with Sentry when the auth token is present (i.e. on Vercel).
// Local builds skip withSentryConfig to avoid source-map upload failures.
export default process.env.SENTRY_AUTH_TOKEN
  ? withSentryConfig(withDurable, sentryOptions)
  : withDurable
// build-cache-bust-css-fix
