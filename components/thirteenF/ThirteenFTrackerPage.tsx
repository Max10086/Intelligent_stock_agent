import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Language } from '../../types.ts';
import type {
  InstitutionalResearchContext,
  ThirteenFSmartSignal,
  ThirteenFWatchlistItem,
  ThirteenFWatchpoolItem,
} from '../../types/thirteenF.ts';
import type {
  ConvictionDossier,
  ConvictionFunnelResponse,
  MediaPatrolResponse,
  PatrolSourcesResponse,
  ReadingInsightsListResponse,
  ReadingSource,
  StrikeZoneSlot,
} from '../../types/convictionFunnel.ts';
import type { AddWatchpoolPayload } from '../../hooks/useThirteenFWatchpool.ts';
import { useStrikeZone } from '../../hooks/useStrikeZone.ts';
import { useThirteenFTracker } from '../../hooks/useThirteenFTracker.ts';
import { getUIText } from '../../constants.ts';
import { apiFetch, readApiError } from '../../utils/authenticatedFetch.ts';
import { InstitutionDetailPanel } from './InstitutionDetailPanel.tsx';
import { AggregateDashboardPanel } from './AggregateDashboardPanel.tsx';
import { PerformanceTrackingPanel } from './PerformanceTrackingPanel.tsx';
import { ImportantTrackingPanel } from './ImportantTrackingPanel.tsx';
import { InstitutionSearchDropdown } from './InstitutionSearchDropdown.tsx';
import {
  isWatchlistItemSelected,
  WatchlistInstitutionRow,
} from './WatchlistInstitutionRow.tsx';
import { SmartMoneySignalsView } from './SmartMoneySignalsView.tsx';
import { TickerInstitutionalLookupView } from './TickerInstitutionalLookupView.tsx';
import { OpportunityWatchpoolView } from './OpportunityWatchpoolView.tsx';
import { ReadingInsightsHubView } from './ReadingInsightsHubView.tsx';
import { IngestCommentaryModal } from './IngestCommentaryModal.tsx';

export type ThirteenFWorkspaceTab = 'signals' | 'insights' | 'institution' | 'ticker' | 'watchpool';

interface ThirteenFTrackerPageProps {
  language: Language;
  enabled: boolean;
  activeTab: ThirteenFWorkspaceTab;
  onChangeTab: (tab: ThirteenFWorkspaceTab) => void;
  lookupTicker?: string | null;
  onLookupTicker: (ticker: string) => void;
  focusInstitutionCik?: string | null;
  onWatchlistReady?: (items: ThirteenFWatchlistItem[]) => void;
  watchpoolItems: ThirteenFWatchpoolItem[];
  isInWatchpool: (ticker: string) => boolean;
  onToggleWatchpool: (payload: AddWatchpoolPayload) => void;
  onRemoveWatchpoolItem: (ticker: string) => void;
  onUpdateWatchpoolItem: (
    ticker: string,
    patch: Partial<
      Pick<
        ThirteenFWatchpoolItem,
        'targetBuyPriceUsd' | 'statusTag' | 'note' | 'linkedReportId' | 'linkedReportConclusion'
      >
    >
  ) => void;
  onWatchpoolAlertCountChange?: (count: number) => void;
  onLaunchAiResearch: (context: InstitutionalResearchContext) => void;
}

const renderInstitutionRow = (
  item: ThirteenFWatchlistItem,
  tracker: ReturnType<typeof useThirteenFTracker>,
  ui: ReturnType<typeof getUIText>
) => (
  <WatchlistInstitutionRow
    key={item.cik}
    name={item.name}
    selected={isWatchlistItemSelected(tracker.selectedCik, item.cik)}
    starred={tracker.isInstitutionStarred(item.cik)}
    starLabel={ui.thirteenFStarInstitution}
    unstarLabel={ui.thirteenFUnstarInstitution}
    removeLabel={`${ui.thirteenFRemoveInstitution}: ${item.name}`}
    onSelect={() => {
      tracker.selectCik(item.cik);
      tracker.setActivePanel('institution');
    }}
    onToggleStar={() => tracker.toggleStarInstitution(item.cik)}
    onRemove={() => tracker.removeInstitution(item.cik)}
  />
);

const FUNNEL_CLIENT_CACHE_TTL_MS = 30 * 60 * 1000;
const FUNNEL_SESSION_KEY = 'trade_alpha_13f_funnel_v1';
const funnelClientCache = new Map<
  string,
  { data: ConvictionFunnelResponse; cachedAt: number }
>();

const readFunnelClientCache = (key: string): ConvictionFunnelResponse | null => {
  if (!key) return null;
  const mem = funnelClientCache.get(key);
  if (mem && Date.now() - mem.cachedAt < FUNNEL_CLIENT_CACHE_TTL_MS) {
    return mem.data;
  }
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(FUNNEL_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      key: string;
      data: ConvictionFunnelResponse;
      cachedAt: number;
    };
    if (
      parsed &&
      parsed.key === key &&
      parsed.data &&
      Date.now() - parsed.cachedAt < FUNNEL_CLIENT_CACHE_TTL_MS
    ) {
      funnelClientCache.set(key, { data: parsed.data, cachedAt: parsed.cachedAt });
      return parsed.data;
    }
  } catch {
    // Ignore storage read errors.
  }
  return null;
};

const writeFunnelClientCache = (key: string, data: ConvictionFunnelResponse) => {
  const entry = { data, cachedAt: Date.now() };
  funnelClientCache.set(key, entry);
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      FUNNEL_SESSION_KEY,
      JSON.stringify({ key, data, cachedAt: entry.cachedAt })
    );
  } catch {
    // Ignore storage quota errors.
  }
};

const invalidateFunnelClientCache = () => {
  funnelClientCache.clear();
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(FUNNEL_SESSION_KEY);
    } catch {
      // ignore
    }
  }
};

export const ThirteenFTrackerPage: React.FC<ThirteenFTrackerPageProps> = ({
  language,
  enabled,
  activeTab,
  onChangeTab,
  lookupTicker,
  onLookupTicker,
  focusInstitutionCik,
  onWatchlistReady,
  watchpoolItems,
  isInWatchpool,
  onToggleWatchpool,
  onRemoveWatchpoolItem,
  onUpdateWatchpoolItem,
  onWatchpoolAlertCountChange,
  onLaunchAiResearch,
}) => {
  const ui = getUIText(language);
  const tracker = useThirteenFTracker(language, enabled);
  const watchlistCiks = useMemo(
    () => new Set(tracker.watchlist.map(item => item.cik)),
    [tracker.watchlist]
  );
  const watchlistCikArray = useMemo(
    () => tracker.watchlist.map(item => item.cik),
    [tracker.watchlist]
  );
  const watchlistCikKey = useMemo(
    () => watchlistCikArray.slice().sort().join(','),
    [watchlistCikArray]
  );
  const searchInputRef = useRef<HTMLInputElement>(null);

  const strikeZone = useStrikeZone();
  const [funnelData, setFunnelData] = useState<ConvictionFunnelResponse | null>(() =>
    readFunnelClientCache(watchlistCikKey)
  );
  const [funnelLoading, setFunnelLoading] = useState(false);
  const [funnelError, setFunnelError] = useState<string | null>(null);
  const inflightFunnelKeyRef = useRef<string | null>(null);

  const [insightsData, setInsightsData] = useState<ReadingInsightsListResponse | null>(null);
  const [insightsLoading, setInsightsLoading] = useState(false);
  const [patrolling, setPatrolling] = useState(false);
  const [patrolSummary, setPatrolSummary] = useState<PatrolSourcesResponse | null>(null);
  const [patrollingMedia, setPatrollingMedia] = useState(false);
  const [mediaPatrolSummary, setMediaPatrolSummary] = useState<MediaPatrolResponse | null>(null);
  const [ingestModalOpen, setIngestModalOpen] = useState(false);
  const [ingestPrefillTicker, setIngestPrefillTicker] = useState<string | undefined>(undefined);
  const [ingestPrefillSourceId, setIngestPrefillSourceId] = useState<string | undefined>(undefined);
  const [visitedTabs, setVisitedTabs] = useState<Record<ThirteenFWorkspaceTab, boolean>>(() => ({
    signals: activeTab === 'signals',
    insights: activeTab === 'insights',
    institution: activeTab === 'institution',
    ticker: activeTab === 'ticker',
    watchpool: activeTab === 'watchpool',
  }));

  useEffect(() => {
    setVisitedTabs(prev => (prev[activeTab] ? prev : { ...prev, [activeTab]: true }));
  }, [activeTab]);

  useEffect(() => {
    if (onWatchlistReady) {
      onWatchlistReady(tracker.watchlist);
    }
  }, [tracker.watchlist, onWatchlistReady]);

  useEffect(() => {
    if (focusInstitutionCik) {
      tracker.selectCik(focusInstitutionCik);
      tracker.setActivePanel('institution');
    }
  }, [focusInstitutionCik]);

  const fetchFunnel = useCallback(
    async (force = false) => {
      if (!enabled || watchlistCikArray.length === 0) return;
      if (!force) {
        const cached = readFunnelClientCache(watchlistCikKey);
        if (cached) {
          setFunnelData(cached);
          setFunnelError(null);
          return;
        }
        if (inflightFunnelKeyRef.current === watchlistCikKey) {
          return;
        }
      }
      inflightFunnelKeyRef.current = watchlistCikKey;
      setFunnelLoading(true);
      setFunnelError(null);
      try {
        const res = await apiFetch('/api/13f/funnel', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ciks: watchlistCikArray, refresh: force }),
        });
        if (!res.ok) {
          throw new Error(await readApiError(res));
        }
        const json = (await res.json()) as { ok: boolean; data: ConvictionFunnelResponse };
        writeFunnelClientCache(watchlistCikKey, json.data);
        setFunnelData(json.data);
      } catch (err) {
        setFunnelError(
          err instanceof Error ? err.message : 'Failed to load conviction funnel'
        );
      } finally {
        if (inflightFunnelKeyRef.current === watchlistCikKey) {
          inflightFunnelKeyRef.current = null;
        }
        setFunnelLoading(false);
      }
    },
    [enabled, watchlistCikArray, watchlistCikKey]
  );

  const fetchInsights = useCallback(async () => {
    if (!enabled) return;
    setInsightsLoading(true);
    try {
      const res = await apiFetch('/api/13f/insights');
      if (!res.ok) {
        throw new Error(await readApiError(res));
      }
      const json = (await res.json()) as { ok: boolean; data: ReadingInsightsListResponse };
      setInsightsData(json.data);
    } catch (err) {
      console.warn('[13f] load insights failed:', err);
    } finally {
      setInsightsLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    if ((activeTab === 'insights' || ingestModalOpen) && !insightsData && !insightsLoading) {
      void fetchInsights();
    }
  }, [enabled, activeTab, ingestModalOpen, insightsData, insightsLoading, fetchInsights]);

  useEffect(() => {
    if (!enabled || !watchlistCikKey) return;
    if (activeTab === 'signals' || activeTab === 'watchpool') {
      const cached = readFunnelClientCache(watchlistCikKey);
      if (cached) {
        setFunnelData(cached);
        return;
      }
      void fetchFunnel(false);
    }
  }, [enabled, watchlistCikKey, activeTab, fetchFunnel]);

  useEffect(() => {
    if (!onWatchpoolAlertCountChange) return;
    const allDossiers = [
      ...(funnelData?.topDossiers ?? []),
      ...(funnelData?.overflowDossiers ?? []),
    ];
    const alertTickers = new Set(
      allDossiers
        .filter(d => d.signalType === 'EXIT_ALERT' || d.wordActionAlignment === 'DIVERGENT')
        .map(d => d.ticker.toUpperCase())
    );
    const count = watchpoolItems.filter(item => alertTickers.has(item.ticker.toUpperCase())).length;
    onWatchpoolAlertCountChange(count);
  }, [funnelData, watchpoolItems, onWatchpoolAlertCountChange]);

  const handleOpenInstitution = useCallback(
    (cik: string) => {
      tracker.selectCik(cik);
      tracker.setActivePanel('institution');
      onChangeTab('institution');
    },
    [tracker, onChangeTab]
  );

  const handleOpenIngestModal = useCallback(
    (prefill?: string | { ticker?: string; sourceId?: string }) => {
      if (typeof prefill === 'string') {
        setIngestPrefillTicker(prefill);
        setIngestPrefillSourceId(undefined);
      } else {
        setIngestPrefillTicker(prefill?.ticker);
        setIngestPrefillSourceId(prefill?.sourceId);
      }
      setIngestModalOpen(true);
    },
    []
  );

  const handlePromoteToStrikeZone = useCallback(
    (params: {
      dossier: ConvictionDossier;
      userThesisNote: string;
      replaceTicker?: string | null;
    }) => {
      const outcome = strikeZone.promoteToStrikeZone(params);
      if (outcome.demotedSlot && !isInWatchpool(outcome.demotedSlot.ticker)) {
        onToggleWatchpool({
          ticker: outcome.demotedSlot.ticker,
          companyName: outcome.demotedSlot.companyName,
          sector: outcome.demotedSlot.sector,
          trackedCiks: [],
          trackedInstitutionNames: outcome.demotedSlot.primaryInstitutionName
            ? [outcome.demotedSlot.primaryInstitutionName]
            : [],
          sourceSignalType: 'MANUAL',
          addedPriceUsd: outcome.demotedSlot.currentPriceUsd,
          addedEstCostUsd: outcome.demotedSlot.estimatedCostUsd,
          statusTag: 'TRACKING',
        });
      }
    },
    [strikeZone, isInWatchpool, onToggleWatchpool]
  );

  const handleDemoteStrikeSlotToWatchpool = useCallback(
    (slot: StrikeZoneSlot) => {
      strikeZone.removeFromStrikeZone(slot.ticker);
      if (!isInWatchpool(slot.ticker)) {
        onToggleWatchpool({
          ticker: slot.ticker,
          companyName: slot.companyName,
          sector: slot.sector,
          trackedCiks: [],
          trackedInstitutionNames: slot.primaryInstitutionName
            ? [slot.primaryInstitutionName]
            : [],
          sourceSignalType: 'MANUAL',
          addedPriceUsd: slot.currentPriceUsd,
          addedEstCostUsd: slot.estimatedCostUsd,
          statusTag: 'TRACKING',
        });
      }
    },
    [strikeZone, isInWatchpool, onToggleWatchpool]
  );

  const handlePatrolSources = useCallback(
    async (sourceIds?: string[], maxItemsPerSource?: number) => {
      setPatrolling(true);
      try {
        const res = await apiFetch('/api/13f/insights/patrol', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...(sourceIds && sourceIds.length > 0 ? { sourceIds } : {}),
            ...(maxItemsPerSource ? { maxItemsPerSource } : {}),
          }),
        });
        if (!res.ok) {
          throw new Error(await readApiError(res));
        }
        const json = (await res.json()) as { ok: boolean; data: PatrolSourcesResponse };
        setPatrolSummary(json.data);
        await fetchInsights();
        invalidateFunnelClientCache();
        void fetchFunnel(false);
      } catch (err) {
        console.warn('[13f] patrol failed:', err);
      } finally {
        setPatrolling(false);
      }
    },
    [fetchInsights, fetchFunnel]
  );

  const handlePatrolMedia = useCallback(async () => {
    setPatrollingMedia(true);
    try {
      const res = await apiFetch('/api/13f/insights/patrol-media', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        throw new Error(await readApiError(res));
      }
      const json = (await res.json()) as { ok: boolean; data: MediaPatrolResponse };
      setMediaPatrolSummary(json.data);
      await fetchInsights();
      invalidateFunnelClientCache();
      void fetchFunnel(false);
    } catch (err) {
      console.warn('[13f] patrol media failed:', err);
    } finally {
      setPatrollingMedia(false);
    }
  }, [fetchInsights, fetchFunnel]);

  const handleDeleteInsight = useCallback(
    async (id: string) => {
      try {
        const res = await apiFetch(`/api/13f/insights/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        });
        if (!res.ok) return;
        setInsightsData(prev =>
          prev
            ? { ...prev, insights: prev.insights.filter(item => item.id !== id) }
            : prev
        );
        invalidateFunnelClientCache();
      } catch (err) {
        console.warn('[13f] delete insight failed:', err);
      }
    },
    []
  );

  const handleReadingSourceCreated = useCallback(
    (source: ReadingSource, options: { patrolNow: boolean }) => {
      setInsightsData(prev =>
        prev
          ? {
              ...prev,
              sources: prev.sources.some(s => s.id === source.id)
                ? prev.sources
                : [...prev.sources, source],
            }
          : prev
      );
      if (options.patrolNow) {
        void handlePatrolSources([source.id], 5);
      }
    },
    [handlePatrolSources]
  );

  const handleReadingSourceUpdated = useCallback((updated: ReadingSource) => {
    setInsightsData(prev =>
      prev
        ? {
            ...prev,
            sources: prev.sources.map(s => (s.id === updated.id ? updated : s)),
          }
        : prev
    );
  }, []);

  const handleDeleteCustomSource = useCallback(async (sourceId: string) => {
    try {
      const res = await apiFetch(`/api/13f/insights/sources/${encodeURIComponent(sourceId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) return;
      setInsightsData(prev =>
        prev
          ? {
              ...prev,
              sources: prev.sources.filter(s => s.id !== sourceId),
            }
          : prev
      );
    } catch (err) {
      console.warn('[13f] delete custom source failed:', err);
    }
  }, []);

  const ingestModalNode = (
    <IngestCommentaryModal
      open={ingestModalOpen}
      language={language}
      sources={insightsData?.sources ?? []}
      watchlistCiks={watchlistCikArray}
      prefillTicker={ingestPrefillTicker}
      prefillSourceId={ingestPrefillSourceId}
      onClose={() => {
        setIngestModalOpen(false);
        setIngestPrefillTicker(undefined);
        setIngestPrefillSourceId(undefined);
      }}
      onIngested={() => {
        void fetchInsights();
        invalidateFunnelClientCache();
        void fetchFunnel(false);
      }}
    />
  );

  const watchpoolSignals: ThirteenFSmartSignal[] = useMemo(
    () =>
      [...(funnelData?.topDossiers ?? []), ...(funnelData?.overflowDossiers ?? [])].map(d => ({
        id: d.id,
        type: d.signalType,
        ticker: d.ticker,
        companyName: d.companyName,
        sector: d.sector,
        quarter: d.quarter,
        filingDate: d.filingDate,
        primaryCik: d.primaryCik,
        primaryInstitutionName: d.primaryInstitutionName,
        institutions: d.institutions,
        portfolioWeightPct: d.portfolioWeightPct,
        marketValueUsd: d.marketValueUsd,
        marketValueDeltaUsd: d.marketValueDeltaUsd,
        consecutiveAddQuarters: d.consecutiveAddQuarters,
        convictionScore: d.convictionScore,
        replicability: d.replicability,
        weightTrend: d.weightTrend,
        coHolders: d.coHolders,
        summaryLineCn: d.summaryLineCn,
        summaryLineEn: d.summaryLineEn,
      })),
    [funnelData]
  );

  return (
    <div className="max-w-screen-2xl mx-auto w-full">
      {visitedTabs.signals && (
        <div className={activeTab === 'signals' ? 'block' : 'hidden'}>
          <SmartMoneySignalsView
            language={language}
            data={funnelData}
            loading={funnelLoading}
            error={funnelError}
            onRefresh={() => void fetchFunnel(true)}
            strikeZoneSlots={strikeZone.slots}
            remainingStrikeSlots={strikeZone.remainingSlots}
            isInStrikeZone={strikeZone.isInStrikeZone}
            onPromoteToStrikeZone={handlePromoteToStrikeZone}
            onDemoteStrikeSlotToWatchpool={handleDemoteStrikeSlotToWatchpool}
            isInWatchpool={isInWatchpool}
            onToggleWatchpool={onToggleWatchpool}
            onLookupTicker={onLookupTicker}
            onOpenInstitution={handleOpenInstitution}
            onOpenInsightsTab={() => onChangeTab('insights')}
            onOpenIngestModal={handleOpenIngestModal}
            onLaunchAiResearch={onLaunchAiResearch}
          />
        </div>
      )}

      {visitedTabs.insights && (
        <div className={activeTab === 'insights' ? 'block' : 'hidden'}>
          <ReadingInsightsHubView
            language={language}
            sources={insightsData?.sources ?? []}
            mediaChannels={insightsData?.mediaChannels ?? []}
            masterWhitelist={insightsData?.masterWhitelist ?? []}
            insights={insightsData?.insights ?? []}
            lastPatrolledAt={insightsData?.lastPatrolledAt ?? null}
            loading={insightsLoading}
            patrolling={patrolling}
            patrolSummary={patrolSummary}
            patrollingMedia={patrollingMedia}
            mediaPatrolSummary={mediaPatrolSummary}
            onPatrol={(sourceIds, maxItems) => void handlePatrolSources(sourceIds, maxItems)}
            onPatrolMedia={() => void handlePatrolMedia()}
            onOpenIngestModal={sourceId =>
              handleOpenIngestModal(sourceId ? { sourceId } : undefined)
            }
            onSourceCreated={handleReadingSourceCreated}
            onSourceUpdated={handleReadingSourceUpdated}
            onDeleteCustomSource={sourceId => void handleDeleteCustomSource(sourceId)}
            onDeleteInsight={id => void handleDeleteInsight(id)}
            onLookupTicker={onLookupTicker}
            onOpenInstitution={handleOpenInstitution}
          />
        </div>
      )}

      {visitedTabs.ticker && (
        <div className={activeTab === 'ticker' ? 'block' : 'hidden'}>
          <TickerInstitutionalLookupView
            language={language}
            ciks={watchlistCikArray}
            watchlistInstitutions={tracker.watchlist.map(i => ({ cik: i.cik, name: i.name }))}
            featuredCiks={tracker.featuredInstitutions.map(i => i.cik)}
            initialTicker={lookupTicker}
            isInWatchpool={isInWatchpool}
            onToggleWatchpool={onToggleWatchpool}
            onOpenInstitution={handleOpenInstitution}
            onLaunchAiResearch={onLaunchAiResearch}
          />
        </div>
      )}

      {visitedTabs.watchpool && (
        <div className={activeTab === 'watchpool' ? 'block' : 'hidden'}>
          <OpportunityWatchpoolView
            language={language}
            items={watchpoolItems}
            signals={watchpoolSignals}
            onRemoveItem={onRemoveWatchpoolItem}
            onUpdateItem={onUpdateWatchpoolItem}
            onLookupTicker={onLookupTicker}
            onGoToSignals={() => onChangeTab('signals')}
            onLaunchAiResearch={onLaunchAiResearch}
          />
        </div>
      )}

      {visitedTabs.institution && (
        <div className={activeTab === 'institution' ? 'block' : 'hidden'}>
          {tracker.error && (
            <div className="mb-4 rounded-xl border border-[#D93025]/25 bg-[#FDECEB] px-4 py-3 text-sm text-[#D93025]">
              {tracker.error}
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-[248px_minmax(0,1fr)]">
        <aside className="flex h-fit flex-col rounded-2xl ta-glass p-3.5 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:self-start">
          <div className="shrink-0">
            <h2 className="text-xs font-semibold text-[#6E6E73] mb-2 px-1">
              {ui.thirteenFWatchlist}
            </h2>
            <input
              ref={searchInputRef}
              type="text"
              value={tracker.institutionSearchQuery}
              onChange={event => tracker.setInstitutionSearchQuery(event.target.value)}
              placeholder={ui.thirteenFSearchPlaceholder}
              className="w-full rounded-xl bg-[#F5F5F7] px-3 py-2 text-xs text-[#1D1D1F] placeholder:text-[#86868B] focus:outline-none focus:ring-2 focus:ring-[#0066CC]"
              aria-autocomplete="list"
              aria-controls="institution-search-results"
            />
            <p className="mt-1.5 px-1 text-[11px] text-[#86868B]">{ui.thirteenFSearchHint}</p>

            <InstitutionSearchDropdown
              query={tracker.institutionSearchQuery}
              results={tracker.institutionSearchResults}
              loading={tracker.institutionSearchLoading}
              watchlistCiks={watchlistCiks}
              inputRef={searchInputRef}
              labels={{
                loading: ui.thirteenFLoading,
                empty: ui.thirteenFSearchNoResults,
                inWatchlist: ui.thirteenFSearchInWatchlist,
                add: ui.thirteenFSearchAdd,
                formerly: ui.thirteenFInstitutionFormerly,
              }}
              onSelect={tracker.selectInstitution}
            />
          </div>

          <div className="mt-4 shrink-0">
            <h3 className="px-2 text-[11px] font-semibold uppercase tracking-wide text-[#B45309]">
              {ui.thirteenFFeaturedInstitutions}
            </h3>
            {tracker.featuredInstitutions.length === 0 ? (
              <p className="px-2 py-2 text-xs text-[#86868B]">{ui.thirteenFFeaturedEmpty}</p>
            ) : (
              <div className="mt-1 max-h-40 space-y-0.5 overflow-y-auto pr-1">
                {tracker.featuredInstitutions.map(item => renderInstitutionRow(item, tracker, ui))}
              </div>
            )}
          </div>

          <div className="mt-4 flex min-h-0 flex-1 flex-col pt-3 border-t border-slate-900/[0.07]">
            <h3 className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wide text-[#86868B]">
              {ui.thirteenFAllWatchlist}
            </h3>
            <div className="min-h-[10rem] max-h-[min(45vh,24rem)] space-y-0.5 overflow-y-auto pr-1 lg:min-h-0 lg:max-h-none lg:flex-1">
              {tracker.watchlistSorted.length === 0 ? (
                <p className="px-2 py-2 text-xs text-[#86868B]">{ui.thirteenFEmpty}</p>
              ) : (
                tracker.watchlistSorted.map(item => renderInstitutionRow(item, tracker, ui))
              )}
            </div>
          </div>
        </aside>

        <div className="min-w-0">
          <div className="mb-4 inline-flex flex-wrap gap-1 rounded-xl bg-white border border-slate-900/[0.08] p-1">
            {(
              [
                ['institution', ui.thirteenFPanelInstitution],
                ['important', ui.thirteenFPanelImportant],
                ['aggregate', ui.thirteenFPanelAggregate],
                ['performance', ui.thirteenFPanelPerformance],
              ] as const
            ).map(([panel, label]) => (
              <button
                key={panel}
                type="button"
                onClick={() => tracker.setActivePanel(panel)}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  tracker.activePanel === panel
                    ? 'bg-[#EBF3FF] text-[#0066CC] font-semibold'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {tracker.activePanel === 'institution' && (
            <InstitutionDetailPanel
              language={language}
              tracker={tracker}
              onLookupTicker={onLookupTicker}
              onLaunchAiResearch={onLaunchAiResearch}
            />
          )}
          {tracker.activePanel === 'important' && (
            <ImportantTrackingPanel language={language} tracker={tracker} />
          )}
          {tracker.activePanel === 'aggregate' && (
            <AggregateDashboardPanel language={language} tracker={tracker} />
          )}
          {tracker.activePanel === 'performance' && (
            <PerformanceTrackingPanel language={language} tracker={tracker} />
          )}
        </div>
      </div>
        </div>
      )}

      {ingestModalNode}
    </div>
  );
};
