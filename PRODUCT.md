# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- Primary audience: Global English- and Chinese-speaking retail and advanced individual stock investors using a public, subscription-based AI equity research SaaS across US, Hong Kong, and China A-share markets.
- Internal/operator role: Admins who manage usage, runtime AI model settings, the admin dashboard (`/admin`), and the admin-gated market gainer leaderboard.

## Product Purpose

Trade Alpha (`tradealpha.cc`) helps individual and advanced investors conduct structured, AI-assisted equity research across US, Hong Kong, and China A-share markets. Users can run multi-step single-company analyses, follow up on prior reports over time, batch-process watchlists in the background, compare companies side by side, review historical investment conclusions with post-analysis return and win-rate tracking, and monitor institutional 13F holdings.

## Positioning

Exploratory (undecided): The core long-term differentiating positioning is still being validated and is not yet finalized. Today the product combines multi-step structured AI research grounded in real filing and market sources (SEC EDGAR, CNINFO, financial feeds), cross-market coverage (US, Hong Kong, A-shares), batch queues, cross-company comparisons, post-analysis return/win-rate tracking, and 13F institutional holdings tracking.

## Operating Context

- Delivered as a bilingual (`en` / `cn`) web application at `tradealpha.cc` with persistent language selection.
- Requires authentication via Supabase Auth (Google OAuth or email verification code), with metered usage limits and PayPal Pro subscription upgrades.
- Core user workflows:
  - **Single-company deep research**: Search by company name or ticker -> multi-step AI research workflow (company disambiguation, question generation, evidence-backed answering, thesis synthesis, final rating) -> follow-up analyses and baseline report comparison.
  - **Batch analysis queue**: Submit multiple tickers across US, HK, and A-share markets for asynchronous background worker processing and later review.
  - **Cross-company comparison**: Run and revisit structured multi-company comparison sessions.
  - **Conclusions catalog**: Browse completed analyses grouped by conclusion (`Strong Buy`, `Buy`, `Overweight`, `Hold`, `Sell / Reduce`), inspect cumulative returns since analysis and win rates, and export TXT reports.
  - **13F tracker**: Track institutional 13F holdings.
  - **History & feedback**: Reopen saved single and comparison analyses from the history sidebar and submit structured feedback.

## Capabilities and Constraints

- Existing runnable web application: React 18, Vite, Tailwind CSS, ECharts, Express API server, Prisma ORM, Supabase Auth, PayPal subscriptions, and Vertex AI / Gemini models.
- Market coverage: US, Hong Kong, and China A-share equities.
- Bilingual parity: User-facing flows must continue supporting both English (`en`) and Simplified Chinese (`cn`).
- Role and tier boundaries: Respect free vs. Pro subscription quotas and keep admin capabilities (`/admin`, gainer leaderboard, runtime model settings) restricted to admins.
- Explicitly undecided product facts:
  - Final core differentiating positioning (still in exploratory stage).
  - Desktop-first information density vs. full mobile-first parity priority.
  - Specific accessibility standard or legal/compliance copy beyond strict factual accuracy.

## Brand Commitments

- Brand name: `Trade Alpha` (`tradealpha.cc`).
- Product subtitles: `Intelligent Stock Agent` (English) / `智能股票投研助手` (Chinese).
- Existing brand mark implementation: typographic wordmark in `components/BrandMark.tsx` (no external image logo assets committed).

## Evidence on Hand

- Real data integrations in repository: SEC EDGAR (`services/edgar.ts`), CNINFO (`services/cninfo.ts`), financial/market data (`services/finance.ts`), post-analysis cumulative return and win-rate tracking (`hooks/useCatalogCumulativeReturns.ts`, `components/ReturnTrackingPanel.tsx`), and 13F tracker data (`hooks/useThirteenFTracker.ts`).
- Absences future work must not fabricate: customer testimonials, user counts, press mentions, third-party awards, audited trading track records, or guaranteed investment return claims.

## Product Principles

- Ground research views in verifiable filing and market data; never fabricate metrics, returns, or social proof.
- Treat English and Chinese workflows across US, Hong Kong, and A-share markets as first-class experiences.
- Keep investment research auditable over time through saved history, follow-up timelines, and post-analysis return tracking.
- Enforce clear boundaries between free tiers, paid Pro subscriptions, and admin-only tools.
