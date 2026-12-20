export type AsymmetryTier = 'STRIKE_5X' | 'WATCH_3X' | 'WAIT';

export type AsymmetryStatus = 'READY' | 'INSUFFICIENT_DATA' | 'FINANCIAL_MODEL_NOTE';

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
  revenueUsd: number | null;
  ebitUsd: number | null;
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
  snapshotDate: string;
  savedAt: string;
  priceAtSnapshotUsd: number | null;
  weightedCostAtSnapshotUsd: number | null;
  riskRewardAtSnapshot: number | null;
  strikePrice5xAtSnapshotUsd: number | null;
  isFragileAtSnapshot: boolean;
  holdersCount: number;
  totalSnapshotsForTicker: number;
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


