export type StockMarket = 'US' | 'HK' | 'CN';

export type AsymmetryTier = 'STRIKE_5X' | 'WATCH_3X' | 'WAIT';

export type AsymmetryStatus = 'READY' | 'INSUFFICIENT_DATA' | 'FINANCIAL_MODEL_NOTE';

export type VolatilityRegimeType =
  | 'GOLDEN_LOW_VOL'
  | 'VOL_COMPRESSION'
  | 'NORMAL'
  | 'DOWNTREND_LOW_VOL'
  | 'HIGH_VOL_EXPANSION';

export interface VolatilityRegimeReport {
  rv20Pct: number | null;
  rv60Pct: number | null;
  rv252Pct: number | null;
  /** 0-100 percentile of current RV60 within 3-year rolling RV60 window */
  volPercentile3Y: number | null;
  /** RV20 / RV252 ratio (< 0.70 signals tight compression / squeeze) */
  compressionRatio: number | null;
  /** Consecutive weeks in low-vol regime (<35% percentile or tight 60d range) */
  lowVolPersistenceWeeks: number;
  /** Annualized downside semi-deviation (negative return days only) */
  downsideDeviationPct: number | null;
  /** Current drawdown from 3-year high (negative %, e.g. -28.4) */
  drawdownFrom3YHighPct: number | null;
  /** Current price vs 200-day moving average (%) */
  priceVsMa200Pct: number | null;
  /** 200-day MA 60-day slope (%) to distinguish basing from slow bleed */
  ma200Slope60dPct: number | null;
  /** 1-year annualized Sortino ratio (return / downside semi-deviation) */
  sortino1y?: number | null;
  /** Institutional 12M-1M momentum (%) — 12-month return excluding most recent 1-month reversal noise */
  momentum12m1mPct?: number | null;
  /** 6-month price momentum (%) */
  momentum6mPct?: number | null;
  /** Latest daily turnover rate (%) where available (CN/HK) */
  turnoverRatePct?: number | null;
  /** Latest daily traded value in local currency */
  dailyTurnoverAmount?: number | null;
  regime: VolatilityRegimeType;
  regimeLabelCn: string;
  regimeLabelEn: string;
  summaryCn: string;
}

export interface QualityMetricsReport {
  roic3yAvgPct: number | null;
  /** Latest period (TTM / MRQ) annualized ROIC & ROE to capture cycle inflections */
  roicLatestPct?: number | null;
  roe3yAvgPct: number | null;
  roeLatestPct?: number | null;
  grossMarginPct: number | null;
  /** Gross margin YoY change in percentage points (e.g. +12.4 means margin expanded 12.4pp) */
  grossMarginDeltaPct?: number | null;
  operatingMarginPct?: number | null;
  rdExpenseRatioPct?: number | null;
  /** Latest reported period YoY growth (%) — captures quarterly inflection immediately */
  latestPeriodLabel?: string | null;
  revenueYoYPct?: number | null;
  netIncomeYoYPct?: number | null;
  /** Core recurring profit / total parent net income (%) for A-shares (扣非归母净利占比) */
  coreProfitRatioPct?: number | null;
  /** 3Y cumulative OCF / 3Y cumulative Net Income (earnings cash quality) */
  cashConversionRatio: number | null;
  /** Sloan Accruals Ratio = (Net Income - OCF) / Total Assets (%) — negative is high cash quality */
  accrualsRatioPct?: number | null;
  /** Enterprise Value / TTM EBITDA */
  evToEbitda?: number | null;
  /** TTM Free Cash Flow Yield = TTM FCF / Market Cap (%) */
  fcfYieldPct?: number | null;
  /** Piotroski F-Score (0–9) fundamental health & improvement score */
  piotroskiFScore?: number | null;
  piotroskiMaxScore?: number | null;
  dividendYieldPct: number | null;
  netBuybackYieldPct: number | null;
  totalShareholderYieldPct: number | null;
  /** 5Y valuation & price percentiles (0-100) */
  peTtm: number | null;
  pbMrq: number | null;
  pe5yPercentile: number | null;
  pb5yPercentile: number | null;
  price5yPercentile?: number | null;
}

export interface ShareholderCountPoint {
  date: string; // YYYY-MM-DD
  count: number;
  changePct: number | null;
  avgHoldingValueCny: number | null;
  priceCny: number | null;
}

export interface ShareholderCountReport {
  latestDate: string;
  latestCount: number;
  qoqChangePct: number | null;
  consecutiveDeclinePeriods: number;
  oneYearChangePct: number | null;
  avgHoldingValueCny: number | null;
  concentrationLabel: string | null;
  trend: 'CONCENTRATING' | 'STABLE' | 'DISPERSING';
  trendLabelCn: string;
  summaryCn: string;
  history: ShareholderCountPoint[];
}

export interface FragilityCheckItem {
  id:
    | 'net_debt_ebitda'
    | 'interest_coverage'
    | 'fcf_consistency'
    | 'dilution_sbc'
    | 'altman_z';
  labelCn: string;
  labelEn: string;
  valueLabel: string;
  thresholdLabel: string;
  passed: boolean;
  applicable: boolean;
  reasonCn: string;
}

export interface FragilityReport {
  isFragile: boolean;
  failedCount: number;
  passedCount: number;
  checks: FragilityCheckItem[];
  summaryCn: string;
}

export interface DownsideAnchor {
  id:
    | 'technical_prior_low'
    | 'long_term_trend_ma'
    | 'valuation_25pct_rerate'
    | 'tangible_asset_floor';
  labelCn: string;
  labelEn: string;
  valueUsd: number | null;
  downsidePct: number | null;
  aboveCurrentPrice?: boolean;
  formulaCn: string;
  applicable: boolean;
  selected: boolean;
}

export interface UpsideAttribution {
  multipleMetricLabel: 'EV/EBIT' | 'P/FCF' | 'P/E' | 'P/TBV';
  currentMultiple: number | null;
  exitMultipleBase: number | null;
  exitMultipleBull: number | null;
  growthRateBasePct: number;
  growthRateBullPct: number;
  earningsCompoundingPct: number;
  multipleReratingPct: number;
  shareholderYieldAnnualPct: number;
  shareholderYield3yPct: number;
  formulaCn: string;
}

export interface ReverseDcfResult {
  discountRatePct: number;
  terminalGrowthPct: number;
  implied10yGrowthPct: number;
  historicalGrowthPct: number | null;
  expectationGapPct: number | null;
  verdict: 'LOW_EXPECTATION' | 'FAIR' | 'PRICED_FOR_PERFECTION';
  verdictCn: string;
}

export interface QuantFundamentalsSnapshot {
  latestFiscalYear: number | null;
  latestPeriodLabel?: string | null;
  revenueUsd: number | null;
  ebitUsd: number | null;
  ebitdaUsd?: number | null;
  fcfUsd: number | null;
  netCashUsd: number | null; // positive = net cash, negative = net debt
  dilutedShares: number | null;
  fcfPerShareUsd: number | null;
  ebitPerShareUsd: number | null;
  tbvpsUsd: number | null;
  fcfMarginPct: number | null;
  revenueCagr5yPct: number | null;
  fcfCagr5yPct: number | null;
  dilutionAnnual3yPct: number | null;
  sbcToRevenuePct: number | null;
  netShareholderYieldPct: number | null;
  yearsOfData: number;
}

export interface QuantAsymmetryAssessment {
  ticker: string;
  companyName: string;
  market?: StockMarket;
  currency?: 'USD' | 'HKD' | 'CNY';
  currencySymbol?: '$' | 'HK$' | '¥';
  cik: string | null;
  asOfDate: string;
  status: AsymmetryStatus;
  statusNoteCn: string | null;
  currentPriceUsd: number | null;
  marketCapUsd: number | null;
  horizonYears: number;
  minDownsideFloorPct: number;
  // Intrinsic dollar anchors
  vBearUsd: number | null;
  extremeStressFloorUsd?: number | null;
  extremeStressDownsidePct?: number | null;
  isFinancialModel?: boolean;
  reportingCurrency?: string;
  vBaseUsd: number | null;
  vBullUsd: number | null;
  // Percentages relative to current price
  rawDownsidePct: number | null; // positive magnitude e.g. 22.5 means -22.5%
  effectiveDownsidePct: number | null; // max(rawDownsidePct, minDownsideFloorPct)
  baseUpsidePct: number | null; // e.g. +82.4
  bullUpsidePct: number | null; // e.g. +145.0
  // Core 5:1 Asymmetry
  riskRewardRatio: number | null; // baseUpsidePct / effectiveDownsidePct
  bullRiskRewardRatio: number | null;
  expectedReturn3yPct: number | null;
  expectedCagrPct: number | null;
  tier: AsymmetryTier;
  // Actionable strike prices & sizing
  strikePrice5xUsd: number | null;
  distanceToStrike5xPct: number | null; // negative means already below strike price (in strike zone!)
  strikePrice3xUsd: number | null;
  distanceToStrike3xPct: number | null;
  defaultLossBudgetPct: number; // 2%
  suggestedMaxPositionPct: number | null; // min(2 / effectiveDownsidePct * 100, 15)
  historicalMaxDrawdown5yPct: number | null; // mark-to-market volatility warning
  // Explainable breakdowns
  fragility: FragilityReport;
  downsideAnchors: DownsideAnchor[];
  upsideAttribution: UpsideAttribution | null;
  reverseDcf: ReverseDcfResult | null;
  fundamentals: QuantFundamentalsSnapshot;
  volatility?: VolatilityRegimeReport | null;
  quality?: QualityMetricsReport | null;
  shareholderCount?: ShareholderCountReport | null;
  dataSourcesCn: string;
}

export interface TickerLookupSnapshot {
  id: string; // e.g. "UBER@2026-12-20"
  ticker: string;
  companyName: string;
  snapshotDate: string; // YYYY-MM-DD
  savedAt: string; // ISO timestamp
  priceAtSnapshotUsd: number | null;
  weightedCostAtSnapshotUsd: number | null;
  riskRewardAtSnapshot: number | null;
  strikePrice5xAtSnapshotUsd: number | null;
  isFragileAtSnapshot: boolean;
  holdersCount: number;
  lookup: unknown; // ThirteenFTickerLookupResponse
  asymmetry: QuantAsymmetryAssessment | null;
}

export interface TickerLookupSnapshotSummary {
  id: string;
  ticker: string;
  companyName: string;
  market?: StockMarket;
  currencySymbol?: '$' | 'HK$' | '¥';
  snapshotDate: string;
  savedAt: string;
  priceAtSnapshotUsd: number | null;
  weightedCostAtSnapshotUsd: number | null;
  riskRewardAtSnapshot: number | null;
  strikePrice5xAtSnapshotUsd: number | null;
  isFragileAtSnapshot: boolean;
  holdersCount: number;
  totalSnapshotsForTicker: number;
  volRegime?: VolatilityRegimeType | null;
  volRegimeLabelCn?: string | null;
  volPercentile3Y?: number | null;
}

export type FeaturedScanBucket = 'GE_5X' | 'BETWEEN_3X_5X' | 'BETWEEN_1X_3X' | 'LT_1X';

export interface FeaturedScanBuyerRef {
  cik: string;
  institutionName: string;
  action: 'NEW' | 'ADD';
  weightPct: number;
  sharesDeltaPct: number | null;
  marketValueUsd: number;
}

export interface FeaturedScanItem {
  ticker: string;
  companyName: string;
  sector: string;
  quarter: string;
  featuredBuyers: FeaturedScanBuyerRef[];
  newCount: number;
  addCount: number;
  maxBuyerWeightPct: number;
  totalBuyValueUsd: number;
  status: AsymmetryStatus;
  currentPriceUsd: number | null;
  vBearUsd: number | null;
  vBaseUsd: number | null;
  strikePrice5xUsd: number | null;
  distanceToStrike5xPct: number | null;
  baseUpsidePct: number | null;
  effectiveDownsidePct: number | null;
  riskRewardRatio: number | null;
  suggestedMaxPositionPct: number | null;
  isFragile: boolean;
  fragilitySummaryCn: string;
  isFinancialModel: boolean;
  bucket: FeaturedScanBucket;
}

export interface FeaturedScanResponse {
  scannedAt: string;
  snapshotDate: string;
  quarter: string;
  featuredInstitutionCount: number;
  featuredInstitutionCiks?: string[];
  featuredInstitutionNames: string[];
  totalCandidatesFound: number;
  scannedCount: number;
  counts: {
    ge5x: number;
    between3x5x: number;
    between1x3x: number;
    lt1x: number;
    lt3x: number;
  };
  groups: {
    ge5x: FeaturedScanItem[];
    between3x5x: FeaturedScanItem[];
    between1x3x: FeaturedScanItem[];
    lt1x: FeaturedScanItem[];
  };
}


