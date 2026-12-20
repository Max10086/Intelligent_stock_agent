export type ThirteenFQuarterId = `${number}-Q${1 | 2 | 3 | 4}`;

export type ThirteenFPositionChangeCategory = 'NEW' | 'ADD' | 'REDUCE' | 'CLEAR';

export type ThirteenFConsensusDirection = 'BUY' | 'SELL';

export type ThirteenFPerformanceSortMode = 'by_position_delta' | 'by_return_pct';

export type ThirteenFHoldingSortField = 'marketValue' | 'portfolioWeight';

export type ThirteenFSortDirection = 'asc' | 'desc';

export type ThirteenFTrackerPanel = 'institution' | 'aggregate' | 'performance' | 'important';

export interface ThirteenFInstitution {
  cik: string;
  name: string;
  shortName?: string;
  description?: string;
  /** SEC-registered former legal names (most recent first). */
  formerNames?: string[];
  aumUsd?: number;
  latestQuarter?: ThirteenFQuarterId;
}

export interface ThirteenFWatchlistItem {
  cik: string;
  name: string;
  addedAt: string;
  sortOrder: number;
}

export interface ThirteenFWatchlistResponse {
  items: ThirteenFWatchlistItem[];
  presets: ThirteenFInstitution[];
}

/** Synced 13F tracker UI state (watchlist, stars, Important Tracking selection). */
export interface ThirteenFUserTrackerState {
  watchlist: ThirteenFWatchlistItem[];
  starredCiks: string[];
  stakeCiks: string[];
  stakeLookbackDays: ThirteenFStakeLookbackDays;
}

export interface ThirteenFQuarterOption {
  quarter: ThirteenFQuarterId;
  filingDate: string;
  reportDate: string;
  isLatest: boolean;
  /** Quarter filed as 13F-NT only — holdings resolved via related manager. */
  noticeOnly?: boolean;
}

export interface ThirteenFHoldingsSource {
  type: '13F-NT-redirect';
  sourceCik: string;
  sourceInstitutionName: string;
  noticeFilingDate: string;
  additionalInformation?: string | null;
}

export interface ThirteenFHolding {
  id: string;
  cik: string;
  quarter: ThirteenFQuarterId;
  ticker: string;
  cusip?: string;
  name: string;
  sector: string;
  industry?: string;
  shares: number;
  marketValueUsd: number;
  portfolioWeightPct: number;
  rank: number;
  filingDate: string;
  reportDate: string;
  sharesDelta?: number | null;
  weightDeltaPct?: number | null;
  marketValueDeltaUsd?: number | null;
  referencePriceUsd?: number | null;
}

export interface ThirteenFHoldingSummary {
  cik: string;
  institutionName: string;
  description?: string;
  /** SEC-registered former legal names (most recent first). */
  formerNames?: string[];
  quarter: ThirteenFQuarterId;
  filingDate: string;
  reportDate: string;
  totalMarketValueUsd: number;
  holdingCount: number;
  topSector?: string;
  /** Present when holdings are merged from a related filer's 13F-HR after a 13F-NT notice. */
  holdingsSource?: ThirteenFHoldingsSource;
}

export interface ThirteenFDistributionSlice {
  key: string;
  label: string;
  marketValueUsd: number;
  weightPct: number;
}

export type ThirteenFSectorEnrichmentPhase = 'idle' | 'running' | 'complete';

export interface ThirteenFSectorEnrichmentStatus {
  status: ThirteenFSectorEnrichmentPhase;
  pendingCount: number;
  totalCount: number;
  resolvedCount: number;
}

export interface ThirteenFHoldingsResponse {
  summary: ThirteenFHoldingSummary;
  holdings: ThirteenFHolding[];
  distribution: {
    byStock: ThirteenFDistributionSlice[];
    bySector: ThirteenFDistributionSlice[];
  };
  availableQuarters: ThirteenFQuarterOption[];
  sectorEnrichment?: ThirteenFSectorEnrichmentStatus;
  /** ISO timestamp when this quarter snapshot was last fetched from SEC. */
  cacheFetchedAt?: string;
}

export interface ThirteenFPositionChange {
  id: string;
  cik: string;
  quarter: ThirteenFQuarterId;
  priorQuarter: ThirteenFQuarterId;
  ticker: string;
  name: string;
  sector: string;
  category: ThirteenFPositionChangeCategory;
  priorShares: number | null;
  currentShares: number | null;
  sharesDelta: number;
  priorMarketValueUsd: number | null;
  currentMarketValueUsd: number | null;
  marketValueDeltaUsd: number;
  priorWeightPct: number | null;
  currentWeightPct: number | null;
  weightDeltaPct: number | null;
}

export interface ThirteenFPositionChangesResponse {
  cik: string;
  institutionName: string;
  quarter: ThirteenFQuarterId;
  priorQuarter: ThirteenFQuarterId;
  filingDate: string;
  reportDate?: string;
  changes: ThirteenFPositionChange[];
  /** Tab badges — items shown in the list (top N per category). */
  counts: Record<ThirteenFPositionChangeCategory, number>;
  /** SEC-reported totals for the quarter (may exceed listed items). */
  totalCounts?: Record<ThirteenFPositionChangeCategory, number>;
  /** @deprecated alias of counts */
  displayedCounts?: Record<ThirteenFPositionChangeCategory, number>;
  changesLimitPerCategory?: number;
  availableQuarters: ThirteenFQuarterOption[];
}

export interface ThirteenFConsensusStock {
  ticker: string;
  name: string;
  sector: string;
  direction: ThirteenFConsensusDirection;
  institutionCount: number;
  institutions: Array<{
    cik: string;
    name: string;
    category: ThirteenFPositionChangeCategory;
    marketValueDeltaUsd: number;
  }>;
  netMarketValueDeltaUsd: number;
}

export interface ThirteenFConsensusSector {
  sector: string;
  direction: ThirteenFConsensusDirection;
  institutionCount: number;
  netMarketValueDeltaUsd: number;
  tickerCount: number;
  topTickers: string[];
}

export interface ThirteenFAggregateDashboardRequest {
  ciks: string[];
  quarter?: ThirteenFQuarterId;
  minInstitutionCount?: number;
}

export interface ThirteenFAggregateDashboardResponse {
  quarter: ThirteenFQuarterId;
  priorQuarter: ThirteenFQuarterId;
  institutions: ThirteenFInstitution[];
  stockConsensus: ThirteenFConsensusStock[];
  sectorConsensus: ThirteenFConsensusSector[];
}

export interface ThirteenFPerformanceEntry {
  ticker: string;
  name: string;
  sector: string;
  category: 'NEW' | 'ADD';
  institutions: Array<{
    cik: string;
    name: string;
    sharesDelta: number;
    marketValueDeltaUsd: number;
  }>;
  totalMarketValueDeltaUsd: number;
  totalSharesDelta: number;
  anchorDate: string;
  anchorPriceUsd: number | null;
  reportDate: string;
  reportPriceUsd: number | null;
  currentPriceUsd: number | null;
  currentDate: string;
  returnPct: number | null;
  reportReturnPct: number | null;
  quoteStatus: 'ok' | 'missing_anchor' | 'missing_current' | 'error' | 'estimated';
  /** Quarter-end implied price from 13F holdings; used for quote enrichment fallback. */
  impliedReferencePriceUsd?: number | null;
}

export interface ThirteenFPerformanceEnrichRequestEntry {
  ticker: string;
  anchorDate: string;
  reportDate: string;
  impliedReferencePriceUsd?: number | null;
}

export interface ThirteenFPerformanceQuoteEnrichment {
  ticker: string;
  anchorPriceUsd: number | null;
  reportPriceUsd: number | null;
  currentPriceUsd: number | null;
  returnPct: number | null;
  reportReturnPct: number | null;
  quoteStatus: ThirteenFPerformanceEntry['quoteStatus'];
}

export interface ThirteenFPerformanceEnrichResponse {
  quotes: ThirteenFPerformanceQuoteEnrichment[];
}

export interface ThirteenFPerformanceTrackingResponse {
  quarter: ThirteenFQuarterId;
  institutions: ThirteenFInstitution[];
  entries: ThirteenFPerformanceEntry[];
  asOfDate: string;
  sortMode: ThirteenFPerformanceSortMode;
  scope?: {
    /** NEW + ADD positions included in backtest. */
    buySideTickers: number;
    newCount: number;
    addCount: number;
  };
  excludedInstitutions?: Array<{
    cik: string;
    name: string;
    availableQuarter: ThirteenFQuarterId;
  }>;
}

export interface ThirteenFInstitutionSearchResponse {
  items: ThirteenFInstitution[];
}

export type ThirteenFStakeFormType = 'SC 13D' | 'SC 13D/A' | 'SC 13G' | 'SC 13G/A';

export type ThirteenFStakeLookbackDays = 90 | 180 | 365 | 730 | 0;

export type ThirteenFStakeMajorEvent = 'NEW_5PCT_STAKE' | 'POSITION_CHANGE' | 'OTHER';

export type ThirteenFStakeChangeType =
  | 'NEW_STAKE'
  | 'STAKE_INCREASED'
  | 'STAKE_DECREASED'
  | 'FELL_BELOW_5'
  | 'UNCHANGED'
  | 'NO_PRIOR_DATA'
  | 'PRIOR_PENDING'
  | 'UNKNOWN';

export type ThirteenFStakeParseStatus = 'pending' | 'ok' | 'partial' | 'failed';

export type ThirteenFStakeItem4Status = 'pending' | 'loading' | 'ready' | 'failed' | 'skipped';

export interface ThirteenFStakeEnrichment {
  accessionNumber: string;
  ownershipPct?: number | null;
  priorOwnershipPct?: number | null;
  ownershipDeltaPct?: number | null;
  sharesOwned?: number | null;
  stakeChangeType?: ThirteenFStakeChangeType;
  item4Summary?: string | null;
  item4SummaryStatus?: ThirteenFStakeItem4Status;
  parseStatus?: ThirteenFStakeParseStatus;
}

export interface ThirteenFStakeFiling {
  id: string;
  filerCik: string;
  filerName: string;
  formType: ThirteenFStakeFormType | string;
  filingDate: string;
  accessionNumber: string;
  fileNumber?: string | null;
  targetCompanyName?: string | null;
  targetCompanyCik?: string | null;
  targetCompanyTicker?: string | null;
  documentUrl: string;
  isMajorEvent: ThirteenFStakeMajorEvent;
  ownershipPct?: number | null;
  priorOwnershipPct?: number | null;
  ownershipDeltaPct?: number | null;
  sharesOwned?: number | null;
  stakeChangeType?: ThirteenFStakeChangeType;
  item4Summary?: string | null;
  item4SummaryStatus?: ThirteenFStakeItem4Status;
  parseStatus?: ThirteenFStakeParseStatus;
  mergedAccessionNumbers?: string[];
  mergedFormTypes?: string[];
}

export interface ThirteenFStakeFeedResponse {
  filings: ThirteenFStakeFiling[];
  totalCount: number;
  institutionCount: number;
  fetchedAt: string;
  dataSource?: string;
  sinceDate?: string | null;
  lookbackDays?: number | null;
}

export interface ThirteenFStakeFeedRequest {
  ciks: string[];
  limit?: number;
  limitPerInstitution?: number;
  sinceDate?: string | null;
  lookbackDays?: number | null;
  refresh?: boolean;
}

export interface ThirteenFStakeParseRequest {
  filings: Array<{
    accessionNumber: string;
    documentUrl: string;
    formType: string;
    filingDate: string;
    filerCik: string;
    filerName: string;
    fileNumber?: string | null;
    targetCompanyName?: string | null;
    targetCompanyCik?: string | null;
  }>;
}

export interface ThirteenFStakeParseResponse {
  enrichments: ThirteenFStakeEnrichment[];
}

export interface ThirteenFStakeItem4Request {
  accessionNumber: string;
  documentUrl: string;
  formType: string;
  filerName: string;
  targetCompanyName?: string | null;
  filingDate?: string;
}

export interface ThirteenFStakeBackfillRequest {
  filings: Array<{
    accessionNumber: string;
    documentUrl: string;
    formType: string;
    filingDate: string;
    filerCik: string;
    filerName: string;
    targetCompanyName?: string | null;
    targetCompanyCik?: string | null;
    ownershipPct?: number | null;
    mergedAccessionNumbers?: string[];
  }>;
}

export interface ThirteenFStakeBackfillResponse {
  enrichments: ThirteenFStakeEnrichment[];
}

export interface ThirteenFStakeItem4Response {
  accessionNumber: string;
  item4Summary: string | null;
  item4SummaryStatus: ThirteenFStakeItem4Status;
}

export type ThirteenFSignalType =
  | 'NEW'
  | 'ADD_STREAK'
  | 'CONSENSUS'
  | 'STAKE_13D'
  | 'EXIT_ALERT';

export type ThirteenFReplicabilityTier =
  | 'IN_COST_ZONE'
  | 'MODERATE_PREMIUM'
  | 'STRETCHED'
  | 'EXPIRED_OR_EXIT';

export interface ThirteenFReplicabilityBreakdown {
  score: number;
  tier: ThirteenFReplicabilityTier;
  estimatedCostUsd: number | null;
  currentPriceUsd: number | null;
  filingAnchorPriceUsd: number | null;
  priceVsCostPct: number | null;
  returnSinceFilingPct: number | null;
  deepDrawdownWarning: boolean;
  institutionAvgHoldQuarters: number;
  institutionTurnoverPct: number;
  costScore: number;
  filingReturnScore: number;
  holdCycleScore: number;
  liquidityScore: number;
}

export interface ThirteenFSignalInstitutionRef {
  cik: string;
  name: string;
  action: ThirteenFPositionChangeCategory | 'HOLD';
  portfolioWeightPct: number;
  marketValueUsd: number;
  marketValueDeltaUsd: number;
  holdingQuarters: number;
  estimatedCostUsd: number | null;
}

export interface ThirteenFSmartSignal {
  id: string;
  type: ThirteenFSignalType;
  ticker: string;
  companyName: string;
  sector: string;
  quarter: ThirteenFQuarterId;
  filingDate: string;
  primaryCik: string;
  primaryInstitutionName: string;
  institutions: ThirteenFSignalInstitutionRef[];
  portfolioWeightPct: number;
  marketValueUsd: number;
  marketValueDeltaUsd: number;
  consecutiveAddQuarters: number;
  convictionScore: number;
  replicability: ThirteenFReplicabilityBreakdown;
  weightTrend: Array<{
    quarter: ThirteenFQuarterId;
    weightPct: number;
    shares: number;
  }>;
  coHolders: Array<{
    cik: string;
    name: string;
    portfolioWeightPct: number;
    action: ThirteenFPositionChangeCategory | 'HOLD';
  }>;
  summaryLineCn: string;
  summaryLineEn: string;
}

export interface ThirteenFSignalsResponse {
  quarter: ThirteenFQuarterId;
  briefing: {
    totalSignals: number;
    newPositionsCount: number;
    strongestConsensus: {
      ticker: string;
      institutionCount: number;
      netDeltaUsd: number;
    } | null;
    replicableCount: number;
  };
  signals: ThirteenFSmartSignal[];
  generatedAt: string;
}

export interface ThirteenFConvictionHolding {
  ticker: string;
  name: string;
  sector: string;
  portfolioWeightPct: number;
  marketValueUsd: number;
  convictionScore: number;
  consecutiveAddQuarters: number;
  streakMask: boolean[];
  action: ThirteenFPositionChangeCategory | 'HOLD';
  sharesDeltaPct: number | null;
  estimatedCostUsd: number | null;
  currentPriceUsd: number | null;
  priceVsCostPct: number | null;
  replicabilityScore: number | null;
  replicabilityTier: ThirteenFReplicabilityTier | null;
  weightTrend: number[];
}

export interface ThirteenFInstitutionProfile {
  cik: string;
  institutionName: string;
  quarter: ThirteenFQuarterId;
  totalAumUsd: number;
  aumQoqPct: number | null;
  aumHistory: Array<{
    quarter: ThirteenFQuarterId;
    aumUsd: number;
  }>;
  top10ConcentrationPct: number;
  quarterlyTurnoverPct: number;
  avgHoldingQuarters: number;
  avgNewPositionWeightPct: number;
  styleTagCn: string;
  styleTagEn: string;
  dominantSector: string;
  convictionRanking: ThirteenFConvictionHolding[];
}

export interface ThirteenFTickerLookupResponse {
  ticker: string;
  companyName: string;
  sector: string;
  quarter: ThirteenFQuarterId;
  currentPriceUsd: number | null;
  weightedEstimatedCostUsd: number | null;
  priceVsCostPct: number | null;
  replicability: ThirteenFReplicabilityBreakdown;
  summary: {
    totalHolders: number;
    newCount: number;
    addCount: number;
    reduceCount: number;
    clearCount: number;
    holdCount: number;
    totalMarketValueUsd: number;
    avgHoldingQuarters: number;
  };
  quarterlyTrend: Array<{
    quarter: ThirteenFQuarterId;
    holderCount: number;
    referencePriceUsd: number | null;
    estimatedAvgCostUsd: number | null;
  }>;
  holders: Array<{
    cik: string;
    institutionName: string;
    action: ThirteenFPositionChangeCategory | 'HOLD';
    portfolioWeightPct: number;
    marketValueUsd: number;
    holdingQuarters: number;
    estimatedCostUsd: number | null;
    sharesDeltaPct: number | null;
    convictionScore: number;
  }>;
}

export type ThirteenFWatchpoolStatus = 'TO_RESEARCH' | 'WAITING_DIP' | 'TRACKING';

export interface ThirteenFWatchpoolItem {
  ticker: string;
  companyName: string;
  sector?: string;
  trackedCiks: string[];
  trackedInstitutionNames: string[];
  sourceSignalType: ThirteenFSignalType | 'MANUAL';
  addedAt: string;
  addedPriceUsd: number | null;
  addedEstCostUsd: number | null;
  targetBuyPriceUsd?: number | null;
  statusTag: ThirteenFWatchpoolStatus;
  note?: string;
  linkedReportId?: string | null;
  linkedReportConclusion?: string | null;
}

export interface InstitutionalResearchContext {
  ticker: string;
  companyName: string;
  quarter: ThirteenFQuarterId;
  replicabilityScore: number | null;
  estimatedCostUsd: number | null;
  currentPriceUsd: number | null;
  priceVsCostPct: number | null;
  holders: Array<{
    institutionName: string;
    action: ThirteenFPositionChangeCategory | 'HOLD';
    portfolioWeightPct: number;
    holdingQuarters: number;
    convictionScore: number;
  }>;
  latest13dPurposeSummary?: string | null;
  userNote?: string | null;
  commentaryExcerpts?: Array<{
    sourceName: string;
    title: string;
    stance: 'BULLISH' | 'CAUTIOUS' | 'NEUTRAL';
    thesisCn: string;
  }>;
}
