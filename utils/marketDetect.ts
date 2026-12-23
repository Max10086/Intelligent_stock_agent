import type { StockMarket } from '../types/quantAsymmetry.js';

export interface ParsedStockTicker {
  market: StockMarket;
  /** Canonical display & storage ticker: e.g. AAPL, 00700.HK, 600519.SH, 000858.SZ */
  normalizedTicker: string;
  /** Tencent quote / kline prefix code: e.g. usAAPL, hk00700, sh600519, sz000858 */
  tencentCode: string;
  /** Eastmoney code: e.g. SH600519, SZ000858, 00700.HK */
  eastmoneyCode: string;
  /** Pure numeric code for CN/HK (e.g. 600519 or 00700) */
  numericCode: string;
  currency: 'USD' | 'HKD' | 'CNY';
  currencySymbol: '$' | 'HK$' | '¥';
}

const guessCnExchange = (digits: string): 'SH' | 'SZ' | 'BJ' => {
  if (/^(60|68|90)/.test(digits)) return 'SH';
  if (/^(43|83|87|92)/.test(digits)) return 'BJ';
  return 'SZ';
};

export const parseStockTicker = (rawInput: string): ParsedStockTicker => {
  const cleaned = rawInput.trim().toUpperCase().replace(/\s+/g, '');

  // Explicit HK suffix or prefix: 0700.HK, 700.HK, 00700.HK, HK00700
  const hkSuffix = cleaned.match(/^0*(\d{1,5})\.HK$/);
  if (hkSuffix) {
    const padded = hkSuffix[1]!.padStart(5, '0');
    return {
      market: 'HK',
      normalizedTicker: `${padded}.HK`,
      tencentCode: `hk${padded}`,
      eastmoneyCode: `${padded}.HK`,
      numericCode: padded,
      currency: 'HKD',
      currencySymbol: 'HK$',
    };
  }
  const hkPrefix = cleaned.match(/^HK0*(\d{1,5})$/);
  if (hkPrefix) {
    const padded = hkPrefix[1]!.padStart(5, '0');
    return {
      market: 'HK',
      normalizedTicker: `${padded}.HK`,
      tencentCode: `hk${padded}`,
      eastmoneyCode: `${padded}.HK`,
      numericCode: padded,
      currency: 'HKD',
      currencySymbol: 'HK$',
    };
  }

  // Explicit CN suffix or prefix: 600519.SH, 600519.SS, 000858.SZ, SH600519, SZ000858
  const cnSuffix = cleaned.match(/^(\d{6})\.(SH|SS|SZ|BJ)$/);
  if (cnSuffix) {
    const digits = cnSuffix[1]!;
    const exch = cnSuffix[2] === 'SS' ? 'SH' : (cnSuffix[2] as 'SH' | 'SZ' | 'BJ');
    return {
      market: 'CN',
      normalizedTicker: `${digits}.${exch}`,
      tencentCode: `${exch.toLowerCase()}${digits}`,
      eastmoneyCode: `${exch}${digits}`,
      numericCode: digits,
      currency: 'CNY',
      currencySymbol: '¥',
    };
  }
  const cnPrefix = cleaned.match(/^(SH|SZ|BJ)(\d{6})$/);
  if (cnPrefix) {
    const exch = cnPrefix[1] as 'SH' | 'SZ' | 'BJ';
    const digits = cnPrefix[2]!;
    return {
      market: 'CN',
      normalizedTicker: `${digits}.${exch}`,
      tencentCode: `${exch.toLowerCase()}${digits}`,
      eastmoneyCode: `${exch}${digits}`,
      numericCode: digits,
      currency: 'CNY',
      currencySymbol: '¥',
    };
  }

  // Pure 6-digit code -> A-share (600519, 000858, 300750, 688981)
  if (/^\d{6}$/.test(cleaned)) {
    const exch = guessCnExchange(cleaned);
    return {
      market: 'CN',
      normalizedTicker: `${cleaned}.${exch}`,
      tencentCode: `${exch.toLowerCase()}${cleaned}`,
      eastmoneyCode: `${exch}${cleaned}`,
      numericCode: cleaned,
      currency: 'CNY',
      currencySymbol: '¥',
    };
  }

  // Pure 4-5 digit code -> HK stock (00700, 0700, 09988, 9988, 03690)
  if (/^\d{4,5}$/.test(cleaned)) {
    const padded = cleaned.padStart(5, '0');
    return {
      market: 'HK',
      normalizedTicker: `${padded}.HK`,
      tencentCode: `hk${padded}`,
      eastmoneyCode: `${padded}.HK`,
      numericCode: padded,
      currency: 'HKD',
      currencySymbol: 'HK$',
    };
  }

  // Default: US ticker (strip optional .US suffix)
  const usSymbol = cleaned.replace(/\.US$/i, '');
  return {
    market: 'US',
    normalizedTicker: usSymbol,
    tencentCode: `us${usSymbol}`,
    eastmoneyCode: usSymbol,
    numericCode: '',
    currency: 'USD',
    currencySymbol: '$',
  };
};

export const detectTickerMarket = (rawInput: string): StockMarket =>
  parseStockTicker(rawInput).market;

export const getCurrencySymbolForMarket = (market?: StockMarket): '$' | 'HK$' | '¥' => {
  if (market === 'CN') return '¥';
  if (market === 'HK') return 'HK$';
  return '$';
};

export const formatMarketPrice = (
  value: number | null | undefined,
  currencySymbol: string = '$'
): string => {
  if (value == null || !Number.isFinite(value)) return '—';
  return `${currencySymbol}${value.toFixed(2)}`;
};
