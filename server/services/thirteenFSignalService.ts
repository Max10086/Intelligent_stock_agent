import fs from 'fs';
import path from 'path';
import { prisma } from '../db.js';
import type {
  ThirteenFConvictionHolding,
  ThirteenFHoldingsResponse,
  ThirteenFInstitutionProfile,
  ThirteenFPositionChange,
  ThirteenFPositionChangeCategory,
  ThirteenFPositionChangesResponse,
  ThirteenFQuarterId,
  ThirteenFReplicabilityBreakdown,
  ThirteenFReplicabilityTier,
  ThirteenFSignalInstitutionRef,
  ThirteenFSignalsResponse,
  ThirteenFSmartSignal,
  ThirteenFTickerLookupResponse,
} from '../../types/thirteenF.js';
import { getChanges, getHoldings } from './thirteenFService.js';
import {
  getRecentCachedBundlesForCik,
  getRecentCachedBundlesForTicker,
} from './thirteenFCacheService.js';
import type { ThirteenFEdgarRawBundle } from '../lib/thirteenFEdgarClient.js';
import {
  fetchHistoricalCloseMapByDate,
  fetchUsQuoteMap,
  inferThirteenFReferencePrice,
} from './thirteenFQuoteService.js';
import { computeChangeCounts } from '../../utils/thirteenFFormat.js';
import { getInstitutionByCik } from './thirteenFMockData.js';
import {
  normalizeInstitutionCik,
  resolveInstitutionCik,
} from '../../utils/thirteenFInstitutionSearch.js';
import type {
  FeaturedScanBucket,
  FeaturedScanBuyerRef,
  FeaturedScanItem,
  FeaturedScanResponse,
} from '../../types/quantAsymmetry.js';
import { assessTickersQuantAsymmetryBatch } from './quantAsymmetryService.js';

const FEATURED_SCAN_CACHE_PATH = path.resolve(
  process.cwd(),
  'server/data/featuredScanCache.json'
);

const SIGNAL_CACHE_TTL_MS = 30 * 60 * 1000;
const BUNDLE_MEM_CACHE_TTL_MS = 10 * 60 * 1000;
const BUNDLE_NEGATIVE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const YAHOO_429_COOLDOWN_MS = 30 * 60 * 1000;
const QUOTE_TIMEOUT_MS = 4500;
const BUNDLE_CONCURRENCY = 10;
const MAX_SCAN_INSTITUTIONS = 200;
const signalsCache = new Map<string, { data: ThirteenFSignalsResponse; cachedAt: number }>();
const profileCache = new Map<string, { data: ThirteenFInstitutionProfile; cachedAt: number }>();
const bundleMemCache = new Map<string, { data: InstitutionQuarterBundle; cachedAt: number }>();
const bundleNegativeCache = new Map<string, { cachedAt: number; reason: string }>();
const inflightBundleLoads = new Map<string, Promise<InstitutionQuarterBundle | null>>();
let yahooSplitCooldownUntil = 0;

const runWithConcurrency = async <T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> => {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const idx = nextIndex++;
      results[idx] = await worker(items[idx]!);
    }
  });
  await Promise.all(runners);
  return results;
};

const fetchUsQuoteMapWithTimeout = async (
  tickers: string[],
  timeoutMs = QUOTE_TIMEOUT_MS
): Promise<Map<string, { price: number; status: 'ok' | 'missing' }>> => {
  if (tickers.length === 0) return new Map();
  try {
    return await Promise.race([
      fetchUsQuoteMap(tickers),
      new Promise<Map<string, { price: number; status: 'ok' | 'missing' }>>(resolve =>
        setTimeout(() => resolve(new Map()), timeoutMs)
      ),
    ]);
  } catch {
    return new Map();
  }
};

const rawBundleToHoldingsResponse = (raw: ThirteenFEdgarRawBundle): ThirteenFHoldingsResponse => ({
  summary: raw.summary,
  holdings: raw.holdings,
  distribution: raw.distribution,
  availableQuarters: raw.availableQuarters,
});

const rawBundleToChangesResponse = (
  raw: ThirteenFEdgarRawBundle
): ThirteenFPositionChangesResponse => ({
  cik: raw.summary.cik,
  institutionName: raw.summary.institutionName,
  quarter: raw.summary.quarter,
  priorQuarter: raw.priorQuarter,
  filingDate: raw.summary.filingDate,
  reportDate: raw.summary.reportDate,
  changes: raw.changes,
  counts: computeChangeCounts(raw.changes),
  availableQuarters: raw.availableQuarters,
});

const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, value));

const round1 = (value: number): number => Math.round(value * 10) / 10;

const normalizeTicker = (ticker: string): string => ticker.trim().toUpperCase();

const displayInstitutionName = (cik: string, fallback: string): string => {
  const norm = normalizeInstitutionCik(cik);
  const resolved = resolveInstitutionCik(cik);
  return (
    getInstitutionByCik(norm)?.shortName ??
    getInstitutionByCik(resolved)?.shortName ??
    fallback
  );
};

/** Score conviction (0-100) from portfolio weight, streak/new intensity, overweight ratio, and resonance. */
export const computeConvictionScore = (params: {
  portfolioWeightPct: number;
  holdingCount: number;
  action: ThirteenFPositionChangeCategory | 'HOLD';
  consecutiveAddQuarters: number;
  sharesDeltaPct: number | null;
  consensusInstitutionCount: number;
  has13dFiling?: boolean;
}): number => {
  const {
    portfolioWeightPct,
    holdingCount,
    action,
    consecutiveAddQuarters,
    sharesDeltaPct,
    consensusInstitutionCount,
    has13dFiling = false,
  } = params;

  // 1. Portfolio weight (40%)
  const weightSub = clamp((portfolioWeightPct / 8) * 100, 12, 100);

  // 2. Action intensity & streak (30%)
  let actionSub = 45;
  if (action === 'NEW') {
    actionSub = clamp(55 + portfolioWeightPct * 12, 55, 100);
  } else if (action === 'ADD') {
    const streakBonus = Math.min(consecutiveAddQuarters, 4) * 14;
    const deltaBonus = sharesDeltaPct != null ? clamp(sharesDeltaPct * 0.5, 0, 28) : 10;
    actionSub = clamp(45 + streakBonus + deltaBonus, 50, 100);
  } else if (action === 'REDUCE') {
    actionSub = 25;
  } else if (action === 'CLEAR') {
    actionSub = 15;
  }

  // 3. Overweight vs institution mean (15%)
  const meanWeight = holdingCount > 0 ? 100 / holdingCount : 2;
  const overweightRatio = meanWeight > 0 ? portfolioWeightPct / meanWeight : 1;
  const overweightSub = clamp((overweightRatio / 3) * 100, 20, 100);

  // 4. Resonance & 13D boost (15%)
  const consensusSub =
    has13dFiling
      ? 100
      : consensusInstitutionCount >= 3
        ? 95
        : consensusInstitutionCount === 2
          ? 75
          : 40;

  return Math.round(
    clamp(
      weightSub * 0.4 + actionSub * 0.3 + overweightSub * 0.15 + consensusSub * 0.15,
      10,
      99
    )
  );
};

/** Score replicability (0-100) weighted 45% on price vs estimated institutional cost with deep-drawdown guard. */
export const computeReplicabilityScore = (params: {
  action: ThirteenFPositionChangeCategory | 'HOLD';
  estimatedCostUsd: number | null;
  currentPriceUsd: number | null;
  filingAnchorPriceUsd: number | null;
  institutionAvgHoldQuarters: number;
  institutionTurnoverPct: number;
  marketValueUsd: number;
}): ThirteenFReplicabilityBreakdown => {
  const {
    action,
    estimatedCostUsd,
    currentPriceUsd,
    filingAnchorPriceUsd,
    institutionAvgHoldQuarters,
    institutionTurnoverPct,
    marketValueUsd,
  } = params;

  const priceVsCostPct =
    estimatedCostUsd && currentPriceUsd && estimatedCostUsd > 0
      ? round1(((currentPriceUsd - estimatedCostUsd) / estimatedCostUsd) * 100)
      : null;

  const returnSinceFilingPct =
    filingAnchorPriceUsd && currentPriceUsd && filingAnchorPriceUsd > 0
      ? round1(((currentPriceUsd - filingAnchorPriceUsd) / filingAnchorPriceUsd) * 100)
      : null;

  const deepDrawdownWarning = priceVsCostPct != null && priceVsCostPct < -25;

  if (action === 'CLEAR') {
    return {
      score: 15,
      tier: 'EXPIRED_OR_EXIT',
      estimatedCostUsd,
      currentPriceUsd,
      filingAnchorPriceUsd,
      priceVsCostPct,
      returnSinceFilingPct,
      deepDrawdownWarning: false,
      institutionAvgHoldQuarters,
      institutionTurnoverPct,
      costScore: 0,
      filingReturnScore: 0,
      holdCycleScore: 0,
      liquidityScore: 0,
    };
  }

  // Factor A: Price vs estimated cost (45%)
  let costScore = 65;
  if (priceVsCostPct != null) {
    if (priceVsCostPct >= -12 && priceVsCostPct <= 5) {
      costScore = 96;
    } else if (priceVsCostPct > 5 && priceVsCostPct <= 15) {
      costScore = Math.round(90 - ((priceVsCostPct - 5) / 10) * 20);
    } else if (priceVsCostPct > 15 && priceVsCostPct <= 30) {
      costScore = Math.round(69 - ((priceVsCostPct - 15) / 15) * 30);
    } else if (priceVsCostPct > 30) {
      costScore = Math.round(clamp(38 - (priceVsCostPct - 30) * 0.6, 5, 38));
    } else if (priceVsCostPct >= -25 && priceVsCostPct < -12) {
      costScore = 80;
    } else {
      // Deep drawdown (< -25%): cap to warn against value traps
      costScore = 48;
    }
  }

  // Factor B: Return since filing date (25%)
  let filingReturnScore = 72;
  if (returnSinceFilingPct != null) {
    if (returnSinceFilingPct <= 5) {
      filingReturnScore = returnSinceFilingPct < -20 ? 58 : 92;
    } else if (returnSinceFilingPct <= 15) {
      filingReturnScore = Math.round(84 - ((returnSinceFilingPct - 5) / 10) * 24);
    } else {
      filingReturnScore = Math.round(clamp(55 - (returnSinceFilingPct - 15) * 1.4, 12, 55));
    }
  }

  // Factor C: Institution hold-cycle reliability (20%)
  let holdCycleScore = 72;
  if (institutionAvgHoldQuarters >= 6 && institutionTurnoverPct < 22) {
    holdCycleScore = 94;
  } else if (institutionAvgHoldQuarters >= 3.5 && institutionTurnoverPct < 38) {
    holdCycleScore = 78;
  } else if (institutionTurnoverPct >= 45) {
    holdCycleScore = 42;
  }

  // Factor D: Liquidity proxy from institutional position scale (10%)
  const liquidityScore = marketValueUsd >= 50_000_000 ? 94 : marketValueUsd >= 10_000_000 ? 84 : 72;

  let rawScore = Math.round(
    costScore * 0.45 +
      filingReturnScore * 0.25 +
      holdCycleScore * 0.2 +
      liquidityScore * 0.1
  );

  if (deepDrawdownWarning) {
    rawScore = Math.min(rawScore, 55);
  }

  const score = clamp(rawScore, 5, 98);
  const tier: ThirteenFReplicabilityTier =
    score >= 75
      ? 'IN_COST_ZONE'
      : score >= 55
        ? 'MODERATE_PREMIUM'
        : score >= 35
          ? 'STRETCHED'
          : 'EXPIRED_OR_EXIT';

  return {
    score,
    tier,
    estimatedCostUsd,
    currentPriceUsd,
    filingAnchorPriceUsd,
    priceVsCostPct,
    returnSinceFilingPct,
    deepDrawdownWarning,
    institutionAvgHoldQuarters: round1(institutionAvgHoldQuarters),
    institutionTurnoverPct: round1(institutionTurnoverPct),
    costScore,
    filingReturnScore,
    holdCycleScore,
    liquidityScore,
  };
};

interface InstitutionQuarterBundle {
  cik: string;
  name: string;
  holdings: ThirteenFHoldingsResponse;
  changes: ThirteenFPositionChangesResponse;
  recentQuarters: ThirteenFHoldingsResponse[];
  avgHoldQuarters: number;
  turnoverPct: number;
  top10ConcentrationPct: number;
}

const loadInstitutionBundle = async (
  cik: string,
  quarter?: ThirteenFQuarterId
): Promise<InstitutionQuarterBundle | null> => {
  const memKey = `${normalizeInstitutionCik(cik)}|${quarter ?? 'latest'}`;
  const memCached = bundleMemCache.get(memKey);
  if (memCached && Date.now() - memCached.cachedAt < BUNDLE_MEM_CACHE_TTL_MS) {
    return memCached.data;
  }

  const negCached = bundleNegativeCache.get(memKey);
  if (negCached && Date.now() - negCached.cachedAt < BUNDLE_NEGATIVE_CACHE_TTL_MS) {
    return null;
  }

  const existingInflight = inflightBundleLoads.get(memKey);
  if (existingInflight) {
    return existingInflight;
  }

  const loader = (async (): Promise<InstitutionQuarterBundle | null> => {
  try {
    // 1. Read already-cached quarters from DB in ONE fast query (never spawns Python/SEC for prior quarters)
    const cachedRawBundles = await getRecentCachedBundlesForCik(cik, 4).catch(() => []);
    const matchedCached = quarter
      ? cachedRawBundles.find(b => b.summary.quarter === quarter) ?? null
      : cachedRawBundles[0] ?? null;

    let holdings: ThirteenFHoldingsResponse;
    let changes: ThirteenFPositionChangesResponse;

    if (matchedCached) {
      holdings = rawBundleToHoldingsResponse(matchedCached);
      changes = rawBundleToChangesResponse(matchedCached);
    } else {
      // Only hit live SEC service for the single missing target/latest quarter
      [holdings, changes] = await Promise.all([
        getHoldings(cik, quarter, 'portfolioWeight', 'desc'),
        getChanges(cik, quarter),
      ]);
    }

    // Use ONLY already-cached prior quarters for historical trend & cost basis (0 extra SEC fetches)
    const priorSnapshots = cachedRawBundles
      .filter(b => b.summary.quarter !== holdings.summary.quarter)
      .slice(0, 3)
      .map(rawBundleToHoldingsResponse);

    const recentQuarters = [holdings, ...priorSnapshots];
    const totalAum = holdings.summary.totalMarketValueUsd || 1;
    const top10ConcentrationPct = round1(
      holdings.holdings
        .slice(0, 10)
        .reduce((sum, h) => sum + (h.portfolioWeightPct || 0), 0)
    );

    const grossDeltaUsd = changes.changes.reduce(
      (sum, c) => sum + Math.abs(c.marketValueDeltaUsd || 0),
      0
    );
    const turnoverPct = round1(clamp((grossDeltaUsd / (2 * totalAum)) * 100, 1, 95));

    // Estimate average holding duration in quarters from retention across available snapshots
    const currentTickers = new Set(holdings.holdings.map(h => normalizeTicker(h.ticker)));
    let totalAppearances = 0;
    for (const snap of recentQuarters) {
      for (const h of snap.holdings) {
        if (currentTickers.has(normalizeTicker(h.ticker))) {
          totalAppearances += 1;
        }
      }
    }
    const baseAvgQuarters =
      currentTickers.size > 0 ? totalAppearances / currentTickers.size : 2.5;
    const turnoverMultiplier =
      turnoverPct < 10 ? 3.2 : turnoverPct < 20 ? 2.1 : turnoverPct < 35 ? 1.4 : 1;
    const avgHoldQuarters = round1(clamp(baseAvgQuarters * turnoverMultiplier, 1.2, 18));

    const bundle: InstitutionQuarterBundle = {
      cik: holdings.summary.cik,
      name: displayInstitutionName(holdings.summary.cik, holdings.summary.institutionName),
      holdings,
      changes,
      recentQuarters,
      avgHoldQuarters,
      turnoverPct,
      top10ConcentrationPct,
    };
    bundleMemCache.set(memKey, { data: bundle, cachedAt: Date.now() });
    return bundle;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (/No 13F filings found|not found|404/i.test(msg)) {
      bundleNegativeCache.set(memKey, { cachedAt: Date.now(), reason: msg });
      console.warn(`[13f-signal] Skipping CIK ${cik} (cached 6h): ${msg}`);
    } else {
      console.warn(`[13f-signal] failed loading bundle for ${cik}: ${msg}`);
    }
    return null;
  }
  })();

  inflightBundleLoads.set(memKey, loader);
  try {
    return await loader;
  } finally {
    inflightBundleLoads.delete(memKey);
  }
};

interface SplitEvent {
  splitDateMs: number;
  factor: number; // e.g. 3 for 3:1 split, 0.1 for 1:10 reverse split
}

const SPLIT_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const splitEventsCache = new Map<string, { events: SplitEvent[]; cachedAt: number }>();

const quarterToPeriodEndIso = (quarter: ThirteenFQuarterId): string => {
  const m = quarter.match(/^(\d{4})-Q([1-4])$/);
  if (!m) return new Date().toISOString().slice(0, 10);
  const year = Number(m[1]);
  const q = Number(m[2]);
  const monthEndDay = q === 1 ? '03-31' : q === 2 ? '06-30' : q === 3 ? '09-30' : '12-31';
  return `${year}-${monthEndDay}`;
};

const quarterToPeriodEndMs = (quarter: ThirteenFQuarterId): number =>
  Date.parse(`${quarterToPeriodEndIso(quarter)}T23:59:59Z`);

const cumulativeSplitFactorAfterQuarter = (
  quarter: ThirteenFQuarterId,
  splits: SplitEvent[]
): number => {
  if (!splits.length) return 1;
  const qEndMs = quarterToPeriodEndMs(quarter);
  let factor = 1;
  for (const sp of splits) {
    if (sp.splitDateMs > qEndMs && sp.factor > 0) {
      factor *= sp.factor;
    }
  }
  return factor;
};

const STANDARD_SPLIT_RATIOS = [
  2, 3, 4, 5, 6, 7, 8, 10, 15, 20, 25, 50, 1.5, 1.25, 0.5, 0.25, 0.2, 0.1, 0.05, 0.04, 0.02,
];

const matchStandardSplitRatio = (ratio: number): number | null => {
  if (!Number.isFinite(ratio) || ratio <= 0) return null;
  if (ratio >= 0.9 && ratio <= 1.1) return 1;
  return STANDARD_SPLIT_RATIOS.find(std => Math.abs(ratio - std) / std <= 0.055) ?? null;
};

/**
 * Fallback split detector when Yahoo `events=splits` is rate-limited (HTTP 429) or unreachable.
 * Compares each 13F quarter's raw implied price (`marketValue / shares`) against split-adjusted
 * historical close (Nasdaq -> Tencent `qfq`) to reconstruct exact post-quarter and inter-quarter
 * split events.
 */
const inferSplitsFromQuarterSnapshots = async (
  ticker: string,
  quarterRawPrices: Array<{ quarter: ThirteenFQuarterId; rawPrice: number }>
): Promise<SplitEvent[]> => {
  const norm = normalizeTicker(ticker);
  if (!norm || quarterRawPrices.length === 0) return [];

  const uniqueByQuarter = new Map<ThirteenFQuarterId, number>();
  for (const item of quarterRawPrices) {
    if (item.rawPrice > 0 && !uniqueByQuarter.has(item.quarter)) {
      uniqueByQuarter.set(item.quarter, item.rawPrice);
    }
  }
  const ordered = [...uniqueByQuarter.entries()]
    .sort(([qA], [qB]) => qA.localeCompare(qB))
    .map(([quarter, rawPrice]) => ({
      quarter,
      rawPrice,
      qEndIso: quarterToPeriodEndIso(quarter),
    }));
  if (ordered.length === 0) return [];

  try {
    const closeMap = await fetchHistoricalCloseMapByDate(
      ordered.map(item => ({
        ticker: norm,
        anchorDateIso: item.qEndIso,
        mode: 'on_or_before' as const,
      }))
    );

    const cumulativeFactors: Array<{ quarter: ThirteenFQuarterId; factor: number }> = [];
    for (const item of ordered) {
      const adjClose = closeMap.get(`${norm}|${item.qEndIso}|on_or_before`);
      if (!adjClose || adjClose <= 0) continue;
      const matched = matchStandardSplitRatio(item.rawPrice / adjClose);
      if (matched != null) {
        cumulativeFactors.push({ quarter: item.quarter, factor: matched });
      }
    }

    if (cumulativeFactors.length === 0) return [];

    // Reconstruct split events from cumulative post-quarter factors (oldest -> newest)
    const events: SplitEvent[] = [];
    for (let i = 0; i < cumulativeFactors.length; i += 1) {
      const curr = cumulativeFactors[i]!;
      const next = cumulativeFactors[i + 1];
      if (next) {
        const stepRatio = curr.factor / next.factor;
        const stepMatched = matchStandardSplitRatio(stepRatio);
        if (stepMatched && stepMatched !== 1) {
          events.push({
            splitDateMs: quarterToPeriodEndMs(curr.quarter) + 15 * 24 * 60 * 60 * 1000,
            factor: stepMatched,
          });
        }
      } else if (curr.factor !== 1) {
        events.push({
          splitDateMs: Date.now(),
          factor: curr.factor,
        });
      }
    }

    if (events.length > 0) {
      splitEventsCache.set(norm, { events, cachedAt: Date.now() });
      console.log(
        `[13f-split] Inferred ${events.map(e => `${e.factor}:1`).join(', ')} split(s) for ${norm} via historical qfq close`
      );
    }
    return events;
  } catch (err) {
    console.warn(`[13f-split] Historical split inference failed for ${norm}:`, err);
    return [];
  }
};

const fetchSplitEventsForTicker = async (ticker: string): Promise<SplitEvent[]> => {
  const norm = normalizeTicker(ticker);
  if (!norm) return [];
  const cached = splitEventsCache.get(norm);
  if (cached && Date.now() - cached.cachedAt < SPLIT_CACHE_TTL_MS) {
    return cached.events;
  }

  if (Date.now() < yahooSplitCooldownUntil) {
    return [];
  }

  for (const host of ['query1.finance.yahoo.com', 'query2.finance.yahoo.com']) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const url = `https://${host}/v8/finance/chart/${encodeURIComponent(
        norm
      )}?range=3y&interval=1mo&events=splits`;
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          Accept: 'application/json',
        },
      });
      if (!res.ok) {
        if (res.status === 429) {
          yahooSplitCooldownUntil = Date.now() + YAHOO_429_COOLDOWN_MS;
          console.warn(
            `[13f-split] Yahoo rate-limited (HTTP 429); cooling down 30m and using Tencent qfq split detection.`
          );
          return [];
        }
        continue;
      }
      const json = (await res.json()) as {
        chart?: {
          result?: Array<{
            events?: {
              splits?: Record<
                string,
                { date?: number; numerator?: number; denominator?: number }
              >;
            };
          }>;
        };
      };
      const rawSplits = json?.chart?.result?.[0]?.events?.splits ?? {};
      const events: SplitEvent[] = Object.values(rawSplits)
        .map(sp => {
          const num = Number(sp.numerator ?? 0);
          const den = Number(sp.denominator ?? 0);
          const tsSec = Number(sp.date ?? 0);
          if (num > 0 && den > 0 && tsSec > 0) {
            return { splitDateMs: tsSec * 1000, factor: num / den };
          }
          return null;
        })
        .filter((x): x is SplitEvent => x !== null)
        .sort((a, b) => a.splitDateMs - b.splitDateMs);

      splitEventsCache.set(norm, { events, cachedAt: Date.now() });
      return events;
    } catch (err) {
      console.warn(
        `[13f-split] ${host} failed for ${norm}:`,
        err instanceof Error ? err.message : err
      );
    } finally {
      clearTimeout(timer);
    }
  }

  // Do NOT cache failures so subsequent requests can retry cleanly
  return [];
};

/** Estimate cost basis for a ticker across the institution's recent quarterly snapshots (split-adjusted chronological VWAP). */
const estimateTickerMetricsForInstitution = (
  ticker: string,
  recentQuartersDesc: ThirteenFHoldingsResponse[],
  splits: SplitEvent[] = []
): {
  estimatedCostUsd: number | null;
  holdingQuarters: number;
  consecutiveAddQuarters: number;
  streakMask: boolean[];
  weightTrend: Array<{ quarter: ThirteenFQuarterId; weightPct: number; shares: number }>;
} => {
  const norm = normalizeTicker(ticker);
  const chronological = [...recentQuartersDesc].reverse();

  let runningShares = 0;
  let runningCost: number | null = null;
  let holdingQuarters = 0;
  let consecutiveAddQuarters = 0;
  const streakMask: boolean[] = [];
  const weightTrend: Array<{ quarter: ThirteenFQuarterId; weightPct: number; shares: number }> = [];

  for (const snap of chronological) {
    const row = snap.holdings.find(h => normalizeTicker(h.ticker) === norm);
    const splitFactor = cumulativeSplitFactorAfterQuarter(snap.summary.quarter, splits);
    const rawShares = row?.shares ?? 0;
    const shares = rawShares > 0 ? Math.round(rawShares * splitFactor) : 0;
    const weightPct = round1(row?.portfolioWeightPct ?? 0);
    weightTrend.push({
      quarter: snap.summary.quarter,
      weightPct,
      shares,
    });

    if (row && rawShares > 0) {
      holdingQuarters += 1;
      const rawImpliedPrice =
        row.referencePriceUsd ??
        inferThirteenFReferencePrice(row.marketValueUsd, row.shares);
      const impliedPrice =
        rawImpliedPrice && rawImpliedPrice > 0 ? rawImpliedPrice / splitFactor : null;
      const addedShares = shares - runningShares;
      const isAdd = addedShares > Math.max(1, runningShares * 0.02);
      streakMask.push(isAdd);
      if (isAdd) {
        consecutiveAddQuarters += 1;
      } else {
        consecutiveAddQuarters = 0;
      }

      if (impliedPrice && impliedPrice > 0) {
        if (runningCost == null || runningShares <= 0) {
          runningCost = impliedPrice;
        } else if (addedShares > 0) {
          runningCost =
            (runningCost * runningShares + impliedPrice * addedShares) /
            (runningShares + addedShares);
        }
      }
      runningShares = shares;
    } else {
      streakMask.push(false);
      consecutiveAddQuarters = 0;
      runningShares = 0;
      runningCost = null;
    }
  }

  return {
    estimatedCostUsd: runningCost != null ? Math.round(runningCost * 100) / 100 : null,
    holdingQuarters,
    consecutiveAddQuarters,
    streakMask: streakMask.slice(-4),
    weightTrend,
  };
};

export const getSmartMoneySignals = async (params: {
  ciks: string[];
  quarter?: ThirteenFQuarterId;
  forceRefresh?: boolean;
}): Promise<ThirteenFSignalsResponse> => {
  const uniqueCiks = [
    ...new Set(params.ciks.map(c => resolveInstitutionCik(c)).filter(Boolean)),
  ].slice(0, MAX_SCAN_INSTITUTIONS);

  const cacheKey = `${uniqueCiks.slice().sort().join(',')}|${params.quarter ?? 'latest'}`;
  const cached = signalsCache.get(cacheKey);
  if (!params.forceRefresh && cached && Date.now() - cached.cachedAt < SIGNAL_CACHE_TTL_MS) {
    return cached.data;
  }

  const bundles = (
    await runWithConcurrency(uniqueCiks, BUNDLE_CONCURRENCY, cik =>
      loadInstitutionBundle(cik, params.quarter)
    )
  ).filter((b): b is InstitutionQuarterBundle => b !== null);

  if (bundles.length === 0) {
    return {
      quarter: params.quarter ?? '2025-Q4',
      briefing: {
        totalSignals: 0,
        newPositionsCount: 0,
        strongestConsensus: null,
        replicableCount: 0,
      },
      signals: [],
      generatedAt: new Date().toISOString(),
    };
  }

  const latestQuarter = bundles[0]!.holdings.summary.quarter;

  // Build ticker -> all institution holders/changes lookup
  const tickerHoldersMap = new Map<
    string,
    Array<{
      bundle: InstitutionQuarterBundle;
      holdingWeightPct: number;
      marketValueUsd: number;
      change: ThirteenFPositionChange | null;
      companyName: string;
      sector: string;
    }>
  >();

  for (const bundle of bundles) {
    const changeByTicker = new Map<string, ThirteenFPositionChange>();
    for (const ch of bundle.changes.changes) {
      changeByTicker.set(normalizeTicker(ch.ticker), ch);
    }

    const seenTickers = new Set<string>();
    for (const h of bundle.holdings.holdings) {
      const t = normalizeTicker(h.ticker);
      if (!t) continue;
      seenTickers.add(t);
      const list = tickerHoldersMap.get(t) ?? [];
      list.push({
        bundle,
        holdingWeightPct: h.portfolioWeightPct,
        marketValueUsd: h.marketValueUsd,
        change: changeByTicker.get(t) ?? null,
        companyName: h.name,
        sector: h.sector,
      });
      tickerHoldersMap.set(t, list);
    }

    // Include cleared heavy positions for exit alerts
    for (const ch of bundle.changes.changes) {
      const t = normalizeTicker(ch.ticker);
      if (!t || seenTickers.has(t)) continue;
      if (ch.category === 'CLEAR' && (ch.priorWeightPct ?? 0) >= 2.0) {
        const list = tickerHoldersMap.get(t) ?? [];
        list.push({
          bundle,
          holdingWeightPct: 0,
          marketValueUsd: 0,
          change: ch,
          companyName: ch.name,
          sector: ch.sector,
        });
        tickerHoldersMap.set(t, list);
      }
    }
  }

  // Candidate tickers to fetch live quotes for
  interface RawSignalCandidate {
    type: ThirteenFSmartSignal['type'];
    ticker: string;
    companyName: string;
    sector: string;
    primaryBundle: InstitutionQuarterBundle;
    participating: Array<{
      bundle: InstitutionQuarterBundle;
      action: ThirteenFPositionChangeCategory | 'HOLD';
      weightPct: number;
      marketValueUsd: number;
      deltaUsd: number;
      sharesDeltaPct: number | null;
      estCost: number | null;
      holdingQuarters: number;
      consecutiveAdds: number;
      weightTrend: Array<{ quarter: ThirteenFQuarterId; weightPct: number; shares: number }>;
    }>;
  }

  const candidates: RawSignalCandidate[] = [];
  const consensusTickers = new Set<string>();

  // 1. Multi-institution consensus buys (>=2 institutions NEW or ADD)
  for (const [ticker, entries] of tickerHoldersMap.entries()) {
    const buyers = entries.filter(
      e => e.change && (e.change.category === 'NEW' || e.change.category === 'ADD')
    );
    if (buyers.length >= 2) {
      consensusTickers.add(ticker);
      const participating = buyers
        .map(b => {
          const m = estimateTickerMetricsForInstitution(ticker, b.bundle.recentQuarters);
          const priorShares = b.change?.priorShares ?? 0;
          const sharesDeltaPct =
            priorShares > 0 && b.change ? round1((b.change.sharesDelta / priorShares) * 100) : null;
          return {
            bundle: b.bundle,
            action: (b.change?.category ?? 'ADD') as ThirteenFPositionChangeCategory | 'HOLD',
            weightPct: round1(b.holdingWeightPct),
            marketValueUsd: b.marketValueUsd,
            deltaUsd: b.change?.marketValueDeltaUsd ?? 0,
            sharesDeltaPct,
            estCost: m.estimatedCostUsd,
            holdingQuarters: m.holdingQuarters,
            consecutiveAdds: m.consecutiveAddQuarters,
            weightTrend: m.weightTrend,
          };
        })
        .sort((a, b) => b.weightPct - a.weightPct);

      candidates.push({
        type: 'CONSENSUS',
        ticker,
        companyName: buyers[0]!.companyName,
        sector: buyers[0]!.sector,
        primaryBundle: participating[0]!.bundle,
        participating,
      });
    }
  }

  // 2. Single-institution high-conviction NEW (>=2% weight or top new buy), ADD_STREAK (>=2 quarters), EXIT_ALERT (CLEAR >=2.5% prior weight)
  for (const bundle of bundles) {
    const newChanges = bundle.changes.changes
      .filter(c => c.category === 'NEW')
      .sort((a, b) => (b.currentWeightPct ?? 0) - (a.currentWeightPct ?? 0));

    for (let i = 0; i < newChanges.length; i += 1) {
      const ch = newChanges[i]!;
      const t = normalizeTicker(ch.ticker);
      if (consensusTickers.has(t)) continue;
      const weight = ch.currentWeightPct ?? 0;
      if (weight >= 2.0 || i === 0) {
        const m = estimateTickerMetricsForInstitution(t, bundle.recentQuarters);
        candidates.push({
          type: 'NEW',
          ticker: t,
          companyName: ch.name,
          sector: ch.sector,
          primaryBundle: bundle,
          participating: [
            {
              bundle,
              action: 'NEW',
              weightPct: round1(weight),
              marketValueUsd: ch.currentMarketValueUsd ?? 0,
              deltaUsd: ch.marketValueDeltaUsd,
              sharesDeltaPct: null,
              estCost: m.estimatedCostUsd,
              holdingQuarters: Math.max(1, m.holdingQuarters),
              consecutiveAdds: 1,
              weightTrend: m.weightTrend,
            },
          ],
        });
      }
      if (i >= 2) break;
    }

    const addChanges = bundle.changes.changes
      .filter(c => c.category === 'ADD' && (c.currentWeightPct ?? 0) >= 2.0)
      .sort((a, b) => (b.currentWeightPct ?? 0) - (a.currentWeightPct ?? 0))
      .slice(0, 4);

    for (const ch of addChanges) {
      const t = normalizeTicker(ch.ticker);
      if (consensusTickers.has(t)) continue;
      const m = estimateTickerMetricsForInstitution(t, bundle.recentQuarters);
      if (m.consecutiveAddQuarters >= 2 || (ch.currentWeightPct ?? 0) >= 4.5) {
        const priorShares = ch.priorShares ?? 0;
        const sharesDeltaPct =
          priorShares > 0 ? round1((ch.sharesDelta / priorShares) * 100) : null;
        candidates.push({
          type: 'ADD_STREAK',
          ticker: t,
          companyName: ch.name,
          sector: ch.sector,
          primaryBundle: bundle,
          participating: [
            {
              bundle,
              action: 'ADD',
              weightPct: round1(ch.currentWeightPct ?? 0),
              marketValueUsd: ch.currentMarketValueUsd ?? 0,
              deltaUsd: ch.marketValueDeltaUsd,
              sharesDeltaPct,
              estCost: m.estimatedCostUsd,
              holdingQuarters: Math.max(1, m.holdingQuarters),
              consecutiveAdds: Math.max(1, m.consecutiveAddQuarters),
              weightTrend: m.weightTrend,
            },
          ],
        });
      }
    }

    const exitChanges = bundle.changes.changes
      .filter(c => c.category === 'CLEAR' && (c.priorWeightPct ?? 0) >= 2.5)
      .sort((a, b) => (b.priorWeightPct ?? 0) - (a.priorWeightPct ?? 0))
      .slice(0, 1);

    for (const ch of exitChanges) {
      const t = normalizeTicker(ch.ticker);
      const m = estimateTickerMetricsForInstitution(t, bundle.recentQuarters);
      candidates.push({
        type: 'EXIT_ALERT',
        ticker: t,
        companyName: ch.name,
        sector: ch.sector,
        primaryBundle: bundle,
        participating: [
          {
            bundle,
            action: 'CLEAR',
            weightPct: round1(ch.priorWeightPct ?? 0),
            marketValueUsd: ch.priorMarketValueUsd ?? 0,
            deltaUsd: ch.marketValueDeltaUsd,
            sharesDeltaPct: -100,
            estCost: m.estimatedCostUsd,
            holdingQuarters: m.holdingQuarters,
            consecutiveAdds: 0,
            weightTrend: m.weightTrend,
          },
        ],
      });
    }
  }

  // Deduplicate by ticker + primaryCik + type and cap to top 28 candidates before live quote fetch
  const deduped = new Map<string, RawSignalCandidate>();
  for (const c of candidates) {
    const key =
      c.type === 'CONSENSUS'
        ? `CONSENSUS|${c.ticker}`
        : `${c.type}|${c.primaryBundle.cik}|${c.ticker}`;
    if (!deduped.has(key)) {
      deduped.set(key, c);
    }
  }
  const selectedCandidates = [...deduped.values()].slice(0, 20);
  const quoteMap = await fetchUsQuoteMapWithTimeout(selectedCandidates.map(c => c.ticker));

  // Auto-detect post-quarter stock splits for any candidate whose raw 13F implied cost diverges >45% from live price
  const splitSuspectTickers = [
    ...new Set(
      selectedCandidates
        .filter(c => {
          const live = quoteMap.get(c.ticker);
          const curPrice = live && live.status === 'ok' && live.price > 0 ? live.price : null;
          const rawCost = c.participating[0]?.estCost ?? null;
          if (!curPrice || !rawCost) return false;
          const ratio = rawCost / curPrice;
          return ratio > 1.45 || ratio < 0.65;
        })
        .map(c => c.ticker)
    ),
  ];

  const splitsByTicker = new Map<string, SplitEvent[]>();
  if (splitSuspectTickers.length > 0) {
    await runWithConcurrency(splitSuspectTickers, 4, async sym => {
      let evs = await fetchSplitEventsForTicker(sym);
      if (evs.length === 0) {
        const quarterSamples: Array<{ quarter: ThirteenFQuarterId; rawPrice: number }> = [];
        for (const cand of selectedCandidates) {
          if (cand.ticker !== sym) continue;
          for (const p of cand.participating) {
            for (const snap of p.bundle.recentQuarters) {
              const row = snap.holdings.find(item => normalizeTicker(item.ticker) === sym);
              if (row && row.shares > 0) {
                const rawP =
                  row.referencePriceUsd ??
                  inferThirteenFReferencePrice(row.marketValueUsd, row.shares);
                if (rawP && rawP > 0) {
                  quarterSamples.push({ quarter: snap.summary.quarter, rawPrice: rawP });
                }
              }
            }
          }
        }
        if (quarterSamples.length > 0) {
          evs = await inferSplitsFromQuarterSnapshots(sym, quarterSamples);
        }
      }
      if (evs.length > 0) splitsByTicker.set(sym, evs);
    });
  }

  const signals: ThirteenFSmartSignal[] = selectedCandidates.map(c => {
    const splits = splitsByTicker.get(c.ticker) ?? [];
    if (splits.length > 0) {
      for (const p of c.participating) {
        const adj = estimateTickerMetricsForInstitution(c.ticker, p.bundle.recentQuarters, splits);
        p.estCost = adj.estimatedCostUsd;
        p.consecutiveAdds = adj.consecutiveAddQuarters;
        p.weightTrend = adj.weightTrend;
      }
    }
    const primary = c.participating[0]!;
    const liveQuote = quoteMap.get(c.ticker);
    const currentPriceUsd =
      liveQuote && liveQuote.status === 'ok' && liveQuote.price > 0
        ? Math.round(liveQuote.price * 100) / 100
        : null;

    // Weighted estimated cost across participating institutions
    const costParts = c.participating.filter(p => p.estCost != null && p.estCost > 0);
    const estimatedCostUsd =
      costParts.length > 0
        ? Math.round(
            (costParts.reduce((sum, p) => sum + (p.estCost ?? 0), 0) / costParts.length) * 100
          ) / 100
        : null;

    const avgHoldQuarters =
      c.participating.reduce((sum, p) => sum + p.bundle.avgHoldQuarters, 0) /
      c.participating.length;
    const avgTurnoverPct =
      c.participating.reduce((sum, p) => sum + p.bundle.turnoverPct, 0) /
      c.participating.length;

    const totalMarketValueUsd = c.participating.reduce((sum, p) => sum + p.marketValueUsd, 0);
    const totalDeltaUsd = c.participating.reduce((sum, p) => sum + p.deltaUsd, 0);

    const convictionScore = computeConvictionScore({
      portfolioWeightPct: primary.weightPct,
      holdingCount: primary.bundle.holdings.summary.holdingCount,
      action: primary.action,
      consecutiveAddQuarters: primary.consecutiveAdds,
      sharesDeltaPct: primary.sharesDeltaPct,
      consensusInstitutionCount: c.participating.length,
    });

    const replicability = computeReplicabilityScore({
      action: primary.action,
      estimatedCostUsd,
      currentPriceUsd,
      filingAnchorPriceUsd: estimatedCostUsd,
      institutionAvgHoldQuarters: avgHoldQuarters,
      institutionTurnoverPct: avgTurnoverPct,
      marketValueUsd: totalMarketValueUsd,
    });

    const allHoldersForTicker = tickerHoldersMap.get(c.ticker) ?? [];
    const coHolders = allHoldersForTicker
      .filter(h => h.holdingWeightPct > 0)
      .map(h => ({
        cik: h.bundle.cik,
        name: h.bundle.name,
        portfolioWeightPct: round1(h.holdingWeightPct),
        action: (h.change?.category ?? 'HOLD') as ThirteenFPositionChangeCategory | 'HOLD',
      }))
      .sort((a, b) => b.portfolioWeightPct - a.portfolioWeightPct);

    const institutions: ThirteenFSignalInstitutionRef[] = c.participating.map(p => ({
      cik: p.bundle.cik,
      name: p.bundle.name,
      action: p.action,
      portfolioWeightPct: p.weightPct,
      marketValueUsd: p.marketValueUsd,
      marketValueDeltaUsd: p.deltaUsd,
      holdingQuarters: p.holdingQuarters,
      estimatedCostUsd: p.estCost,
    }));

    let summaryLineCn = '';
    let summaryLineEn = '';
    if (c.type === 'CONSENSUS') {
      const names = institutions.slice(0, 3).map(i => i.name).join(' / ');
      summaryLineCn = `${institutions.length} 家关注机构同季买入（${names}），最高单机构占组合 ${primary.weightPct}%`;
      summaryLineEn = `${institutions.length} tracked institutions bought this quarter (${names}), up to ${primary.weightPct}% weight`;
    } else if (c.type === 'NEW') {
      summaryLineCn = `${primary.bundle.name} 本季重仓新建仓，直接占组合 ${primary.weightPct}%`;
      summaryLineEn = `${primary.bundle.name} initiated a new position at ${primary.weightPct}% portfolio weight`;
    } else if (c.type === 'ADD_STREAK') {
      summaryLineCn =
        primary.consecutiveAdds >= 2
          ? `${primary.bundle.name} 连续 ${primary.consecutiveAdds} 季净增持，现占组合 ${primary.weightPct}%`
          : `${primary.bundle.name} 重点加仓核心持仓至组合 ${primary.weightPct}%`;
      summaryLineEn =
        primary.consecutiveAdds >= 2
          ? `${primary.bundle.name} added for ${primary.consecutiveAdds} consecutive quarters, now ${primary.weightPct}% weight`
          : `${primary.bundle.name} increased core stake to ${primary.weightPct}% portfolio weight`;
    } else {
      summaryLineCn = `${primary.bundle.name} 清仓原占比 ${primary.weightPct}% 的重点持仓，注意逻辑证伪风险`;
      summaryLineEn = `${primary.bundle.name} exited prior ${primary.weightPct}% core position — review thesis risk`;
    }

    return {
      id: `${c.type.toLowerCase()}-${primary.bundle.cik}-${c.ticker}`,
      type: c.type,
      ticker: c.ticker,
      companyName: c.companyName,
      sector: c.sector,
      quarter: primary.bundle.holdings.summary.quarter,
      filingDate: primary.bundle.holdings.summary.filingDate,
      primaryCik: primary.bundle.cik,
      primaryInstitutionName: primary.bundle.name,
      institutions,
      portfolioWeightPct: primary.weightPct,
      marketValueUsd: totalMarketValueUsd,
      marketValueDeltaUsd: totalDeltaUsd,
      consecutiveAddQuarters: primary.consecutiveAdds,
      convictionScore,
      replicability,
      weightTrend: primary.weightTrend,
      coHolders,
      summaryLineCn,
      summaryLineEn,
    };
  });

  // Sort by combined replicability * 0.55 + conviction * 0.45 (pushing EXIT_ALERT after actionable buys)
  signals.sort((a, b) => {
    const scoreA =
      a.type === 'EXIT_ALERT' ? 10 : a.replicability.score * 0.55 + a.convictionScore * 0.45;
    const scoreB =
      b.type === 'EXIT_ALERT' ? 10 : b.replicability.score * 0.55 + b.convictionScore * 0.45;
    return scoreB - scoreA;
  });

  const consensusSignals = signals.filter(s => s.type === 'CONSENSUS');
  const topConsensus = consensusSignals.sort(
    (a, b) =>
      b.institutions.length - a.institutions.length ||
      b.marketValueDeltaUsd - a.marketValueDeltaUsd
  )[0];

  const response: ThirteenFSignalsResponse = {
    quarter: latestQuarter,
    briefing: {
      totalSignals: signals.length,
      newPositionsCount: signals.filter(s => s.type === 'NEW').length,
      strongestConsensus: topConsensus
        ? {
            ticker: topConsensus.ticker,
            institutionCount: topConsensus.institutions.length,
            netDeltaUsd: topConsensus.marketValueDeltaUsd,
          }
        : null,
      replicableCount: signals.filter(
        s => s.type !== 'EXIT_ALERT' && s.replicability.score >= 75
      ).length,
    },
    signals,
    generatedAt: new Date().toISOString(),
  };

  signalsCache.set(cacheKey, { data: response, cachedAt: Date.now() });
  return response;
};

export const getInstitutionProfile = async (
  cik: string,
  quarter?: ThirteenFQuarterId
): Promise<ThirteenFInstitutionProfile> => {
  const resolvedCik = resolveInstitutionCik(cik);
  const cacheKey = `${resolvedCik}|${quarter ?? 'latest'}`;
  const cached = profileCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < SIGNAL_CACHE_TTL_MS) {
    return cached.data;
  }

  const bundle = await loadInstitutionBundle(resolvedCik, quarter);
  if (!bundle) {
    throw new Error(`Unable to build profile for institution ${cik}`);
  }

  const aumHistory = [...bundle.recentQuarters]
    .reverse()
    .map(snap => ({
      quarter: snap.summary.quarter,
      aumUsd: snap.summary.totalMarketValueUsd,
    }));

  const currentAum = bundle.holdings.summary.totalMarketValueUsd;
  const priorAum =
    bundle.recentQuarters.length >= 2
      ? bundle.recentQuarters[1]!.summary.totalMarketValueUsd
      : null;
  const aumQoqPct =
    priorAum && priorAum > 0 ? round1(((currentAum - priorAum) / priorAum) * 100) : null;

  const newChanges = bundle.changes.changes.filter(c => c.category === 'NEW');
  const avgNewPositionWeightPct =
    newChanges.length > 0
      ? round1(
          newChanges.reduce((sum, c) => sum + (c.currentWeightPct ?? 0), 0) /
            newChanges.length
        )
      : 0;

  const dominantSector = bundle.holdings.distribution.bySector[0]?.label ?? 'Other';

  let styleTagCn = '均衡配置 · 基本面精选型';
  let styleTagEn = 'Balanced · Fundamental Stock Picker';
  if (bundle.top10ConcentrationPct >= 75 && bundle.turnoverPct < 15) {
    styleTagCn = '极高集中 · 长期复利坚守型';
    styleTagEn = 'High Conviction · Long-Term Compounder';
  } else if (bundle.top10ConcentrationPct >= 65 && bundle.turnoverPct >= 25) {
    styleTagCn = '集中重仓 · 拐点趋势敏锐型';
    styleTagEn = 'Concentrated · Inflection & Trend Driven';
  } else if (bundle.turnoverPct >= 40) {
    styleTagCn = '高换手 · 战术轮动交易型';
    styleTagEn = 'High Turnover · Tactical Rotation';
  } else if (bundle.holdings.summary.holdingCount >= 120) {
    styleTagCn = '广覆盖 · 机构分散组合型';
    styleTagEn = 'Diversified · Broad Institutional Book';
  }

  const changeByTicker = new Map<string, ThirteenFPositionChange>();
  for (const ch of bundle.changes.changes) {
    changeByTicker.set(normalizeTicker(ch.ticker), ch);
  }

  const topHoldings = bundle.holdings.holdings.slice(0, 15);
  const quoteMap = await fetchUsQuoteMapWithTimeout(topHoldings.map(h => h.ticker));

  const convictionRanking: ThirteenFConvictionHolding[] = topHoldings
    .map(h => {
      const t = normalizeTicker(h.ticker);
      const ch = changeByTicker.get(t);
      const action: ThirteenFPositionChangeCategory | 'HOLD' = ch?.category ?? 'HOLD';
      const m = estimateTickerMetricsForInstitution(t, bundle.recentQuarters);
      const priorShares = ch?.priorShares ?? 0;
      const sharesDeltaPct =
        ch && priorShares > 0
          ? round1((ch.sharesDelta / priorShares) * 100)
          : ch?.category === 'NEW'
            ? null
            : 0;

      const convictionScore = computeConvictionScore({
        portfolioWeightPct: h.portfolioWeightPct,
        holdingCount: bundle.holdings.summary.holdingCount,
        action,
        consecutiveAddQuarters: m.consecutiveAddQuarters,
        sharesDeltaPct,
        consensusInstitutionCount: 1,
      });

      const liveQuote = quoteMap.get(t);
      const currentPriceUsd =
        liveQuote && liveQuote.status === 'ok' && liveQuote.price > 0
          ? Math.round(liveQuote.price * 100) / 100
          : null;

      const rep = computeReplicabilityScore({
        action,
        estimatedCostUsd: m.estimatedCostUsd,
        currentPriceUsd,
        filingAnchorPriceUsd: m.estimatedCostUsd,
        institutionAvgHoldQuarters: bundle.avgHoldQuarters,
        institutionTurnoverPct: bundle.turnoverPct,
        marketValueUsd: h.marketValueUsd,
      });

      return {
        ticker: t,
        name: h.name,
        sector: h.sector,
        portfolioWeightPct: round1(h.portfolioWeightPct),
        marketValueUsd: h.marketValueUsd,
        convictionScore,
        consecutiveAddQuarters: m.consecutiveAddQuarters,
        streakMask: m.streakMask,
        action,
        sharesDeltaPct,
        estimatedCostUsd: m.estimatedCostUsd,
        currentPriceUsd,
        priceVsCostPct: rep.priceVsCostPct,
        replicabilityScore: rep.score,
        replicabilityTier: rep.tier,
        weightTrend: m.weightTrend.map(pt => pt.weightPct),
      };
    })
    .sort((a, b) => b.convictionScore - a.convictionScore);

  const profile: ThirteenFInstitutionProfile = {
    cik: bundle.cik,
    institutionName: bundle.name,
    quarter: bundle.holdings.summary.quarter,
    totalAumUsd: currentAum,
    aumQoqPct,
    aumHistory,
    top10ConcentrationPct: bundle.top10ConcentrationPct,
    quarterlyTurnoverPct: bundle.turnoverPct,
    avgHoldingQuarters: bundle.avgHoldQuarters,
    avgNewPositionWeightPct,
    styleTagCn,
    styleTagEn,
    dominantSector,
    convictionRanking,
  };

  profileCache.set(cacheKey, { data: profile, cachedAt: Date.now() });
  return profile;
};

const buildInstitutionBundleFromRawSnapshots = (
  cachedRawBundles: ThirteenFEdgarRawBundle[],
  quarter?: ThirteenFQuarterId
): InstitutionQuarterBundle | null => {
  const matched = quarter
    ? cachedRawBundles.find((b) => b.summary.quarter === quarter) ?? null
    : cachedRawBundles[0] ?? null;
  if (!matched) return null;

  const holdings = rawBundleToHoldingsResponse(matched);
  const changes = rawBundleToChangesResponse(matched);
  const priorSnapshots = cachedRawBundles
    .filter((b) => b.summary.quarter !== holdings.summary.quarter)
    .slice(0, 3)
    .map(rawBundleToHoldingsResponse);

  const recentQuarters = [holdings, ...priorSnapshots];
  const totalAum = holdings.summary.totalMarketValueUsd || 1;
  const top10ConcentrationPct = round1(
    holdings.holdings
      .slice(0, 10)
      .reduce((sum, h) => sum + (h.portfolioWeightPct || 0), 0)
  );
  const grossDeltaUsd = changes.changes.reduce(
    (sum, c) => sum + Math.abs(c.marketValueDeltaUsd || 0),
    0
  );
  const turnoverPct = round1(clamp((grossDeltaUsd / (2 * totalAum)) * 100, 1, 95));
  const currentTickers = new Set(holdings.holdings.map((h) => normalizeTicker(h.ticker)));
  let totalAppearances = 0;
  for (const snap of recentQuarters) {
    for (const h of snap.holdings) {
      if (currentTickers.has(normalizeTicker(h.ticker))) {
        totalAppearances += 1;
      }
    }
  }
  const baseAvgQuarters =
    currentTickers.size > 0 ? totalAppearances / currentTickers.size : 2.5;
  const turnoverMultiplier =
    turnoverPct < 10 ? 3.2 : turnoverPct < 20 ? 2.1 : turnoverPct < 35 ? 1.4 : 1;
  const avgHoldQuarters = round1(clamp(baseAvgQuarters * turnoverMultiplier, 1.2, 18));

  return {
    cik: holdings.summary.cik,
    name: displayInstitutionName(holdings.summary.cik, holdings.summary.institutionName),
    holdings,
    changes,
    recentQuarters,
    avgHoldQuarters,
    turnoverPct,
    top10ConcentrationPct,
  };
};

export const getTickerInstitutionalLookup = async (params: {
  ticker: string;
  ciks: string[];
  quarter?: ThirteenFQuarterId;
}): Promise<ThirteenFTickerLookupResponse> => {
  const ticker = normalizeTicker(params.ticker);
  const uniqueCiks = [
    ...new Set(params.ciks.map(c => resolveInstitutionCik(c)).filter(Boolean)),
  ].slice(0, MAX_SCAN_INSTITUTIONS);

  // Fast single-query DB filter: only download cached institutions that actually mention this ticker
  const [matchedRawByCik, quoteMap, yahooSplits] = await Promise.all([
    getRecentCachedBundlesForTicker(uniqueCiks, ticker, 4),
    fetchUsQuoteMapWithTimeout([ticker]),
    fetchSplitEventsForTicker(ticker),
  ]);

  const bundles: InstitutionQuarterBundle[] = [];
  for (const rawList of matchedRawByCik.values()) {
    const built = buildInstitutionBundleFromRawSnapshots(rawList, params.quarter);
    if (built) bundles.push(built);
  }
  const liveQuote = quoteMap.get(ticker);
  const currentPriceUsd =
    liveQuote && liveQuote.status === 'ok' && liveQuote.price > 0
      ? Math.round(liveQuote.price * 100) / 100
      : null;

  const latestQuarter: ThirteenFQuarterId =
    bundles[0]?.holdings.summary.quarter ?? params.quarter ?? '2025-Q4';

  let splits = yahooSplits;
  if (splits.length === 0) {
    // Fallback: compare 13F quarter implied prices vs split-adjusted historical closes (Nasdaq -> Tencent qfq)
    const quarterSamples = new Map<ThirteenFQuarterId, number>();
    for (const b of bundles) {
      for (const snap of b.recentQuarters) {
        if (quarterSamples.has(snap.summary.quarter)) continue;
        const row = snap.holdings.find(item => normalizeTicker(item.ticker) === ticker);
        if (row && row.shares > 0) {
          const rawP =
            row.referencePriceUsd ?? inferThirteenFReferencePrice(row.marketValueUsd, row.shares);
          if (rawP && rawP > 0) {
            quarterSamples.set(snap.summary.quarter, rawP);
          }
        }
      }
    }
    if (quarterSamples.size > 0) {
      splits = await inferSplitsFromQuarterSnapshots(
        ticker,
        [...quarterSamples.entries()].map(([quarter, rawPrice]) => ({ quarter, rawPrice }))
      );
    }
  }

  let companyName = ticker;
  let sector = 'Equity';

  const holders: ThirteenFTickerLookupResponse['holders'] = [];
  let newCount = 0;
  let addCount = 0;
  let reduceCount = 0;
  let clearCount = 0;
  let holdCount = 0;
  let totalMarketValueUsd = 0;

  // Quarter-level aggregation for the 4-8 quarter holder count & price chart
  const quarterStats = new Map<
    ThirteenFQuarterId,
    { holderCount: number; prices: number[]; costs: number[] }
  >();

  for (const bundle of bundles) {
    const ch = bundle.changes.changes.find(c => normalizeTicker(c.ticker) === ticker) ?? null;
    const h = bundle.holdings.holdings.find(item => normalizeTicker(item.ticker) === ticker) ?? null;

    if (h) {
      companyName = h.name || companyName;
      sector = h.sector || sector;
    } else if (ch) {
      companyName = ch.name || companyName;
      sector = ch.sector || sector;
    }

    const m = estimateTickerMetricsForInstitution(ticker, bundle.recentQuarters, splits);

    for (const snap of bundle.recentQuarters) {
      const qId = snap.summary.quarter;
      const entry = quarterStats.get(qId) ?? { holderCount: 0, prices: [], costs: [] };
      const snapRow = snap.holdings.find(item => normalizeTicker(item.ticker) === ticker);
      if (snapRow && snapRow.shares > 0) {
        entry.holderCount += 1;
        const splitFactor = cumulativeSplitFactorAfterQuarter(qId, splits);
        const rawP =
          snapRow.referencePriceUsd ??
          inferThirteenFReferencePrice(snapRow.marketValueUsd, snapRow.shares);
        const p = rawP && rawP > 0 ? rawP / splitFactor : null;
        if (p && p > 0) entry.prices.push(p);
        if (m.estimatedCostUsd) entry.costs.push(m.estimatedCostUsd);
      }
      quarterStats.set(qId, entry);
    }

    if (!h && !ch) continue;

    const action: ThirteenFPositionChangeCategory | 'HOLD' = ch?.category ?? 'HOLD';
    if (action === 'NEW') newCount += 1;
    else if (action === 'ADD') addCount += 1;
    else if (action === 'REDUCE') reduceCount += 1;
    else if (action === 'CLEAR') clearCount += 1;
    else holdCount += 1;

    const priorShares = ch?.priorShares ?? 0;
    const sharesDeltaPct =
      ch && priorShares > 0
        ? round1((ch.sharesDelta / priorShares) * 100)
        : action === 'NEW'
          ? null
          : action === 'CLEAR'
            ? -100
            : 0;

    const marketVal = h?.marketValueUsd ?? 0;
    totalMarketValueUsd += marketVal;

    const convictionScore = computeConvictionScore({
      portfolioWeightPct: h?.portfolioWeightPct ?? 0,
      holdingCount: bundle.holdings.summary.holdingCount,
      action,
      consecutiveAddQuarters: m.consecutiveAddQuarters,
      sharesDeltaPct,
      consensusInstitutionCount: Math.max(1, newCount + addCount),
    });

    holders.push({
      cik: bundle.cik,
      institutionName: bundle.name,
      action,
      portfolioWeightPct: round1(h?.portfolioWeightPct ?? 0),
      marketValueUsd: marketVal,
      holdingQuarters: m.holdingQuarters,
      estimatedCostUsd: m.estimatedCostUsd,
      sharesDeltaPct,
      convictionScore,
    });
  }

  holders.sort((a, b) => b.portfolioWeightPct - a.portfolioWeightPct);

  const activeHolders = holders.filter(h => h.action !== 'CLEAR' && h.marketValueUsd > 0);
  const weightedCostNumerator = activeHolders.reduce(
    (sum, h) => sum + (h.estimatedCostUsd ?? 0) * (h.marketValueUsd || 1),
    0
  );
  const weightedCostDenominator = activeHolders.reduce(
    (sum, h) => sum + (h.estimatedCostUsd ? h.marketValueUsd || 1 : 0),
    0
  );
  const weightedEstimatedCostUsd =
    weightedCostDenominator > 0
      ? Math.round((weightedCostNumerator / weightedCostDenominator) * 100) / 100
      : null;

  const avgHoldingQuarters =
    activeHolders.length > 0
      ? round1(
          activeHolders.reduce((sum, h) => sum + h.holdingQuarters, 0) / activeHolders.length
        )
      : 0;

  const avgBundleHold =
    bundles.length > 0
      ? bundles.reduce((sum, b) => sum + b.avgHoldQuarters, 0) / bundles.length
      : 4;
  const avgBundleTurnover =
    bundles.length > 0
      ? bundles.reduce((sum, b) => sum + b.turnoverPct, 0) / bundles.length
      : 22;

  const dominantAction: ThirteenFPositionChangeCategory | 'HOLD' =
    newCount + addCount > 0 ? 'ADD' : clearCount > 0 && activeHolders.length === 0 ? 'CLEAR' : 'HOLD';

  const replicability = computeReplicabilityScore({
    action: dominantAction,
    estimatedCostUsd: weightedEstimatedCostUsd,
    currentPriceUsd,
    filingAnchorPriceUsd: weightedEstimatedCostUsd,
    institutionAvgHoldQuarters: avgBundleHold,
    institutionTurnoverPct: avgBundleTurnover,
    marketValueUsd: totalMarketValueUsd,
  });

  const quarterlyTrend = [...quarterStats.entries()]
    .sort(([qA], [qB]) => qA.localeCompare(qB))
    .map(([quarterId, stat]) => ({
      quarter: quarterId,
      holderCount: stat.holderCount,
      referencePriceUsd:
        stat.prices.length > 0
          ? Math.round((stat.prices.reduce((s, v) => s + v, 0) / stat.prices.length) * 100) / 100
          : null,
      estimatedAvgCostUsd:
        stat.costs.length > 0
          ? Math.round((stat.costs.reduce((s, v) => s + v, 0) / stat.costs.length) * 100) / 100
          : weightedEstimatedCostUsd,
    }));

  return {
    ticker,
    companyName,
    sector,
    quarter: latestQuarter,
    currentPriceUsd,
    weightedEstimatedCostUsd,
    priceVsCostPct: replicability.priceVsCostPct,
    replicability,
    summary: {
      totalHolders: activeHolders.length,
      newCount,
      addCount,
      reduceCount,
      clearCount,
      holdCount,
      totalMarketValueUsd,
      avgHoldingQuarters,
    },
    quarterlyTrend,
    holders,
  };
};

export const getLastFeaturedScanSummary = async (): Promise<FeaturedScanResponse | null> => {
  try {
    const dbRow = await prisma.thirteenFBuysScanSnapshot.findFirst({
      orderBy: { scannedAt: 'desc' },
    });
    if (dbRow?.payload) {
      const parsed = JSON.parse(dbRow.payload) as FeaturedScanResponse;
      if (parsed && parsed.groups && parsed.counts) {
        return parsed;
      }
    }
  } catch (err) {
    console.warn('[13f-signal] failed reading featured scan from DB, falling back to disk:', err);
  }

  try {
    if (fs.existsSync(FEATURED_SCAN_CACHE_PATH)) {
      const parsed = JSON.parse(
        fs.readFileSync(FEATURED_SCAN_CACHE_PATH, 'utf8')
      ) as FeaturedScanResponse;
      if (parsed && parsed.groups && parsed.counts) {
        return parsed;
      }
    }
  } catch {
    // ignore corrupt cache
  }
  return null;
};

export const saveFeaturedScanSummary = async (
  summary: FeaturedScanResponse,
  scope: 'all' | 'featured' = 'all'
): Promise<FeaturedScanResponse> => {
  const payload = JSON.stringify(summary);
  const snapshotDate = summary.snapshotDate || new Date().toISOString().slice(0, 10);
  const scannedAt = summary.scannedAt ? new Date(summary.scannedAt) : new Date();

  try {
    await prisma.thirteenFBuysScanSnapshot.upsert({
      where: {
        scope_snapshotDate: {
          scope,
          snapshotDate,
        },
      },
      create: {
        scope,
        quarter: summary.quarter || '2026-Q3',
        snapshotDate,
        featuredInstitutionCount: summary.featuredInstitutionCount ?? 0,
        totalCandidatesFound: summary.totalCandidatesFound ?? 0,
        scannedCount: summary.scannedCount ?? 0,
        ge5xCount: summary.counts?.ge5x ?? 0,
        between3x5xCount: summary.counts?.between3x5x ?? 0,
        between1x3xCount: summary.counts?.between1x3x ?? 0,
        lt1xCount: summary.counts?.lt1x ?? 0,
        payload,
        scannedAt,
      },
      update: {
        quarter: summary.quarter || '2026-Q3',
        featuredInstitutionCount: summary.featuredInstitutionCount ?? 0,
        totalCandidatesFound: summary.totalCandidatesFound ?? 0,
        scannedCount: summary.scannedCount ?? 0,
        ge5xCount: summary.counts?.ge5x ?? 0,
        between3x5xCount: summary.counts?.between3x5x ?? 0,
        between1x3xCount: summary.counts?.between1x3x ?? 0,
        lt1xCount: summary.counts?.lt1x ?? 0,
        payload,
        scannedAt,
      },
    });
  } catch (err) {
    console.warn('[13f-signal] failed persisting featured scan summary to DB:', err);
  }

  try {
    fs.mkdirSync(path.dirname(FEATURED_SCAN_CACHE_PATH), { recursive: true });
    fs.writeFileSync(FEATURED_SCAN_CACHE_PATH, JSON.stringify(summary, null, 2), 'utf8');
  } catch (err) {
    console.warn('[13f-signal] failed persisting featured scan summary to disk:', err);
  }
  return summary;
};

export interface BuyCandidateRecord {
  ticker: string;
  companyName: string;
  sector: string;
  quarter: string;
  featuredBuyers: FeaturedScanBuyerRef[];
  newCount: number;
  addCount: number;
  maxBuyerWeightPct: number;
  totalBuyValueUsd: number;
}

export const extractBuysCandidatesForCiks = async (params: {
  ciks: string[];
  quarter?: ThirteenFQuarterId;
}): Promise<{
  quarter: ThirteenFQuarterId;
  institutionCount: number;
  institutionCiks: string[];
  institutionNames: string[];
  candidates: BuyCandidateRecord[];
}> => {
  const uniqueCiks = [
    ...new Set(params.ciks.map((c) => resolveInstitutionCik(c)).filter(Boolean)),
  ].slice(0, MAX_SCAN_INSTITUTIONS);

  const bundlesRaw = await runWithConcurrency(uniqueCiks, BUNDLE_CONCURRENCY, (cik) =>
    loadInstitutionBundle(cik, params.quarter)
  );
  const bundles = bundlesRaw.filter((b): b is InstitutionQuarterBundle => b !== null);

  const latestQuarter: ThirteenFQuarterId =
    bundles[0]?.holdings.summary.quarter ?? params.quarter ?? '2026-Q3';

  const byTicker = new Map<string, BuyCandidateRecord>();

  for (const bundle of bundles) {
    const holdingWeightMap = new Map<string, { weightPct: number; marketValueUsd: number }>();
    for (const h of bundle.holdings.holdings) {
      const t = normalizeTicker(h.ticker);
      if (t) {
        holdingWeightMap.set(t, {
          weightPct: round1(h.portfolioWeightPct ?? 0),
          marketValueUsd: h.marketValueUsd ?? 0,
        });
      }
    }

    for (const ch of bundle.changes.changes) {
      if (ch.category !== 'NEW' && ch.category !== 'ADD') continue;
      const t = normalizeTicker(ch.ticker);
      if (!t || !/^[A-Z0-9.-]{1,8}$/.test(t)) continue;

      const held = holdingWeightMap.get(t);
      const weightPct = held?.weightPct ?? round1(ch.currentWeightPct ?? 0);
      const marketValueUsd = held?.marketValueUsd ?? ch.currentMarketValueUsd ?? 0;
      const priorShares = ch.priorShares ?? 0;
      const sharesDeltaPct =
        ch.category === 'NEW'
          ? null
          : priorShares > 0
            ? round1((ch.sharesDelta / priorShares) * 100)
            : null;

      const buyer: FeaturedScanBuyerRef = {
        cik: bundle.cik,
        institutionName: bundle.name,
        action: ch.category,
        weightPct,
        sharesDeltaPct,
        marketValueUsd,
      };

      const existing = byTicker.get(t);
      if (!existing) {
        byTicker.set(t, {
          ticker: t,
          companyName: ch.name || t,
          sector: ch.sector || 'Equity',
          quarter: bundle.holdings.summary.quarter,
          featuredBuyers: [buyer],
          newCount: ch.category === 'NEW' ? 1 : 0,
          addCount: ch.category === 'ADD' ? 1 : 0,
          maxBuyerWeightPct: weightPct,
          totalBuyValueUsd: marketValueUsd,
        });
      } else if (!existing.featuredBuyers.some((b) => b.cik === bundle.cik)) {
        existing.featuredBuyers.push(buyer);
        if (ch.category === 'NEW') existing.newCount += 1;
        else existing.addCount += 1;
        existing.maxBuyerWeightPct = Math.max(existing.maxBuyerWeightPct, weightPct);
        existing.totalBuyValueUsd += marketValueUsd;
      }
    }
  }

  const candidates = [...byTicker.values()]
    .map((c) => ({
      ...c,
      featuredBuyers: [...c.featuredBuyers].sort((a, b) => b.weightPct - a.weightPct),
    }))
    .sort((a, b) => {
      if (b.featuredBuyers.length !== a.featuredBuyers.length) {
        return b.featuredBuyers.length - a.featuredBuyers.length;
      }
      if (b.maxBuyerWeightPct !== a.maxBuyerWeightPct) {
        return b.maxBuyerWeightPct - a.maxBuyerWeightPct;
      }
      return b.totalBuyValueUsd - a.totalBuyValueUsd;
    });

  return {
    quarter: latestQuarter,
    institutionCount: bundles.length,
    institutionCiks: bundles.map((b) => b.cik),
    institutionNames: bundles.map((b) => b.name),
    candidates,
  };
};

export const scanFeaturedBuysAsymmetry = async (params: {
  featuredCiks: string[];
  quarter?: ThirteenFQuarterId;
  maxTickers?: number;
}): Promise<FeaturedScanResponse> => {
  const uniqueCiks = [
    ...new Set(params.featuredCiks.map((c) => resolveInstitutionCik(c)).filter(Boolean)),
  ].slice(0, MAX_SCAN_INSTITUTIONS);

  const maxTickers = clamp(params.maxTickers ?? 80, 10, 150);

  const bundlesRaw = await runWithConcurrency(uniqueCiks, BUNDLE_CONCURRENCY, (cik) =>
    loadInstitutionBundle(cik, params.quarter)
  );
  const bundles = bundlesRaw.filter((b): b is InstitutionQuarterBundle => b !== null);

  const latestQuarter: ThirteenFQuarterId =
    bundles[0]?.holdings.summary.quarter ?? params.quarter ?? '2026-Q3';

  const byTicker = new Map<
    string,
    {
      ticker: string;
      companyName: string;
      sector: string;
      quarter: string;
      featuredBuyers: FeaturedScanBuyerRef[];
      newCount: number;
      addCount: number;
      maxBuyerWeightPct: number;
      totalBuyValueUsd: number;
    }
  >();

  for (const bundle of bundles) {
    const holdingWeightMap = new Map<string, { weightPct: number; marketValueUsd: number }>();
    for (const h of bundle.holdings.holdings) {
      const t = normalizeTicker(h.ticker);
      if (t) {
        holdingWeightMap.set(t, {
          weightPct: round1(h.portfolioWeightPct ?? 0),
          marketValueUsd: h.marketValueUsd ?? 0,
        });
      }
    }

    for (const ch of bundle.changes.changes) {
      if (ch.category !== 'NEW' && ch.category !== 'ADD') continue;
      const t = normalizeTicker(ch.ticker);
      if (!t || !/^[A-Z0-9.-]{1,8}$/.test(t)) continue;

      const held = holdingWeightMap.get(t);
      const weightPct = held?.weightPct ?? round1(ch.currentWeightPct ?? 0);
      const marketValueUsd = held?.marketValueUsd ?? ch.currentMarketValueUsd ?? 0;
      const priorShares = ch.priorShares ?? 0;
      const sharesDeltaPct =
        ch.category === 'NEW'
          ? null
          : priorShares > 0
            ? round1((ch.sharesDelta / priorShares) * 100)
            : null;

      const buyer: FeaturedScanBuyerRef = {
        cik: bundle.cik,
        institutionName: bundle.name,
        action: ch.category,
        weightPct,
        sharesDeltaPct,
        marketValueUsd,
      };

      const existing = byTicker.get(t);
      if (!existing) {
        byTicker.set(t, {
          ticker: t,
          companyName: ch.name || t,
          sector: ch.sector || 'Equity',
          quarter: bundle.holdings.summary.quarter,
          featuredBuyers: [buyer],
          newCount: ch.category === 'NEW' ? 1 : 0,
          addCount: ch.category === 'ADD' ? 1 : 0,
          maxBuyerWeightPct: weightPct,
          totalBuyValueUsd: marketValueUsd,
        });
      } else {
        if (!existing.featuredBuyers.some((b) => b.cik === bundle.cik)) {
          existing.featuredBuyers.push(buyer);
          if (ch.category === 'NEW') existing.newCount += 1;
          else existing.addCount += 1;
          existing.maxBuyerWeightPct = Math.max(existing.maxBuyerWeightPct, weightPct);
          existing.totalBuyValueUsd += marketValueUsd;
        }
      }
    }
  }

  // Prioritize multi-institution buys and higher portfolio weights first
  const allCandidates = [...byTicker.values()].sort((a, b) => {
    if (b.featuredBuyers.length !== a.featuredBuyers.length) {
      return b.featuredBuyers.length - a.featuredBuyers.length;
    }
    if (b.maxBuyerWeightPct !== a.maxBuyerWeightPct) {
      return b.maxBuyerWeightPct - a.maxBuyerWeightPct;
    }
    return b.totalBuyValueUsd - a.totalBuyValueUsd;
  });

  const targetCandidates = allCandidates.slice(0, maxTickers);
  const asymmetryMap = await assessTickersQuantAsymmetryBatch(
    targetCandidates.map((c) => c.ticker),
    { concurrency: 6 }
  );

  const ge5x: FeaturedScanItem[] = [];
  const between3x5x: FeaturedScanItem[] = [];
  const between1x3x: FeaturedScanItem[] = [];
  const lt1x: FeaturedScanItem[] = [];

  for (const cand of targetCandidates) {
    const asym = asymmetryMap.get(cand.ticker) ?? null;
    const rr = asym?.status === 'READY' ? asym.riskRewardRatio : null;

    let bucket: FeaturedScanBucket = 'LT_1X';
    if (rr !== null && rr >= 5.0) {
      bucket = 'GE_5X';
    } else if (rr !== null && rr >= 3.0) {
      bucket = 'BETWEEN_3X_5X';
    } else if (rr !== null && rr >= 1.0) {
      bucket = 'BETWEEN_1X_3X';
    } else {
      bucket = 'LT_1X';
    }

    cand.featuredBuyers.sort((a, b) => b.weightPct - a.weightPct);

    const item: FeaturedScanItem = {
      ticker: cand.ticker,
      companyName: asym?.companyName || cand.companyName,
      sector: cand.sector,
      quarter: cand.quarter,
      featuredBuyers: cand.featuredBuyers,
      newCount: cand.newCount,
      addCount: cand.addCount,
      maxBuyerWeightPct: cand.maxBuyerWeightPct,
      totalBuyValueUsd: cand.totalBuyValueUsd,
      status: asym?.status ?? 'INSUFFICIENT_DATA',
      currentPriceUsd: asym?.currentPriceUsd ?? null,
      vBearUsd: asym?.vBearUsd ?? null,
      vBaseUsd: asym?.vBaseUsd ?? null,
      strikePrice5xUsd: asym?.strikePrice5xUsd ?? null,
      distanceToStrike5xPct: asym?.distanceToStrike5xPct ?? null,
      baseUpsidePct: asym?.baseUpsidePct ?? null,
      effectiveDownsidePct: asym?.effectiveDownsidePct ?? null,
      riskRewardRatio: rr,
      suggestedMaxPositionPct: asym?.suggestedMaxPositionPct ?? null,
      isFragile: Boolean(asym?.fragility?.isFragile),
      fragilitySummaryCn: asym?.fragility?.summaryCn ?? '暂无财务体检数据',
      isFinancialModel: Boolean(asym?.isFinancialModel),
      bucket,
    };

    if (bucket === 'GE_5X') ge5x.push(item);
    else if (bucket === 'BETWEEN_3X_5X') between3x5x.push(item);
    else if (bucket === 'BETWEEN_1X_3X') between1x3x.push(item);
    else lt1x.push(item);
  }

  const sortByRrDesc = (a: FeaturedScanItem, b: FeaturedScanItem) => {
    const ra = a.riskRewardRatio ?? -1;
    const rb = b.riskRewardRatio ?? -1;
    if (rb !== ra) return rb - ra;
    return b.maxBuyerWeightPct - a.maxBuyerWeightPct;
  };
  ge5x.sort(sortByRrDesc);
  between3x5x.sort(sortByRrDesc);
  between1x3x.sort(sortByRrDesc);
  lt1x.sort(sortByRrDesc);

  const now = new Date();
  const snapshotDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
    2,
    '0'
  )}-${String(now.getDate()).padStart(2, '0')}`;

  const response: FeaturedScanResponse = {
    scannedAt: now.toISOString(),
    snapshotDate,
    quarter: latestQuarter,
    featuredInstitutionCount: bundles.length,
    featuredInstitutionCiks: bundles.map((b) => b.cik),
    featuredInstitutionNames: bundles.map((b) => b.name),
    totalCandidatesFound: allCandidates.length,
    scannedCount: targetCandidates.length,
    counts: {
      ge5x: ge5x.length,
      between3x5x: between3x5x.length,
      between1x3x: between1x3x.length,
      lt1x: lt1x.length,
      lt3x: between1x3x.length + lt1x.length,
    },
    groups: {
      ge5x,
      between3x5x,
      between1x3x,
      lt1x,
    },
  };

  await saveFeaturedScanSummary(response, 'featured');
  return response;
};
