import express from 'express';
import type {
  ThirteenFAggregateDashboardRequest,
  ThirteenFHoldingSortField,
  ThirteenFPerformanceSortMode,
  ThirteenFQuarterId,
  ThirteenFSortDirection,
} from '../../types/thirteenF.js';
import {
  enrichPerformanceQuotes,
  getAggregate,
  getCachedPerformance,
  getChanges,
  getHoldings,
  getPerformance,
  getPerformanceSkeleton,
  getPresetsMock,
  getSectorEnrichmentStatus,
  isThirteenFLiveDataEnabled,
  saveCachedPerformance,
  searchInstitutions,
} from '../services/thirteenFService.js';
import {
  computeStakeSinceDate,
  parseStakeLookbackDays,
} from '../../utils/thirteenFStakeLookback.js';
import {
  enrichStakeItem4,
  parseStakeOwnershipBatch,
} from '../services/thirteenFStakeParseService.js';
import { backfillStakePriorBatch } from '../services/thirteenFStakeBackfillService.js';
import { invalidateStakeHistoryMemoryCache } from '../services/thirteenFStakeHistoryService.js';
import {
  getStakeFeed,
  isImportantTrackingEnabled,
  invalidateStakeFeedCache,
} from '../services/thirteenFStakeService.js';
import { getThirteenFCacheStatus } from '../services/thirteenFEdgarService.js';
import {
  getUserThirteenFTrackerState,
  saveUserThirteenFTrackerState,
} from '../services/thirteenFUserStateService.js';
import {
  extractBuysCandidatesForCiks,
  getInstitutionProfile,
  getLastFeaturedScanSummary,
  getSmartMoneySignals,
  getTickerInstitutionalLookup,
  saveFeaturedScanSummary,
  scanFeaturedBuysAsymmetry,
} from '../services/thirteenFSignalService.js';
import { getConvictionFunnel } from '../services/convictionFunnelService.js';
import {
  createCustomReadingSource,
  deleteCustomReadingSource,
  deleteReadingInsight,
  ingestCustomCommentary,
  listReadingInsights,
  patrolOpenSources,
  updateReadingSource,
} from '../services/readingInsightsService.js';
import {
  assessTickerQuantAsymmetry,
  assessTickersQuantAsymmetryBatch,
} from '../services/quantAsymmetryService.js';
import {
  deleteTickerLookupSnapshot,
  getTickerSnapshotHistory,
  listSavedTickerSnapshotSummaries,
  saveTickerLookupSnapshot,
} from '../services/tickerLookupSnapshotService.js';
import { patrolMediaChannels } from '../services/mediaInsightsService.js';
import type {
  CreateReadingSourceRequest,
  IngestCommentaryRequest,
  UpdateReadingSourceRequest,
} from '../../types/convictionFunnel.js';
import type { ThirteenFUserTrackerState } from '../../types/thirteenF.js';

const router = express.Router();

const parseQuarter = (value: unknown): ThirteenFQuarterId | undefined => {
  const text = String(value || '').trim();
  if (/^\d{4}-Q[1-4]$/.test(text)) {
    return text as ThirteenFQuarterId;
  }
  return undefined;
};

const parseRefresh = (value: unknown): boolean =>
  value === 'true' || value === '1' || value === true;

router.get('/status', (_req, res) => {
  res.json({
    ok: true,
    data: {
      liveDataEnabled: isThirteenFLiveDataEnabled(),
      importantTrackingEnabled: isImportantTrackingEnabled(),
      cache: getThirteenFCacheStatus(),
    },
  });
});

router.get('/institutions/search', async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const items = await searchInstitutions(q);
    res.json({ ok: true, data: { items } });
  } catch (error) {
    console.error('[13f] search failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Search failed',
    });
  }
});

router.get('/presets', (_req, res) => {
  res.json({ ok: true, data: { presets: getPresetsMock() } });
});

router.get('/user-state', async (req, res) => {
  try {
    const state = await getUserThirteenFTrackerState(req.user!.id);
    res.json({ ok: true, data: state });
  } catch (error) {
    console.error('[13f] user-state get failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to load 13F preferences',
    });
  }
});

router.put('/user-state', async (req, res) => {
  try {
    const body = (req.body ?? {}) as Partial<ThirteenFUserTrackerState>;
    const state = await saveUserThirteenFTrackerState(req.user!.id, {
      watchlist: Array.isArray(body.watchlist) ? body.watchlist : [],
      starredCiks: Array.isArray(body.starredCiks) ? body.starredCiks : [],
      stakeCiks: Array.isArray(body.stakeCiks) ? body.stakeCiks : [],
      stakeLookbackDays: body.stakeLookbackDays ?? 180,
    });
    res.json({ ok: true, data: state });
  } catch (error) {
    console.error('[13f] user-state save failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to save 13F preferences',
    });
  }
});

router.get('/institutions/:cik/quarters', async (req, res) => {
  try {
    const holdings = await getHoldings(req.params.cik);
    res.json({ ok: true, data: { quarters: holdings.availableQuarters } });
  } catch (error) {
    console.error('[13f] quarters failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to load quarters',
    });
  }
});

router.get('/institutions/:cik/holdings', async (req, res) => {
  try {
    const quarter = parseQuarter(req.query.quarter);
    const sortBy =
      req.query.sortBy === 'marketValue'
        ? ('marketValue' as ThirteenFHoldingSortField)
        : 'portfolioWeight';
    const sortDir =
      req.query.sortDir === 'asc' ? ('asc' as ThirteenFSortDirection) : 'desc';
    const forceRefresh = parseRefresh(req.query.refresh);
    const data = await getHoldings(req.params.cik, quarter, sortBy, sortDir, { forceRefresh });
    res.json({ ok: true, data });
  } catch (error) {
    console.error('[13f] holdings failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to load holdings',
    });
  }
});

router.get('/institutions/:cik/changes', async (req, res) => {
  try {
    const quarter = parseQuarter(req.query.quarter);
    const forceRefresh = parseRefresh(req.query.refresh);
    const data = await getChanges(req.params.cik, quarter, { forceRefresh });
    res.json({ ok: true, data });
  } catch (error) {
    console.error('[13f] changes failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to load changes',
    });
  }
});

router.get('/institutions/:cik/sector-enrichment', async (req, res) => {
  try {
    const quarter = parseQuarter(req.query.quarter);
    const data = await getSectorEnrichmentStatus(req.params.cik, quarter);
    res.json({ ok: true, data });
  } catch (error) {
    console.error('[13f] sector-enrichment status failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to load sector enrichment status',
    });
  }
});

router.post('/aggregate', async (req, res) => {
  try {
    const body = req.body as ThirteenFAggregateDashboardRequest;
    const ciks = Array.isArray(body?.ciks) ? body.ciks.map(String) : [];
    if (ciks.length === 0) {
      return res.status(400).json({ ok: false, error: 'ciks is required' });
    }
    const data = await getAggregate({
      ciks,
      quarter: parseQuarter(body.quarter),
      minInstitutionCount: Number.isFinite(Number(body.minInstitutionCount))
        ? Number(body.minInstitutionCount)
        : 2,
    });
    res.json({ ok: true, data });
  } catch (error) {
    console.error('[13f] aggregate failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to load aggregate',
    });
  }
});

router.post('/performance', async (req, res) => {
  try {
    const ciks = Array.isArray(req.body?.ciks) ? req.body.ciks.map(String) : [];
    if (ciks.length === 0) {
      return res.status(400).json({ ok: false, error: 'ciks is required' });
    }
    const sortMode: ThirteenFPerformanceSortMode =
      req.body?.sortMode === 'by_return_pct' ? 'by_return_pct' : 'by_position_delta';
    const quarter = parseQuarter(req.body?.quarter);
    const forceRefresh = req.body?.refresh === true;

    if (req.body?.cachedOnly === true && !forceRefresh) {
      const cached = getCachedPerformance(ciks, quarter, sortMode);
      if (!cached) {
        return res.status(404).json({ ok: false, error: 'cache_miss' });
      }
      return res.json({ ok: true, data: cached, cacheHit: true });
    }

    const data =
      req.body?.skeleton === true
        ? await getPerformanceSkeleton(ciks, quarter, sortMode)
        : await getPerformance(ciks, quarter, sortMode, { forceRefresh });
    res.json({ ok: true, data, cacheHit: false });
  } catch (error) {
    console.error('[13f] performance failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to load performance',
    });
  }
});

router.put('/performance/cache', async (req, res) => {
  try {
    const ciks = Array.isArray(req.body?.ciks) ? req.body.ciks.map(String) : [];
    const data = req.body?.data;
    if (ciks.length === 0 || !data || typeof data !== 'object') {
      return res.status(400).json({ ok: false, error: 'ciks and data are required' });
    }
    const sortMode: ThirteenFPerformanceSortMode =
      req.body?.sortMode === 'by_return_pct' ? 'by_return_pct' : 'by_position_delta';
    saveCachedPerformance(ciks, parseQuarter(req.body?.quarter), sortMode, data);
    res.json({ ok: true });
  } catch (error) {
    console.error('[13f] performance cache save failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to save performance cache',
    });
  }
});

router.post('/performance/enrich', async (req, res) => {
  try {
    const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];
    if (entries.length === 0) {
      return res.status(400).json({ ok: false, error: 'entries is required' });
    }
    const quotes = await enrichPerformanceQuotes(
      entries.map((entry: Record<string, unknown>) => ({
        ticker: String(entry.ticker || ''),
        anchorDate: String(entry.anchorDate || ''),
        reportDate: String(entry.reportDate || ''),
        impliedReferencePriceUsd:
          entry.impliedReferencePriceUsd == null
            ? null
            : Number(entry.impliedReferencePriceUsd),
      }))
    );
    res.json({ ok: true, data: { quotes } });
  } catch (error) {
    console.error('[13f] performance enrich failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to enrich performance quotes',
    });
  }
});

router.post('/stake-feed', async (req, res) => {
  try {
    const ciks = Array.isArray(req.body?.ciks) ? req.body.ciks.map(String) : [];
    if (ciks.length === 0) {
      return res.status(400).json({ ok: false, error: 'ciks is required' });
    }
    const limit = Number.isFinite(Number(req.body?.limit)) ? Number(req.body.limit) : 100;
    const limitPerInstitution = Number.isFinite(Number(req.body?.limitPerInstitution))
      ? Number(req.body.limitPerInstitution)
      : 20;
    const lookbackDays = parseStakeLookbackDays(req.body?.lookbackDays);
    const sinceDate =
      typeof req.body?.sinceDate === 'string' && req.body.sinceDate.trim()
        ? req.body.sinceDate.trim()
        : computeStakeSinceDate(lookbackDays);
    const forceRefresh = req.body?.refresh === true;
    const data = await getStakeFeed({
      ciks,
      limit,
      limitPerInstitution,
      sinceDate,
      lookbackDays,
      forceRefresh,
    });
    res.json({ ok: true, data });
  } catch (error) {
    console.error('[13f] stake-feed failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to load stake feed',
    });
  }
});

router.post('/stake-feed/refresh', async (req, res) => {
  try {
    invalidateStakeFeedCache();
    invalidateStakeHistoryMemoryCache();
    const ciks = Array.isArray(req.body?.ciks) ? req.body.ciks.map(String) : [];
    if (ciks.length === 0) {
      return res.status(400).json({ ok: false, error: 'ciks is required' });
    }
    const limit = Number.isFinite(Number(req.body?.limit)) ? Number(req.body.limit) : 100;
    const limitPerInstitution = Number.isFinite(Number(req.body?.limitPerInstitution))
      ? Number(req.body.limitPerInstitution)
      : 20;
    const lookbackDays = parseStakeLookbackDays(req.body?.lookbackDays);
    const sinceDate =
      typeof req.body?.sinceDate === 'string' && req.body.sinceDate.trim()
        ? req.body.sinceDate.trim()
        : computeStakeSinceDate(lookbackDays);
    const data = await getStakeFeed({
      ciks,
      limit,
      limitPerInstitution,
      sinceDate,
      lookbackDays,
      forceRefresh: true,
    });
    res.json({ ok: true, data });
  } catch (error) {
    console.error('[13f] stake-feed refresh failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to refresh stake feed',
    });
  }
});

router.post('/stake-feed/parse', async (req, res) => {
  try {
    const filings = Array.isArray(req.body?.filings) ? req.body.filings : [];
    if (filings.length === 0) {
      return res.status(400).json({ ok: false, error: 'filings is required' });
    }
    const data = await parseStakeOwnershipBatch({ filings });
    res.json({ ok: true, data });
  } catch (error) {
    console.error('[13f] stake-feed parse failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to parse stake filings',
    });
  }
});

router.post('/stake-feed/backfill-prior', async (req, res) => {
  try {
    const filings = Array.isArray(req.body?.filings) ? req.body.filings : [];
    if (filings.length === 0) {
      return res.status(400).json({ ok: false, error: 'filings is required' });
    }
    const data = await backfillStakePriorBatch({ filings });
    res.json({ ok: true, data });
  } catch (error) {
    console.error('[13f] stake-feed backfill-prior failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to backfill stake prior ownership',
    });
  }
});

router.post('/stake-feed/item4', async (req, res) => {
  try {
    const accessionNumber = String(req.body?.accessionNumber ?? '').trim();
    const documentUrl = String(req.body?.documentUrl ?? '').trim();
    const formType = String(req.body?.formType ?? '').trim();
    const filerName = String(req.body?.filerName ?? '').trim();
    if (!accessionNumber || !documentUrl || !formType) {
      return res.status(400).json({ ok: false, error: 'accessionNumber, documentUrl, and formType are required' });
    }
    const data = await enrichStakeItem4({
      accessionNumber,
      documentUrl,
      formType,
      filerName,
      targetCompanyName:
        typeof req.body?.targetCompanyName === 'string' ? req.body.targetCompanyName : null,
      filingDate: typeof req.body?.filingDate === 'string' ? req.body.filingDate : undefined,
    });
    res.json({
      ok: true,
      data: {
        accessionNumber,
        item4Summary: data.item4Summary,
        item4SummaryStatus: data.item4SummaryStatus,
      },
    });
  } catch (error) {
    console.error('[13f] stake-feed item4 failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to enrich Item 4 summary',
    });
  }
});

router.post('/signals', async (req, res) => {
  try {
    const ciks = Array.isArray(req.body?.ciks) ? req.body.ciks.map(String) : [];
    if (ciks.length === 0) {
      return res.status(400).json({ ok: false, error: 'ciks is required' });
    }
    const quarter = parseQuarter(req.body?.quarter);
    const forceRefresh = parseRefresh(req.body?.refresh);
    const data = await getSmartMoneySignals({ ciks, quarter, forceRefresh });
    res.json({ ok: true, data });
  } catch (error) {
    console.error('[13f] signals failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to build smart money signals',
    });
  }
});

router.get('/institutions/:cik/profile', async (req, res) => {
  try {
    const quarter = parseQuarter(req.query.quarter);
    const data = await getInstitutionProfile(req.params.cik, quarter);
    res.json({ ok: true, data });
  } catch (error) {
    console.error('[13f] institution profile failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to load institution profile',
    });
  }
});

router.get('/tickers/snapshots', async (_req, res) => {
  try {
    const items = await listSavedTickerSnapshotSummaries();
    res.json({ ok: true, data: { items } });
  } catch (error) {
    console.error('[13f] list ticker snapshots failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to list snapshots',
    });
  }
});

router.get('/tickers/snapshots/:ticker', async (req, res) => {
  try {
    const ticker = String(req.params.ticker || '').trim();
    const date = typeof req.query.date === 'string' ? req.query.date.trim() : undefined;
    if (!ticker) {
      return res.status(400).json({ ok: false, error: 'ticker is required' });
    }
    const data = await getTickerSnapshotHistory(ticker, date);
    res.json({ ok: true, data });
  } catch (error) {
    console.error('[13f] get ticker snapshot failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to load snapshot',
    });
  }
});

router.post('/tickers/snapshots', async (req, res) => {
  try {
    const ticker = String(req.body?.ticker || '').trim();
    const lookup = req.body?.lookup;
    const asymmetry = req.body?.asymmetry ?? null;
    if (!ticker || !lookup) {
      return res.status(400).json({ ok: false, error: 'ticker and lookup are required' });
    }
    const saved = await saveTickerLookupSnapshot({ ticker, lookup, asymmetry });
    res.json({ ok: true, data: saved });
  } catch (error) {
    console.error('[13f] save ticker snapshot failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to save snapshot',
    });
  }
});

router.delete('/tickers/snapshots/:ticker/:date', async (req, res) => {
  try {
    const ticker = String(req.params.ticker || '').trim();
    const date = String(req.params.date || '').trim();
    const deleted = await deleteTickerLookupSnapshot(ticker, date);
    if (!deleted) {
      return res.status(404).json({ ok: false, error: 'Snapshot not found' });
    }
    res.json({ ok: true, data: { ticker, snapshotDate: date, deleted: true } });
  } catch (error) {
    console.error('[13f] delete ticker snapshot failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to delete snapshot',
    });
  }
});

router.get('/tickers/scan-featured', async (_req, res) => {
  try {
    const data = await getLastFeaturedScanSummary();
    res.json({ ok: true, data });
  } catch (error) {
    console.error('[13f] load last featured scan failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to load featured scan',
    });
  }
});

router.post('/tickers/buys-candidates', async (req, res) => {
  try {
    const ciks = Array.isArray(req.body?.ciks)
      ? req.body.ciks.map(String).filter(Boolean)
      : [];
    if (ciks.length === 0) {
      return res.status(400).json({ ok: false, error: 'ciks is required' });
    }
    const quarter = parseQuarter(req.body?.quarter);
    const data = await extractBuysCandidatesForCiks({ ciks, quarter });
    res.json({ ok: true, data });
  } catch (error) {
    console.error('[13f] extract buys candidates failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to extract NEW/ADD candidates',
    });
  }
});

router.post('/tickers/scan-featured/save', async (req, res) => {
  try {
    const summary = req.body?.summary;
    const scope = req.body?.scope === 'featured' ? 'featured' : 'all';
    if (!summary || !summary.groups || !summary.counts) {
      return res.status(400).json({ ok: false, error: 'valid summary is required' });
    }
    const saved = await saveFeaturedScanSummary(summary, scope);
    res.json({ ok: true, data: saved });
  } catch (error) {
    console.error('[13f] save featured scan summary failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to save scan summary',
    });
  }
});

router.post('/tickers/scan-featured', async (req, res) => {
  try {
    const featuredCiks = Array.isArray(req.body?.featuredCiks)
      ? req.body.featuredCiks.map(String).filter(Boolean)
      : [];
    if (featuredCiks.length === 0) {
      return res.status(400).json({ ok: false, error: 'featuredCiks is required' });
    }
    const quarter = parseQuarter(req.body?.quarter);
    const maxTickers = Number.isFinite(Number(req.body?.maxTickers))
      ? Number(req.body.maxTickers)
      : undefined;
    const data = await scanFeaturedBuysAsymmetry({ featuredCiks, quarter, maxTickers });
    res.json({ ok: true, data });
  } catch (error) {
    console.error('[13f] scan featured buys failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to scan featured institutions',
    });
  }
});

router.post('/tickers/lookup', async (req, res) => {
  try {
    const ticker = String(req.body?.ticker ?? '').trim();
    const ciks = Array.isArray(req.body?.ciks) ? req.body.ciks.map(String) : [];
    if (!ticker) {
      return res.status(400).json({ ok: false, error: 'ticker is required' });
    }
    if (ciks.length === 0) {
      return res.status(400).json({ ok: false, error: 'ciks is required' });
    }
    const quarter = parseQuarter(req.body?.quarter);
    const data = await getTickerInstitutionalLookup({ ticker, ciks, quarter });
    res.json({ ok: true, data });
  } catch (error) {
    console.error('[13f] ticker lookup failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to lookup ticker holders',
    });
  }
});

router.post('/funnel', async (req, res) => {
  try {
    const ciks = Array.isArray(req.body?.ciks) ? req.body.ciks.map(String) : [];
    if (ciks.length === 0) {
      return res.status(400).json({ ok: false, error: 'ciks is required' });
    }
    const quarter = parseQuarter(req.body?.quarter);
    const forceRefresh = parseRefresh(req.body?.refresh);
    const data = await getConvictionFunnel({
      ciks,
      quarter,
      forceRefresh,
      userId: req.user?.id,
    });
    res.json({ ok: true, data });
  } catch (error) {
    console.error('[13f] conviction funnel failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to build conviction funnel',
    });
  }
});

router.get('/insights', (_req, res) => {
  try {
    const data = listReadingInsights();
    res.json({ ok: true, data });
  } catch (error) {
    console.error('[13f] list insights failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to list reading insights',
    });
  }
});

router.post('/insights/ingest', async (req, res) => {
  try {
    const body = (req.body ?? {}) as IngestCommentaryRequest;
    const data = await ingestCustomCommentary(body);
    res.json({ ok: true, data });
  } catch (error) {
    console.error('[13f] ingest commentary failed:', error);
    res.status(400).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to ingest commentary',
    });
  }
});

router.post('/insights/patrol', async (req, res) => {
  try {
    const sourceIds = Array.isArray(req.body?.sourceIds)
      ? req.body.sourceIds.map(String)
      : undefined;
    const maxItemsPerSource = Number.isFinite(Number(req.body?.maxItemsPerSource))
      ? Math.max(1, Math.min(8, Number(req.body.maxItemsPerSource)))
      : undefined;
    const data = await patrolOpenSources(sourceIds, maxItemsPerSource);
    res.json({ ok: true, data });
  } catch (error) {
    console.error('[13f] patrol sources failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to patrol reading sources',
    });
  }
});

router.post('/insights/patrol-media', async (req, res) => {
  try {
    const channelIds = Array.isArray(req.body?.channelIds)
      ? req.body.channelIds.map(String)
      : undefined;
    const data = await patrolMediaChannels(channelIds);
    res.json({ ok: true, data });
  } catch (error) {
    console.error('[13f] patrol media failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to patrol media channels',
    });
  }
});

router.post('/insights/sources', async (req, res) => {
  try {
    const body = (req.body ?? {}) as CreateReadingSourceRequest;
    const data = await createCustomReadingSource(body);
    res.json({ ok: true, data });
  } catch (error) {
    console.error('[13f] create custom source failed:', error);
    res.status(400).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to create reading source',
    });
  }
});

router.put('/insights/sources/:id', async (req, res) => {
  try {
    const body = (req.body ?? {}) as UpdateReadingSourceRequest;
    const data = await updateReadingSource(req.params.id, body);
    res.json({ ok: true, data });
  } catch (error) {
    console.error('[13f] update reading source failed:', error);
    res.status(400).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to update reading source',
    });
  }
});

router.delete('/insights/sources/:id', (req, res) => {
  try {
    const deleted = deleteCustomReadingSource(req.params.id);
    if (!deleted) {
      return res.status(404).json({ ok: false, error: 'Custom reading source not found' });
    }
    res.json({ ok: true, data: { id: req.params.id, deleted: true } });
  } catch (error) {
    console.error('[13f] delete custom source failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to delete reading source',
    });
  }
});

router.get('/asymmetry/:ticker', async (req, res) => {
  try {
    const ticker = String(req.params.ticker || '').trim();
    if (!ticker) {
      return res.status(400).json({ ok: false, error: 'ticker is required' });
    }
    const forceRefresh = parseRefresh(req.query.refresh);
    const lossBudgetRaw = Number(req.query.lossBudgetPct);
    const lossBudgetPct =
      Number.isFinite(lossBudgetRaw) && lossBudgetRaw > 0 ? lossBudgetRaw : undefined;
    const data = await assessTickerQuantAsymmetry(ticker, { forceRefresh, lossBudgetPct });
    res.json({ ok: true, data });
  } catch (error) {
    console.error('[13f] quant asymmetry lookup failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to assess asymmetry',
    });
  }
});

router.post('/asymmetry/batch', async (req, res) => {
  try {
    const tickers = Array.isArray(req.body?.tickers)
      ? req.body.tickers.map(String).filter(Boolean).slice(0, 30)
      : [];
    if (tickers.length === 0) {
      return res.json({ ok: true, data: { items: {} } });
    }
    const lossBudgetRaw = Number(req.body?.lossBudgetPct);
    const lossBudgetPct =
      Number.isFinite(lossBudgetRaw) && lossBudgetRaw > 0 ? lossBudgetRaw : undefined;
    const map = await assessTickersQuantAsymmetryBatch(tickers, {
      concurrency: 5,
      lossBudgetPct,
    });
    res.json({ ok: true, data: { items: Object.fromEntries(map.entries()) } });
  } catch (error) {
    console.error('[13f] quant asymmetry batch failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to assess batch asymmetry',
    });
  }
});

router.delete('/insights/:id', (req, res) => {
  try {
    const deleted = deleteReadingInsight(req.params.id);
    if (!deleted) {
      return res.status(404).json({ ok: false, error: 'Insight not found' });
    }
    res.json({ ok: true, data: { id: req.params.id, deleted: true } });
  } catch (error) {
    console.error('[13f] delete insight failed:', error);
    res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to delete insight',
    });
  }
});

export const thirteenFRouter = router;
