import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Language } from '../../types.ts';
import type {
  InstitutionalResearchContext,
  ThirteenFTickerLookupResponse,
} from '../../types/thirteenF.ts';
import type { AddWatchpoolPayload } from '../../hooks/useThirteenFWatchpool.ts';
import type {
  FeaturedScanBucket,
  FeaturedScanBuyerRef,
  FeaturedScanItem,
  FeaturedScanResponse,
  QuantAsymmetryAssessment,
  TickerLookupSnapshot,
  TickerLookupSnapshotSummary,
} from '../../types/quantAsymmetry.ts';
import { apiFetch, readApiError } from '../../utils/authenticatedFetch.ts';
import { formatUsdCompact } from '../../utils/thirteenFFormat.ts';
import {
  formatMarketPrice,
  getCurrencySymbolForMarket,
  parseStockTicker,
} from '../../utils/marketDetect.ts';
import {
  actionPillMeta,
  formatSignedPct,
  formatUsdPrice,
  ReplicabilityGauge,
} from './replicabilityUi.tsx';
import { QuantAsymmetryCard } from './QuantAsymmetryCard.tsx';
import {
  type BatchScanProgress,
  FeaturedBuysScanSummary,
} from './FeaturedBuysScanSummary.tsx';
import { SavedArchiveLibrary } from './SavedArchiveLibrary.tsx';

interface AvailableSnapshotDate {
  snapshotDate: string;
  savedAt: string;
  priceAtSnapshotUsd: number | null;
  riskRewardAtSnapshot: number | null;
}

interface TickerLookupClientCacheEntry {
  lookup: ThirteenFTickerLookupResponse;
  asymmetry: QuantAsymmetryAssessment | null;
  snapshotDate: string;
  savedAt: string;
  availableDates: AvailableSnapshotDate[];
}

const lookupClientCache = new Map<string, TickerLookupClientCacheEntry>();

const todayLocalDate = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
};

interface TickerInstitutionalLookupViewProps {
  language: Language;
  ciks: string[];
  watchlistInstitutions?: Array<{ cik: string; name: string }>;
  featuredCiks?: string[];
  initialTicker?: string | null;
  isInWatchpool: (ticker: string) => boolean;
  onToggleWatchpool: (payload: AddWatchpoolPayload) => void;
  onOpenInstitution: (cik: string) => void;
  onLaunchAiResearch: (context: InstitutionalResearchContext) => void;
}

const POPULAR_TICKERS = ['AAPL', 'NVDA', 'UBER', '00700.HK', '09988.HK', '600519.SH', '000858.SZ'];

const normCik10 = (cik: string): string => cik.replace(/\D/g, '').padStart(10, '0');

export const TickerInstitutionalLookupView: React.FC<TickerInstitutionalLookupViewProps> = ({
  language,
  ciks,
  watchlistInstitutions = [],
  featuredCiks = [],
  initialTicker,
  isInWatchpool,
  onToggleWatchpool,
  onOpenInstitution,
  onLaunchAiResearch,
}) => {
  const [query, setQuery] = useState(initialTicker || '');
  const [activeTicker, setActiveTicker] = useState(initialTicker || '');
  const [data, setData] = useState<ThirteenFTickerLookupResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asymmetry, setAsymmetry] = useState<QuantAsymmetryAssessment | null>(null);
  const [asymmetryLoading, setAsymmetryLoading] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);

  // Dated snapshot cache & history replay state
  const [savedSummaries, setSavedSummaries] = useState<TickerLookupSnapshotSummary[]>([]);
  const [availableDates, setAvailableDates] = useState<AvailableSnapshotDate[]>([]);
  const [activeSnapshotDate, setActiveSnapshotDate] = useState<string | null>(null);
  const [selectedHistoryDate, setSelectedHistoryDate] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);

  // Featured / All institutions batch NEW/ADD scan state
  const [featuredScan, setFeaturedScan] = useState<FeaturedScanResponse | null>(null);
  const [featuredScanning, setFeaturedScanning] = useState(false);
  const [featuredScanError, setFeaturedScanError] = useState<string | null>(null);
  const [scanProgress, setScanProgress] = useState<BatchScanProgress | null>(null);
  const scanCancelRef = useRef(false);
  const lastScanScopeRef = useRef<'featured' | 'all'>('featured');
  const resultsAnchorRef = useRef<HTMLDivElement>(null);

  const scrollToResults = useCallback(() => {
    window.setTimeout(() => {
      resultsAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  }, []);

  const loadSavedSummaries = useCallback(async () => {
    try {
      const res = await apiFetch('/api/13f/tickers/snapshots');
      if (!res.ok) return;
      const json = (await res.json()) as {
        ok: boolean;
        data?: { items?: TickerLookupSnapshotSummary[] };
      };
      if (json.data?.items) {
        setSavedSummaries(json.data.items);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadSavedSummaries();
    // Also restore last persisted featured-institutions scan summary if available
    apiFetch('/api/13f/tickers/scan-featured')
      .then(async (res) => {
        if (!res.ok) return;
        const json = (await res.json()) as { ok: boolean; data: FeaturedScanResponse | null };
        if (json.data) setFeaturedScan(json.data);
      })
      .catch(() => {
        // ignore
      });
  }, [loadSavedSummaries]);

  const runChunkedBuysScan = useCallback(
    async (scope: 'featured' | 'all') => {
      const targetCiks =
        scope === 'featured' && featuredCiks.length > 0 ? featuredCiks : ciks;
      if (targetCiks.length === 0) return;

      lastScanScopeRef.current = scope;
      scanCancelRef.current = false;
      setFeaturedScanning(true);
      setFeaturedScanError(null);

      const modeLabel =
        scope === 'all'
          ? language === 'cn'
            ? `全量扫描全部机构 (${targetCiks.length}家)`
            : `Full Scan (${targetCiks.length} funds)`
          : language === 'cn'
            ? `扫描精选机构 (${targetCiks.length}家)`
            : `Featured Scan (${targetCiks.length} funds)`;

      setScanProgress({ done: 0, total: 0, currentTickers: [], modeLabel });

      try {
        // Step 1: Pull all NEW/ADD candidate companies from target institutions
        const candRes = await apiFetch('/api/13f/tickers/buys-candidates', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ciks: targetCiks }),
        });
        if (!candRes.ok) throw new Error(await readApiError(candRes));
        const candJson = (await candRes.json()) as {
          ok: boolean;
          data: {
            quarter: string;
            institutionCount: number;
            institutionCiks?: string[];
            institutionNames: string[];
            candidates: Array<{
              ticker: string;
              companyName: string;
              sector: string;
              quarter: string;
              featuredBuyers: FeaturedScanBuyerRef[];
              newCount: number;
              addCount: number;
              maxBuyerWeightPct: number;
              totalBuyValueUsd: number;
            }>;
          };
        };

        const {
          quarter,
          institutionCount,
          institutionCiks = [],
          institutionNames,
          candidates,
        } = candJson.data;
        const total = candidates.length;
        setScanProgress({ done: 0, total, currentTickers: [], modeLabel });

        const ge5x: FeaturedScanItem[] = [];
        const between3x5x: FeaturedScanItem[] = [];
        const between1x3x: FeaturedScanItem[] = [];
        const lt1x: FeaturedScanItem[] = [];

        const sortByRrDesc = (a: FeaturedScanItem, b: FeaturedScanItem) => {
          const ra = a.riskRewardRatio ?? -1;
          const rb = b.riskRewardRatio ?? -1;
          if (rb !== ra) return rb - ra;
          return b.maxBuyerWeightPct - a.maxBuyerWeightPct;
        };

        const buildSummary = (scannedCount: number): FeaturedScanResponse => ({
          scannedAt: new Date().toISOString(),
          snapshotDate: todayLocalDate(),
          quarter,
          featuredInstitutionCount: institutionCount,
          featuredInstitutionCiks: institutionCiks.length > 0 ? institutionCiks : targetCiks.map(normCik10),
          featuredInstitutionNames: institutionNames,
          totalCandidatesFound: total,
          scannedCount,
          counts: {
            ge5x: ge5x.length,
            between3x5x: between3x5x.length,
            between1x3x: between1x3x.length,
            lt1x: lt1x.length,
            lt3x: between1x3x.length + lt1x.length,
          },
          groups: {
            ge5x: [...ge5x].sort(sortByRrDesc),
            between3x5x: [...between3x5x].sort(sortByRrDesc),
            between1x3x: [...between1x3x].sort(sortByRrDesc),
            lt1x: [...lt1x].sort(sortByRrDesc),
          },
        });

        // Step 2: Evaluate in chunks of 10 tickers with live progress & live group updates
        const CHUNK_SIZE = 10;
        let done = 0;

        for (let i = 0; i < total; i += CHUNK_SIZE) {
          if (scanCancelRef.current) break;
          const chunk = candidates.slice(i, i + CHUNK_SIZE);
          const tickers = chunk.map((c) => c.ticker);
          setScanProgress({ done, total, currentTickers: tickers, modeLabel });

          let itemsMap: Record<string, QuantAsymmetryAssessment> = {};
          try {
            const batchRes = await apiFetch('/api/13f/asymmetry/batch', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ tickers }),
            });
            if (batchRes.ok) {
              const batchJson = (await batchRes.json()) as {
                ok: boolean;
                data?: { items?: Record<string, QuantAsymmetryAssessment> };
              };
              itemsMap = batchJson.data?.items ?? {};
            }
          } catch {
            // continue next chunk gracefully
          }

          for (const cand of chunk) {
            const asym = itemsMap[cand.ticker] ?? null;
            const rr = asym?.status === 'READY' ? asym.riskRewardRatio : null;

            let bucket: FeaturedScanBucket = 'LT_1X';
            if (rr !== null && rr >= 5.0) bucket = 'GE_5X';
            else if (rr !== null && rr >= 3.0) bucket = 'BETWEEN_3X_5X';
            else if (rr !== null && rr >= 1.0) bucket = 'BETWEEN_1X_3X';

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

          done += chunk.length;
          setScanProgress({ done, total, currentTickers: tickers, modeLabel });
          setFeaturedScan(buildSummary(done));
        }

        // Step 3: Persist final summary to server disk so it survives reloads
        const finalSummary = buildSummary(done);
        setFeaturedScan(finalSummary);
        await apiFetch('/api/13f/tickers/scan-featured/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ summary: finalSummary, scope }),
        }).catch(() => {
          // non-blocking
        });
      } catch (err) {
        setFeaturedScanError(
          err instanceof Error ? err.message : '批量扫描建仓/增仓失败'
        );
      } finally {
        setFeaturedScanning(false);
        setScanProgress(null);
      }
    },
    [featuredCiks, ciks, language]
  );

  const missingInstitutions = useMemo(() => {
    if (!featuredScan || watchlistInstitutions.length === 0) return [];
    // Only show incremental sync hint when current summary looks like a full/multi-institution scan
    const coveredCiks = new Set<string>();
    for (const c of featuredScan.featuredInstitutionCiks ?? []) {
      coveredCiks.add(normCik10(c));
    }
    const allItems = [
      ...featuredScan.groups.ge5x,
      ...featuredScan.groups.between3x5x,
      ...featuredScan.groups.between1x3x,
      ...featuredScan.groups.lt1x,
    ];
    for (const item of allItems) {
      for (const b of item.featuredBuyers) {
        if (b.cik) coveredCiks.add(normCik10(b.cik));
      }
    }
    const coveredNamesLower = new Set(
      (featuredScan.featuredInstitutionNames ?? []).map((n) => n.trim().toLowerCase())
    );

    return watchlistInstitutions.filter((inst) => {
      const c10 = normCik10(inst.cik);
      if (coveredCiks.has(c10)) return false;
      const lowerName = inst.name.trim().toLowerCase();
      if (lowerName && coveredNamesLower.has(lowerName)) return false;
      // Soft prefix match for legacy snapshots (e.g. "Lazard Asset Management LLC" vs "Lazard")
      const firstWord = lowerName.split(/[\s,.]+/)[0];
      if (firstWord && firstWord.length >= 4) {
        for (const existing of coveredNamesLower) {
          if (existing.includes(firstWord)) return false;
        }
      }
      return true;
    });
  }, [featuredScan, watchlistInstitutions]);

  const handleIncrementalScanMissing = useCallback(async () => {
    if (!featuredScan || missingInstitutions.length === 0) return;
    const missingCiks = missingInstitutions.map((i) => i.cik);

    scanCancelRef.current = false;
    setFeaturedScanning(true);
    setFeaturedScanError(null);
    const modeLabel =
      language === 'cn'
        ? `增量补扫新增机构 (${missingCiks.length}家)`
        : `Incremental Sync (${missingCiks.length} funds)`;
    setScanProgress({ done: 0, total: 0, currentTickers: [], modeLabel });

    try {
      const candRes = await apiFetch('/api/13f/tickers/buys-candidates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ciks: missingCiks }),
      });
      if (!candRes.ok) throw new Error(await readApiError(candRes));
      const candJson = (await candRes.json()) as {
        ok: boolean;
        data: {
          quarter: string;
          institutionCount: number;
          institutionCiks?: string[];
          institutionNames: string[];
          candidates: Array<{
            ticker: string;
            companyName: string;
            sector: string;
            quarter: string;
            featuredBuyers: FeaturedScanBuyerRef[];
            newCount: number;
            addCount: number;
            maxBuyerWeightPct: number;
            totalBuyValueUsd: number;
          }>;
        };
      };

      const {
        institutionCiks = [],
        institutionNames,
        candidates,
      } = candJson.data;

      // Index existing items by ticker so we merge buyers without re-running SEC XBRL
      const itemMap = new Map<string, FeaturedScanItem>();
      for (const item of [
        ...featuredScan.groups.ge5x,
        ...featuredScan.groups.between3x5x,
        ...featuredScan.groups.between1x3x,
        ...featuredScan.groups.lt1x,
      ]) {
        itemMap.set(item.ticker.toUpperCase(), {
          ...item,
          featuredBuyers: [...item.featuredBuyers],
        });
      }

      const brandNewCandidates: typeof candidates = [];
      for (const cand of candidates) {
        const key = cand.ticker.toUpperCase();
        const existing = itemMap.get(key);
        if (!existing) {
          brandNewCandidates.push(cand);
          continue;
        }
        const existingCiks = new Set(existing.featuredBuyers.map((b) => normCik10(b.cik)));
        let changed = false;
        for (const buyer of cand.featuredBuyers) {
          if (!existingCiks.has(normCik10(buyer.cik))) {
            existing.featuredBuyers.push(buyer);
            if (buyer.action === 'NEW') existing.newCount += 1;
            else existing.addCount += 1;
            existing.maxBuyerWeightPct = Math.max(existing.maxBuyerWeightPct, buyer.weightPct);
            existing.totalBuyValueUsd += buyer.marketValueUsd;
            changed = true;
          }
        }
        if (changed) {
          existing.featuredBuyers.sort((a, b) => b.weightPct - a.weightPct);
        }
      }

      const sortByRrDesc = (a: FeaturedScanItem, b: FeaturedScanItem) => {
        const ra = a.riskRewardRatio ?? -1;
        const rb = b.riskRewardRatio ?? -1;
        if (rb !== ra) return rb - ra;
        return b.maxBuyerWeightPct - a.maxBuyerWeightPct;
      };

      const mergedCiks = [
        ...new Set([
          ...(featuredScan.featuredInstitutionCiks ?? []).map(normCik10),
          ...(institutionCiks.length > 0 ? institutionCiks : missingCiks).map(normCik10),
        ]),
      ];
      const mergedNames = [
        ...new Set([...(featuredScan.featuredInstitutionNames ?? []), ...institutionNames]),
      ];

      const buildMergedSummary = (evaluatedBrandNew: number): FeaturedScanResponse => {
        const ge5x: FeaturedScanItem[] = [];
        const between3x5x: FeaturedScanItem[] = [];
        const between1x3x: FeaturedScanItem[] = [];
        const lt1x: FeaturedScanItem[] = [];
        for (const item of itemMap.values()) {
          if (item.bucket === 'GE_5X') ge5x.push(item);
          else if (item.bucket === 'BETWEEN_3X_5X') between3x5x.push(item);
          else if (item.bucket === 'BETWEEN_1X_3X') between1x3x.push(item);
          else lt1x.push(item);
        }
        return {
          ...featuredScan,
          scannedAt: new Date().toISOString(),
          snapshotDate: todayLocalDate(),
          featuredInstitutionCount: mergedNames.length,
          featuredInstitutionCiks: mergedCiks,
          featuredInstitutionNames: mergedNames,
          totalCandidatesFound: itemMap.size + Math.max(0, brandNewCandidates.length - evaluatedBrandNew),
          scannedCount: itemMap.size,
          counts: {
            ge5x: ge5x.length,
            between3x5x: between3x5x.length,
            between1x3x: between1x3x.length,
            lt1x: lt1x.length,
            lt3x: between1x3x.length + lt1x.length,
          },
          groups: {
            ge5x: ge5x.sort(sortByRrDesc),
            between3x5x: between3x5x.sort(sortByRrDesc),
            between1x3x: between1x3x.sort(sortByRrDesc),
            lt1x: lt1x.sort(sortByRrDesc),
          },
        };
      };

      // Only evaluate brand-new tickers in chunks of 10
      const CHUNK_SIZE = 10;
      let done = 0;
      const total = brandNewCandidates.length;
      setScanProgress({ done: 0, total, currentTickers: [], modeLabel });

      for (let i = 0; i < total; i += CHUNK_SIZE) {
        if (scanCancelRef.current) break;
        const chunk = brandNewCandidates.slice(i, i + CHUNK_SIZE);
        const tickers = chunk.map((c) => c.ticker);
        setScanProgress({ done, total, currentTickers: tickers, modeLabel });

        let itemsMap: Record<string, QuantAsymmetryAssessment> = {};
        try {
          const batchRes = await apiFetch('/api/13f/asymmetry/batch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tickers }),
          });
          if (batchRes.ok) {
            const batchJson = (await batchRes.json()) as {
              ok: boolean;
              data?: { items?: Record<string, QuantAsymmetryAssessment> };
            };
            itemsMap = batchJson.data?.items ?? {};
          }
        } catch {
          // continue next chunk
        }

        for (const cand of chunk) {
          const asym = itemsMap[cand.ticker] ?? null;
          const rr = asym?.status === 'READY' ? asym.riskRewardRatio : null;
          let bucket: FeaturedScanBucket = 'LT_1X';
          if (rr !== null && rr >= 5.0) bucket = 'GE_5X';
          else if (rr !== null && rr >= 3.0) bucket = 'BETWEEN_3X_5X';
          else if (rr !== null && rr >= 1.0) bucket = 'BETWEEN_1X_3X';

          itemMap.set(cand.ticker.toUpperCase(), {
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
          });
        }

        done += chunk.length;
        setScanProgress({ done, total, currentTickers: tickers, modeLabel });
        setFeaturedScan(buildMergedSummary(done));
      }

      const finalSummary = buildMergedSummary(done);
      setFeaturedScan(finalSummary);
      await apiFetch('/api/13f/tickers/scan-featured/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ summary: finalSummary, scope: 'all' }),
      }).catch(() => {
        // non-blocking
      });
    } catch (err) {
      setFeaturedScanError(
        err instanceof Error ? err.message : '增量补扫新增机构失败'
      );
    } finally {
      setFeaturedScanning(false);
      setScanProgress(null);
    }
  }, [featuredScan, missingInstitutions, language]);

  useEffect(() => {
    if (initialTicker && initialTicker.trim()) {
      const norm = initialTicker.trim().toUpperCase();
      setQuery(norm);
      setActiveTicker(norm);
      setSelectedHistoryDate(null);
    }
  }, [initialTicker]);

  const ciksKey = useMemo(() => [...new Set(ciks)].sort().join(','), [ciks]);

  useEffect(() => {
    if (!activeTicker || !ciksKey) return;
    const stableCiks = ciksKey.split(',').filter(Boolean);
    let cancelled = false;
    const norm = activeTicker.trim().toUpperCase();
    const today = todayLocalDate();
    const isForceRefresh = refreshNonce > 0;

    const run = async () => {
      setError(null);

      // 1. Historical replay mode: fetch exact dated snapshot from server
      if (selectedHistoryDate) {
        setLoading(true);
        try {
          const res = await apiFetch(
            `/api/13f/tickers/snapshots/${encodeURIComponent(norm)}?date=${encodeURIComponent(
              selectedHistoryDate
            )}`
          );
          if (!res.ok) throw new Error(await readApiError(res));
          const json = (await res.json()) as {
            ok: boolean;
            data: {
              snapshot: TickerLookupSnapshot | null;
              availableDates: AvailableSnapshotDate[];
            };
          };
          if (!cancelled && json.data.snapshot) {
            setData(json.data.snapshot.lookup as ThirteenFTickerLookupResponse);
            setAsymmetry(json.data.snapshot.asymmetry ?? null);
            setActiveSnapshotDate(json.data.snapshot.snapshotDate);
            setLastSavedAt(json.data.snapshot.savedAt);
            setAvailableDates(json.data.availableDates);
          }
        } catch (err) {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : 'Failed to load historical snapshot');
          }
        } finally {
          if (!cancelled) setLoading(false);
        }
        return;
      }

      // 2. Fast client memory cache hit (same day, not force-refreshing)
      const memCached = lookupClientCache.get(norm);
      if (!isForceRefresh && memCached && memCached.snapshotDate === today) {
        setData(memCached.lookup);
        setAsymmetry(memCached.asymmetry);
        setActiveSnapshotDate(memCached.snapshotDate);
        setLastSavedAt(memCached.savedAt);
        setAvailableDates(memCached.availableDates);
        setLoading(false);
        setAsymmetryLoading(false);
        return;
      }

      setLoading(true);
      setAsymmetryLoading(true);

      // 3. Server persisted snapshot check (reuse today's snapshot without re-fetching)
      if (!isForceRefresh) {
        try {
          const snapRes = await apiFetch(
            `/api/13f/tickers/snapshots/${encodeURIComponent(norm)}`
          );
          if (snapRes.ok) {
            const snapJson = (await snapRes.json()) as {
              ok: boolean;
              data: {
                snapshot: TickerLookupSnapshot | null;
                isTodaySnapshot: boolean;
                availableDates: AvailableSnapshotDate[];
              };
            };
            if (!cancelled) {
              setAvailableDates(snapJson.data.availableDates);
            }
            if (snapJson.data.isTodaySnapshot && snapJson.data.snapshot?.lookup) {
              const snap = snapJson.data.snapshot;
              const lookupData = snap.lookup as ThirteenFTickerLookupResponse;
              const asymData = snap.asymmetry ?? null;
              lookupClientCache.set(norm, {
                lookup: lookupData,
                asymmetry: asymData,
                snapshotDate: snap.snapshotDate,
                savedAt: snap.savedAt,
                availableDates: snapJson.data.availableDates,
              });
              if (!cancelled) {
                setData(lookupData);
                setAsymmetry(asymData);
                setActiveSnapshotDate(snap.snapshotDate);
                setLastSavedAt(snap.savedAt);
                setLoading(false);
                setAsymmetryLoading(false);
              }
              return;
            }
          }
        } catch {
          // continue to live fetch
        }
      }

      // 4. Live fetch lookup + 5:1 asymmetry (skip 13F lookup for CN / HK markets!)
      try {
        const parsedInput = parseStockTicker(norm);
        const isUsMarket = parsedInput.market === 'US';

        let lookupData: ThirteenFTickerLookupResponse;
        let asymData: QuantAsymmetryAssessment | null = null;

        if (isUsMarket) {
          const [lookupRes, asymRes] = await Promise.all([
            apiFetch('/api/13f/tickers/lookup', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ticker: norm, ciks: stableCiks }),
            }),
            apiFetch(
              `/api/13f/asymmetry/${encodeURIComponent(norm)}${isForceRefresh ? '?refresh=1' : ''}`
            ).catch(() => null),
          ]);

          if (!lookupRes.ok) throw new Error(await readApiError(lookupRes));
          const lookupJson = (await lookupRes.json()) as {
            ok: boolean;
            data: ThirteenFTickerLookupResponse;
          };
          lookupData = lookupJson.data;
          if (asymRes && asymRes.ok) {
            const asymJson = (await asymRes.json()) as {
              ok: boolean;
              data: QuantAsymmetryAssessment;
            };
            asymData = asymJson.data;
          }
        } else {
          // A-share & HK: skip US 13F cross-check completely, run multi-market quant engine directly
          const asymRes = await apiFetch(
            `/api/13f/asymmetry/${encodeURIComponent(parsedInput.normalizedTicker)}${
              isForceRefresh ? '?refresh=1' : ''
            }`
          );
          if (!asymRes.ok) throw new Error(await readApiError(asymRes));
          const asymJson = (await asymRes.json()) as {
            ok: boolean;
            data: QuantAsymmetryAssessment;
          };
          asymData = asymJson.data;
          const yr = asymData.asOfDate.slice(0, 4);
          const mo = Number.parseInt(asymData.asOfDate.slice(5, 7), 10) || 1;
          const qNum = Math.min(4, Math.max(1, Math.ceil(mo / 3)));
          lookupData = {
            ticker: asymData.ticker,
            companyName: asymData.companyName,
            sector: parsedInput.market === 'CN' ? 'A 股市场' : '港股市场',
            quarter: `${yr}-Q${qNum}` as ThirteenFTickerLookupResponse['quarter'],
            currentPriceUsd: asymData.currentPriceUsd,
            weightedEstimatedCostUsd: null,
            priceVsCostPct: null,
            replicability: {
              score: 0,
              tier: 'MODERATE_PREMIUM',
              estimatedCostUsd: null,
              currentPriceUsd: asymData.currentPriceUsd,
              filingAnchorPriceUsd: null,
              priceVsCostPct: null,
              returnSinceFilingPct: null,
              deepDrawdownWarning: false,
              institutionAvgHoldQuarters: 0,
              institutionTurnoverPct: 0,
              costScore: 0,
              filingReturnScore: 0,
              holdCycleScore: 0,
              liquidityScore: 0,
              rationale: '',
            } as ThirteenFTickerLookupResponse['replicability'],
            summary: {
              totalHolders: 0,
              newCount: 0,
              addCount: 0,
              reduceCount: 0,
              clearCount: 0,
              holdCount: 0,
              totalMarketValueUsd: 0,
              avgHoldingQuarters: 0,
            },
            quarterlyTrend: [],
            holders: [],
          };
        }

        if (cancelled) return;
        setData(lookupData);
        setAsymmetry(asymData);
        setLoading(false);
        setAsymmetryLoading(false);

        // Auto-save today's dated snapshot to server for caching & future review
        try {
          const saveRes = await apiFetch('/api/13f/tickers/snapshots', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ticker: parsedInput.normalizedTicker,
              lookup: lookupData,
              asymmetry: asymData,
            }),
          });
          if (saveRes.ok) {
            const saveJson = (await saveRes.json()) as {
              ok: boolean;
              data: TickerLookupSnapshot;
            };
            const histRes = await apiFetch(
              `/api/13f/tickers/snapshots/${encodeURIComponent(parsedInput.normalizedTicker)}`
            );
            let dates: AvailableSnapshotDate[] = [
              {
                snapshotDate: saveJson.data.snapshotDate,
                savedAt: saveJson.data.savedAt,
                priceAtSnapshotUsd: saveJson.data.priceAtSnapshotUsd,
                riskRewardAtSnapshot: saveJson.data.riskRewardAtSnapshot,
              },
            ];
            if (histRes.ok) {
              const histJson = (await histRes.json()) as {
                ok: boolean;
                data: { availableDates: AvailableSnapshotDate[] };
              };
              dates = histJson.data.availableDates;
            }
            lookupClientCache.set(parsedInput.normalizedTicker, {
              lookup: lookupData,
              asymmetry: asymData,
              snapshotDate: saveJson.data.snapshotDate,
              savedAt: saveJson.data.savedAt,
              availableDates: dates,
            });
            if (!cancelled) {
              setActiveSnapshotDate(saveJson.data.snapshotDate);
              setLastSavedAt(saveJson.data.savedAt);
              setAvailableDates(dates);
              setRefreshNonce(0);
              void loadSavedSummaries();
            }
          }
        } catch {
          // non-blocking save error
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load ticker holders');
          setLoading(false);
          setAsymmetryLoading(false);
        }
      }
    };

    void run();

    return () => {
      cancelled = true;
    };
  }, [activeTicker, ciksKey, selectedHistoryDate, refreshNonce, loadSavedSummaries]);

  const handleDeleteCurrentSnapshot = async () => {
    if (!activeTicker || !activeSnapshotDate) return;
    try {
      const res = await apiFetch(
        `/api/13f/tickers/snapshots/${encodeURIComponent(activeTicker)}/${encodeURIComponent(
          activeSnapshotDate
        )}`,
        { method: 'DELETE' }
      );
      if (!res.ok) return;
      lookupClientCache.delete(activeTicker.toUpperCase());
      setSelectedHistoryDate(null);
      setAvailableDates((prev) => prev.filter((d) => d.snapshotDate !== activeSnapshotDate));
      void loadSavedSummaries();
    } catch {
      // ignore
    }
  };

  const handleDeleteArchiveSnapshot = async (tickerToDel: string, dateToDel: string) => {
    try {
      const res = await apiFetch(
        `/api/13f/tickers/snapshots/${encodeURIComponent(tickerToDel)}/${encodeURIComponent(
          dateToDel
        )}`,
        { method: 'DELETE' }
      );
      if (!res.ok) return;
      lookupClientCache.delete(tickerToDel.toUpperCase());
      if (activeTicker.toUpperCase() === tickerToDel.toUpperCase()) {
        setSelectedHistoryDate(null);
        setAvailableDates((prev) => prev.filter((d) => d.snapshotDate !== dateToDel));
      }
      void loadSavedSummaries();
    } catch {
      // ignore
    }
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = query.trim();
    if (raw) {
      const parsed = parseStockTicker(raw);
      setQuery(parsed.normalizedTicker);
      setSelectedHistoryDate(null);
      setRefreshNonce(0);
      setActiveTicker(parsed.normalizedTicker);
      scrollToResults();
    }
  };

  const activeMarket = asymmetry?.market ?? (data?.ticker ? parseStockTicker(data.ticker).market : 'US');
  const activeCurrencySym = asymmetry?.currencySymbol ?? getCurrencySymbolForMarket(activeMarket);

  const trend = data?.quarterlyTrend ?? [];
  const maxHolderCount = Math.max(1, ...trend.map(t => t.holderCount));
  const priceValues = trend
    .map(t => t.referencePriceUsd)
    .filter((v): v is number => v != null && v > 0);
  if (data?.weightedEstimatedCostUsd) priceValues.push(data.weightedEstimatedCostUsd);
  if (data?.currentPriceUsd) priceValues.push(data.currentPriceUsd);
  const minPrice = priceValues.length > 0 ? Math.min(...priceValues) * 0.88 : 0;
  const maxPrice = priceValues.length > 0 ? Math.max(...priceValues) * 1.12 : 100;
  const priceSpan = maxPrice - minPrice || 1;

  const toWatchPayload = (): AddWatchpoolPayload => ({
    ticker: data?.ticker ?? activeTicker,
    companyName: data?.companyName ?? activeTicker,
    sector: data?.sector,
    trackedCiks: (data?.holders ?? []).filter(h => h.action !== 'CLEAR').map(h => h.cik),
    trackedInstitutionNames: (data?.holders ?? [])
      .filter(h => h.action !== 'CLEAR')
      .map(h => h.institutionName),
    sourceSignalType: 'MANUAL',
    addedPriceUsd: data?.currentPriceUsd ?? null,
    addedEstCostUsd: data?.weightedEstimatedCostUsd ?? null,
  });

  const toAiContext = (): InstitutionalResearchContext => ({
    ticker: data?.ticker ?? activeTicker,
    companyName: data?.companyName ?? activeTicker,
    quarter: data?.quarter ?? '2025-Q4',
    replicabilityScore: data?.replicability.score ?? null,
    estimatedCostUsd: data?.weightedEstimatedCostUsd ?? null,
    currentPriceUsd: data?.currentPriceUsd ?? null,
    priceVsCostPct: data?.priceVsCostPct ?? null,
    holders: (data?.holders ?? []).map(h => ({
      institutionName: h.institutionName,
      action: h.action,
      portfolioWeightPct: h.portfolioWeightPct,
      holdingQuarters: h.holdingQuarters,
      convictionScore: h.convictionScore,
    })),
  });

  return (
    <div className="space-y-4">
      {/* Search bar + quick tickers */}
      <div className="rounded-2xl ta-surface p-4 flex flex-wrap items-center justify-between gap-3">
        <form onSubmit={handleSearch} className="flex items-center gap-2 flex-1 min-w-[240px] max-w-md">
          <input
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={
              language === 'cn'
                ? '输入美股/港股/A股代码（如 UBER / 00700 / 600519）'
                : 'Enter US / HK / CN ticker (e.g. UBER, 00700.HK, 600519)'
            }
            className="flex-1 rounded-xl bg-[#F5F5F7] px-3.5 py-2 text-sm font-mono uppercase text-[#1D1D1F] placeholder:normal-case placeholder:font-sans placeholder:text-[#86868B] focus:outline-none focus:ring-2 focus:ring-[#0066CC]"
          />
          <button
            type="submit"
            disabled={!query.trim() || loading}
            aria-busy={loading}
            className={`inline-flex items-center justify-center gap-1.5 min-w-[96px] px-4 py-2 rounded-xl text-white text-xs font-semibold transition-all shrink-0 ${
              loading
                ? 'bg-[#0066CC] cursor-wait opacity-90 shadow-xs'
                : 'bg-[#1D1D1F] hover:bg-[#0066CC] disabled:opacity-45 disabled:hover:bg-[#1D1D1F]'
            }`}
          >
            {loading && (
              <svg
                className="w-3.5 h-3.5 animate-spin shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
              >
                <path d="M21 12a9 9 0 1 1-9-9" />
              </svg>
            )}
            <span>
              {loading
                ? language === 'cn'
                  ? `分析中…`
                  : 'Analyzing…'
                : language === 'cn'
                  ? '分析个股'
                  : 'Analyze'}
            </span>
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void runChunkedBuysScan('featured')}
            disabled={featuredScanning || (featuredCiks.length === 0 && ciks.length === 0)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0066CC] hover:bg-[#0055B3] disabled:opacity-50 text-white text-xs font-semibold shadow-xs transition-colors"
            title={
              language === 'cn'
                ? '扫描精选机构最新一季的全部建仓与增仓标的，实时更新进度并按盈亏比分组'
                : 'Scan all featured institutions NEW/ADD positions with live progress'
            }
          >
            <svg
              className={`w-3.5 h-3.5 ${featuredScanning ? 'animate-spin' : ''}`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
            >
              <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
              <path d="M21 3v5h-5" />
            </svg>
            <span>
              {language === 'cn'
                ? `扫描精选机构 (${featuredCiks.length > 0 ? featuredCiks.length : ciks.length})`
                : `Scan Featured (${featuredCiks.length > 0 ? featuredCiks.length : ciks.length})`}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void runChunkedBuysScan('all')}
            disabled={featuredScanning || ciks.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1D1D1F] hover:bg-[#3A3A3C] disabled:opacity-50 text-white text-xs font-semibold shadow-xs transition-colors"
            title={
              language === 'cn'
                ? '一键拉取全部关注机构最新一季的所有建仓与增仓公司，逐批自动分析并归入分组汇总'
                : 'Pull ALL NEW/ADD companies across all tracked institutions and evaluate with live progress'
            }
          >
            <svg
              className={`w-3.5 h-3.5 ${featuredScanning ? 'animate-spin' : ''}`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
            >
              <path d="M3 6h18M3 12h18M3 18h18" />
            </svg>
            <span>
              {language === 'cn'
                ? `一键全量拉取所有建仓/增仓 (${ciks.length}家)`
                : `Pull All Buys (${ciks.length})`}
            </span>
          </button>

          <div className="flex items-center gap-1.5 overflow-x-auto">
            {POPULAR_TICKERS.map(t => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setQuery(t);
                  setSelectedHistoryDate(null);
                  setRefreshNonce(0);
                  setActiveTicker(t);
                }}
                className={`px-2.5 py-1 rounded-lg text-xs font-mono font-medium transition-colors ${
                  activeTicker === t
                    ? 'bg-[#EBF3FF] text-[#0066CC]'
                    : 'bg-[#F5F5F7] text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Featured / All Institutions Latest Quarter NEW/ADD Batch Scan Summary */}
      <FeaturedBuysScanSummary
        language={language}
        data={featuredScan}
        scanning={featuredScanning}
        progress={scanProgress}
        error={featuredScanError}
        activeTicker={activeTicker}
        missingInstitutions={missingInstitutions}
        onSelectTicker={(sym) => {
          setQuery(sym);
          setSelectedHistoryDate(null);
          setRefreshNonce(0);
          setActiveTicker(sym);
        }}
        onRescan={() => void runChunkedBuysScan(lastScanScopeRef.current)}
        onScanMissing={() => void handleIncrementalScanMissing()}
        onCancelScan={() => {
          scanCancelRef.current = true;
        }}
      />

      {/* Saved Lookup Snapshots Archive Library (Full Searchable / Filterable History) */}
      <SavedArchiveLibrary
        language={language}
        items={savedSummaries}
        activeTicker={activeTicker}
        onSelectTicker={(sym) => {
          setQuery(sym);
          setSelectedHistoryDate(null);
          setRefreshNonce(0);
          setActiveTicker(sym);
          scrollToResults();
        }}
        onDeleteSnapshot={(sym, date) => void handleDeleteArchiveSnapshot(sym, date)}
      />

      <div ref={resultsAnchorRef} className="scroll-mt-20 space-y-4">
        {!activeTicker && !loading && (
        <div className="rounded-2xl ta-surface border border-[#E5E5EA] p-8 text-center space-y-1.5">
          <p className="text-[14px] font-medium text-[#1D1D1F]">
            {language === 'cn'
              ? '输入美股 / 港股 / A 股代码，或从上方汇总 / 历史分析归档库中选择任意标的'
              : 'Enter a US / HK / CN ticker or select one from the scan summary or archive above'}
          </p>
          <p className="text-[12px] text-[#6E6E73]">
            {language === 'cn'
              ? '美股支持 13F 机构持仓 + 5:1 盈亏比 + 波动率压缩雷达；A 股与港股自动跳过 13F，直出量化盈亏比、低波雷达与筹码/股东户数分析。'
              : 'US includes 13F holdings + 5:1 asymmetry + volatility radar; HK/CN automatically skip 13F for direct quant, volatility, and chip analysis.'}
          </p>
        </div>
      )}

        {loading && (
          <div className="rounded-2xl ta-surface border border-[#0066CC]/25 p-10 flex flex-col items-center justify-center gap-2.5 text-center text-sm text-[#0066CC]">
            <svg
              className="w-5 h-5 animate-spin"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
            >
              <path d="M21 12a9 9 0 1 1-9-9" />
            </svg>
            <span>
              {language === 'cn'
                ? `正在扫描关注机构中持有 ${activeTicker} 的仓位与估算成本…`
                : `Scanning tracked institutions holding ${activeTicker}…`}
            </span>
          </div>
        )}

      {error && !loading && (
        <div className="rounded-2xl ta-surface p-6 text-sm text-[#D93025]">{error}</div>
      )}

      {!loading && data && (
        <>
          {/* Historical Replay Banner */}
          {selectedHistoryDate && (
            <div className="rounded-xl bg-[#FEF3C7] border border-[#F59E0B]/40 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#92400E]">
              <span>
                {language === 'cn'
                  ? `正在复盘 ${selectedHistoryDate} 历史快照（保留当日股价、机构持仓与 5:1 盈亏比现场）`
                  : `Replaying historical snapshot from ${selectedHistoryDate}`}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedHistoryDate(null)}
                  className="px-2.5 py-1 rounded-full bg-white text-[#1D1D1F] font-semibold text-[11px] hover:bg-[#F5F5F7]"
                >
                  {language === 'cn' ? '返回最新快照' : 'Back to Latest'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteCurrentSnapshot()}
                  className="text-[11px] text-[#D93025] hover:underline"
                >
                  {language === 'cn' ? '删除该日快照' : 'Delete Snapshot'}
                </button>
              </div>
            </div>
          )}

          {/* Ticker header + Snapshot Date Selector + Replicability Gauge */}
          <div className="rounded-2xl ta-surface p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-2xl font-bold tracking-tight text-[#1D1D1F] font-mono">
                  {data.ticker}
                </h2>
                <span className="text-base font-medium text-[#6E6E73]">{data.companyName}</span>
                <span className="px-2.5 py-0.5 rounded-full bg-[#F5F5F7] text-xs text-[#6E6E73]">
                  {data.sector}
                </span>
                {activeSnapshotDate && (
                  <span
                    className="px-2.5 py-0.5 rounded-full bg-[#E8F5EE] text-[11px] font-medium text-[#065F46] tabular-nums"
                    title={lastSavedAt ? `保存于 ${new Date(lastSavedAt).toLocaleString()}` : undefined}
                  >
                    {language === 'cn' ? `已归档 ${activeSnapshotDate}` : `Saved ${activeSnapshotDate}`}
                  </span>
                )}
              </div>
              <div className="mt-2 flex flex-wrap items-baseline gap-3">
                <span className="text-3xl font-bold tracking-tight text-[#1D1D1F] tabular-nums">
                  {formatMarketPrice(data.currentPriceUsd, activeCurrencySym)}
                </span>
                {activeMarket === 'US' ? (
                  <span className="text-xs text-[#6E6E73] tabular-nums">
                    {language === 'cn' ? '关注机构加权估算成本' : 'Weighted Est. Cost'}{' '}
                    <strong className="text-[#1D1D1F]">
                      {formatUsdPrice(data.weightedEstimatedCostUsd)}
                    </strong>{' '}
                    ({formatSignedPct(data.priceVsCostPct)})
                  </span>
                ) : (
                  <span className="text-xs text-[#6E6E73]">
                    {activeMarket === 'CN'
                      ? 'A 股标的（已自动跳过美股 13F 机构交叉对比，启用低波雷达与股东户数筹码分析）'
                      : '港股标的（已自动跳过美股 13F 机构交叉对比，启用低波雷达与港股估值/股息分析）'}
                  </span>
                )}
              </div>

              {/* Snapshot History Selector & Refresh Controls */}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {availableDates.length > 0 && (
                  <div className="inline-flex items-center gap-1.5 text-[11.5px] text-[#6E6E73]">
                    <span>{language === 'cn' ? '快照日期复盘：' : 'Snapshot:'}</span>
                    <select
                      value={selectedHistoryDate ?? availableDates[0]?.snapshotDate ?? ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === availableDates[0]?.snapshotDate) {
                          setSelectedHistoryDate(null);
                        } else {
                          setSelectedHistoryDate(val);
                        }
                      }}
                      className="rounded-lg border border-[#D2D2D7] bg-white px-2.5 py-1 text-[11.5px] text-[#1D1D1F] tabular-nums focus:border-[#0066CC] focus:outline-none"
                    >
                      {availableDates.map((d, idx) => (
                        <option key={d.snapshotDate} value={d.snapshotDate}>
                          {d.snapshotDate}
                          {idx === 0 ? (language === 'cn' ? '（最新）' : ' (Latest)') : ''}
                          {d.priceAtSnapshotUsd !== null ? ` · ${activeCurrencySym}${d.priceAtSnapshotUsd.toFixed(2)}` : ''}
                          {d.riskRewardAtSnapshot !== null ? ` · ${d.riskRewardAtSnapshot.toFixed(1)}:1` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setSelectedHistoryDate(null);
                    setRefreshNonce((n) => n + 1);
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-white border border-[#D2D2D7] hover:bg-[#F5F5F7] px-3 py-1 text-[11.5px] font-medium text-[#1D1D1F] transition-colors"
                >
                  <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
                    <path d="M21 3v5h-5" />
                  </svg>
                  <span>{language === 'cn' ? '刷新最新并更新今日快照' : 'Refresh Latest'}</span>
                </button>
              </div>
            </div>

            {activeMarket === 'US' && (
              <ReplicabilityGauge
                score={data.replicability.score}
                tier={data.replicability.tier}
                language={language}
                subtitle={
                  data.priceVsCostPct != null
                    ? `${language === 'cn' ? '现价偏离' : 'Delta'} ${formatSignedPct(
                        data.priceVsCostPct
                      )}`
                    : undefined
                }
              />
            )}
          </div>

          {/* Quant 5:1 Upside/Downside Asymmetry Card */}
          <QuantAsymmetryCard
            language={language}
            data={asymmetry}
            loading={asymmetryLoading}
            onRefresh={() => {
              setSelectedHistoryDate(null);
              setRefreshNonce((n) => n + 1);
            }}
          />

          {/* Trend chart + Consensus summary (US 13F only) */}
          {activeMarket === 'US' && (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] gap-4">
            <div className="rounded-2xl ta-surface p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-semibold text-[#1D1D1F]">
                  {language === 'cn'
                    ? '持有机构数 & 估算成本走势'
                    : 'Tracked Holders & Estimated Cost Trend'}
                </h3>
                <span className="text-xs text-[#6E6E73]">
                  {language === 'cn'
                    ? '浅蓝柱=持有机构数 · 蓝线=季末参考价 · 虚线=估算均价'
                    : 'Bars = Holders · Line = Ref Price · Dashed = Est. Cost'}
                </span>
              </div>

              {trend.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#86868B]">
                  {language === 'cn'
                    ? '当前关注机构中暂无该标的的季度持仓记录'
                    : 'No quarterly holdings found in your tracked institutions'}
                </div>
              ) : (
                <svg viewBox="0 0 540 190" className="w-full h-auto">
                  {data.weightedEstimatedCostUsd != null && (
                    <>
                      <line
                        x1="24"
                        y1={150 - ((data.weightedEstimatedCostUsd - minPrice) / priceSpan) * 116}
                        x2="520"
                        y2={150 - ((data.weightedEstimatedCostUsd - minPrice) / priceSpan) * 116}
                        stroke="#6E6E73"
                        strokeOpacity="0.45"
                        strokeDasharray="4 4"
                      />
                      <text
                        x="28"
                        y={
                          Math.max(
                            16,
                            144 - ((data.weightedEstimatedCostUsd - minPrice) / priceSpan) * 116
                          )
                        }
                        fontSize="12"
                        fill="#6E6E73"
                      >
                        {language === 'cn' ? '估算均价' : 'Est. Cost'}{' '}
                        {formatUsdPrice(data.weightedEstimatedCostUsd)}
                      </text>
                    </>
                  )}

                  {trend.map((pt, idx) => {
                    const slotW = 496 / Math.max(1, trend.length);
                    const cx = 24 + idx * slotW + slotW / 2;
                    const barW = Math.min(44, slotW * 0.48);
                    const barH = Math.max(6, (pt.holderCount / maxHolderCount) * 92);
                    return (
                      <g key={pt.quarter}>
                        <rect
                          x={cx - barW / 2}
                          y={152 - barH}
                          width={barW}
                          height={barH}
                          rx="6"
                          fill="#0066CC"
                          fillOpacity="0.16"
                        />
                        <text
                          x={cx}
                          y={146 - barH}
                          textAnchor="middle"
                          fontSize="11"
                          fontWeight="600"
                          fill="#0066CC"
                        >
                          {pt.holderCount}
                        </text>
                        <text x={cx} y="176" textAnchor="middle" fontSize="11" fill="#6E6E73">
                          {pt.quarter.replace('20', '')}
                        </text>
                      </g>
                    );
                  })}

                  {/* Price polyline */}
                  {trend.some(pt => pt.referencePriceUsd != null) && (
                    <polyline
                      fill="none"
                      stroke="#1D1D1F"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={trend
                        .map((pt, idx) => {
                          if (pt.referencePriceUsd == null) return null;
                          const slotW = 496 / Math.max(1, trend.length);
                          const cx = 24 + idx * slotW + slotW / 2;
                          const cy = 150 - ((pt.referencePriceUsd - minPrice) / priceSpan) * 116;
                          return `${cx.toFixed(1)},${cy.toFixed(1)}`;
                        })
                        .filter(Boolean)
                        .join(' ')}
                    />
                  )}
                </svg>
              )}
            </div>

            <div className="rounded-2xl ta-surface p-5 flex flex-col justify-between space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-[#1D1D1F]">
                  {language === 'cn' ? '关注池机构共识摘要' : 'Tracked Consensus Summary'}
                </h3>
                <div className="mt-3 text-lg font-semibold text-[#1D1D1F] tabular-nums">
                  {data.summary.addCount} {language === 'cn' ? '家增持' : 'Add'} ·{' '}
                  {data.summary.newCount} {language === 'cn' ? '家新建' : 'New'} ·{' '}
                  {data.summary.reduceCount} {language === 'cn' ? '家减持' : 'Trim'} ·{' '}
                  {data.summary.clearCount} {language === 'cn' ? '家清仓' : 'Exit'}
                </div>
                <div className="mt-3 rounded-xl bg-[#F5F5F7] px-3.5 py-2.5 text-xs text-[#1D1D1F] leading-relaxed">
                  {data.weightedEstimatedCostUsd != null && data.priceVsCostPct != null
                    ? language === 'cn'
                      ? `机构加权估算成本 ${formatUsdPrice(
                          data.weightedEstimatedCostUsd
                        )}，当前现价偏离 ${formatSignedPct(data.priceVsCostPct)}。`
                      : `Weighted estimated cost is ${formatUsdPrice(
                          data.weightedEstimatedCostUsd
                        )} (${formatSignedPct(data.priceVsCostPct)} vs current).`
                    : language === 'cn'
                      ? '暂无足够的历史持仓快照来估算机构均价。'
                      : 'Insufficient snapshots to estimate institutional cost basis.'}
                </div>
              </div>

              <div className="space-y-2 text-xs pt-3 border-t border-slate-900/[0.07] tabular-nums">
                <div className="flex justify-between">
                  <span className="text-[#6E6E73]">
                    {language === 'cn' ? '关注机构合计持仓市值' : 'Combined Tracked Value'}
                  </span>
                  <span className="font-semibold text-[#1D1D1F]">
                    {formatUsdCompact(data.summary.totalMarketValueUsd)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6E6E73]">
                    {language === 'cn' ? '当前持有机构数' : 'Active Tracked Holders'}
                  </span>
                  <span className="font-semibold text-[#1D1D1F]">
                    {data.summary.totalHolders} {language === 'cn' ? '家' : 'funds'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6E6E73]">
                    {language === 'cn' ? '平均连续持有周期' : 'Avg Holding Span'}
                  </span>
                  <span className="font-semibold text-[#1D1D1F]">
                    {data.summary.avgHoldingQuarters} {language === 'cn' ? '季' : 'Qtrs'}
                  </span>
                </div>
              </div>
            </div>
          </div>
          )}

          {/* Holders table (US 13F only) + dedicated non-overlapping action bar */}
          <div className="rounded-2xl ta-surface p-5 space-y-4">
            {activeMarket === 'US' && (
              <>
            <h3 className="text-sm font-semibold text-[#1D1D1F]">
              {language === 'cn' ? '谁在持有' : 'Who Holds It'} ({data.holders.length})
            </h3>

            {data.holders.length === 0 ? (
              <p className="py-8 text-center text-sm text-[#6E6E73]">
                {language === 'cn'
                  ? `你当前关注的 ${ciks.length} 家机构本季均未持有 ${data.ticker}。`
                  : `None of your ${ciks.length} tracked institutions reported ${data.ticker} this quarter.`}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs min-w-[640px]">
                  <thead className="text-[#6E6E73] border-b border-slate-900/[0.08]">
                    <tr>
                      <th className="py-2.5 pr-3">{language === 'cn' ? '机构' : 'Institution'}</th>
                      <th className="py-2.5 px-3">{language === 'cn' ? '本季动作' : 'Action'}</th>
                      <th className="py-2.5 px-3">{language === 'cn' ? '占其组合' : 'Weight'}</th>
                      <th className="py-2.5 px-3">{language === 'cn' ? '持仓市值' : 'Value'}</th>
                      <th className="py-2.5 px-3">{language === 'cn' ? '连续持有' : 'Span'}</th>
                      <th className="py-2.5 px-3">{language === 'cn' ? '估算成本' : 'Est. Cost'}</th>
                      <th className="py-2.5 px-3">{language === 'cn' ? '股数变化' : 'Shares Δ'}</th>
                      <th className="py-2.5 pl-3 text-right">
                        {language === 'cn' ? '信念分' : 'Conviction'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-900/[0.06] tabular-nums">
                    {data.holders.map(h => {
                      const pill = actionPillMeta(h.action, language);
                      return (
                        <tr key={h.cik} className="hover:bg-[#F5F5F7]/60 transition-colors">
                          <td className="py-3 pr-3 font-medium text-[#1D1D1F]">
                            <button
                              type="button"
                              onClick={() => onOpenInstitution(h.cik)}
                              className="hover:text-[#0066CC] hover:underline text-left"
                            >
                              {h.institutionName}
                            </button>
                          </td>
                          <td className="py-3 px-3">
                            <span className={`px-2 py-0.5 rounded-full font-medium ${pill.className}`}>
                              {pill.label}
                            </span>
                          </td>
                          <td className="py-3 px-3 font-semibold text-[#1D1D1F]">
                            {h.portfolioWeightPct.toFixed(1)}%
                          </td>
                          <td className="py-3 px-3 text-[#1D1D1F]">
                            {formatUsdCompact(h.marketValueUsd)}
                          </td>
                          <td className="py-3 px-3 text-[#6E6E73]">
                            {h.holdingQuarters} {language === 'cn' ? '季' : 'Q'}
                          </td>
                          <td className="py-3 px-3 text-[#1D1D1F]">
                            {formatUsdPrice(h.estimatedCostUsd)}
                          </td>
                          <td
                            className={`py-3 px-3 font-medium ${
                              (h.sharesDeltaPct ?? 0) > 0
                                ? 'text-[#0E9F6E]'
                                : (h.sharesDeltaPct ?? 0) < 0
                                  ? 'text-[#D93025]'
                                  : 'text-[#6E6E73]'
                            }`}
                          >
                            {h.action === 'NEW'
                              ? language === 'cn'
                                ? '新进建仓'
                                : 'New'
                              : formatSignedPct(h.sharesDeltaPct)}
                          </td>
                          <td className="py-3 pl-3 text-right font-semibold text-[#1D1D1F]">
                            {h.convictionScore}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
              </>
            )}

            {/* Dedicated footer action bar */}
            <div className={`${activeMarket === 'US' ? 'pt-3 border-t border-slate-900/[0.07]' : ''} flex flex-wrap items-center justify-end gap-2.5`}>
              <button
                type="button"
                onClick={() => onToggleWatchpool(toWatchPayload())}
                className={`px-4 py-2.5 rounded-xl text-xs font-medium border transition-colors ${
                  isInWatchpool(data.ticker)
                    ? 'bg-[#EBF3FF] border-[#0066CC]/30 text-[#0066CC]'
                    : 'bg-white border-slate-900/10 text-[#1D1D1F] hover:bg-[#F5F5F7]'
                }`}
              >
                {isInWatchpool(data.ticker)
                  ? language === 'cn'
                    ? '已在观察池'
                    : 'In Watchpool'
                  : language === 'cn'
                    ? '+ 加入观察池'
                    : '+ Add to Watchpool'}
              </button>
              <button
                type="button"
                onClick={() => onLaunchAiResearch(toAiContext())}
                className="px-5 py-2.5 rounded-xl bg-[#0066CC] text-white text-xs font-semibold hover:bg-[#0052A3] transition-colors"
              >
                {activeMarket === 'US'
                  ? language === 'cn'
                    ? '带机构背景发起 AI 深研 →'
                    : 'Run AI Research w/ Context →'
                  : language === 'cn'
                    ? '发起 AI 深度投研 →'
                    : 'Run AI Research →'}
              </button>
            </div>
          </div>
        </>
      )}
      </div>
    </div>
  );
};
