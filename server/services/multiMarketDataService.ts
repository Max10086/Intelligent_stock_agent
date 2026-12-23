import type {
  QualityMetricsReport,
  ShareholderCountPoint,
  ShareholderCountReport,
  VolatilityRegimeReport,
  VolatilityRegimeType,
} from '../../types/quantAsymmetry.js';
import type { ParsedStockTicker } from '../../utils/marketDetect.js';

export interface MultiMarketQuoteSnapshot {
  symbol: string;
  price: number;
  marketCap: number | null;
  peTtm: number | null;
  pbMrq: number | null;
  dividendYieldPct: number | null;
  high52w: number | null;
  low52w: number | null;
  turnoverRatePct: number | null;
  dailyTurnoverAmount: number | null;
  companyName: string | null;
}

export interface PriceBar {
  date: string;
  close: number;
  high?: number;
  low?: number;
}

export interface MultiMarketAnnualRow {
  fy: number;
  endDate: string;
  isTtm?: boolean;
  periodLabel?: string;
  revenue: number | null;
  ebit: number | null;
  da: number | null;
  interestExpense: number | null;
  netIncome: number | null;
  coreNetIncome?: number | null;
  rdExpense?: number | null;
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
  roePct?: number | null;
  roicPct?: number | null;
  grossMarginPct?: number | null;
}

export interface EastmoneyFundamentalsBundle {
  entityName: string | null;
  isFinancial: boolean;
  reportingCurrency: string;
  dividendYieldPct: number | null;
  latestPeriodLabel: string | null;
  revenueYoYPct: number | null;
  netIncomeYoYPct: number | null;
  grossMarginDeltaPct: number | null;
  annuals: MultiMarketAnnualRow[];
}

const EM_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
  Referer: 'https://emweb.securities.eastmoney.com/',
  Accept: 'application/json, text/plain, */*',
};

const dailyHistoryCache = new Map<string, { rows: PriceBar[]; cachedAt: number }>();
const weeklyHistoryCache = new Map<string, { rows: PriceBar[]; cachedAt: number }>();
const cnShareholderCache = new Map<
  string,
  { data: ShareholderCountReport | null; cachedAt: number }
>();
const emFundamentalsCache = new Map<
  string,
  { data: EastmoneyFundamentalsBundle | null; cachedAt: number }
>();

const HISTORY_TTL_MS = 6 * 60 * 60 * 1000;
const EM_TTL_MS = 6 * 60 * 60 * 1000;

const round1 = (v: number): number => Math.round(v * 10) / 10;
const round2 = (v: number): number => Math.round(v * 100) / 100;

const toFinite = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') {
    const cleaned = v.replace(/,/g, '').trim();
    if (!cleaned || cleaned === '--') return null;
    const n = Number.parseFloat(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
};

const decodeGbkBuffer = (buf: ArrayBuffer): string => {
  try {
    return new TextDecoder('gbk').decode(buf);
  } catch {
    return new TextDecoder('utf-8').decode(buf);
  }
};

export const fetchMultiMarketQuote = async (
  parsed: ParsedStockTicker
): Promise<MultiMarketQuoteSnapshot | null> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5500);
  try {
    const res = await fetch(
      `https://qt.gtimg.cn/q=${encodeURIComponent(parsed.tencentCode)}`,
      { signal: controller.signal }
    );
    if (!res.ok) return null;
    const rawBuf = await res.arrayBuffer();
    const text = decodeGbkBuffer(rawBuf);
    const match = text.match(/"([^"]+)"/);
    if (!match?.[1]) return null;
    const parts = match[1].split('~');

    const price = Number.parseFloat(parts[3] ?? '');
    if (!Number.isFinite(price) || price <= 0) return null;

    if (parsed.market === 'US') {
      const symbol = (parts[2] ?? '').trim();
      const mcapYi = toFinite(parts[45]);
      const peTtm = toFinite(parts[39]);
      const h52 = toFinite(parts[48]);
      const l52 = toFinite(parts[49]);
      const turnoverAmt = toFinite(parts[37]);
      const companyName = (parts[46] ?? '').trim() || (parts[1] ?? '').trim() || null;
      return {
        symbol: symbol || `${parsed.normalizedTicker}.OQ`,
        price,
        marketCap: mcapYi && mcapYi > 0 ? mcapYi * 1e8 : null,
        peTtm: peTtm && peTtm > 0 ? peTtm : null,
        pbMrq: null,
        dividendYieldPct: null,
        high52w: h52 && h52 > 0 ? h52 : null,
        low52w: l52 && l52 > 0 ? l52 : null,
        turnoverRatePct: null,
        dailyTurnoverAmount: turnoverAmt && turnoverAmt > 0 ? turnoverAmt : null,
        companyName,
      };
    }

    if (parsed.market === 'CN') {
      const companyName = (parts[1] ?? '').trim() || null;
      const peTtm = toFinite(parts[39]);
      const pbMrq = toFinite(parts[46]);
      const mcapYi = toFinite(parts[45]);
      const divYield = toFinite(parts[64]);
      const h52 = toFinite(parts[67]) ?? toFinite(parts[33]);
      const l52 = toFinite(parts[68]) ?? toFinite(parts[34]);
      const turnoverWan = toFinite(parts[37]);
      const turnoverRate = toFinite(parts[38]);
      return {
        symbol: parsed.tencentCode,
        price,
        marketCap: mcapYi && mcapYi > 0 ? mcapYi * 1e8 : null,
        peTtm: peTtm && peTtm > 0 ? peTtm : null,
        pbMrq: pbMrq && pbMrq > 0 ? pbMrq : null,
        dividendYieldPct: divYield && divYield >= 0 && divYield < 40 ? divYield : null,
        high52w: h52 && h52 > 0 ? h52 : null,
        low52w: l52 && l52 > 0 ? l52 : null,
        turnoverRatePct:
          turnoverRate !== null && turnoverRate > 0 && turnoverRate <= 100
            ? round2(turnoverRate)
            : null,
        dailyTurnoverAmount:
          turnoverWan !== null && turnoverWan > 0 ? turnoverWan * 1e4 : null,
        companyName,
      };
    }

    // HK market
    const companyName = (parts[1] ?? '').trim() || null;
    const peTtm = toFinite(parts[39]);
    const mcapYi = toFinite(parts[45]);
    const h52 = toFinite(parts[48]) ?? toFinite(parts[33]);
    const l52 = toFinite(parts[49]) ?? toFinite(parts[34]);
    const divYield = toFinite(parts[47]);
    const turnoverAmtWan = toFinite(parts[37]);
    const turnoverRate = toFinite(parts[59]);
    return {
      symbol: parsed.tencentCode,
      price,
      marketCap: mcapYi && mcapYi > 0 ? mcapYi * 1e8 : null,
      peTtm: peTtm && peTtm > 0 ? peTtm : null,
      pbMrq: null,
      dividendYieldPct: divYield && divYield >= 0 && divYield < 40 ? divYield : null,
      high52w: h52 && h52 > 0 ? h52 : null,
      low52w: l52 && l52 > 0 ? l52 : null,
        turnoverRatePct:
          turnoverRate !== null && turnoverRate > 0 && turnoverRate <= 100
            ? round2(turnoverRate)
            : null,
      dailyTurnoverAmount:
        turnoverAmtWan !== null && turnoverAmtWan > 0 ? turnoverAmtWan * 1e4 : null,
      companyName,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

const parseTencentKlineRows = (rawRows: unknown[]): PriceBar[] =>
  rawRows
    .map((item) => {
      if (!Array.isArray(item) || item.length < 3) return null;
      const date = String(item[0] ?? '').trim();
      const close = Number.parseFloat(String(item[2] ?? ''));
      const high = item.length >= 4 ? Number.parseFloat(String(item[3] ?? '')) : undefined;
      const low = item.length >= 5 ? Number.parseFloat(String(item[4] ?? '')) : undefined;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(close) || close <= 0) return null;
      return {
        date,
        close,
        ...(high !== undefined && Number.isFinite(high) && high > 0 ? { high } : {}),
        ...(low !== undefined && Number.isFinite(low) && low > 0 ? { low } : {}),
      };
    })
    .filter((x): x is PriceBar => x !== null)
    .sort((a, b) => a.date.localeCompare(b.date));

export const fetchMultiMarketDailyHistory = async (
  parsed: ParsedStockTicker,
  usSymbolWithExchange?: string
): Promise<PriceBar[]> => {
  const code =
    parsed.market === 'US'
      ? `us${usSymbolWithExchange || `${parsed.normalizedTicker}.OQ`}`
      : parsed.tencentCode;
  const cached = dailyHistoryCache.get(code);
  if (cached && Date.now() - cached.cachedAt < HISTORY_TTL_MS) {
    return cached.rows;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const endpoint =
      parsed.market === 'US'
        ? `https://web.ifzq.gtimg.cn/appstock/app/usfqkline/get?param=${encodeURIComponent(code)},day,,,800,qfq`
        : `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${encodeURIComponent(code)},day,,,800,qfq`;
    const res = await fetch(endpoint, { signal: controller.signal });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      data?: Record<string, { qfqday?: unknown[]; day?: unknown[] }>;
    };
    const block = json?.data?.[code];
    const rawRows = Array.isArray(block?.qfqday)
      ? block.qfqday
      : Array.isArray(block?.day)
        ? block.day
        : [];
    const rows = parseTencentKlineRows(rawRows);
    if (rows.length > 0) {
      dailyHistoryCache.set(code, { rows, cachedAt: Date.now() });
    }
    return rows;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
};

export const fetchMultiMarketWeeklyHistory = async (
  parsed: ParsedStockTicker,
  usSymbolWithExchange?: string
): Promise<PriceBar[]> => {
  const code =
    parsed.market === 'US'
      ? `us${usSymbolWithExchange || `${parsed.normalizedTicker}.OQ`}`
      : parsed.tencentCode;
  const cached = weeklyHistoryCache.get(code);
  if (cached && Date.now() - cached.cachedAt < HISTORY_TTL_MS) {
    return cached.rows;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const endpoint =
      parsed.market === 'US'
        ? `https://web.ifzq.gtimg.cn/appstock/app/usfqkline/get?param=${encodeURIComponent(code)},week,,,260,qfq`
        : `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${encodeURIComponent(code)},week,,,260,qfq`;
    const res = await fetch(endpoint, { signal: controller.signal });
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
    const rows = parseTencentKlineRows(rawRows);
    if (rows.length > 0) {
      weeklyHistoryCache.set(code, { rows, cachedAt: Date.now() });
    }
    return rows;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Institutional Volatility Regime, Risk-Adjusted Momentum (Sortino / 12-1M), & Liquidity Radar.
 */
export const computeVolatilityRegime = (
  dailyRows: PriceBar[],
  weeklyRows: PriceBar[],
  quoteMeta?: { turnoverRatePct?: number | null; dailyTurnoverAmount?: number | null }
): VolatilityRegimeReport | null => {
  const useDaily = dailyRows.length >= 70;
  const rows = useDaily ? dailyRows : weeklyRows;
  if (rows.length < 25) return null;

  const annFactor = useDaily ? Math.sqrt(252) : Math.sqrt(52);
  const logReturns: number[] = [];
  for (let i = 1; i < rows.length; i++) {
    const prev = rows[i - 1]!.close;
    const curr = rows[i]!.close;
    if (prev > 0 && curr > 0) {
      logReturns.push(Math.log(curr / prev));
    } else {
      logReturns.push(0);
    }
  }

  const calcStdAnn = (slice: number[]): number | null => {
    if (slice.length < 4) return null;
    const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
    const variance =
      slice.reduce((acc, r) => acc + (r - mean) * (r - mean), 0) / (slice.length - 1);
    return round1(Math.sqrt(Math.max(0, variance)) * annFactor * 100);
  };

  const w20 = useDaily ? 20 : 4;
  const w60 = useDaily ? 60 : 12;
  const w126 = useDaily ? 126 : 26;
  const w252 = useDaily ? 252 : 52;

  const rv20Pct = logReturns.length >= w20 ? calcStdAnn(logReturns.slice(-w20)) : null;
  const rv60Pct = logReturns.length >= w60 ? calcStdAnn(logReturns.slice(-w60)) : null;
  const rv252Pct = logReturns.length >= w252 ? calcStdAnn(logReturns.slice(-w252)) : null;

  const compressionRatio =
    rv20Pct !== null && rv252Pct !== null && rv252Pct > 0
      ? round2(rv20Pct / rv252Pct)
      : null;

  const rollingRv60: number[] = [];
  const step = useDaily ? 5 : 1;
  for (let endIdx = w60; endIdx <= logReturns.length; endIdx += step) {
    const v = calcStdAnn(logReturns.slice(endIdx - w60, endIdx));
    if (v !== null) rollingRv60.push(v);
  }
  if (rv60Pct !== null) {
    rollingRv60.push(rv60Pct);
  }

  let volPercentile3Y: number | null = null;
  let lowVolPersistenceWeeks = 0;
  if (rv60Pct !== null && rollingRv60.length >= 12) {
    const window3y = rollingRv60.slice(-156);
    const sorted = [...window3y].sort((a, b) => a - b);
    const belowCount = sorted.filter((v) => v <= rv60Pct).length;
    volPercentile3Y = round1((belowCount / sorted.length) * 100);

    const p35Threshold = sorted[Math.floor(sorted.length * 0.35)] ?? rv60Pct;
    for (let i = window3y.length - 1; i >= 0; i--) {
      if (window3y[i]! <= p35Threshold) {
        lowVolPersistenceWeeks++;
      } else {
        break;
      }
    }
  }

  const ret1y = logReturns.slice(-w252);
  let downsideDeviationPct: number | null = null;
  if (ret1y.length >= 20) {
    const negSqSum = ret1y.reduce((acc, r) => (r < 0 ? acc + r * r : acc), 0);
    downsideDeviationPct = round1(Math.sqrt(negSqSum / ret1y.length) * annFactor * 100);
  }

  // Risk-adjusted 1Y Sortino & Institutional 12M-1M / 6M Momentum
  const latestClose = rows[rows.length - 1]!.close;
  let sortino1y: number | null = null;
  if (rows.length > w252 && downsideDeviationPct && downsideDeviationPct > 1) {
    const close1yAgo = rows[rows.length - 1 - w252]!.close;
    if (close1yAgo > 0) {
      const ret1yPct = ((latestClose - close1yAgo) / close1yAgo) * 100;
      // Assume ~3% risk-free rate hurdle
      sortino1y = round2((ret1yPct - 3.0) / downsideDeviationPct);
    }
  }

  let momentum12m1mPct: number | null = null;
  if (rows.length > w252) {
    const p1mAgo = rows[rows.length - 1 - w20]?.close;
    const p12mAgo = rows[rows.length - 1 - w252]?.close;
    if (p1mAgo && p12mAgo && p12mAgo > 0) {
      momentum12m1mPct = round1(((p1mAgo - p12mAgo) / p12mAgo) * 100);
    }
  }

  let momentum6mPct: number | null = null;
  if (rows.length > w126) {
    const p6mAgo = rows[rows.length - 1 - w126]?.close;
    if (p6mAgo && p6mAgo > 0) {
      momentum6mPct = round1(((latestClose - p6mAgo) / p6mAgo) * 100);
    }
  }

  const rows3y = rows.slice(-(useDaily ? 756 : 156));
  const high3y = Math.max(...rows3y.map((r) => r.high ?? r.close));
  const drawdownFrom3YHighPct =
    high3y > 0 ? round1(((latestClose - high3y) / high3y) * 100) : null;

  const maWindow = useDaily ? 200 : 40;
  const slopeLag = useDaily ? 60 : 12;
  let priceVsMa200Pct: number | null = null;
  let ma200Slope60dPct: number | null = null;
  if (rows.length >= maWindow) {
    const maNow = rows.slice(-maWindow).reduce((a, b) => a + b.close, 0) / maWindow;
    priceVsMa200Pct = round1(((latestClose - maNow) / maNow) * 100);
    if (rows.length >= maWindow + slopeLag) {
      const maPrev =
        rows
          .slice(rows.length - maWindow - slopeLag, rows.length - slopeLag)
          .reduce((a, b) => a + b.close, 0) / maWindow;
      if (maPrev > 0) {
        ma200Slope60dPct = round1(((maNow - maPrev) / maPrev) * 100);
      }
    }
  }

  const isSlowBleedDowntrend =
    ma200Slope60dPct !== null &&
    ma200Slope60dPct < -4 &&
    priceVsMa200Pct !== null &&
    priceVsMa200Pct < -8;

  let regime: VolatilityRegimeType = 'NORMAL';
  let regimeLabelCn = '常态波动';
  let regimeLabelEn = 'Normal Volatility';
  let summaryCn = `近60日年化波动率 ${rv60Pct ?? '—'}%，处于近3年 ${volPercentile3Y ?? '—'}% 分位，市场波动处于常态区间。`;

  if (
    (volPercentile3Y !== null && volPercentile3Y >= 80) ||
    (compressionRatio !== null && compressionRatio >= 1.35 && (rv20Pct ?? 0) >= 35)
  ) {
    regime = 'HIGH_VOL_EXPANSION';
    regimeLabelCn = '高波扩张 · 谨防追高';
    regimeLabelEn = 'High-Vol Expansion';
    summaryCn = `短期波动率 (${rv20Pct ?? '—'}%) 显著高于长期均值，处于近3年 ${volPercentile3Y ?? '—'}% 高分位，情绪分歧剧烈，建议等待波动收敛。`;
  } else if (volPercentile3Y !== null && volPercentile3Y < 25 && lowVolPersistenceWeeks >= 6) {
    if (isSlowBleedDowntrend) {
      regime = 'DOWNTREND_LOW_VOL';
      regimeLabelCn = '阴跌低波 · 防价值陷阱';
      regimeLabelEn = 'Downtrend Low-Vol';
      summaryCn = `波动率虽处于近3年 ${volPercentile3Y}% 低分位且持续 ${lowVolPersistenceWeeks} 周，但200日均线仍下行 (${ma200Slope60dPct}%) 且股价低于年线 ${Math.abs(priceVsMa200Pct ?? 0)}%，需防无量阴跌。`;
    } else {
      regime = 'GOLDEN_LOW_VOL';
      regimeLabelCn = '黄金低波筑底';
      regimeLabelEn = 'Golden Low-Vol Base';
      summaryCn = `近60日波动率仅 ${rv60Pct}%（近3年 ${volPercentile3Y}% 极低分位），已持续低波盘整 ${lowVolPersistenceWeeks} 周且无明显破位阴跌，属于高赔率低风险介入窗口。`;
    }
  } else if (
    (volPercentile3Y !== null && volPercentile3Y < 35) ||
    (compressionRatio !== null && compressionRatio < 0.72)
  ) {
    if (isSlowBleedDowntrend) {
      regime = 'DOWNTREND_LOW_VOL';
      regimeLabelCn = '阴跌低波 · 防价值陷阱';
      regimeLabelEn = 'Downtrend Low-Vol';
      summaryCn = `波动率出现收敛（压缩比 ${compressionRatio ?? '—'}x），但股价处于年线下方 ${Math.abs(priceVsMa200Pct ?? 0)}% 且年线走弱，建议结合基本面拐点确认。`;
    } else {
      regime = 'VOL_COMPRESSION';
      regimeLabelCn = '波动率压缩观察';
      regimeLabelEn = 'Vol Compression';
      summaryCn = `波动率正在收敛（RV20/RV252 = ${compressionRatio ?? '—'}x，近3年 ${volPercentile3Y ?? '—'}% 分位），筹码趋于稳定，可纳入低波介入观察。`;
    }
  }

  return {
    rv20Pct,
    rv60Pct,
    rv252Pct,
    volPercentile3Y,
    compressionRatio,
    lowVolPersistenceWeeks,
    downsideDeviationPct,
    drawdownFrom3YHighPct,
    priceVsMa200Pct,
    ma200Slope60dPct,
    sortino1y,
    momentum12m1mPct,
    momentum6mPct,
    turnoverRatePct: quoteMeta?.turnoverRatePct ?? null,
    dailyTurnoverAmount: quoteMeta?.dailyTurnoverAmount ?? null,
    regime,
    regimeLabelCn,
    regimeLabelEn,
    summaryCn,
  };
};

export const fetchEastmoneyCnShareholderCount = async (
  parsed: ParsedStockTicker
): Promise<ShareholderCountReport | null> => {
  if (parsed.market !== 'CN') return null;
  const cached = cnShareholderCache.get(parsed.eastmoneyCode);
  if (cached && Date.now() - cached.cachedAt < EM_TTL_MS) {
    return cached.data;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const url = `https://emweb.securities.eastmoney.com/PC_HSF10/ShareholderResearch/PageAjax?code=${encodeURIComponent(
      parsed.eastmoneyCode
    )}`;
    const res = await fetch(url, { headers: EM_HEADERS, signal: controller.signal });
    if (!res.ok) return null;
    const json = (await res.json()) as { gdrs?: Array<Record<string, unknown>> };
    const rows = Array.isArray(json?.gdrs) ? json.gdrs : [];
    if (rows.length === 0) return null;

    const history: ShareholderCountPoint[] = rows
      .slice(0, 12)
      .map((r) => {
        const rawDate = String(r.END_DATE ?? '').slice(0, 10);
        const count = toFinite(r.HOLDER_TOTAL_NUM);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate) || !count || count <= 0) return null;
        return {
          date: rawDate,
          count: Math.round(count),
          changePct: toFinite(r.TOTAL_NUM_RATIO) !== null ? round2(toFinite(r.TOTAL_NUM_RATIO)!) : null,
          avgHoldingValueCny:
            toFinite(r.AVG_HOLD_AMT) !== null ? Math.round(toFinite(r.AVG_HOLD_AMT)!) : null,
          priceCny: toFinite(r.PRICE) !== null ? round2(toFinite(r.PRICE)!) : null,
        };
      })
      .filter((x): x is ShareholderCountPoint => x !== null);

    if (history.length === 0) return null;

    const latest = history[0]!;
    const concentrationLabel =
      typeof rows[0]?.HOLD_FOCUS === 'string' && rows[0].HOLD_FOCUS.trim()
        ? rows[0].HOLD_FOCUS.trim()
        : null;

    let consecutiveDeclinePeriods = 0;
    for (let i = 0; i < history.length - 1; i++) {
      if (history[i]!.count < history[i + 1]!.count) {
        consecutiveDeclinePeriods++;
      } else {
        break;
      }
    }

    const latestTs = new Date(latest.date).getTime();
    let base1y = history[history.length - 1]!;
    for (const pt of history) {
      const diffDays = (latestTs - new Date(pt.date).getTime()) / (24 * 3600 * 1000);
      if (diffDays >= 300) {
        base1y = pt;
        break;
      }
    }
    const oneYearChangePct =
      base1y !== latest && base1y.count > 0
        ? round1(((latest.count - base1y.count) / base1y.count) * 100)
        : null;

    const qoq = latest.changePct;
    let trend: ShareholderCountReport['trend'] = 'STABLE';
    let trendLabelCn = '筹码平稳';
    let summaryCn = `最新股东户数 ${latest.count.toLocaleString()} 户（截至 ${latest.date}），较上期 ${
      qoq !== null ? `${qoq >= 0 ? '+' : ''}${qoq}%` : '持平'
    }，筹码结构整体平稳。`;

    if (
      consecutiveDeclinePeriods >= 2 ||
      (qoq !== null && qoq <= -5) ||
      (oneYearChangePct !== null && oneYearChangePct <= -12)
    ) {
      trend = 'CONCENTRATING';
      trendLabelCn =
        consecutiveDeclinePeriods >= 2
          ? `筹码持续集中（连降 ${consecutiveDeclinePeriods} 期）`
          : '筹码显著集中';
      summaryCn = `股东户数降至 ${latest.count.toLocaleString()} 户（近1年 ${
        oneYearChangePct !== null ? `${oneYearChangePct}%` : `${qoq ?? 0}%`
      }），散户筹码向大资金/机构集中，抛压减轻。`;
    } else if (
      (qoq !== null && qoq >= 12) ||
      (oneYearChangePct !== null && oneYearChangePct >= 20)
    ) {
      trend = 'DISPERSING';
      trendLabelCn = '筹码发散 · 散户涌入警示';
      summaryCn = `股东户数大幅增至 ${latest.count.toLocaleString()} 户（较上期 ${
        qoq !== null ? `+${qoq}%` : '上升'
      }，近1年 ${oneYearChangePct !== null ? `+${oneYearChangePct}%` : '上升'}），筹码趋于分散，警惕接盘拥挤。`;
    }

    const report: ShareholderCountReport = {
      latestDate: latest.date,
      latestCount: latest.count,
      qoqChangePct: qoq,
      consecutiveDeclinePeriods,
      oneYearChangePct,
      avgHoldingValueCny: latest.avgHoldingValueCny,
      concentrationLabel,
      trend,
      trendLabelCn,
      summaryCn,
      history: [...history].reverse(),
    };
    cnShareholderCache.set(parsed.eastmoneyCode, { data: report, cachedAt: Date.now() });
    return report;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

const formatPeriodLabel = (dateStr: string, isTtm: boolean): string => {
  const yr = dateStr.slice(0, 4);
  const mmdd = dateStr.slice(5, 10);
  if (mmdd === '03-31') return `${yr}Q1${isTtm ? ' TTM' : ''}`;
  if (mmdd === '06-30') return `${yr}H1${isTtm ? ' TTM' : ''}`;
  if (mmdd === '09-30') return `${yr}Q3${isTtm ? ' TTM' : ''}`;
  return `FY${yr}`;
};

const ttmCombineFlow = (
  currYtd: number | null,
  prevFullYear: number | null,
  prevSameYtd: number | null,
  monthsInYtd: number
): number | null => {
  if (currYtd === null) return prevFullYear;
  if (prevFullYear !== null && prevSameYtd !== null) {
    return currYtd + (prevFullYear - prevSameYtd);
  }
  if (monthsInYtd >= 3 && monthsInYtd < 12) {
    return currYtd * (12 / monthsInYtd);
  }
  return currYtd;
};

const calcYoYPct = (curr: number | null, prev: number | null): number | null => {
  if (curr === null || prev === null || Math.abs(prev) < 1e4) return null;
  const pct = ((curr - prev) / Math.abs(prev)) * 100;
  return Number.isFinite(pct) && Math.abs(pct) <= 9999 ? round1(pct) : null;
};

/**
 * Fetch A-share multi-year annual financials PLUS latest TTM & MRQ interim statements
 * (Income Statement lrbAjaxNew + Balance Sheet zcfzbAjaxNew + Cash Flow xjllbAjaxNew).
 */
export const fetchEastmoneyCnFinancials = async (
  parsed: ParsedStockTicker
): Promise<EastmoneyFundamentalsBundle | null> => {
  if (parsed.market !== 'CN') return null;
  const cached = emFundamentalsCache.get(parsed.eastmoneyCode);
  if (cached && Date.now() - cached.cachedAt < EM_TTL_MS) {
    return cached.data;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    // Fetch annual series (type=1) AND all-period interim series (type=0) in parallel
    const [zyzbAnnRes, zyzbAllRes] = await Promise.all([
      fetch(
        `https://emweb.securities.eastmoney.com/PC_HSF10/NewFinanceAnalysis/ZYZBAjaxNew?type=1&code=${encodeURIComponent(
          parsed.eastmoneyCode
        )}`,
        { headers: EM_HEADERS, signal: controller.signal }
      ),
      fetch(
        `https://emweb.securities.eastmoney.com/PC_HSF10/NewFinanceAnalysis/ZYZBAjaxNew?type=0&code=${encodeURIComponent(
          parsed.eastmoneyCode
        )}`,
        { headers: EM_HEADERS, signal: controller.signal }
      ),
    ]);
    if (!zyzbAnnRes.ok) return null;

    const zyzbAnnJson = (await zyzbAnnRes.json()) as { data?: Array<Record<string, unknown>> };
    const zyzbAllJson = zyzbAllRes.ok
      ? ((await zyzbAllRes.json()) as { data?: Array<Record<string, unknown>> })
      : { data: [] };

    const zyzbAnnualRows = Array.isArray(zyzbAnnJson?.data) ? zyzbAnnJson.data.slice(0, 6) : [];
    const zyzbAllRows = Array.isArray(zyzbAllJson?.data) ? zyzbAllJson.data.slice(0, 10) : [];
    if (zyzbAnnualRows.length === 0 && zyzbAllRows.length === 0) return null;

    const zyzbByDate = new Map<string, Record<string, unknown>>();
    for (const r of [...zyzbAnnualRows, ...zyzbAllRows]) {
      const d = String(r.REPORT_DATE ?? '').slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && !zyzbByDate.has(d)) {
        zyzbByDate.set(d, r);
      }
    }

    const latestAnnualDate = String(zyzbAnnualRows[0]?.REPORT_DATE ?? '').slice(0, 10);
    const latestAnyDate = String(zyzbAllRows[0]?.REPORT_DATE ?? '').slice(0, 10);
    const hasNewerInterim =
      /^\d{4}-\d{2}-\d{2}$/.test(latestAnyDate) &&
      !latestAnyDate.endsWith('-12-31') &&
      (!latestAnnualDate || latestAnyDate > latestAnnualDate);

    const priorSameInterimDate = hasNewerInterim
      ? `${Number.parseInt(latestAnyDate.slice(0, 4), 10) - 1}${latestAnyDate.slice(4)}`
      : null;

    const neededDatesSet = new Set<string>();
    for (const r of zyzbAnnualRows) {
      const d = String(r.REPORT_DATE ?? '').slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(d)) neededDatesSet.add(d);
    }
    if (hasNewerInterim) {
      neededDatesSet.add(latestAnyDate);
      if (priorSameInterimDate) neededDatesSet.add(priorSameInterimDate);
    }

    const neededDates = [...neededDatesSet].sort((a, b) => b.localeCompare(a));
    // Eastmoney F10 statement endpoints return at most 5 dates per request — batch into chunks of 5
    const dateChunks: string[][] = [];
    for (let i = 0; i < neededDates.length; i += 5) {
      dateChunks.push(neededDates.slice(i, i + 5));
    }

    const fetchStatementMap = async (
      endpointName: 'lrbAjaxNew' | 'xjllbAjaxNew' | 'zcfzbAjaxNew'
    ): Promise<Map<string, Record<string, unknown>>> => {
      const map = new Map<string, Record<string, unknown>>();
      const results = await Promise.all(
        dateChunks.map((chunk) =>
          fetch(
            `https://emweb.securities.eastmoney.com/PC_HSF10/NewFinanceAnalysis/${endpointName}?companyType=4&reportDateType=0&reportType=1&dates=${encodeURIComponent(
              chunk.join(',')
            )}&code=${encodeURIComponent(parsed.eastmoneyCode)}`,
            { headers: EM_HEADERS, signal: controller.signal }
          )
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null)
        )
      );
      for (const resJson of results) {
        for (const r of (resJson as { data?: Array<Record<string, unknown>> })?.data ?? []) {
          const d = String(r.REPORT_DATE ?? '').slice(0, 10);
          if (d) map.set(d, r);
        }
      }
      return map;
    };

    const [lrbByDate, cfByDate, bsByDate] = await Promise.all([
      fetchStatementMap('lrbAjaxNew'),
      fetchStatementMap('xjllbAjaxNew'),
      fetchStatementMap('zcfzbAjaxNew'),
    ]);

    const parseSinglePeriod = (endDate: string): MultiMarketAnnualRow | null => {
      const z = zyzbByDate.get(endDate) ?? {};
      const lrb = lrbByDate.get(endDate) ?? {};
      const cf = cfByDate.get(endDate) ?? {};
      const bs = bsByDate.get(endDate) ?? {};

      const fy = Number.parseInt(endDate.slice(0, 4), 10);
      if (!Number.isFinite(fy)) return null;

      const revenue = toFinite(z.TOTALOPERATEREVE) ?? toFinite(lrb.TOTAL_OPERATE_INCOME);
      const netIncome = toFinite(z.PARENTNETPROFIT) ?? toFinite(lrb.PARENT_NETPROFIT);
      const coreNetIncome = toFinite(z.KCFJCXSYJLR);
      const eps = toFinite(z.EPSJB);
      const bps = toFinite(z.BPS);
      const ocfps = toFinite(z.MGJYXJJE);
      const roePct = toFinite(z.ROEJQ);
      const roicPct = toFinite(z.ROIC);
      const grossMarginPct = toFinite(z.XSMLL);

      const opProfit = toFinite(lrb.OPERATE_PROFIT) ?? toFinite(lrb.TOTAL_PROFIT);
      const rawIntExp = toFinite(lrb.FE_INTEREST_EXPENSE);
      const interestExpense = rawIntExp !== null && rawIntExp > 0 ? rawIntExp : null;
      const ebit =
        opProfit !== null
          ? opProfit + (interestExpense ?? 0)
          : netIncome !== null
            ? netIncome * 1.25
            : null;
      const rdExpense = toFinite(lrb.RESEARCH_EXPENSE);

      const faDepr = toFinite(cf.FA_IR_DEPR);
      const iaAmort = toFinite(cf.IA_AMORTIZE);
      const ltAmort = toFinite(cf.LPE_AMORTIZE);
      const da =
        faDepr !== null || iaAmort !== null || ltAmort !== null
          ? (faDepr ?? 0) + (iaAmort ?? 0) + (ltAmort ?? 0)
          : null;

      const sharesFromBs = toFinite(bs.SHARE_CAPITAL);
      const sharesEst =
        sharesFromBs && sharesFromBs > 0
          ? sharesFromBs
          : netIncome && eps && Math.abs(eps) > 0.001
            ? Math.abs(netIncome / eps)
            : null;

      const ocf =
        toFinite(cf.NETCASH_OPERATE) ??
        (ocfps !== null && sharesEst ? ocfps * sharesEst : null);
      const capexRaw = toFinite(cf.CONSTRUCT_LONG_ASSET);
      const capex = capexRaw !== null ? Math.abs(capexRaw) : null;
      const fcf = ocf !== null ? ocf - (capex ?? 0) : null;

      const cashFunds = toFinite(bs.MONETARYFUNDS);
      const tradableFin =
        toFinite(bs.TRADING_FINASSET_NOTFVTPL) ?? toFinite(bs.TRADABLE_FINANCIAL_ASSETS) ?? 0;
      const cash = cashFunds !== null ? cashFunds + Math.max(0, tradableFin) : null;

      const stDebt = toFinite(bs.SHORT_LOAN) ?? 0;
      const ltDebt = toFinite(bs.LONG_LOAN) ?? 0;
      const bonds = toFinite(bs.BOND_PAYABLE) ?? 0;
      const nonCurrLiab1y = toFinite(bs.NONCURRENT_LIAB_1YEAR) ?? 0;
      const leaseLiab = toFinite(bs.LEASE_LIAB) ?? 0;
      const totalDebtSum = stDebt + ltDebt + bonds + nonCurrLiab1y + leaseLiab;
      const totalDebt = totalDebtSum > 0 ? totalDebtSum : bs.TOTAL_ASSETS ? 0 : null;

      const equity =
        toFinite(bs.TOTAL_PARENT_EQUITY) ??
        (bps !== null && sharesEst ? bps * sharesEst : null);
      const goodwill = toFinite(bs.GOODWILL);
      const intangibles = toFinite(bs.INTANGIBLE_ASSET);
      const assets = toFinite(bs.TOTAL_ASSETS);
      const totalLiabilities = toFinite(bs.TOTAL_LIABILITIES);
      const currentAssets = toFinite(bs.TOTAL_CURRENT_ASSETS);
      const currentLiabilities = toFinite(bs.TOTAL_CURRENT_LIAB);

      return {
        fy,
        endDate,
        periodLabel: formatPeriodLabel(endDate, false),
        revenue,
        ebit,
        da,
        interestExpense,
        netIncome,
        coreNetIncome,
        rdExpense,
        ocf,
        capex,
        fcf,
        sbc: null,
        repurchases: null,
        dividends: null,
        cash,
        totalDebt,
        equity,
        goodwill,
        intangibles,
        assets,
        currentAssets,
        currentLiabilities,
        retainedEarnings: null,
        totalLiabilities,
        shares: sharesEst,
        roePct,
        roicPct,
        grossMarginPct,
      };
    };

    const firstRow = zyzbAllRows[0] ?? zyzbAnnualRows[0] ?? {};
    const entityName =
      typeof firstRow.SECURITY_NAME_ABBR === 'string'
        ? firstRow.SECURITY_NAME_ABBR.trim()
        : null;
    const isFinancial = Boolean(entityName && /(银行|证券|保险|信托|期货)/.test(entityName));

    const annuals: MultiMarketAnnualRow[] = [];
    for (const r of zyzbAnnualRows) {
      const d = String(r.REPORT_DATE ?? '').slice(0, 10);
      const parsedRow = parseSinglePeriod(d);
      if (parsedRow) annuals.push(parsedRow);
    }
    annuals.sort((a, b) => a.fy - b.fy);

    let latestPeriodLabel: string | null =
      annuals.length > 0 ? `FY${annuals[annuals.length - 1]!.fy}` : null;
    let revenueYoYPct: number | null = null;
    let netIncomeYoYPct: number | null = null;
    let grossMarginDeltaPct: number | null = null;

    if (hasNewerInterim) {
      const currInterim = parseSinglePeriod(latestAnyDate);
      const prevAnnual = annuals[annuals.length - 1] ?? null;
      const prevSameInterim = priorSameInterimDate
        ? parseSinglePeriod(priorSameInterimDate)
        : null;

      if (currInterim) {
        const mm = Number.parseInt(latestAnyDate.slice(5, 7), 10) || 9;
        const ttmRev = ttmCombineFlow(
          currInterim.revenue,
          prevAnnual?.revenue ?? null,
          prevSameInterim?.revenue ?? null,
          mm
        );
        const ttmEbit = ttmCombineFlow(
          currInterim.ebit,
          prevAnnual?.ebit ?? null,
          prevSameInterim?.ebit ?? null,
          mm
        );
        const ttmNi = ttmCombineFlow(
          currInterim.netIncome,
          prevAnnual?.netIncome ?? null,
          prevSameInterim?.netIncome ?? null,
          mm
        );
        const ttmCoreNi = ttmCombineFlow(
          currInterim.coreNetIncome ?? null,
          prevAnnual?.coreNetIncome ?? null,
          prevSameInterim?.coreNetIncome ?? null,
          mm
        );
        const ttmInt = ttmCombineFlow(
          currInterim.interestExpense,
          prevAnnual?.interestExpense ?? null,
          prevSameInterim?.interestExpense ?? null,
          mm
        );
        const ttmRd = ttmCombineFlow(
          currInterim.rdExpense ?? null,
          prevAnnual?.rdExpense ?? null,
          prevSameInterim?.rdExpense ?? null,
          mm
        );
        const ttmOcf = ttmCombineFlow(
          currInterim.ocf,
          prevAnnual?.ocf ?? null,
          prevSameInterim?.ocf ?? null,
          mm
        );
        const ttmCapex = ttmCombineFlow(
          currInterim.capex,
          prevAnnual?.capex ?? null,
          prevSameInterim?.capex ?? null,
          mm
        );
        const ttmFcf = ttmOcf !== null ? ttmOcf - (ttmCapex ?? 0) : null;

        // D&A: Chinese Q1/Q3 reports omit cash-flow supplement D&A; carry forward prior full-year D&A (scaled modestly if asset base expanded)
        const ttmDa =
          currInterim.da !== null
            ? ttmCombineFlow(currInterim.da, prevAnnual?.da ?? null, prevSameInterim?.da ?? null, mm)
            : prevAnnual?.da ?? null;

        const mrqEquity = currInterim.equity ?? prevAnnual?.equity ?? null;
        const mrqCash = currInterim.cash ?? prevAnnual?.cash ?? null;
        const mrqDebt = currInterim.totalDebt ?? prevAnnual?.totalDebt ?? null;
        const avgEq =
          mrqEquity !== null && prevAnnual?.equity
            ? (mrqEquity + prevAnnual.equity) / 2
            : mrqEquity;
        const ttmRoe =
          ttmNi !== null && avgEq && avgEq > 0
            ? round1((ttmNi / avgEq) * 100)
            : currInterim.roePct !== null && currInterim.roePct !== undefined
              ? round1(currInterim.roePct * (12 / mm))
              : null;

        // Deduct only excess cash (cash above 10% of TTM revenue), and floor invested capital at 85% of equity (McKinsey/Mauboussin standard)
        const operatingCashNeed = (ttmRev ?? 0) * 0.1;
        const excessCash = Math.max(0, (mrqCash ?? 0) - operatingCashNeed);
        const investedCap =
          mrqEquity !== null
            ? Math.max(mrqEquity * 0.85, mrqEquity + (mrqDebt ?? 0) - excessCash)
            : null;
        const ttmRoic =
          currInterim.roicPct !== null && currInterim.roicPct !== undefined
            ? round1(currInterim.roicPct * (12 / mm))
            : ttmEbit !== null && investedCap && investedCap > 0
              ? round1(((ttmEbit * 0.85) / investedCap) * 100)
              : null;

        const label = formatPeriodLabel(latestAnyDate, true);
        latestPeriodLabel = label;
        revenueYoYPct = calcYoYPct(currInterim.revenue, prevSameInterim?.revenue ?? null);
        netIncomeYoYPct = calcYoYPct(currInterim.netIncome, prevSameInterim?.netIncome ?? null);
        if (
          currInterim.grossMarginPct != null &&
          prevSameInterim?.grossMarginPct != null
        ) {
          grossMarginDeltaPct = round1(
            currInterim.grossMarginPct - prevSameInterim.grossMarginPct
          );
        }

        annuals.push({
          fy: currInterim.fy,
          endDate: latestAnyDate,
          isTtm: true,
          periodLabel: label,
          revenue: ttmRev,
          ebit: ttmEbit,
          da: ttmDa,
          interestExpense: ttmInt,
          netIncome: ttmNi,
          coreNetIncome: ttmCoreNi,
          rdExpense: ttmRd,
          ocf: ttmOcf,
          capex: ttmCapex,
          fcf: ttmFcf,
          sbc: null,
          repurchases: null,
          dividends: null,
          cash: mrqCash,
          totalDebt: mrqDebt,
          equity: mrqEquity,
          goodwill: currInterim.goodwill ?? prevAnnual?.goodwill ?? null,
          intangibles: currInterim.intangibles ?? prevAnnual?.intangibles ?? null,
          assets: currInterim.assets ?? prevAnnual?.assets ?? null,
          currentAssets: currInterim.currentAssets ?? prevAnnual?.currentAssets ?? null,
          currentLiabilities:
            currInterim.currentLiabilities ?? prevAnnual?.currentLiabilities ?? null,
          retainedEarnings: null,
          totalLiabilities:
            currInterim.totalLiabilities ?? prevAnnual?.totalLiabilities ?? null,
          shares: currInterim.shares ?? prevAnnual?.shares ?? null,
          roePct: ttmRoe,
          roicPct: ttmRoic,
          grossMarginPct: currInterim.grossMarginPct ?? prevAnnual?.grossMarginPct ?? null,
        });
      }
    } else if (annuals.length >= 2) {
      const currA = annuals[annuals.length - 1]!;
      const prevA = annuals[annuals.length - 2]!;
      revenueYoYPct = calcYoYPct(currA.revenue, prevA.revenue);
      netIncomeYoYPct = calcYoYPct(currA.netIncome, prevA.netIncome);
      if (currA.grossMarginPct != null && prevA.grossMarginPct != null) {
        grossMarginDeltaPct = round1(currA.grossMarginPct - prevA.grossMarginPct);
      }
    }

    const bundle: EastmoneyFundamentalsBundle = {
      entityName,
      isFinancial,
      reportingCurrency: 'CNY',
      dividendYieldPct: null,
      latestPeriodLabel,
      revenueYoYPct,
      netIncomeYoYPct,
      grossMarginDeltaPct,
      annuals,
    };
    emFundamentalsCache.set(parsed.eastmoneyCode, { data: bundle, cachedAt: Date.now() });
    return bundle;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Fetch HK multi-year annual financials PLUS latest interim TTM/MRQ from Eastmoney.
 */
export const fetchEastmoneyHkFinancials = async (
  parsed: ParsedStockTicker
): Promise<EastmoneyFundamentalsBundle | null> => {
  if (parsed.market !== 'HK') return null;
  const cached = emFundamentalsCache.get(parsed.eastmoneyCode);
  if (cached && Date.now() - cached.cachedAt < EM_TTL_MS) {
    return cached.data;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    // Fetch last 14 periods (both DATE_TYPE_CODE="001" annuals and interim H1/Q3 reports)
    const url = `https://datacenter.eastmoney.com/securities/api/data/v1/get?reportName=RPT_HKF10_FN_MAININDICATOR&columns=SECURITY_NAME_ABBR,REPORT_DATE,DATE_TYPE_CODE,BASIC_EPS,BPS,ROE_AVG,ROA,OPERATE_INCOME,HOLDER_PROFIT,GROSS_PROFIT_RATIO,DIVIDEND_RATE,CURRENCY&filter=(SECUCODE%3D%22${encodeURIComponent(
      parsed.eastmoneyCode
    )}%22)&pageNumber=1&pageSize=14&sortTypes=-1&sortColumns=REPORT_DATE`;

    const res = await fetch(url, { headers: EM_HEADERS, signal: controller.signal });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      result?: { data?: Array<Record<string, unknown>> };
    };
    const allRows = Array.isArray(json?.result?.data) ? json.result.data : [];
    if (allRows.length === 0) return null;

    const entityName =
      typeof allRows[0]?.SECURITY_NAME_ABBR === 'string'
        ? allRows[0].SECURITY_NAME_ABBR.trim()
        : null;
    const isFinancial = Boolean(
      entityName && /(银行|銀行|证券|證券|保险|保險|金融|汇丰|滙豐|友邦|港交所)/.test(entityName)
    );
    const reportingCurrency =
      typeof allRows[0]?.CURRENCY === 'string' && allRows[0].CURRENCY.trim()
        ? allRows[0].CURRENCY.trim().toUpperCase()
        : 'HKD';

    const fxToHkd =
      reportingCurrency === 'CNY' || reportingCurrency === 'RMB'
        ? 1.09
        : reportingCurrency === 'USD'
          ? 7.8
          : 1;

    const annualRawRows = allRows.filter((r) => String(r.DATE_TYPE_CODE ?? '') === '001');
    const dividendYieldPct =
      toFinite(allRows.find((r) => toFinite(r.DIVIDEND_RATE) !== null)?.DIVIDEND_RATE) ?? null;

    const mapHkRow = (r: Record<string, unknown>): MultiMarketAnnualRow | null => {
      const endDate = String(r.REPORT_DATE ?? '').slice(0, 10);
      const fy = Number.parseInt(endDate.slice(0, 4), 10);
      if (!Number.isFinite(fy)) return null;

      const rawRev = toFinite(r.OPERATE_INCOME);
      const rawNi = toFinite(r.HOLDER_PROFIT);
      const revenue = rawRev !== null ? rawRev * fxToHkd : null;
      const netIncome = rawNi !== null ? rawNi * fxToHkd : null;
      const eps = toFinite(r.BASIC_EPS);
      const bps = toFinite(r.BPS);
      const roePct = toFinite(r.ROE_AVG);
      const roaPct = toFinite(r.ROA);
      const grossMarginPct = toFinite(r.GROSS_PROFIT_RATIO);

      const sharesEst =
        netIncome && eps && Math.abs(eps) > 0.001
          ? Math.abs(netIncome / (eps * (reportingCurrency === 'HKD' ? 1 : fxToHkd)))
          : null;

      const equity =
        bps !== null && sharesEst
          ? bps * (reportingCurrency === 'HKD' ? 1 : fxToHkd) * sharesEst
          : null;
      const assets =
        netIncome !== null && roaPct && Math.abs(roaPct) > 0.2
          ? Math.abs(netIncome / (roaPct / 100))
          : null;
      const fcf = netIncome !== null && netIncome > 0 ? netIncome * 0.88 : null;

      return {
        fy,
        endDate,
        periodLabel: formatPeriodLabel(endDate, false),
        revenue,
        ebit: netIncome !== null ? netIncome * 1.18 : null,
        da: null,
        interestExpense: null,
        netIncome,
        ocf: fcf,
        capex: null,
        fcf,
        sbc: null,
        repurchases: null,
        dividends: null,
        cash: null,
        totalDebt: null,
        equity,
        goodwill: null,
        intangibles: null,
        assets,
        currentAssets: null,
        currentLiabilities: null,
        retainedEarnings: null,
        totalLiabilities: assets && equity ? Math.max(0, assets - equity) : null,
        shares: sharesEst,
        roePct,
        roicPct: null,
        grossMarginPct,
      };
    };

    const annuals: MultiMarketAnnualRow[] = annualRawRows
      .slice(0, 6)
      .map(mapHkRow)
      .filter((x): x is MultiMarketAnnualRow => x !== null)
      .sort((a, b) => a.fy - b.fy);

    let latestPeriodLabel: string | null =
      annuals.length > 0 ? `FY${annuals[annuals.length - 1]!.fy}` : null;
    let revenueYoYPct: number | null = null;
    let netIncomeYoYPct: number | null = null;
    let grossMarginDeltaPct: number | null = null;

    const latestRowRaw = allRows[0];
    const latestAnyDate = String(latestRowRaw?.REPORT_DATE ?? '').slice(0, 10);
    const latestAnnual = annuals[annuals.length - 1] ?? null;

    if (
      latestRowRaw &&
      String(latestRowRaw.DATE_TYPE_CODE ?? '') !== '001' &&
      (!latestAnnual || latestAnyDate > latestAnnual.endDate)
    ) {
      const currInterim = mapHkRow(latestRowRaw);
      const priorSameDate = `${Number.parseInt(latestAnyDate.slice(0, 4), 10) - 1}${latestAnyDate.slice(4)}`;
      const prevSameRaw = allRows.find(
        (r) => String(r.REPORT_DATE ?? '').slice(0, 10) === priorSameDate
      );
      const prevSame = prevSameRaw ? mapHkRow(prevSameRaw) : null;

      if (currInterim) {
        const mm = Number.parseInt(latestAnyDate.slice(5, 7), 10) || 6;
        const ttmRev = ttmCombineFlow(
          currInterim.revenue,
          latestAnnual?.revenue ?? null,
          prevSame?.revenue ?? null,
          mm
        );
        const ttmNi = ttmCombineFlow(
          currInterim.netIncome,
          latestAnnual?.netIncome ?? null,
          prevSame?.netIncome ?? null,
          mm
        );
        const ttmFcf = ttmNi !== null && ttmNi > 0 ? ttmNi * 0.88 : null;
        const mrqEquity = currInterim.equity ?? latestAnnual?.equity ?? null;
        const ttmRoe =
          ttmNi !== null && mrqEquity && mrqEquity > 0
            ? round1((ttmNi / mrqEquity) * 100)
            : latestAnnual?.roePct ?? null;

        const label = formatPeriodLabel(latestAnyDate, true);
        latestPeriodLabel = label;
        revenueYoYPct = calcYoYPct(currInterim.revenue, prevSame?.revenue ?? null);
        netIncomeYoYPct = calcYoYPct(currInterim.netIncome, prevSame?.netIncome ?? null);
        if (currInterim.grossMarginPct != null && prevSame?.grossMarginPct != null) {
          grossMarginDeltaPct = round1(currInterim.grossMarginPct - prevSame.grossMarginPct);
        }

        annuals.push({
          ...currInterim,
          isTtm: true,
          periodLabel: label,
          revenue: ttmRev,
          ebit: ttmNi !== null ? ttmNi * 1.18 : null,
          netIncome: ttmNi,
          ocf: ttmFcf,
          fcf: ttmFcf,
          equity: mrqEquity,
          shares: currInterim.shares ?? latestAnnual?.shares ?? null,
          roePct: ttmRoe,
        });
      }
    } else if (annuals.length >= 2) {
      const currA = annuals[annuals.length - 1]!;
      const prevA = annuals[annuals.length - 2]!;
      revenueYoYPct = calcYoYPct(currA.revenue, prevA.revenue);
      netIncomeYoYPct = calcYoYPct(currA.netIncome, prevA.netIncome);
      if (currA.grossMarginPct != null && prevA.grossMarginPct != null) {
        grossMarginDeltaPct = round1(currA.grossMarginPct - prevA.grossMarginPct);
      }
    }

    const bundle: EastmoneyFundamentalsBundle = {
      entityName,
      isFinancial,
      reportingCurrency,
      dividendYieldPct:
        dividendYieldPct !== null && dividendYieldPct >= 0 && dividendYieldPct < 40
          ? round2(dividendYieldPct)
          : null,
      latestPeriodLabel,
      revenueYoYPct,
      netIncomeYoYPct,
      grossMarginDeltaPct,
      annuals,
    };
    emFundamentalsCache.set(parsed.eastmoneyCode, { data: bundle, cachedAt: Date.now() });
    return bundle;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Compute institutional quality, Piotroski F-Score, EV/EBITDA, FCF Yield, & 5Y Valuation Percentiles.
 */
export const computeQualityMetrics = (params: {
  annuals: MultiMarketAnnualRow[];
  isFinancial?: boolean;
  marketCap: number | null;
  netCash: number | null;
  peTtm: number | null;
  pbMrq: number | null;
  dividendYieldPct: number | null;
  netShareholderYieldPct: number | null;
  latestPeriodLabel?: string | null;
  revenueYoYPct?: number | null;
  netIncomeYoYPct?: number | null;
  grossMarginDeltaPct?: number | null;
  weeklyRows: PriceBar[];
  currentPrice: number | null;
}): QualityMetricsReport => {
  const recent3 = params.annuals.slice(-3);
  const latest = params.annuals[params.annuals.length - 1];
  const prev = params.annuals.length >= 2 ? params.annuals[params.annuals.length - 2] : null;

  const deriveRowRoe = (r: MultiMarketAnnualRow): number | null => {
    if (r.roePct != null && Number.isFinite(r.roePct)) return r.roePct;
    if (r.netIncome != null && r.equity != null && r.equity > 0) {
      return (r.netIncome / r.equity) * 100;
    }
    return null;
  };

  const deriveRowRoic = (r: MultiMarketAnnualRow): number | null => {
    if (r.roicPct != null && Number.isFinite(r.roicPct)) return r.roicPct;
    if (r.ebit != null && r.equity != null) {
      const investedCap = Math.max(
        r.equity * 0.35,
        r.equity + (r.totalDebt ?? 0) - (r.cash ?? 0)
      );
      if (investedCap > 0) return ((r.ebit * 0.82) / investedCap) * 100;
    }
    return null;
  };

  const roeVals = recent3.map(deriveRowRoe).filter((v): v is number => v !== null);
  const roicVals = recent3.map(deriveRowRoic).filter((v): v is number => v !== null);

  const roe3yAvgPct =
    roeVals.length > 0 ? round1(roeVals.reduce((a, b) => a + b, 0) / roeVals.length) : null;
  const roic3yAvgPct =
    roicVals.length > 0 ? round1(roicVals.reduce((a, b) => a + b, 0) / roicVals.length) : null;
  const roeLatestPct = latest ? (deriveRowRoe(latest) !== null ? round1(deriveRowRoe(latest)!) : null) : null;
  const roicLatestPct = latest ? (deriveRowRoic(latest) !== null ? round1(deriveRowRoic(latest)!) : null) : null;

  const grossMarginPct =
    latest?.grossMarginPct != null && Number.isFinite(latest.grossMarginPct)
      ? round1(latest.grossMarginPct)
      : null;

  const operatingMarginPct =
    !params.isFinancial &&
    latest?.ebit != null &&
    latest?.revenue != null &&
    latest.revenue > 0
      ? round1((latest.ebit / latest.revenue) * 100)
      : null;

  const rdExpenseRatioPct =
    latest?.rdExpense != null &&
    latest.rdExpense > 0 &&
    latest?.revenue != null &&
    latest.revenue > 0
      ? round1((latest.rdExpense / latest.revenue) * 100)
      : null;

  const coreProfitRatioPct =
    latest?.coreNetIncome != null &&
    latest?.netIncome != null &&
    latest.netIncome > 0
      ? round1((latest.coreNetIncome / latest.netIncome) * 100)
      : null;

  // Cash Conversion = latest period OCF/NI if in sharp turnaround, else 3Y cumulative OCF/NI
  let cashConversionRatio: number | null = null;
  const ocfRows = recent3.filter((r) => r.ocf !== null && r.netIncome !== null);
  if (ocfRows.length >= 2) {
    const sumOcf = ocfRows.reduce((a, r) => a + (r.ocf ?? 0), 0);
    const sumNi = ocfRows.reduce((a, r) => a + (r.netIncome ?? 0), 0);
    if (sumNi > 0) {
      cashConversionRatio = round2(sumOcf / sumNi);
    }
  }
  if (
    (cashConversionRatio === null || (latest?.isTtm && (prev?.netIncome ?? 0) <= 0)) &&
    latest?.ocf != null &&
    latest?.netIncome != null &&
    latest.netIncome > 0
  ) {
    cashConversionRatio = round2(latest.ocf / latest.netIncome);
  }

  // Sloan Accruals Ratio = (Net Income - OCF) / Total Assets (%) — negative means strong cash backing
  const accrualsRatioPct =
    !params.isFinancial &&
    latest?.netIncome != null &&
    latest?.ocf != null &&
    latest?.assets != null &&
    latest.assets > 0
      ? round1(((latest.netIncome - latest.ocf) / latest.assets) * 100)
      : null;

  // EV / EBITDA & FCF Yield (TTM)
  let evToEbitda: number | null = null;
  if (!params.isFinancial && params.marketCap && params.marketCap > 0 && latest?.ebit != null) {
    const ebitda = latest.ebit + Math.max(0, latest.da ?? 0);
    const ev = params.marketCap - (params.netCash ?? 0);
    if (ebitda > 0 && ev > 0) {
      const ratio = ev / ebitda;
      if (Number.isFinite(ratio) && ratio > 0 && ratio < 300) {
        evToEbitda = round1(ratio);
      }
    }
  }

  const fcfYieldPct =
    !params.isFinancial &&
    params.marketCap &&
    params.marketCap > 0 &&
    latest?.fcf != null
      ? round1((latest.fcf / params.marketCap) * 100)
      : null;

  // Piotroski F-Score (up to 9 institutional health & momentum checks)
  let piotroskiFScore: number | null = null;
  let piotroskiMaxScore: number | null = null;
  if (latest && !params.isFinancial) {
    let score = 0;
    let maxScore = 0;
    const addCheck = (applicable: boolean, passed: boolean) => {
      if (!applicable) return;
      maxScore++;
      if (passed) score++;
    };

    const roaNow =
      latest.netIncome != null && latest.assets && latest.assets > 0
        ? latest.netIncome / latest.assets
        : null;
    const roaPrev =
      prev?.netIncome != null && prev?.assets && prev.assets > 0
        ? prev.netIncome / prev.assets
        : null;

    // 1. Profitability: ROA > 0
    addCheck(latest.netIncome != null, (latest.netIncome ?? 0) > 0);
    // 2. Cash Flow: OCF > 0
    addCheck(latest.ocf != null, (latest.ocf ?? 0) > 0);
    // 3. Earnings Improvement: ΔROA > 0 (or ΔROE > 0 if assets missing)
    if (roaNow !== null && roaPrev !== null) {
      addCheck(true, roaNow > roaPrev);
    } else if (roeLatestPct !== null && prev) {
      const prevRoe = deriveRowRoe(prev);
      addCheck(prevRoe !== null, roeLatestPct > (prevRoe ?? 0));
    }
    // 4. Quality of Earnings (Accruals): OCF > Net Income
    addCheck(
      latest.ocf != null && latest.netIncome != null,
      (latest.ocf ?? 0) > (latest.netIncome ?? 0)
    );
    // 5. De-leveraging / Balance Sheet Strength: Net Cash > 0 OR Debt/Assets decreased
    if (params.netCash !== null && params.netCash > 0) {
      addCheck(true, true);
    } else if (
      latest.totalDebt != null &&
      latest.assets &&
      prev?.totalDebt != null &&
      prev?.assets
    ) {
      addCheck(true, latest.totalDebt / latest.assets <= prev.totalDebt / prev.assets);
    }
    // 6. Liquidity Improvement: Current Ratio increased
    if (
      latest.currentAssets != null &&
      latest.currentLiabilities &&
      prev?.currentAssets != null &&
      prev?.currentLiabilities
    ) {
      addCheck(
        true,
        latest.currentAssets / latest.currentLiabilities >=
          prev.currentAssets / prev.currentLiabilities
      );
    }
    // 7. No Destructive Share Dilution (pass if shares stable/shrinking OR accretive net-cash high-ROIC IPO)
    if (latest.shares && prev?.shares) {
      const accretiveNetCashGrowth =
        (params.netCash ?? 0) > 0 && (roicLatestPct ?? 0) >= 15;
      addCheck(true, latest.shares <= prev.shares * 1.02 || accretiveNetCashGrowth);
    }
    // 8. Pricing Power: Gross Margin improved YoY
    if (params.grossMarginDeltaPct != null) {
      addCheck(true, params.grossMarginDeltaPct >= 0);
    } else if (latest.grossMarginPct != null && prev?.grossMarginPct != null) {
      addCheck(true, latest.grossMarginPct >= prev.grossMarginPct);
    }
    // 9. Asset Efficiency: Asset Turnover improved
    if (
      latest.revenue != null &&
      latest.assets &&
      prev?.revenue != null &&
      prev?.assets
    ) {
      addCheck(true, latest.revenue / latest.assets >= prev.revenue / prev.assets);
    }

    if (maxScore >= 5) {
      piotroskiFScore = score;
      piotroskiMaxScore = maxScore;
    }
  }

  let dividendYieldPct = params.dividendYieldPct;
  if (
    dividendYieldPct === null &&
    latest?.dividends &&
    params.marketCap &&
    params.marketCap > 0
  ) {
    dividendYieldPct = round2((latest.dividends / params.marketCap) * 100);
  }
  let netBuybackYieldPct: number | null = null;
  if (latest?.repurchases && params.marketCap && params.marketCap > 0) {
    const sbc = latest.sbc ?? 0;
    netBuybackYieldPct = round2(((latest.repurchases - sbc) / params.marketCap) * 100);
  }
  const totalShareholderYieldPct =
    dividendYieldPct !== null || netBuybackYieldPct !== null
      ? round2((dividendYieldPct ?? 0) + (netBuybackYieldPct ?? 0))
      : params.netShareholderYieldPct;

  let pe5yPercentile: number | null = null;
  let pb5yPercentile: number | null = null;
  let price5yPercentile: number | null = null;
  let pbMrq = params.pbMrq;
  if (pbMrq === null && params.marketCap && latest?.equity && latest.equity > 0) {
    pbMrq = round2(params.marketCap / latest.equity);
  }

  const effectiveSharesNow =
    params.marketCap && params.currentPrice && params.currentPrice > 0
      ? params.marketCap / params.currentPrice
      : latest?.shares ?? null;

  if (params.weeklyRows.length >= 52 && params.currentPrice && params.currentPrice > 0) {
    const closes = params.weeklyRows.map((w) => w.close).filter((c) => c > 0);
    if (closes.length >= 52) {
      const sortedCloses = [...closes].sort((a, b) => a - b);
      price5yPercentile = round1(
        (sortedCloses.filter((c) => c <= params.currentPrice!).length / sortedCloses.length) * 100
      );
    }

    if (effectiveSharesNow && effectiveSharesNow > 0 && params.annuals.length >= 2) {
      const sortedAnnuals = [...params.annuals].sort((a, b) => a.fy - b.fy);
      const findAnnualForYear = (yr: number): MultiMarketAnnualRow | null => {
        const exact = sortedAnnuals.find((a) => a.fy === yr);
        if (exact) return exact;
        let candidate: MultiMarketAnnualRow | null = null;
        for (const a of sortedAnnuals) {
          if (a.fy <= yr) candidate = a;
        }
        return candidate ?? sortedAnnuals[0] ?? null;
      };

      const histPes: number[] = [];
      const histPbs: number[] = [];
      for (const w of params.weeklyRows) {
        if (w.close <= 0) continue;
        const yr = Number.parseInt(w.date.slice(0, 4), 10);
        const ann = findAnnualForYear(yr);
        if (!ann) continue;
        const approxMcap = w.close * effectiveSharesNow;
        if (ann.netIncome && ann.netIncome > 0) {
          const pe = approxMcap / ann.netIncome;
          if (Number.isFinite(pe) && pe >= 1 && pe <= 200) histPes.push(pe);
        }
        if (ann.equity && ann.equity > 0) {
          const pb = approxMcap / ann.equity;
          if (Number.isFinite(pb) && pb >= 0.1 && pb <= 100) histPbs.push(pb);
        }
      }

      const currentPe =
        params.peTtm && params.peTtm > 0
          ? params.peTtm
          : params.marketCap && latest?.netIncome && latest.netIncome > 0
            ? params.marketCap / latest.netIncome
            : null;
      if (currentPe && currentPe > 0 && histPes.length >= 30) {
        const sortedPe = [...histPes].sort((a, b) => a - b);
        pe5yPercentile = round1(
          (sortedPe.filter((v) => v <= currentPe).length / sortedPe.length) * 100
        );
      }

      if (pbMrq && pbMrq > 0 && histPbs.length >= 30) {
        const sortedPb = [...histPbs].sort((a, b) => a - b);
        pb5yPercentile = round1(
          (sortedPb.filter((v) => v <= pbMrq!).length / sortedPb.length) * 100
        );
      }
    }
  }

  return {
    roic3yAvgPct,
    roicLatestPct,
    roe3yAvgPct,
    roeLatestPct,
    grossMarginPct,
    grossMarginDeltaPct: params.grossMarginDeltaPct ?? null,
    operatingMarginPct,
    rdExpenseRatioPct,
    latestPeriodLabel: params.latestPeriodLabel ?? latest?.periodLabel ?? null,
    revenueYoYPct: params.revenueYoYPct ?? null,
    netIncomeYoYPct: params.netIncomeYoYPct ?? null,
    coreProfitRatioPct,
    cashConversionRatio,
    accrualsRatioPct,
    evToEbitda,
    fcfYieldPct,
    piotroskiFScore,
    piotroskiMaxScore,
    dividendYieldPct,
    netBuybackYieldPct,
    totalShareholderYieldPct,
    peTtm:
      params.peTtm !== null
        ? round1(params.peTtm)
        : params.marketCap && latest?.netIncome && latest.netIncome > 0
          ? round1(params.marketCap / latest.netIncome)
          : null,
    pbMrq: pbMrq !== null ? round2(pbMrq) : null,
    pe5yPercentile,
    pb5yPercentile,
    price5yPercentile,
  };
};
