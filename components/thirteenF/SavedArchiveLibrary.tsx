import React, { useMemo, useState } from 'react';
import type { Language } from '../../types.ts';
import type {
  StockMarket,
  TickerLookupSnapshotSummary,
} from '../../types/quantAsymmetry.ts';
import {
  detectTickerMarket,
  formatMarketPrice,
  getCurrencySymbolForMarket,
} from '../../utils/marketDetect.ts';

interface SavedArchiveLibraryProps {
  language: Language;
  items: TickerLookupSnapshotSummary[];
  activeTicker: string;
  onSelectTicker: (ticker: string) => void;
  onDeleteSnapshot?: (ticker: string, snapshotDate: string) => void;
}

type MarketFilter = 'ALL' | StockMarket;
type RrFilter = 'ALL' | 'GE_5X' | 'BETWEEN_3X_5X' | 'LT_3X';
type SortKey = 'RECENT' | 'RR_DESC' | 'TICKER_ASC';

const MARKET_TAG: Record<StockMarket, { labelCn: string; labelEn: string; cls: string }> = {
  US: { labelCn: '美股', labelEn: 'US', cls: 'bg-[#F5F5F7] text-[#48484A] border-[#D2D2D7]' },
  HK: { labelCn: '港股', labelEn: 'HK', cls: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]' },
  CN: { labelCn: 'A股', labelEn: 'CN', cls: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]' },
};

const COLLAPSED_LIMIT = 8;

export const SavedArchiveLibrary: React.FC<SavedArchiveLibraryProps> = ({
  language,
  items,
  activeTicker,
  onSelectTicker,
  onDeleteSnapshot,
}) => {
  const isCn = language === 'cn';
  const [expanded, setExpanded] = useState(false);
  const [marketFilter, setMarketFilter] = useState<MarketFilter>('ALL');
  const [rrFilter, setRrFilter] = useState<RrFilter>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('RECENT');

  const marketCounts = useMemo(() => {
    const counts: Record<StockMarket, number> = { US: 0, HK: 0, CN: 0 };
    for (const item of items) {
      const m = item.market ?? detectTickerMarket(item.ticker);
      counts[m]++;
    }
    return counts;
  }, [items]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const list = items.filter((item) => {
      const m = item.market ?? detectTickerMarket(item.ticker);
      if (marketFilter !== 'ALL' && m !== marketFilter) return false;

      if (rrFilter === 'GE_5X' && (item.riskRewardAtSnapshot === null || item.riskRewardAtSnapshot < 5)) {
        return false;
      }
      if (
        rrFilter === 'BETWEEN_3X_5X' &&
        (item.riskRewardAtSnapshot === null ||
          item.riskRewardAtSnapshot < 3 ||
          item.riskRewardAtSnapshot >= 5)
      ) {
        return false;
      }
      if (rrFilter === 'LT_3X' && item.riskRewardAtSnapshot !== null && item.riskRewardAtSnapshot >= 3) {
        return false;
      }

      if (q) {
        const matchTicker = item.ticker.toLowerCase().includes(q);
        const matchName = (item.companyName || '').toLowerCase().includes(q);
        if (!matchTicker && !matchName) return false;
      }
      return true;
    });

    if (sortBy === 'RR_DESC') {
      return [...list].sort(
        (a, b) => (b.riskRewardAtSnapshot ?? -1) - (a.riskRewardAtSnapshot ?? -1)
      );
    }
    if (sortBy === 'TICKER_ASC') {
      return [...list].sort((a, b) => a.ticker.localeCompare(b.ticker));
    }
    return [...list].sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  }, [items, marketFilter, rrFilter, searchTerm, sortBy]);

  if (items.length === 0) return null;

  const visibleItems = expanded ? filtered : filtered.slice(0, COLLAPSED_LIMIT);
  const hasMore = filtered.length > COLLAPSED_LIMIT;

  return (
    <section className="rounded-2xl ta-surface border border-[#E5E5EA] overflow-hidden">
      {/* Header & Controls */}
      <div className="px-4 py-3 border-b border-[#F0F0F5] flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-[13px] font-semibold text-[#1D1D1F]">
            {isCn
              ? `历史分析归档库 (${items.length})`
              : `Saved Analysis Archive (${items.length})`}
          </h3>

          {/* Market Filter */}
          <div className="inline-flex items-center gap-1 bg-[#F5F5F7] rounded-lg p-0.5 border border-[#E5E5EA]">
            {(
              [
                { id: 'ALL', cn: '全部', en: 'All', count: items.length },
                { id: 'US', cn: '美股', en: 'US', count: marketCounts.US },
                { id: 'HK', cn: '港股', en: 'HK', count: marketCounts.HK },
                { id: 'CN', cn: 'A股', en: 'CN', count: marketCounts.CN },
              ] as Array<{ id: MarketFilter; cn: string; en: string; count: number }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMarketFilter(tab.id)}
                className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors tabular-nums ${
                  marketFilter === tab.id
                    ? 'bg-white text-[#1D1D1F] shadow-2xs font-semibold'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                {isCn ? tab.cn : tab.en}
                <span className="ml-1 text-[10px] opacity-70">{tab.count}</span>
              </button>
            ))}
          </div>

          {/* R/R Filter */}
          <div className="inline-flex items-center gap-1 bg-[#F5F5F7] rounded-lg p-0.5 border border-[#E5E5EA]">
            {(
              [
                { id: 'ALL', cn: '全盈亏比', en: 'All R/R' },
                { id: 'GE_5X', cn: '≥5:1', en: '≥5:1' },
                { id: 'BETWEEN_3X_5X', cn: '3~5:1', en: '3-5:1' },
                { id: 'LT_3X', cn: '<3:1', en: '<3:1' },
              ] as Array<{ id: RrFilter; cn: string; en: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setRrFilter(tab.id)}
                className={`px-2 py-0.5 rounded-md text-[11px] font-medium transition-colors tabular-nums ${
                  rrFilter === tab.id
                    ? 'bg-white text-[#0066CC] shadow-2xs font-semibold'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                {isCn ? tab.cn : tab.en}
              </button>
            ))}
          </div>
        </div>

        {/* Search + Sort + Expand Toggle */}
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={isCn ? '搜索归档代码/名称…' : 'Filter archive…'}
            className="w-36 sm:w-44 rounded-lg bg-[#F5F5F7] border border-[#E5E5EA] px-2.5 py-1 text-[11.5px] text-[#1D1D1F] placeholder:text-[#86868B] focus:outline-none focus:ring-1 focus:ring-[#0066CC] focus:bg-white"
          />
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
            className="rounded-lg bg-[#F5F5F7] border border-[#E5E5EA] px-2 py-1 text-[11.5px] text-[#1D1D1F] focus:outline-none focus:ring-1 focus:ring-[#0066CC]"
          >
            <option value="RECENT">{isCn ? '按最近分析' : 'Most Recent'}</option>
            <option value="RR_DESC">{isCn ? '按盈亏比 ↓' : 'Highest R/R'}</option>
            <option value="TICKER_ASC">{isCn ? '按代码 A-Z' : 'Ticker A-Z'}</option>
          </select>
          {hasMore && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              className="px-2.5 py-1 rounded-lg text-[11.5px] font-semibold bg-[#EBF3FE] text-[#0066CC] hover:bg-[#DCEAFE] transition-colors"
            >
              {expanded
                ? isCn
                  ? '收起列表 ▲'
                  : 'Collapse ▲'
                : isCn
                  ? `展开全部 (${filtered.length}) ▼`
                  : `Show All (${filtered.length}) ▼`}
            </button>
          )}
        </div>
      </div>

      {/* Table Body */}
      {filtered.length === 0 ? (
        <div className="px-4 py-6 text-center text-[12px] text-[#86868B]">
          {isCn ? '当前筛选条件下暂无已归档标的' : 'No archived tickers match this filter'}
        </div>
      ) : (
        <div className={expanded ? 'max-h-[440px] overflow-y-auto' : 'overflow-x-auto'}>
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 bg-[#F9F9FB] border-b border-[#EFEFF4] text-[10.5px] font-semibold text-[#86868B] uppercase tracking-wider">
              <tr>
                <th className="py-2 px-4">{isCn ? '标的' : 'Ticker'}</th>
                <th className="py-2 px-3">{isCn ? '快照日期' : 'Date'}</th>
                <th className="py-2 px-3 text-right">{isCn ? '快照价' : 'Price'}</th>
                <th className="py-2 px-3 text-right">{isCn ? '基准盈亏比' : 'R/R'}</th>
                <th className="py-2 px-3 text-right">{isCn ? '5:1 击球价' : '5x Strike'}</th>
                <th className="py-2 px-3">{isCn ? '状态标注' : 'Status'}</th>
                <th className="py-2 px-4 text-right">{isCn ? '操作' : 'Action'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F2F2F7] text-[12px]">
              {visibleItems.map((item) => {
                const m = item.market ?? detectTickerMarket(item.ticker);
                const sym = item.currencySymbol ?? getCurrencySymbolForMarket(m);
                const mTag = MARKET_TAG[m];
                const isCurrent = activeTicker.toUpperCase() === item.ticker.toUpperCase();
                return (
                  <tr
                    key={item.id}
                    onClick={() => onSelectTicker(item.ticker)}
                    className={`cursor-pointer transition-colors ${
                      isCurrent ? 'bg-[#EBF3FE]/70' : 'hover:bg-[#F5F5F7]/80'
                    }`}
                  >
                    <td className="py-2 px-4">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold border shrink-0 ${mTag.cls}`}
                        >
                          {isCn ? mTag.labelCn : mTag.labelEn}
                        </span>
                        <span className="font-mono font-semibold text-[#1D1D1F] shrink-0">
                          {item.ticker}
                        </span>
                        <span className="text-[11.5px] text-[#6E6E73] truncate max-w-[180px]">
                          {item.companyName}
                        </span>
                      </div>
                    </td>
                    <td className="py-2 px-3 tabular-nums text-[#6E6E73] whitespace-nowrap">
                      <span>{item.snapshotDate}</span>
                      {item.totalSnapshotsForTicker > 1 && (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[#F5F5F7] text-[10px] font-medium text-[#6E6E73]">
                          {item.totalSnapshotsForTicker}份
                        </span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums font-medium text-[#1D1D1F] whitespace-nowrap">
                      {formatMarketPrice(item.priceAtSnapshotUsd, sym)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap">
                      {item.riskRewardAtSnapshot !== null ? (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            item.riskRewardAtSnapshot >= 5
                              ? 'bg-[#E8F5EE] text-[#0E9F6E]'
                              : item.riskRewardAtSnapshot >= 3
                                ? 'bg-[#FEF3C7] text-[#B45309]'
                                : 'bg-[#F5F5F7] text-[#6E6E73]'
                          }`}
                        >
                          {item.riskRewardAtSnapshot.toFixed(1)} : 1
                        </span>
                      ) : (
                        <span className="text-[#86868B]">—</span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums text-[#0066CC] font-medium whitespace-nowrap">
                      {formatMarketPrice(item.strikePrice5xAtSnapshotUsd, sym)}
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        {item.isFragileAtSnapshot && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#FDECEC] text-[#D93025]">
                            {isCn ? '财务脆弱' : 'Fragile'}
                          </span>
                        )}
                        {m === 'US' && item.holdersCount > 0 && (
                          <span className="text-[11px] text-[#6E6E73] tabular-nums">
                            {item.holdersCount} 家机构
                          </span>
                        )}
                        {m !== 'US' && !item.isFragileAtSnapshot && (
                          <span className="text-[11px] text-[#86868B]">
                            {m === 'CN' ? 'A股量化' : '港股量化'}
                          </span>
                        )}
                      </div>
                    </td>
                    <td
                      className="py-2 px-4 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectTicker(item.ticker)}
                          className="text-[11px] font-semibold text-[#0066CC] hover:underline"
                        >
                          {isCn ? '查看' : 'Open'}
                        </button>
                        {onDeleteSnapshot && (
                          <button
                            type="button"
                            onClick={() => onDeleteSnapshot(item.ticker, item.snapshotDate)}
                            className="text-[11px] text-[#86868B] hover:text-[#D93025]"
                            title={isCn ? '删除该日快照' : 'Delete snapshot'}
                          >
                            {isCn ? '删除' : 'Del'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Bottom expand footer when collapsed and more items exist */}
      {!expanded && hasMore && (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="w-full py-2 text-[11.5px] font-medium text-[#0066CC] bg-[#F9F9FB] hover:bg-[#EBF3FE]/60 border-t border-[#F0F0F5] transition-colors"
        >
          {isCn
            ? `还有 ${filtered.length - COLLAPSED_LIMIT} 只已归档股票，点击展开全部 ${filtered.length} 只 ▼`
            : `Show all ${filtered.length} archived tickers (${filtered.length - COLLAPSED_LIMIT} more) ▼`}
        </button>
      )}
    </section>
  );
};
