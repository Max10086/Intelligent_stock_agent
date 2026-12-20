import fs from 'fs';
import path from 'path';
import type {
  AsymmetryTier,
  DownsideAnchor,
  FragilityCheckItem,
  FragilityReport,
  QuantAsymmetryAssessment,
  QuantFundamentalsSnapshot,
  ReverseDcfResult,
  UpsideAttribution,
} from '../../types/quantAsymmetry.js';

const SEC_HEADERS = {
  'User-Agent': 'TradeAlphaResearch/1.0 (contact@tradealpha.local)',
  Accept: 'application/json',
};

const TICKER_CIK_CACHE_PATH = path.resolve(process.cwd(), 'server/data/secTickerCikMap.json');
const FUNDAMENTALS_CACHE_PATH = path.resolve(
  process.cwd(),
  'server/data/quantAsymmetryCacheV2.json'
);

const TICKER_MAP_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const FUNDAMENTALS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const ASSESSMENT_MEM_TTL_MS = 30 * 60 * 1000;

const HORIZON_YEARS = 3;
const MIN_DOWNSIDE_FLOOR_PCT = 12;
const DEFAULT_LOSS_BUDGET_PCT = 2;
const MAX_SINGLE_POSITION_PCT = 15;

// Approximate FX rates to USD for foreign 20-F/40-F IFRS/GAAP filers (e.g. TSM in TWD, ASML in EUR, NVO in DKK)
const FX_TO_USD: Record<string, number> = {
  USD: 1,
  EUR: 1.08,
  GBP: 1.27,
  CAD: 0.72,
  CHF: 1.13,
  AUD: 0.65,
  DKK: 0.145,
  SEK: 0.095,
  NOK: 0.092,
  TWD: 0.031,
  JPY: 0.0066,
  HKD: 0.128,
  CNY: 0.138,
  RMB: 0.138,
  KRW: 0.00072,
  BRL: 0.17,
  INR: 0.012,
  SGD: 0.74,
  ILS: 0.27,
};

interface TickerCikEntry {
  cik: string;
  title: string;
}

interface AnnualFinancialRow {
  fy: number;
  endDate: string;
  revenue: number | null;
  ebit: number | null;
  da: number | null;
  interestExpense: number | null;
  netIncome: number | null;
  ocf: number | null;
  capex: number | null;
  fcf: number | null;
  sbc: number | null;
  repurchases: number | null;
  dividends: number | null;
  cash: number | null;
  totalDebt: number | null;
  equity: number | null;
  goodwill: number | null;
  intangibles: number | null;
  assets: number | null;
  currentAssets: number | null;
  currentLiabilities: number | null;
  retainedEarnings: number | null;
  totalLiabilities: number | null;
  shares: number | null;
}

interface CachedCompanyFundamentals {
  cik: string;
  entityName: string;
  fetchedAt: number;
  isFinancial: boolean;
  reportingCurrency: string;
  annuals: AnnualFinancialRow[];
}

interface TencentQuoteSnapshot {
  symbol: string;
  priceUsd: number;
  marketCapUsd: number | null;
  peTtm: number | null;
  high52wUsd: number | null;
  low52wUsd: number | null;
  companyName: string | null;
}

interface WeeklyPricePoint {
  date: string;
  close: number;
}

let tickerMapCache: { fetchedAt: number; map: Record<string, TickerCikEntry> } | null = null;
let fundamentalsDiskCache: Record<string, CachedCompanyFundamentals> | null = null;
const assessmentMemCache = new Map<string, { data: QuantAsymmetryAssessment; cachedAt: number }>();
const weeklyHistoryMemCache = new Map<string, { rows: WeeklyPricePoint[]; cachedAt: number }>();

const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));
const round1 = (v: number): number => Math.round(v * 10) / 10;
const round2 = (v: number): number => Math.round(v * 100) / 100;
const normalizeTicker = (ticker: string): string => ticker.trim().toUpperCase();

const quantile = (values: number[], q: number): number | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base]! + rest * (sorted[base + 1]! - sorted[base]!);
  }
  return sorted[base]!;
};

const loadFundamentalsDiskCache = (): Record<string, CachedCompanyFundamentals> => {
  if (fundamentalsDiskCache) return fundamentalsDiskCache;
  try {
    if (fs.existsSync(FUNDAMENTALS_CACHE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(FUNDAMENTALS_CACHE_PATH, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        fundamentalsDiskCache = parsed as Record<string, CachedCompanyFundamentals>;
        return fundamentalsDiskCache;
      }
    }
  } catch {
    // ignore corrupt cache
  }
  fundamentalsDiskCache = {};
  return fundamentalsDiskCache;
};

const persistFundamentalsDiskCache = (): void => {
  if (!fundamentalsDiskCache) return;
  try {
    fs.mkdirSync(path.dirname(FUNDAMENTALS_CACHE_PATH), { recursive: true });
    fs.writeFileSync(FUNDAMENTALS_CACHE_PATH, JSON.stringify(fundamentalsDiskCache), 'utf8');
  } catch (err) {
    console.warn('[quant-asymmetry] failed persisting fundamentals cache:', err);
  }
};

const loadSecTickerMap = async (): Promise<Record<string, TickerCikEntry>> => {
  if (tickerMapCache && Date.now() - tickerMapCache.fetchedAt < TICKER_MAP_TTL_MS) {
    return tickerMapCache.map;
  }
  try {
    if (fs.existsSync(TICKER_CIK_CACHE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(TICKER_CIK_CACHE_PATH, 'utf8')) as {
        fetchedAt?: number;
        map?: Record<string, TickerCikEntry>;
      };
      if (parsed?.map && parsed.fetchedAt && Date.now() - parsed.fetchedAt < TICKER_MAP_TTL_MS) {
        tickerMapCache = { fetchedAt: parsed.fetchedAt, map: parsed.map };
        return tickerMapCache.map;
      }
    }
  } catch {
    // re-fetch
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch('https://www.sec.gov/files/company_tickers.json', {
      headers: SEC_HEADERS,
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`SEC company_tickers HTTP ${res.status}`);
    const json = (await res.json()) as Record<
      string,
      { cik_str: number | string; ticker: string; title: string }
    >;
    const map: Record<string, TickerCikEntry> = {};
    for (const item of Object.values(json)) {
      const t = normalizeTicker(item.ticker || '');
      if (!t) continue;
      map[t] = {
        cik: String(item.cik_str).padStart(10, '0'),
        title: item.title || t,
      };
    }
    tickerMapCache = { fetchedAt: Date.now(), map };
    try {
      fs.mkdirSync(path.dirname(TICKER_CIK_CACHE_PATH), { recursive: true });
      fs.writeFileSync(TICKER_CIK_CACHE_PATH, JSON.stringify(tickerMapCache), 'utf8');
    } catch {
      // ignore disk write error
    }
    return map;
  } finally {
    clearTimeout(timer);
  }
};

const resolveTickerToSecEntry = async (ticker: string): Promise<TickerCikEntry | null> => {
  const map = await loadSecTickerMap();
  const norm = normalizeTicker(ticker);
  if (map[norm]) return map[norm]!;
  const alt1 = norm.replace(/\./g, '-');
  if (map[alt1]) return map[alt1]!;
  const alt2 = norm.replace(/-/g, '.');
  if (map[alt2]) return map[alt2]!;
  return null;
};

interface XbrlFactItem {
  start?: string;
  end?: string;
  val?: number;
  fy?: number;
  fp?: string;
  form?: string;
  filed?: string;
}

const isAnnualForm = (form: string | undefined): boolean =>
  form === '10-K' || form === '10-K/A' || form === '20-F' || form === '20-F/A' || form === '40-F';

const detectFinancialInstitution = (
  entityName: string,
  factsRoot: Record<string, Record<string, { units?: Record<string, XbrlFactItem[]> }>>
): boolean => {
  const usGaap = factsRoot['us-gaap'] ?? {};
  const ifrs = factsRoot['ifrs-full'] ?? {};

  const hasRecentBankConcept = (obj: Record<string, { units?: Record<string, XbrlFactItem[]> }>, tags: string[]) =>
    tags.some((tag) => {
      const units = obj[tag]?.units;
      if (!units) return false;
      for (const arr of Object.values(units)) {
        if (
          Array.isArray(arr) &&
          arr.some((x) => x.end && Number(x.end.slice(0, 4)) >= 2022 && (x.val ?? 0) > 0)
        ) {
          return true;
        }
      }
      return false;
    });

  if (
    hasRecentBankConcept(usGaap, [
      'Deposits',
      'InterestAndDividendIncomeOperating',
      'LoansAndLeasesReceivableNetReportedAmount',
      'PolicyholderBenefitsAndClaimsIncurredNet',
    ])
  ) {
    return true;
  }

  if (
    hasRecentBankConcept(ifrs, [
      'DepositsFromCustomers',
      'LoansAndAdvancesToCustomers',
      'InsuranceContractLiabilities',
      'NetInterestIncome',
    ])
  ) {
    return true;
  }

  if (
    /\b(Bancorp|Bancshares|Bank\b|Banking|HSBC|JPMorgan|Citigroup|Wells Fargo|Barclays|UBS|Santander|BBVA|Lloyds|NatWest|Prudential|MetLife|Allstate|Chubb|Travelers|Manulife|Sun Life|Aegon|AXA)\b/i.test(
      entityName
    )
  ) {
    return true;
  }

  return false;
};

const extractAnnualSeries = (
  factsRoot: Record<string, Record<string, { units?: Record<string, XbrlFactItem[]> }>>,
  tagCandidates: Array<{ taxonomy: 'us-gaap' | 'ifrs-full' | 'dei'; tag: string; unit?: 'shares' | 'currency' }>,
  mode: 'duration' | 'instant',
  detectedCurrencyRef?: { currency: string }
): Map<number, { val: number; endDate: string; filed: string }> => {
  const byYear = new Map<number, { val: number; endDate: string; filed: string; priority: number }>();

  for (let priority = 0; priority < tagCandidates.length; priority += 1) {
    const candidate = tagCandidates[priority]!;
    const concept = factsRoot[candidate.taxonomy]?.[candidate.tag];
    if (!concept?.units) continue;

    let selectedUnit: string | null = null;
    let fxMultiplier = 1;

    if (candidate.unit === 'shares') {
      if (Array.isArray(concept.units['shares']) && concept.units['shares']!.length > 0) {
        selectedUnit = 'shares';
      }
    } else {
      // Strict currency matching: prefer USD, else known FX_TO_USD currencies; NEVER blindly treat unknown units as USD!
      const preferredOrder = ['USD', ...Object.keys(FX_TO_USD).filter((k) => k !== 'USD')];
      for (const cur of preferredOrder) {
        if (Array.isArray(concept.units[cur]) && concept.units[cur]!.length > 0) {
          selectedUnit = cur;
          fxMultiplier = FX_TO_USD[cur] ?? 1;
          if (detectedCurrencyRef && detectedCurrencyRef.currency === 'USD' && cur !== 'USD') {
            detectedCurrencyRef.currency = cur;
          }
          break;
        }
      }
    }

    if (!selectedUnit) continue;
    const items = concept.units[selectedUnit] ?? [];
    if (items.length === 0) continue;

    for (const item of items) {
      if (typeof item.val !== 'number' || !Number.isFinite(item.val)) continue;
      if (!isAnnualForm(item.form)) continue;
      if (!item.end) continue;

      if (mode === 'duration') {
        if (!item.start) continue;
        const days = (Date.parse(item.end) - Date.parse(item.start)) / 86400000;
        if (!Number.isFinite(days) || days < 320 || days > 395) continue;
      } else {
        if (item.fp && item.fp !== 'FY') continue;
      }

      const endYear = Number(item.end.slice(0, 4));
      if (!Number.isFinite(endYear) || endYear < 2016) continue;
      const filed = item.filed || item.end;
      const valUsdOrShares = item.val * fxMultiplier;

      const existing = byYear.get(endYear);
      if (!existing) {
        byYear.set(endYear, { val: valUsdOrShares, endDate: item.end, filed, priority });
      } else if (priority === existing.priority && filed >= existing.filed) {
        byYear.set(endYear, { val: valUsdOrShares, endDate: item.end, filed, priority });
      } else if (priority < existing.priority) {
        byYear.set(endYear, { val: valUsdOrShares, endDate: item.end, filed, priority });
      }
    }
  }

  const out = new Map<number, { val: number; endDate: string; filed: string }>();
  for (const [yr, rec] of byYear.entries()) {
    out.set(yr, { val: rec.val, endDate: rec.endDate, filed: rec.filed });
  }
  return out;
};

const fetchSecCompanyFundamentals = async (
  cik: string
): Promise<CachedCompanyFundamentals | null> => {
  const disk = loadFundamentalsDiskCache();
  const cached = disk[cik];
  if (cached && Date.now() - cached.fetchedAt < FUNDAMENTALS_TTL_MS && cached.annuals.length > 0) {
    return cached;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`, {
      headers: SEC_HEADERS,
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      entityName?: string;
      facts?: Record<string, Record<string, { units?: Record<string, XbrlFactItem[]> }>>;
    };
    const entityName = json.entityName || cik;
    const facts = json.facts ?? {};
    const currencyRef = { currency: 'USD' };
    let isFinancial = detectFinancialInstitution(entityName, facts);

    const revMap = extractAnnualSeries(
      facts,
      [
        { taxonomy: 'us-gaap', tag: 'RevenueFromContractWithCustomerExcludingAssessedTax' },
        { taxonomy: 'us-gaap', tag: 'Revenues' },
        { taxonomy: 'us-gaap', tag: 'SalesRevenueNet' },
        { taxonomy: 'us-gaap', tag: 'SalesRevenueGoodsNet' },
        { taxonomy: 'us-gaap', tag: 'RevenuesNetOfInterestExpense' },
        { taxonomy: 'ifrs-full', tag: 'Revenue' },
        { taxonomy: 'ifrs-full', tag: 'RevenueFromInterest' },
      ],
      'duration',
      currencyRef
    );
    const ebitMap = extractAnnualSeries(
      facts,
      [
        { taxonomy: 'us-gaap', tag: 'OperatingIncomeLoss' },
        { taxonomy: 'ifrs-full', tag: 'ProfitLossFromOperatingActivities' },
        { taxonomy: 'ifrs-full', tag: 'ProfitLossBeforeTax' },
      ],
      'duration',
      currencyRef
    );
    const daMap = extractAnnualSeries(
      facts,
      [
        { taxonomy: 'us-gaap', tag: 'DepreciationDepletionAndAmortization' },
        { taxonomy: 'us-gaap', tag: 'DepreciationAndAmortization' },
        { taxonomy: 'us-gaap', tag: 'Depreciation' },
        { taxonomy: 'ifrs-full', tag: 'DepreciationAndAmortisationExpense' },
      ],
      'duration',
      currencyRef
    );
    const interestMap = extractAnnualSeries(
      facts,
      [
        { taxonomy: 'us-gaap', tag: 'InterestExpense' },
        { taxonomy: 'us-gaap', tag: 'InterestExpenseDebt' },
        { taxonomy: 'us-gaap', tag: 'InterestPaidNet' },
        { taxonomy: 'ifrs-full', tag: 'FinanceCosts' },
      ],
      'duration',
      currencyRef
    );
    const niMap = extractAnnualSeries(
      facts,
      [
        { taxonomy: 'us-gaap', tag: 'NetIncomeLoss' },
        { taxonomy: 'us-gaap', tag: 'NetIncomeLossAvailableToCommonStockholdersBasic' },
        { taxonomy: 'ifrs-full', tag: 'ProfitLossAttributableToOwnersOfParent' },
        { taxonomy: 'ifrs-full', tag: 'ProfitLoss' },
      ],
      'duration',
      currencyRef
    );
    const ocfMap = extractAnnualSeries(
      facts,
      [
        { taxonomy: 'us-gaap', tag: 'NetCashProvidedByUsedInOperatingActivities' },
        { taxonomy: 'ifrs-full', tag: 'CashFlowsFromUsedInOperatingActivities' },
      ],
      'duration',
      currencyRef
    );
    const capexMap = extractAnnualSeries(
      facts,
      [
        { taxonomy: 'us-gaap', tag: 'PaymentsToAcquirePropertyPlantAndEquipment' },
        { taxonomy: 'us-gaap', tag: 'PaymentsToAcquireProductiveAssets' },
        {
          taxonomy: 'ifrs-full',
          tag: 'PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities',
        },
      ],
      'duration',
      currencyRef
    );
    const sbcMap = extractAnnualSeries(
      facts,
      [
        { taxonomy: 'us-gaap', tag: 'ShareBasedCompensation' },
        { taxonomy: 'us-gaap', tag: 'AllocatedShareBasedCompensationExpense' },
      ],
      'duration',
      currencyRef
    );
    const buybackMap = extractAnnualSeries(
      facts,
      [
        { taxonomy: 'us-gaap', tag: 'PaymentsForRepurchaseOfCommonStock' },
        { taxonomy: 'us-gaap', tag: 'StockRepurchasedDuringPeriodValue' },
        { taxonomy: 'ifrs-full', tag: 'PaymentsToAcquireOrRedeemEntitysShares' },
      ],
      'duration',
      currencyRef
    );
    const divMap = extractAnnualSeries(
      facts,
      [
        { taxonomy: 'us-gaap', tag: 'PaymentsOfDividendsCommonStock' },
        { taxonomy: 'us-gaap', tag: 'PaymentsOfDividends' },
        { taxonomy: 'ifrs-full', tag: 'DividendsPaidClassifiedAsFinancingActivities' },
        { taxonomy: 'ifrs-full', tag: 'DividendsPaidToEquityHoldersOfParentClassifiedAsFinancingActivities' },
      ],
      'duration',
      currencyRef
    );
    const cashCombinedMap = extractAnnualSeries(
      facts,
      [
        { taxonomy: 'us-gaap', tag: 'CashCashEquivalentsAndShortTermInvestments' },
        { taxonomy: 'us-gaap', tag: 'CashAndCashEquivalentsAtCarryingValue' },
        { taxonomy: 'ifrs-full', tag: 'CashAndCashEquivalents' },
      ],
      'instant',
      currencyRef
    );
    const mktSecMap = extractAnnualSeries(
      facts,
      [
        { taxonomy: 'us-gaap', tag: 'MarketableSecuritiesCurrent' },
        { taxonomy: 'us-gaap', tag: 'ShortTermInvestments' },
      ],
      'instant',
      currencyRef
    );
    const ltDebtMap = extractAnnualSeries(
      facts,
      [
        { taxonomy: 'us-gaap', tag: 'LongTermDebtNoncurrent' },
        { taxonomy: 'us-gaap', tag: 'LongTermDebt' },
        { taxonomy: 'ifrs-full', tag: 'NoncurrentBorrowings' },
      ],
      'instant',
      currencyRef
    );
    const stDebtMap = extractAnnualSeries(
      facts,
      [
        { taxonomy: 'us-gaap', tag: 'LongTermDebtCurrent' },
        { taxonomy: 'us-gaap', tag: 'ShortTermBorrowings' },
        { taxonomy: 'us-gaap', tag: 'DebtCurrent' },
        {
          taxonomy: 'ifrs-full',
          tag: 'CurrentBorrowingsAndCurrentPortionOfNoncurrentBorrowings',
        },
      ],
      'instant',
      currencyRef
    );
    const equityMap = extractAnnualSeries(
      facts,
      [
        { taxonomy: 'us-gaap', tag: 'StockholdersEquity' },
        { taxonomy: 'ifrs-full', tag: 'EquityAttributableToOwnersOfParent' },
        { taxonomy: 'ifrs-full', tag: 'Equity' },
      ],
      'instant',
      currencyRef
    );
    const goodwillMap = extractAnnualSeries(
      facts,
      [
        { taxonomy: 'us-gaap', tag: 'Goodwill' },
        { taxonomy: 'ifrs-full', tag: 'Goodwill' },
      ],
      'instant',
      currencyRef
    );
    const intangiblesMap = extractAnnualSeries(
      facts,
      [
        { taxonomy: 'us-gaap', tag: 'IntangibleAssetsNetExcludingGoodwill' },
        { taxonomy: 'ifrs-full', tag: 'IntangibleAssetsOtherThanGoodwill' },
      ],
      'instant',
      currencyRef
    );
    const assetsMap = extractAnnualSeries(
      facts,
      [
        { taxonomy: 'us-gaap', tag: 'Assets' },
        { taxonomy: 'ifrs-full', tag: 'Assets' },
      ],
      'instant',
      currencyRef
    );
    const currAssetsMap = extractAnnualSeries(
      facts,
      [
        { taxonomy: 'us-gaap', tag: 'AssetsCurrent' },
        { taxonomy: 'ifrs-full', tag: 'CurrentAssets' },
      ],
      'instant',
      currencyRef
    );
    const currLiabMap = extractAnnualSeries(
      facts,
      [
        { taxonomy: 'us-gaap', tag: 'LiabilitiesCurrent' },
        { taxonomy: 'ifrs-full', tag: 'CurrentLiabilities' },
      ],
      'instant',
      currencyRef
    );
    const retainedMap = extractAnnualSeries(
      facts,
      [
        { taxonomy: 'us-gaap', tag: 'RetainedEarningsAccumulatedDeficit' },
        { taxonomy: 'ifrs-full', tag: 'RetainedEarnings' },
      ],
      'instant',
      currencyRef
    );
    const totalLiabMap = extractAnnualSeries(
      facts,
      [
        { taxonomy: 'us-gaap', tag: 'Liabilities' },
        { taxonomy: 'ifrs-full', tag: 'Liabilities' },
      ],
      'instant',
      currencyRef
    );
    const sharesMap = extractAnnualSeries(
      facts,
      [
        {
          taxonomy: 'us-gaap',
          tag: 'WeightedAverageNumberOfDilutedSharesOutstanding',
          unit: 'shares',
        },
        {
          taxonomy: 'us-gaap',
          tag: 'WeightedAverageNumberOfSharesOutstandingBasic',
          unit: 'shares',
        },
        {
          taxonomy: 'ifrs-full',
          tag: 'WeightedAverageShares',
          unit: 'shares',
        },
        { taxonomy: 'us-gaap', tag: 'CommonStockSharesOutstanding', unit: 'shares' },
        { taxonomy: 'dei', tag: 'EntityCommonStockSharesOutstanding', unit: 'shares' },
      ],
      'duration'
    );
    const sharesInstantMap = extractAnnualSeries(
      facts,
      [
        { taxonomy: 'us-gaap', tag: 'CommonStockSharesOutstanding', unit: 'shares' },
        { taxonomy: 'dei', tag: 'EntityCommonStockSharesOutstanding', unit: 'shares' },
      ],
      'instant'
    );

    const years = new Set<number>([
      ...revMap.keys(),
      ...ebitMap.keys(),
      ...ocfMap.keys(),
      ...niMap.keys(),
    ]);
    const sortedYears = [...years].sort((a, b) => a - b).slice(-8);

    const annuals: AnnualFinancialRow[] = sortedYears.map((fy) => {
      const revenue = revMap.get(fy)?.val ?? null;
      const ebit = ebitMap.get(fy)?.val ?? null;
      const ocf = ocfMap.get(fy)?.val ?? null;
      const capexRaw = capexMap.get(fy)?.val ?? null;
      const capex = capexRaw !== null ? Math.abs(capexRaw) : null;
      const fcf = ocf !== null ? ocf - (capex ?? 0) : null;

      const baseCash = cashCombinedMap.get(fy)?.val ?? null;
      const mktSec = mktSecMap.get(fy)?.val ?? null;
      const hasCombinedTag = Boolean(
        facts['us-gaap']?.['CashCashEquivalentsAndShortTermInvestments']
      );
      const cash =
        baseCash !== null ? (hasCombinedTag ? baseCash : baseCash + (mktSec ?? 0)) : mktSec;

      const ltDebt = ltDebtMap.get(fy)?.val ?? 0;
      const stDebt = stDebtMap.get(fy)?.val ?? 0;
      const totalDebt =
        ltDebtMap.has(fy) || stDebtMap.has(fy) ? Math.max(0, ltDebt) + Math.max(0, stDebt) : null;

      const endDate =
        revMap.get(fy)?.endDate ||
        niMap.get(fy)?.endDate ||
        ocfMap.get(fy)?.endDate ||
        ebitMap.get(fy)?.endDate ||
        `${fy}-12-31`;

      return {
        fy,
        endDate,
        revenue,
        ebit,
        da: daMap.get(fy)?.val ?? null,
        interestExpense:
          interestMap.get(fy)?.val !== undefined ? Math.abs(interestMap.get(fy)!.val) : null,
        netIncome: niMap.get(fy)?.val ?? null,
        ocf,
        capex,
        fcf,
        sbc: sbcMap.get(fy)?.val !== undefined ? Math.abs(sbcMap.get(fy)!.val) : null,
        repurchases:
          buybackMap.get(fy)?.val !== undefined ? Math.abs(buybackMap.get(fy)!.val) : null,
        dividends: divMap.get(fy)?.val !== undefined ? Math.abs(divMap.get(fy)!.val) : null,
        cash,
        totalDebt,
        equity: equityMap.get(fy)?.val ?? null,
        goodwill: goodwillMap.get(fy)?.val ?? null,
        intangibles: intangiblesMap.get(fy)?.val ?? null,
        assets: assetsMap.get(fy)?.val ?? null,
        currentAssets: currAssetsMap.get(fy)?.val ?? null,
        currentLiabilities: currLiabMap.get(fy)?.val ?? null,
        retainedEarnings: retainedMap.get(fy)?.val ?? null,
        totalLiabilities: totalLiabMap.get(fy)?.val ?? null,
        shares: sharesMap.get(fy)?.val ?? sharesInstantMap.get(fy)?.val ?? null,
      };
    });

    // Secondary heuristic for banks/financials (e.g. IFRS banks with Assets/Equity > 8 and Cash > Equity)
    const latestRow = annuals[annuals.length - 1];
    if (
      !isFinancial &&
      latestRow?.assets &&
      latestRow?.equity &&
      latestRow.equity > 0 &&
      latestRow.assets / latestRow.equity >= 8 &&
      (latestRow.currentAssets === null || (latestRow.cash ?? 0) > latestRow.equity * 1.2)
    ) {
      isFinancial = true;
    }

    const record: CachedCompanyFundamentals = {
      cik,
      entityName,
      fetchedAt: Date.now(),
      isFinancial,
      reportingCurrency: currencyRef.currency,
      annuals,
    };
    disk[cik] = record;
    persistFundamentalsDiskCache();
    return record;
  } catch (err) {
    console.warn(`[quant-asymmetry] SEC companyfacts failed for ${cik}:`, err);
    return null;
  } finally {
    clearTimeout(timer);
  }
};

const fetchTencentQuoteSnapshot = async (
  ticker: string
): Promise<TencentQuoteSnapshot | null> => {
  const norm = normalizeTicker(ticker);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`https://qt.gtimg.cn/q=us${encodeURIComponent(norm)}`, {
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const text = await res.text();
    const match = text.match(/"([^"]+)"/);
    if (!match?.[1]) return null;
    const parts = match[1].split('~');
    const symbol = (parts[2] ?? '').trim();
    const priceUsd = Number.parseFloat(parts[3] ?? '');
    if (!Number.isFinite(priceUsd) || priceUsd <= 0) return null;
    const mcapYiUsd = Number.parseFloat(parts[45] ?? '');
    const marketCapUsd =
      Number.isFinite(mcapYiUsd) && mcapYiUsd > 0 ? mcapYiUsd * 1e8 : null;
    const peRaw = Number.parseFloat(parts[39] ?? '');
    const peTtm = Number.isFinite(peRaw) && peRaw > 0 ? peRaw : null;
    const h52 = Number.parseFloat(parts[48] ?? '');
    const l52 = Number.parseFloat(parts[49] ?? '');
    const companyName = (parts[46] ?? '').trim() || null;

    return {
      symbol: symbol || `${norm}.OQ`,
      priceUsd,
      marketCapUsd,
      peTtm,
      high52wUsd: Number.isFinite(h52) && h52 > 0 ? h52 : null,
      low52wUsd: Number.isFinite(l52) && l52 > 0 ? l52 : null,
      companyName,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

const fetchTencentWeeklyHistory = async (
  symbolWithExchange: string
): Promise<WeeklyPricePoint[]> => {
  const cached = weeklyHistoryMemCache.get(symbolWithExchange);
  if (cached && Date.now() - cached.cachedAt < 12 * 60 * 60 * 1000) {
    return cached.rows;
  }
  const code = `us${symbolWithExchange}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const url = `https://web.ifzq.gtimg.cn/appstock/app/usfqkline/get?param=${encodeURIComponent(
      code
    )},week,,,260,qfq`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      data?: Record<string, { qfqweek?: unknown[]; week?: unknown[] }>;
    };
    const block = json?.data?.[code];
    const rawRows = Array.isArray(block?.qfqweek)
      ? block.qfqweek
      : Array.isArray(block?.week)
        ? block.week
        : [];
    const rows: WeeklyPricePoint[] = rawRows
      .map((item) => {
        if (!Array.isArray(item) || item.length < 3) return null;
        const date = String(item[0] ?? '').trim();
        const close = Number.parseFloat(String(item[2] ?? ''));
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(close) || close <= 0) return null;
        return { date, close };
      })
      .filter((x): x is WeeklyPricePoint => x !== null)
      .sort((a, b) => a.date.localeCompare(b.date));

    if (rows.length > 0) {
      weeklyHistoryMemCache.set(symbolWithExchange, { rows, cachedAt: Date.now() });
    }
    return rows;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
};

const computeMaxDrawdownPct = (rows: WeeklyPricePoint[]): number | null => {
  if (rows.length < 4) return null;
  let peak = rows[0]!.close;
  let maxDd = 0;
  for (const row of rows) {
    if (row.close > peak) peak = row.close;
    const dd = (peak - row.close) / peak;
    if (dd > maxDd) maxDd = dd;
  }
  return round1(maxDd * 100);
};

const computeMedianAnnualDrawdownPct = (rows: WeeklyPricePoint[]): number | null => {
  if (rows.length < 20) return null;
  const byYear = new Map<string, WeeklyPricePoint[]>();
  for (const r of rows) {
    const yr = r.date.slice(0, 4);
    const list = byYear.get(yr) ?? [];
    list.push(r);
    byYear.set(yr, list);
  }
  const annualDds: number[] = [];
  for (const list of byYear.values()) {
    if (list.length < 10) continue;
    const dd = computeMaxDrawdownPct(list);
    if (dd !== null && dd > 0) annualDds.push(dd);
  }
  return quantile(annualDds, 0.5);
};

const findClosestPrice = (rows: WeeklyPricePoint[], targetIso: string): number | null => {
  if (rows.length === 0) return null;
  let best: WeeklyPricePoint | null = null;
  for (const row of rows) {
    if (row.date <= targetIso) {
      best = row;
    } else {
      if (!best) best = row;
      break;
    }
  }
  return best?.close ?? null;
};

const computeCagrPct = (
  startVal: number | null,
  endVal: number | null,
  years: number
): number | null => {
  if (!startVal || !endVal || startVal <= 0 || endVal <= 0 || years <= 0) return null;
  return round1((Math.pow(endVal / startVal, 1 / years) - 1) * 100);
};

const solveReverseDcfImpliedGrowth = (params: {
  marketCapUsd: number;
  netCashUsd: number;
  baseFlowUsd: number;
  discountRate?: number;
  terminalGrowth?: number;
}): number | null => {
  const {
    marketCapUsd,
    netCashUsd,
    baseFlowUsd,
    discountRate = 0.1,
    terminalGrowth = 0.03,
  } = params;
  if (baseFlowUsd <= 0 || marketCapUsd <= 0) return null;
  const targetVal = Math.max(marketCapUsd * 0.25, marketCapUsd - netCashUsd);

  const pvAtGrowth = (g: number): number => {
    let pv = 0;
    let cf = baseFlowUsd;
    for (let yr = 1; yr <= 10; yr += 1) {
      const yrGrowth = yr <= 5 ? g : g + ((terminalGrowth - g) * (yr - 5)) / 5;
      cf *= 1 + yrGrowth;
      pv += cf / Math.pow(1 + discountRate, yr);
    }
    const terminalValue = (cf * (1 + terminalGrowth)) / (discountRate - terminalGrowth);
    pv += terminalValue / Math.pow(1 + discountRate, 10);
    return pv;
  };

  let lo = -0.2;
  let hi = 0.65;
  for (let i = 0; i < 36; i += 1) {
    const mid = (lo + hi) / 2;
    if (pvAtGrowth(mid) < targetVal) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return round1(((lo + hi) / 2) * 100);
};

const buildFragilityReport = (params: {
  annuals: AnnualFinancialRow[];
  isFinancial: boolean;
  marketCapUsd: number | null;
  dilutionAnnual3yPct: number | null;
  sbcToRevenuePct: number | null;
}): FragilityReport => {
  const { annuals, isFinancial, marketCapUsd, dilutionAnnual3yPct, sbcToRevenuePct } = params;
  const latest = annuals[annuals.length - 1];
  const recent3 = annuals.slice(-3);
  const checks: FragilityCheckItem[] = [];

  if (isFinancial) {
    // Financial / Bank specific balance-sheet & profitability checks
    if (latest?.equity && latest?.assets && latest.assets > 0) {
      const capRatio = (latest.equity / latest.assets) * 100;
      const passed = capRatio >= 5.0;
      checks.push({
        id: 'net_debt_ebitda',
        labelCn: '权益资产比 (资本充足)',
        labelEn: 'Equity / Assets',
        valueLabel: `${round1(capRatio)}%`,
        thresholdLabel: '≥ 5.0%',
        passed,
        applicable: true,
        reasonCn: passed
          ? '银行/金融机构权益资本缓冲稳健（存款负债不计入工业净负债）'
          : `权益占总资产比仅 ${round1(capRatio)}%，杠杆倍数偏高`,
      });
    }

    const niKnown = recent3.filter((r) => r.netIncome !== null);
    const niPosCount = niKnown.filter((r) => (r.netIncome ?? 0) > 0).length;
    if (niKnown.length > 0) {
      const passed = niPosCount >= Math.min(2, niKnown.length);
      checks.push({
        id: 'fcf_consistency',
        labelCn: '净利润持续性',
        labelEn: 'Net Income Consistency',
        valueLabel: `近 ${niKnown.length} 年 ${niPosCount} 年盈利`,
        thresholdLabel: '≥ 2/3 年盈利',
        passed,
        applicable: true,
        reasonCn: passed ? '核心银行业务持续盈利' : '近年出现多次亏损，资产质量承压',
      });
    }

    const dilutionHigh = dilutionAnnual3yPct !== null && dilutionAnnual3yPct > 4.0;
    checks.push({
      id: 'dilution_sbc',
      labelCn: '股本稀释控制',
      labelEn: 'Share Dilution',
      valueLabel:
        dilutionAnnual3yPct !== null
          ? `股本 ${dilutionAnnual3yPct >= 0 ? '+' : ''}${dilutionAnnual3yPct}%/年`
          : '股本稳定',
      thresholdLabel: '稀释 ≤ 4%/年',
      passed: !dilutionHigh,
      applicable: dilutionAnnual3yPct !== null,
      reasonCn: !dilutionHigh ? '未发生大额低价增发摊薄' : '股本扩张较快，摊薄每股净资产',
    });

    const applicableChecks = checks.filter((c) => c.applicable);
    const failedChecks = applicableChecks.filter((c) => !c.passed);
    const isFragile = failedChecks.length > 0;
    return {
      isFragile,
      failedCount: failedChecks.length,
      passedCount: applicableChecks.length - failedChecks.length,
      checks,
      summaryCn: isFragile
        ? `金融机构脆弱警示：触发 ${failedChecks.length} 项红线（${failedChecks
            .map((c) => c.labelCn)
            .join('、')}）`
        : `金融机构体检通过（${applicableChecks.length}/${applicableChecks.length} 项安全 · 已启用银行/金融估值口径）`,
    };
  }

  // Non-financial corporate fragility checks
  const cash = latest?.cash ?? 0;
  const debt = latest?.totalDebt ?? 0;
  const netDebt = debt - cash;
  const ebitda =
    latest?.ebit !== null && latest?.ebit !== undefined
      ? latest.ebit + Math.abs(latest.da ?? 0)
      : null;
  if (latest?.totalDebt !== null || latest?.cash !== null) {
    if (netDebt <= 0) {
      checks.push({
        id: 'net_debt_ebitda',
        labelCn: '净负债 / EBITDA',
        labelEn: 'Net Debt / EBITDA',
        valueLabel: '净现金',
        thresholdLabel: '≤ 3.5x',
        passed: true,
        applicable: true,
        reasonCn: '账面现金大于总有息负债，无杠杆爆雷风险',
      });
    } else if (ebitda && ebitda > 0) {
      const ratio = netDebt / ebitda;
      checks.push({
        id: 'net_debt_ebitda',
        labelCn: '净负债 / EBITDA',
        labelEn: 'Net Debt / EBITDA',
        valueLabel: `${round1(ratio)}x`,
        thresholdLabel: '≤ 3.5x',
        passed: ratio <= 3.5,
        applicable: true,
        reasonCn:
          ratio <= 3.5
            ? '有息负债处于安全偿付区间'
            : `净负债/EBITDA 达 ${round1(ratio)}x，高杠杆存在下行放大风险`,
      });
    } else {
      checks.push({
        id: 'net_debt_ebitda',
        labelCn: '净负债 / EBITDA',
        labelEn: 'Net Debt / EBITDA',
        valueLabel: 'EBITDA≤0',
        thresholdLabel: '≤ 3.5x',
        passed: false,
        applicable: true,
        reasonCn: '存在净负债且经营现金盈利为负',
      });
    }
  }

  if (latest?.interestExpense && latest.interestExpense > 0 && latest.ebit !== null) {
    const cov = latest.ebit / latest.interestExpense;
    checks.push({
      id: 'interest_coverage',
      labelCn: '利息保障倍数',
      labelEn: 'Interest Coverage',
      valueLabel: `${round1(cov)}x`,
      thresholdLabel: '≥ 4.0x',
      passed: cov >= 4.0,
      applicable: true,
      reasonCn:
        cov >= 4.0
          ? '营业利润充分覆盖利息支出'
          : `利息保障仅 ${round1(cov)}x，高利率环境再融资承压`,
    });
  } else {
    checks.push({
      id: 'interest_coverage',
      labelCn: '利息保障倍数',
      labelEn: 'Interest Coverage',
      valueLabel: '无显著利息负担',
      thresholdLabel: '≥ 4.0x',
      passed: true,
      applicable: false,
      reasonCn: '利息支出极低或未披露显著债务利息',
    });
  }

  const fcfKnown = recent3.filter((r) => r.fcf !== null);
  const fcfPosCount = fcfKnown.filter((r) => (r.fcf ?? 0) > 0).length;
  if (fcfKnown.length > 0) {
    const required = Math.min(2, fcfKnown.length);
    const passed = fcfPosCount >= required;
    checks.push({
      id: 'fcf_consistency',
      labelCn: '自由现金流持续性',
      labelEn: 'FCF Consistency (3Y)',
      valueLabel: `近 ${fcfKnown.length} 年 ${fcfPosCount} 年为正`,
      thresholdLabel: '≥ 2/3 年为正',
      passed,
      applicable: true,
      reasonCn: passed
        ? '具备自我造血能力，不依赖外部融资续命'
        : '自由现金流持续为负，存在烧钱与股权融资风险',
    });
  }

  const dilutionHigh = dilutionAnnual3yPct !== null && dilutionAnnual3yPct > 4.0;
  const sbcHigh = sbcToRevenuePct !== null && sbcToRevenuePct > 15.0;
  const dilutionPassed = !dilutionHigh && !sbcHigh;
  const valParts: string[] = [];
  if (dilutionAnnual3yPct !== null) {
    valParts.push(`股本 ${dilutionAnnual3yPct >= 0 ? '+' : ''}${dilutionAnnual3yPct}%/年`);
  }
  if (sbcToRevenuePct !== null) {
    valParts.push(`SBC/营收 ${sbcToRevenuePct}%`);
  }
  checks.push({
    id: 'dilution_sbc',
    labelCn: '股本稀释与 SBC',
    labelEn: 'Dilution & SBC',
    valueLabel: valParts.length > 0 ? valParts.join(' · ') : '未见显著稀释',
    thresholdLabel: '稀释 ≤4% & SBC ≤15%',
    passed: dilutionPassed,
    applicable: valParts.length > 0,
    reasonCn: dilutionPassed
      ? '股权激励与股本扩张受控，未慢性摊薄股东权益'
      : '股本年化稀释或 SBC 占比偏高，长期侵蚀每股内在价值',
  });

  if (
    latest &&
    latest.assets &&
    latest.assets > 0 &&
    latest.totalLiabilities &&
    latest.totalLiabilities > 0 &&
    latest.currentAssets !== null &&
    latest.currentLiabilities !== null &&
    latest.retainedEarnings !== null &&
    latest.ebit !== null &&
    latest.revenue !== null &&
    marketCapUsd &&
    marketCapUsd > 0
  ) {
    const wc = latest.currentAssets - latest.currentLiabilities;
    const z =
      1.2 * (wc / latest.assets) +
      1.4 * (latest.retainedEarnings / latest.assets) +
      3.3 * (latest.ebit / latest.assets) +
      0.6 * (marketCapUsd / latest.totalLiabilities) +
      1.0 * (latest.revenue / latest.assets);
    checks.push({
      id: 'altman_z',
      labelCn: 'Altman Z-Score',
      labelEn: 'Altman Z-Score',
      valueLabel: `${round2(z)}`,
      thresholdLabel: '≥ 1.80',
      passed: z >= 1.8,
      applicable: true,
      reasonCn:
        z >= 3.0
          ? '资产负债表处于安全区'
          : z >= 1.8
            ? '处于灰色观察区，需留意现金流变化'
            : '低于 1.8 财务困境警戒线，存在资产负债表脆弱性',
    });
  }

  const applicableChecks = checks.filter((c) => c.applicable);
  const failedChecks = applicableChecks.filter((c) => !c.passed);
  const isFragile = failedChecks.length > 0;

  return {
    isFragile,
    failedCount: failedChecks.length,
    passedCount: applicableChecks.length - failedChecks.length,
    checks,
    summaryCn: isFragile
      ? `财务脆弱警示：触发 ${failedChecks.length} 项红线（${failedChecks
          .map((c) => c.labelCn)
          .join('、')}）`
      : `财务体检通过（${applicableChecks.length}/${applicableChecks.length} 项安全）`,
  };
};

export const assessTickerQuantAsymmetry = async (
  rawTicker: string,
  options?: { forceRefresh?: boolean; lossBudgetPct?: number }
): Promise<QuantAsymmetryAssessment> => {
  const ticker = normalizeTicker(rawTicker);
  const lossBudgetPct = clamp(options?.lossBudgetPct ?? DEFAULT_LOSS_BUDGET_PCT, 0.5, 10);
  const asOfDate = new Date().toISOString().slice(0, 10);

  const cached = assessmentMemCache.get(ticker);
  if (!options?.forceRefresh && cached && Date.now() - cached.cachedAt < ASSESSMENT_MEM_TTL_MS) {
    if (lossBudgetPct === cached.data.defaultLossBudgetPct) {
      return cached.data;
    }
    const effDd = cached.data.effectiveDownsidePct;
    return {
      ...cached.data,
      defaultLossBudgetPct: lossBudgetPct,
      suggestedMaxPositionPct:
        effDd && effDd > 0
          ? round1(Math.min((lossBudgetPct / effDd) * 100, MAX_SINGLE_POSITION_PCT))
          : null,
    };
  }

  const [secEntry, quote] = await Promise.all([
    resolveTickerToSecEntry(ticker).catch(() => null),
    fetchTencentQuoteSnapshot(ticker).catch(() => null),
  ]);

  const companyName = quote?.companyName || secEntry?.title || ticker;
  const currentPriceUsd = quote?.priceUsd ? round2(quote.priceUsd) : null;

  const [secData, weeklyHistory] = await Promise.all([
    secEntry ? fetchSecCompanyFundamentals(secEntry.cik) : Promise.resolve(null),
    quote ? fetchTencentWeeklyHistory(quote.symbol) : Promise.resolve([]),
  ]);

  const annuals = secData?.annuals ?? [];
  const isFinancial = Boolean(secData?.isFinancial);
  const reportingCurrency = secData?.reportingCurrency ?? 'USD';
  const latest = annuals[annuals.length - 1] ?? null;
  const historicalMaxDrawdown5yPct = computeMaxDrawdownPct(weeklyHistory);

  const marketCapUsd =
    quote?.marketCapUsd ??
    (currentPriceUsd && latest?.shares ? currentPriceUsd * latest.shares : null);
  const effectiveShares =
    marketCapUsd && currentPriceUsd && currentPriceUsd > 0
      ? marketCapUsd / currentPriceUsd
      : latest?.shares ?? null;

  // IMPORTANT: For banks/financials, cash on balance sheet is customer deposits / central bank reserves, NOT shareholder net cash!
  const netCashUsd =
    !isFinancial && latest && (latest.cash !== null || latest.totalDebt !== null)
      ? (latest.cash ?? 0) - (latest.totalDebt ?? 0)
      : null;

  const emptyFundamentals: QuantFundamentalsSnapshot = {
    latestFiscalYear: latest?.fy ?? null,
    revenueUsd: latest?.revenue ?? null,
    ebitUsd: isFinancial ? null : latest?.ebit ?? null,
    fcfUsd: isFinancial ? null : latest?.fcf ?? null,
    netCashUsd,
    dilutedShares: effectiveShares,
    fcfPerShareUsd:
      !isFinancial && latest?.fcf !== null && latest?.fcf !== undefined && effectiveShares
        ? round2(latest.fcf / effectiveShares)
        : null,
    ebitPerShareUsd:
      !isFinancial && latest?.ebit !== null && latest?.ebit !== undefined && effectiveShares
        ? round2(latest.ebit / effectiveShares)
        : null,
    tbvpsUsd: null,
    fcfMarginPct:
      !isFinancial &&
      latest?.fcf !== null &&
      latest?.fcf !== undefined &&
      latest?.revenue &&
      latest.revenue > 0
        ? round1((latest.fcf / latest.revenue) * 100)
        : null,
    revenueCagr5yPct: null,
    fcfCagr5yPct: null,
    dilutionAnnual3yPct: null,
    sbcToRevenuePct: null,
    netShareholderYieldPct: null,
    yearsOfData: annuals.length,
  };

  if (!currentPriceUsd || !marketCapUsd || !effectiveShares || !latest || annuals.length < 2) {
    return {
      ticker,
      companyName,
      cik: secEntry?.cik ?? null,
      asOfDate,
      status: 'INSUFFICIENT_DATA',
      statusNoteCn: !secEntry
        ? '未在 SEC EDGAR 检索到该标的 XBRL 年报（可能为非美股或 ETF），暂无法计算量化盈亏比。'
        : 'SEC 财报年限不足或实时市值缺失，暂无法计算 5:1 盈亏比。',
      currentPriceUsd,
      marketCapUsd,
      horizonYears: HORIZON_YEARS,
      minDownsideFloorPct: MIN_DOWNSIDE_FLOOR_PCT,
      vBearUsd: null,
      isFinancialModel: isFinancial,
      reportingCurrency,
      vBaseUsd: null,
      vBullUsd: null,
      rawDownsidePct: null,
      effectiveDownsidePct: null,
      baseUpsidePct: null,
      bullUpsidePct: null,
      riskRewardRatio: null,
      bullRiskRewardRatio: null,
      expectedReturn3yPct: null,
      expectedCagrPct: null,
      tier: 'WAIT',
      strikePrice5xUsd: null,
      distanceToStrike5xPct: null,
      strikePrice3xUsd: null,
      distanceToStrike3xPct: null,
      defaultLossBudgetPct: lossBudgetPct,
      suggestedMaxPositionPct: null,
      historicalMaxDrawdown5yPct,
      fragility: {
        isFragile: false,
        failedCount: 0,
        passedCount: 0,
        checks: [],
        summaryCn: '财务数据不足，暂未完成脆弱度体检',
      },
      downsideAnchors: [],
      upsideAttribution: null,
      reverseDcf: null,
      fundamentals: emptyFundamentals,
      dataSourcesCn: 'SEC EDGAR XBRL + 腾讯前复权周线',
    };
  }

  // Multi-year CAGRs
  const oldestFor5y = annuals[Math.max(0, annuals.length - 6)]!;
  const span5y = Math.max(1, latest.fy - oldestFor5y.fy);
  const revenueCagr5yPct = computeCagrPct(oldestFor5y.revenue, latest.revenue, span5y);
  const niCagr5yPct = computeCagrPct(oldestFor5y.netIncome, latest.netIncome, span5y);
  const fcfCagr5yPct = isFinancial
    ? null
    : computeCagrPct(oldestFor5y.fcf, latest.fcf, span5y);
  const equityCagr5yPct = computeCagrPct(oldestFor5y.equity, latest.equity, span5y);

  const shareAnchor3y = annuals[Math.max(0, annuals.length - 4)]!;
  const shareSpan = Math.max(1, latest.fy - shareAnchor3y.fy);
  let dilutionAnnual3yPct = computeCagrPct(shareAnchor3y.shares, latest.shares, shareSpan);
  if (dilutionAnnual3yPct !== null && (dilutionAnnual3yPct > 45 || dilutionAnnual3yPct < -35)) {
    dilutionAnnual3yPct = null;
  }

  const sbcToRevenuePct =
    !isFinancial && latest.sbc !== null && latest.revenue && latest.revenue > 0
      ? round1((latest.sbc / latest.revenue) * 100)
      : null;

  const recent3 = annuals.slice(-3);
  const yieldSamples = recent3
    .map((r) => {
      if (r.repurchases === null && r.dividends === null && r.sbc === null) return null;
      const netCashReturn = (r.repurchases ?? 0) + (r.dividends ?? 0) - (r.sbc ?? 0);
      return (netCashReturn / marketCapUsd) * 100;
    })
    .filter((x): x is number => x !== null && Number.isFinite(x));
  const netShareholderYieldPct =
    yieldSamples.length > 0
      ? round1(clamp(yieldSamples.reduce((sum, v) => sum + v, 0) / yieldSamples.length, -6, 9))
      : 0;

  const tangibleEquity =
    latest.equity !== null
      ? latest.equity - Math.max(0, latest.goodwill ?? 0) - Math.max(0, latest.intangibles ?? 0)
      : null;
  const tbvpsUsd =
    tangibleEquity !== null && tangibleEquity > 0 ? round2(tangibleEquity / effectiveShares) : null;

  const fundamentals: QuantFundamentalsSnapshot = {
    ...emptyFundamentals,
    tbvpsUsd,
    revenueCagr5yPct,
    fcfCagr5yPct: fcfCagr5yPct ?? niCagr5yPct,
    dilutionAnnual3yPct,
    sbcToRevenuePct,
    netShareholderYieldPct,
  };

  const fragility = buildFragilityReport({
    annuals,
    isFinancial,
    marketCapUsd,
    dilutionAnnual3yPct,
    sbcToRevenuePct,
  });

  // ========== SELECT APPROPRIATE VALUATION METRIC ==========
  type MetricMode = 'P/FCF' | 'P/E' | 'EV/EBIT' | 'P/TBV';
  let metricMode: MetricMode = 'P/FCF';
  let currentMetricPerShare: number | null = null;
  let currentMultiple: number | null = null;
  const historicalMultiples: number[] = [];

  const netCashVal = netCashUsd ?? 0;
  const netCashPerShare = netCashVal / effectiveShares;
  const evUsd = Math.max(marketCapUsd * 0.25, marketCapUsd - netCashVal);

  const posFcfYears = recent3.filter((r) => (r.fcf ?? 0) > 0).length;
  // Detect growth-CapEx suppression (e.g. MSFT, GOOGL, META spending huge AI CapEx where Net Income >> FCF)
  const isGrowthCapexCycle =
    !isFinancial &&
    latest.netIncome !== null &&
    latest.netIncome > 0 &&
    latest.fcf !== null &&
    latest.fcf < latest.netIncome * 0.72;

  if (isFinancial) {
    // Banks & Insurers: strictly P/E or P/TBV (NEVER industrial P/FCF or EV/EBIT!)
    if (latest.netIncome && latest.netIncome > 0) {
      metricMode = 'P/E';
      currentMetricPerShare = latest.netIncome / effectiveShares;
      currentMultiple = marketCapUsd / latest.netIncome;
      for (const row of annuals.slice(-6)) {
        if (!row.netIncome || row.netIncome <= 0) continue;
        const histPrice = findClosestPrice(weeklyHistory, row.endDate);
        if (!histPrice) continue;
        const m = (histPrice * effectiveShares) / row.netIncome;
        if (Number.isFinite(m) && m >= 4 && m <= 30) historicalMultiples.push(m);
      }
    } else if (tbvpsUsd && tbvpsUsd > 0) {
      metricMode = 'P/TBV';
      currentMetricPerShare = tbvpsUsd;
      currentMultiple = currentPriceUsd / tbvpsUsd;
      for (const row of annuals.slice(-6)) {
        const te =
          row.equity !== null
            ? row.equity - Math.max(0, row.goodwill ?? 0) - Math.max(0, row.intangibles ?? 0)
            : null;
        if (!te || te <= 0) continue;
        const histPrice = findClosestPrice(weeklyHistory, row.endDate);
        if (!histPrice) continue;
        const m = (histPrice * effectiveShares) / te;
        if (Number.isFinite(m) && m >= 0.3 && m <= 4.0) historicalMultiples.push(m);
      }
    }
  } else if (isGrowthCapexCycle && latest.netIncome && latest.netIncome > 0) {
    // Heavy growth CapEx compounders (MSFT, GOOGL, META, AMZN): use P/E so growth CapEx isn't double-penalized
    metricMode = 'P/E';
    currentMetricPerShare = latest.netIncome / effectiveShares;
    currentMultiple = marketCapUsd / latest.netIncome;
    for (const row of annuals.slice(-6)) {
      if (!row.netIncome || row.netIncome <= 0) continue;
      const histPrice = findClosestPrice(weeklyHistory, row.endDate);
      if (!histPrice) continue;
      const m = (histPrice * effectiveShares) / row.netIncome;
      if (Number.isFinite(m) && m >= 5 && m <= 70) historicalMultiples.push(m);
    }
  } else if (latest.fcf && latest.fcf > 0 && posFcfYears >= 2) {
    metricMode = 'P/FCF';
    currentMetricPerShare = latest.fcf / effectiveShares;
    currentMultiple = marketCapUsd / latest.fcf;
    for (const row of annuals.slice(-6)) {
      if (!row.fcf || row.fcf <= 0) continue;
      const histPrice = findClosestPrice(weeklyHistory, row.endDate);
      if (!histPrice) continue;
      const m = (histPrice * effectiveShares) / row.fcf;
      if (Number.isFinite(m) && m >= 4 && m <= 75) historicalMultiples.push(m);
    }
  } else if (latest.ebit && latest.ebit > 0) {
    metricMode = 'EV/EBIT';
    currentMetricPerShare = latest.ebit / effectiveShares;
    currentMultiple = evUsd / latest.ebit;
    for (const row of annuals.slice(-6)) {
      if (!row.ebit || row.ebit <= 0) continue;
      const histPrice = findClosestPrice(weeklyHistory, row.endDate);
      if (!histPrice) continue;
      const histEv = Math.max(
        histPrice * effectiveShares * 0.25,
        histPrice * effectiveShares - ((row.cash ?? 0) - (row.totalDebt ?? 0))
      );
      const m = histEv / row.ebit;
      if (Number.isFinite(m) && m >= 4 && m <= 65) historicalMultiples.push(m);
    }
  } else if (latest.netIncome && latest.netIncome > 0) {
    metricMode = 'P/E';
    currentMetricPerShare = latest.netIncome / effectiveShares;
    currentMultiple = marketCapUsd / latest.netIncome;
    for (const row of annuals.slice(-6)) {
      if (!row.netIncome || row.netIncome <= 0) continue;
      const histPrice = findClosestPrice(weeklyHistory, row.endDate);
      if (!histPrice) continue;
      const m = (histPrice * effectiveShares) / row.netIncome;
      if (Number.isFinite(m) && m >= 5 && m <= 75) historicalMultiples.push(m);
    }
  } else if (tbvpsUsd && tbvpsUsd > 0) {
    metricMode = 'P/TBV';
    currentMetricPerShare = tbvpsUsd;
    currentMultiple = currentPriceUsd / tbvpsUsd;
  }

  if (!currentMetricPerShare || !currentMultiple || currentMultiple <= 0) {
    const fallbackResult: QuantAsymmetryAssessment = {
      ticker,
      companyName,
      cik: secEntry?.cik ?? null,
      asOfDate,
      status: 'INSUFFICIENT_DATA',
      statusNoteCn: '当前公司自由现金流、EBIT 与净利润均为负，传统盈利/现金流估值模型不适用。',
      currentPriceUsd,
      marketCapUsd,
      horizonYears: HORIZON_YEARS,
      minDownsideFloorPct: MIN_DOWNSIDE_FLOOR_PCT,
      vBearUsd: tbvpsUsd,
      isFinancialModel: isFinancial,
      reportingCurrency,
      vBaseUsd: null,
      vBullUsd: null,
      rawDownsidePct: null,
      effectiveDownsidePct: null,
      baseUpsidePct: null,
      bullUpsidePct: null,
      riskRewardRatio: null,
      bullRiskRewardRatio: null,
      expectedReturn3yPct: null,
      expectedCagrPct: null,
      tier: 'WAIT',
      strikePrice5xUsd: null,
      distanceToStrike5xPct: null,
      strikePrice3xUsd: null,
      distanceToStrike3xPct: null,
      defaultLossBudgetPct: lossBudgetPct,
      suggestedMaxPositionPct: null,
      historicalMaxDrawdown5yPct,
      fragility,
      downsideAnchors: [],
      upsideAttribution: null,
      reverseDcf: null,
      fundamentals,
      dataSourcesCn: 'SEC EDGAR XBRL + 腾讯前复权周线',
    };
    assessmentMemCache.set(ticker, { data: fallbackResult, cachedAt: Date.now() });
    return fallbackResult;
  }

  // Domain-appropriate multiple bounds (Financials have lower structural P/E ~8-13x vs Industrials/Tech ~14-32x)
  const bounds =
    metricMode === 'P/TBV'
      ? { min25: 0.75, max25: 2.0, def25: 0.95, minMed: 0.9, maxMed: 2.5, defMed: 1.15, minBull: 1.1, maxBull: 3.2, defBull: 1.45 }
      : isFinancial
        ? { min25: 6.5, max25: 13.5, def25: 8.5, minMed: 8.0, maxMed: 15.0, defMed: 10.5, minBull: 9.5, maxBull: 18.0, defBull: 13.0 }
        : { min25: 9.0, max25: 26.0, def25: 15.0, minMed: 11.0, maxMed: 32.0, defMed: 20.0, minBull: 14.0, maxBull: 38.0, defBull: 25.0 };

  const mult25Raw =
    historicalMultiples.length >= 2 ? quantile(historicalMultiples, 0.25)! : bounds.def25;
  const mult15Raw =
    historicalMultiples.length >= 2 ? quantile(historicalMultiples, 0.15)! : bounds.def25 * 0.85;
  const multMedRaw =
    historicalMultiples.length >= 2 ? quantile(historicalMultiples, 0.5)! : bounds.defMed;
  const multBullRaw =
    historicalMultiples.length >= 2 ? quantile(historicalMultiples, 0.75)! : bounds.defBull;

  const rerate25Multiple = clamp(mult25Raw, bounds.min25, bounds.max25);
  const stress15Multiple = clamp(mult15Raw, bounds.min25 * 0.85, bounds.max25);
  const exitMultipleBase = clamp(multMedRaw, bounds.minMed, bounds.maxMed);
  const exitMultipleBull = clamp(
    Math.max(multBullRaw, exitMultipleBase * 1.15),
    bounds.minBull,
    bounds.maxBull
  );

  // ========== PRACTICAL MULTI-SCENARIO DOWNSIDE ENGINE ==========
  // 1. Technical Prior Low Support (52W low / 2Y 10th-percentile weekly support)
  const recent104w = weeklyHistory.slice(-104).map((r) => r.close);
  const recent52w = weeklyHistory.slice(-52).map((r) => r.close);
  const low52w =
    quote?.low52wUsd ?? (recent52w.length > 0 ? Math.min(...recent52w) : null);
  const pct10TwoYear = recent104w.length >= 16 ? quantile(recent104w, 0.1) : null;
  let priorLowSupportUsd: number | null = null;
  let priorLowFormula = '';
  if (low52w !== null && pct10TwoYear !== null) {
    // Blend 52W low and 2Y 10th-percentile support so a single flash-crash wick doesn't distort
    priorLowSupportUsd = round2((low52w * 0.55 + pct10TwoYear * 0.45));
    priorLowFormula = `52周前低 ($${round2(low52w)}) 与近2年密集成交前低10%分位 ($${round2(pct10TwoYear)}) 支撑带`;
  } else if (low52w !== null) {
    priorLowSupportUsd = round2(low52w);
    priorLowFormula = `52周历史前低支撑 ($${round2(low52w)})`;
  }

  // 2. Long-Term Trend MA200W / Normal Annual Pullback Support
  const maWindow = weeklyHistory.slice(-200);
  const medianAnnualDdPct = computeMedianAnnualDrawdownPct(weeklyHistory);
  let trendSupportUsd: number | null = null;
  let trendFormula = '';
  if (maWindow.length >= 100) {
    const maVal = maWindow.reduce((s, r) => s + r.close, 0) / maWindow.length;
    if (maVal < currentPriceUsd * 0.97) {
      trendSupportUsd = round2(maVal);
      trendFormula = `${maWindow.length}周长周期均线成本支撑 ($${round2(maVal)})`;
    } else if (medianAnnualDdPct !== null) {
      trendSupportUsd = round2(currentPriceUsd * (1 - clamp(medianAnnualDdPct, 12, 38) / 100));
      trendFormula = `近5年常态年度回撤中位数 (-${round1(clamp(medianAnnualDdPct, 12, 38))}%) 回调位（现价已低于长周期均线 $${round2(maVal)}）`;
    } else {
      trendSupportUsd = round2(maVal);
      trendFormula = `${maWindow.length}周长周期均线 ($${round2(maVal)})`;
    }
  } else if (medianAnnualDdPct !== null) {
    trendSupportUsd = round2(currentPriceUsd * (1 - clamp(medianAnnualDdPct, 14, 40) / 100));
    trendFormula = `历史常态年度回撤中位数 (-${round1(clamp(medianAnnualDdPct, 14, 40))}%) 回调位`;
  }

  // 3. Normal Valuation De-rating Floor (Current normalized metric x own 25th-pct historical multiple)
  // NOTE: ONLY add netCashPerShare when using EV/EBIT! Equity multiples (P/FCF, P/E, P/TBV) already include balance sheet cash!
  const valuation25Raw =
    metricMode === 'EV/EBIT'
      ? Math.max(0.5, currentMetricPerShare * rerate25Multiple + netCashPerShare)
      : Math.max(0.5, currentMetricPerShare * rerate25Multiple);
  const valuation25Usd = round2(valuation25Raw);
  const metricShort = metricMode === 'EV/EBIT' ? 'EBIT' : metricMode.split('/')[1];

  // 4. Tangible Book Floor (1.0x TBVPS — active for Financials, Industrials/Cyclicals & Asset-backed Value where TBVPS >= 30% of price)
  const assetFloorApplicable =
    tbvpsUsd !== null && (isFinancial || tbvpsUsd >= currentPriceUsd * 0.3);
  const anchorTangibleUsd = assetFloorApplicable ? tbvpsUsd : null;

  // Assemble the 4 practical downside anchors
  const rawAnchors: Array<{
    id: DownsideAnchor['id'];
    labelCn: string;
    labelEn: string;
    valueUsd: number | null;
    formulaCn: string;
    applicable: boolean;
  }> = [
    {
      id: 'technical_prior_low',
      labelCn: '历史前低支撑位',
      labelEn: 'Prior Low Support (52W / 2Y)',
      valueUsd: priorLowSupportUsd,
      formulaCn: priorLowFormula || '暂无足够历史周线数据',
      applicable: priorLowSupportUsd !== null,
    },
    {
      id: 'long_term_trend_ma',
      labelCn: '长周期均线 / 常态回撤底',
      labelEn: '200W MA / Normal Pullback',
      valueUsd: trendSupportUsd,
      formulaCn: trendFormula || '暂无足够长周期周线数据',
      applicable: trendSupportUsd !== null,
    },
    {
      id: 'valuation_25pct_rerate',
      labelCn: '常规杀估值底 (历史25%分位)',
      labelEn: '25th-Pct Valuation Floor',
      valueUsd: valuation25Usd,
      formulaCn: `正常化 ${metricShort}/股 ($${round2(currentMetricPerShare)}) × 自身历史25%分位倍数 (${round1(rerate25Multiple)}x)${
        metricMode === 'EV/EBIT'
          ? `${netCashPerShare >= 0 ? ' + ' : ' - '}每股净现金/债 ($${round2(Math.abs(netCashPerShare))})`
          : ''
      }`,
      applicable: true,
    },
    {
      id: 'tangible_asset_floor',
      labelCn: '有形净资产底 (1.0x TBV)',
      labelEn: '1.0x Tangible Book Floor',
      valueUsd: anchorTangibleUsd,
      formulaCn: assetFloorApplicable
        ? `1.0x 每股有形净资产 ($${anchorTangibleUsd})（金融/重资产价值硬支撑）`
        : '轻资产商业模式不适用有形净资产底',
      applicable: assetFloorApplicable,
    },
  ];

  // Select realistic V_bear: consider applicable anchors that are strictly below current price;
  // take the conservative lower-half median (e.g., 2nd lowest when 3-4 anchors exist) so a single extreme outlier doesn't dominate
  const belowPriceAnchors = rawAnchors
    .filter((a) => a.applicable && a.valueUsd !== null && a.valueUsd < currentPriceUsd * 0.995)
    .sort((a, b) => a.valueUsd! - b.valueUsd!);

  let selectedAnchorId: DownsideAnchor['id'] = 'valuation_25pct_rerate';
  let vBearUsd: number;

  if (belowPriceAnchors.length >= 3) {
    // Pick index 1 (second most conservative out of 3 or 4 realistic supports)
    const chosen = belowPriceAnchors[1]!;
    vBearUsd = chosen.valueUsd!;
    selectedAnchorId = chosen.id;
  } else if (belowPriceAnchors.length > 0) {
    const chosen = belowPriceAnchors[0]!;
    vBearUsd = chosen.valueUsd!;
    selectedAnchorId = chosen.id;
  } else {
    // Stock is already trading AT or BELOW all historical lows & 25th-pct valuation!
    // Use 12% min downside floor price as conservative technical cushion
    vBearUsd = round2(currentPriceUsd * (1 - MIN_DOWNSIDE_FLOOR_PCT / 100));
    selectedAnchorId = rawAnchors[0]?.applicable ? 'technical_prior_low' : 'valuation_25pct_rerate';
  }

  const downsideAnchors: DownsideAnchor[] = rawAnchors.map((a) => {
    const above = a.applicable && a.valueUsd !== null && a.valueUsd >= currentPriceUsd;
    const ddPct =
      a.applicable && a.valueUsd !== null
        ? above
          ? 0
          : round1(((currentPriceUsd - a.valueUsd) / currentPriceUsd) * 100)
        : null;
    return {
      ...a,
      aboveCurrentPrice: above,
      downsidePct: ddPct,
      selected: a.id === selectedAnchorId && !above,
    };
  });

  // Separate Extreme Black-Swan Stress Reference (15% earnings haircut x 15th-pct multiple, or 5Y max drawdown)
  const stressedEarningsFloor =
    metricMode === 'EV/EBIT'
      ? Math.max(0.5, currentMetricPerShare * 0.85 * stress15Multiple + netCashPerShare)
      : Math.max(0.5, currentMetricPerShare * 0.85 * stress15Multiple);
  const maxDdFloor =
    historicalMaxDrawdown5yPct !== null
      ? currentPriceUsd * (1 - clamp(historicalMaxDrawdown5yPct, 20, 65) / 100)
      : stressedEarningsFloor;
  const extremeStressFloorUsd = round2(Math.min(vBearUsd, Math.min(stressedEarningsFloor, maxDdFloor)));
  const extremeStressDownsidePct = round1(
    Math.max(0, ((currentPriceUsd - extremeStressFloorUsd) / currentPriceUsd) * 100)
  );

  // ========== UPSIDE ENGINE (3Y V_base & V_bull in $) ==========
  const growthPool = isFinancial
    ? [niCagr5yPct, equityCagr5yPct, revenueCagr5yPct]
    : isGrowthCapexCycle
      ? [revenueCagr5yPct, niCagr5yPct]
      : [revenueCagr5yPct, fcfCagr5yPct, niCagr5yPct];

  const candidateGrowths = growthPool.filter(
    (v): v is number => v !== null && Number.isFinite(v) && v >= -15 && v <= 55
  );

  let rawBaseGrowthPct = isFinancial ? 5.5 : 8.0;
  if (candidateGrowths.length >= 2) {
    const sortedG = [...candidateGrowths].sort((a, b) => a - b);
    const medianG = quantile(sortedG, 0.5)!;
    const lowG = sortedG[0]!;
    rawBaseGrowthPct = lowG * 0.4 + medianG * 0.6;
  } else if (candidateGrowths.length === 1) {
    rawBaseGrowthPct = candidateGrowths[0]!;
  }

  const maxBaseGrowthCap = isFinancial ? 14 : 25;
  const growthRateBasePct = round1(clamp(rawBaseGrowthPct, -4, maxBaseGrowthCap));
  const growthRateBullPct = round1(clamp(growthRateBasePct + (isFinancial ? 3.5 : 5), 2, isFinancial ? 18 : 32));

  const earningsFactorBase = Math.pow(1 + growthRateBasePct / 100, HORIZON_YEARS);
  const earningsFactorBull = Math.pow(1 + growthRateBullPct / 100, HORIZON_YEARS);
  const multipleFactorBase = exitMultipleBase / currentMultiple;
  const multipleFactorBull = exitMultipleBull / currentMultiple;
  const yieldFactor3y = Math.pow(1 + netShareholderYieldPct / 100, HORIZON_YEARS);

  const vBaseUsd = round2(
    Math.max(vBearUsd * 1.02, currentPriceUsd * earningsFactorBase * multipleFactorBase * yieldFactor3y)
  );
  const vBullUsd = round2(
    Math.max(vBaseUsd * 1.12, currentPriceUsd * earningsFactorBull * multipleFactorBull * yieldFactor3y)
  );

  const upsideAttribution: UpsideAttribution = {
    multipleMetricLabel: metricMode,
    currentMultiple: round1(currentMultiple),
    exitMultipleBase: round1(exitMultipleBase),
    exitMultipleBull: round1(exitMultipleBull),
    growthRateBasePct,
    growthRateBullPct,
    earningsCompoundingPct: round1((earningsFactorBase - 1) * 100),
    multipleReratingPct: round1((multipleFactorBase - 1) * 100),
    shareholderYieldAnnualPct: netShareholderYieldPct,
    shareholderYield3yPct: round1((yieldFactor3y - 1) * 100),
    formulaCn: `3年复利 (1${growthRateBasePct >= 0 ? '+' : ''}${growthRateBasePct}%)³ × 估值回归 (${round1(
      exitMultipleBase
    )}x/${round1(currentMultiple)}x) × 净股东回报 (1${
      netShareholderYieldPct >= 0 ? '+' : ''
    }${netShareholderYieldPct}%)³`,
  };

  // ========== 5:1 ASYMMETRY, STRIKE PRICE & POSITION SIZING ==========
  const rawDownsidePct = round1(
    Math.max(0, ((currentPriceUsd - vBearUsd) / currentPriceUsd) * 100)
  );
  const effectiveDownsidePct = round1(Math.max(rawDownsidePct, MIN_DOWNSIDE_FLOOR_PCT));

  const baseUpsidePct = round1(((vBaseUsd - currentPriceUsd) / currentPriceUsd) * 100);
  const bullUpsidePct = round1(((vBullUsd - currentPriceUsd) / currentPriceUsd) * 100);

  const riskRewardRatio = baseUpsidePct > 0 ? round2(baseUpsidePct / effectiveDownsidePct) : 0;
  const bullRiskRewardRatio = bullUpsidePct > 0 ? round2(bullUpsidePct / effectiveDownsidePct) : 0;

  const expectedReturn3yPct = round1(
    0.2 * -effectiveDownsidePct + 0.55 * baseUpsidePct + 0.25 * bullUpsidePct
  );
  const expectedCagrPct =
    expectedReturn3yPct > -95
      ? round1((Math.pow(1 + expectedReturn3yPct / 100, 1 / HORIZON_YEARS) - 1) * 100)
      : null;

  const tier: AsymmetryTier =
    riskRewardRatio >= 5.0 ? 'STRIKE_5X' : riskRewardRatio >= 3.0 ? 'WATCH_3X' : 'WAIT';

  const dMin = MIN_DOWNSIDE_FLOOR_PCT / 100;
  const strikePrice5xUsd = round2(
    Math.min((vBaseUsd + 5 * vBearUsd) / 6, vBaseUsd / (1 + 5 * dMin))
  );
  const strikePrice3xUsd = round2(
    Math.min((vBaseUsd + 3 * vBearUsd) / 4, vBaseUsd / (1 + 3 * dMin))
  );
  const distanceToStrike5xPct = round1(
    ((currentPriceUsd - strikePrice5xUsd) / currentPriceUsd) * 100
  );
  const distanceToStrike3xPct = round1(
    ((currentPriceUsd - strikePrice3xUsd) / currentPriceUsd) * 100
  );

  const suggestedMaxPositionPct = round1(
    Math.min((lossBudgetPct / effectiveDownsidePct) * 100, MAX_SINGLE_POSITION_PCT)
  );

  // ========== REVERSE DCF EXPECTATION GAP ==========
  let reverseDcf: ReverseDcfResult | null = null;
  const revDcfBaseFlow = isFinancial
    ? latest.netIncome
    : isGrowthCapexCycle
      ? latest.netIncome
      : latest.fcf;

  if (revDcfBaseFlow && revDcfBaseFlow > 0) {
    const implied10y = solveReverseDcfImpliedGrowth({
      marketCapUsd,
      netCashUsd: isFinancial ? 0 : netCashVal,
      baseFlowUsd: revDcfBaseFlow,
    });
    if (implied10y !== null) {
      const histGrowth = isFinancial
        ? niCagr5yPct ?? equityCagr5yPct
        : revenueCagr5yPct ?? niCagr5yPct ?? fcfCagr5yPct;
      const gap = histGrowth !== null ? round1(histGrowth - implied10y) : null;
      let verdict: ReverseDcfResult['verdict'] = 'FAIR';
      let verdictCn = `现价隐含约 ${implied10y}% 年化增速，与历史基本匹配，回报主要来自业绩与股东回报`;

      if (implied10y >= 15 && ((gap !== null && gap <= -5) || implied10y >= 22)) {
        verdict = 'PRICED_FOR_PERFECTION';
        verdictCn = `现价已隐含高达 ${implied10y}% 的10年复利增速，预期较满，容错空间偏窄`;
      } else if (gap !== null && gap >= 4 && (histGrowth ?? 0) > 3) {
        verdict = 'LOW_EXPECTATION';
        verdictCn = `市场仅定价 ${implied10y}% 增速（低于历史 ${histGrowth}%），预期差显著`;
      } else if (implied10y <= 2 && histGrowth !== null && histGrowth < 2) {
        verdict = 'FAIR';
        verdictCn = `现价隐含低增速 (${implied10y}%)，反映成熟/周期稳态定价，重点关注分红回购与估值底保护`;
      }

      reverseDcf = {
        discountRatePct: 10,
        terminalGrowthPct: 3,
        implied10yGrowthPct: implied10y,
        historicalGrowthPct: histGrowth,
        expectationGapPct: gap,
        verdict,
        verdictCn,
      };
    }
  }

  const modelBadge = isFinancial ? ' · 银行/金融专属口径' : '';
  const fxBadge = reportingCurrency !== 'USD' ? ` · ${reportingCurrency}→USD折算` : '';

  const result: QuantAsymmetryAssessment = {
    ticker,
    companyName,
    cik: secEntry?.cik ?? null,
    asOfDate,
    status: 'READY',
    statusNoteCn: null,
    currentPriceUsd,
    marketCapUsd,
    horizonYears: HORIZON_YEARS,
    minDownsideFloorPct: MIN_DOWNSIDE_FLOOR_PCT,
    vBearUsd,
    extremeStressFloorUsd,
    extremeStressDownsidePct,
    isFinancialModel: isFinancial,
    reportingCurrency,
    vBaseUsd,
    vBullUsd,
    rawDownsidePct,
    effectiveDownsidePct,
    baseUpsidePct,
    bullUpsidePct,
    riskRewardRatio,
    bullRiskRewardRatio,
    expectedReturn3yPct,
    expectedCagrPct,
    tier,
    strikePrice5xUsd,
    distanceToStrike5xPct,
    strikePrice3xUsd,
    distanceToStrike3xPct,
    defaultLossBudgetPct: lossBudgetPct,
    suggestedMaxPositionPct,
    historicalMaxDrawdown5yPct,
    fragility,
    downsideAnchors,
    upsideAttribution,
    reverseDcf,
    fundamentals,
    dataSourcesCn: `SEC EDGAR XBRL (FY${latest.fy}${fxBadge}) + 腾讯前复权周线${modelBadge}`,
  };

  assessmentMemCache.set(ticker, { data: result, cachedAt: Date.now() });
  return result;
};

export const assessTickersQuantAsymmetryBatch = async (
  tickers: string[],
  options?: { concurrency?: number; lossBudgetPct?: number }
): Promise<Map<string, QuantAsymmetryAssessment>> => {
  const unique = [...new Set(tickers.map(normalizeTicker).filter(Boolean))];
  const limit = Math.max(1, Math.min(options?.concurrency ?? 5, 8));
  const out = new Map<string, QuantAsymmetryAssessment>();
  let idx = 0;

  const workers = Array.from({ length: Math.min(limit, unique.length) }, async () => {
    while (idx < unique.length) {
      const sym = unique[idx++]!;
      try {
        const res = await assessTickerQuantAsymmetry(sym, {
          lossBudgetPct: options?.lossBudgetPct,
        });
        out.set(sym, res);
      } catch (err) {
        console.warn(`[quant-asymmetry] batch failed for ${sym}:`, err);
      }
    }
  });
  await Promise.all(workers);
  return out;
};
