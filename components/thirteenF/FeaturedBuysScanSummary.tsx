import React, { useMemo, useState } from 'react';
import type { Language } from '../../types.ts';
import type {
  FeaturedScanItem,
  FeaturedScanResponse,
} from '../../types/quantAsymmetry.ts';
import { formatSignedPct, formatUsdPrice } from './replicabilityUi.tsx';

export interface BatchScanProgress {
  done: number;
  total: number;
  currentTickers: string[];
  modeLabel: string;
}

interface FeaturedBuysScanSummaryProps {
  language: Language;
  data: FeaturedScanResponse | null;
  scanning: boolean;
  progress?: BatchScanProgress | null;
  error: string | null;
  activeTicker: string;
  missingInstitutions?: Array<{ cik: string; name: string }>;
  onSelectTicker: (ticker: string) => void;
  onRescan: () => void;
  onScanMissing?: () => void;
  onCancelScan?: () => void;
}

type GroupTab = 'GE_5X' | 'BETWEEN_3X_5X' | 'BETWEEN_1X_3X' | 'LT_3X';

export const FeaturedBuysScanSummary: React.FC<FeaturedBuysScanSummaryProps> = ({
  language,
  data,
  scanning,
  progress = null,
  error,
  activeTicker,
  missingInstitutions = [],
  onSelectTicker,
  onRescan,
  onScanMissing,
  onCancelScan,
}) => {
  const isCn = language === 'cn';
  const [collapsed, setCollapsed] = useState(true);
  const [activeTab, setActiveTab] = useState<GroupTab>('GE_5X');

  // Multi-dimensional filters
  const [searchText, setSearchText] = useState('');
  const [selectedInstitution, setSelectedInstitution] = useState<string>('ALL');
  const [minTotalBuyers, setMinTotalBuyers] = useState<number>(0);
  const [minNewCount, setMinNewCount] = useState<number>(0);
  const [minAddCount, setMinAddCount] = useState<number>(0);
  const [minWeightPct, setMinWeightPct] = useState<number>(0);
  const [hideFragile, setHideFragile] = useState<boolean>(false);

  const progressPct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.done / progress.total) * 100))
      : 0;

  // Build sorted list of all institutions appearing across the scan results
  const institutionOptions = useMemo(() => {
    if (!data) return [];
    const counts = new Map<string, number>();
    const allItems = [
      ...data.groups.ge5x,
      ...data.groups.between3x5x,
      ...data.groups.between1x3x,
      ...data.groups.lt1x,
    ];
    for (const item of allItems) {
      for (const buyer of item.featuredBuyers) {
        counts.set(buyer.institutionName, (counts.get(buyer.institutionName) ?? 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], 'en', { sensitivity: 'base' }))
      .map(([name, count]) => ({ name, count }));
  }, [data]);

  const hasActiveFilter =
    searchText.trim().length > 0 ||
    selectedInstitution !== 'ALL' ||
    minTotalBuyers > 0 ||
    minNewCount > 0 ||
    minAddCount > 0 ||
    minWeightPct > 0 ||
    hideFragile;

  const resetFilters = () => {
    setSearchText('');
    setSelectedInstitution('ALL');
    setMinTotalBuyers(0);
    setMinNewCount(0);
    setMinAddCount(0);
    setMinWeightPct(0);
    setHideFragile(false);
  };

  const filteredGroups = useMemo(() => {
    if (!data) {
      return {
        ge5x: [] as FeaturedScanItem[],
        between3x5x: [] as FeaturedScanItem[],
        between1x3x: [] as FeaturedScanItem[],
        lt3x: [] as FeaturedScanItem[],
      };
    }

    const q = searchText.trim().toLowerCase();
    const matches = (item: FeaturedScanItem): boolean => {
      if (hideFragile && item.isFragile) return false;
      if (minTotalBuyers > 0 && item.featuredBuyers.length < minTotalBuyers) return false;
      if (minNewCount > 0 && item.newCount < minNewCount) return false;
      if (minAddCount > 0 && item.addCount < minAddCount) return false;
      if (minWeightPct > 0 && item.maxBuyerWeightPct < minWeightPct) return false;
      if (
        selectedInstitution !== 'ALL' &&
        !item.featuredBuyers.some((b) => b.institutionName === selectedInstitution)
      ) {
        return false;
      }
      if (q) {
        const hitTicker = item.ticker.toLowerCase().includes(q);
        const hitCompany = item.companyName.toLowerCase().includes(q);
        const hitBuyer = item.featuredBuyers.some((b) =>
          b.institutionName.toLowerCase().includes(q)
        );
        if (!hitTicker && !hitCompany && !hitBuyer) return false;
      }
      return true;
    };

    const ge5x = data.groups.ge5x.filter(matches);
    const between3x5x = data.groups.between3x5x.filter(matches);
    const between1x3x = data.groups.between1x3x.filter(matches);
    const lt1x = data.groups.lt1x.filter(matches);
    return {
      ge5x,
      between3x5x,
      between1x3x,
      lt3x: [...between1x3x, ...lt1x],
    };
  }, [
    data,
    searchText,
    selectedInstitution,
    minTotalBuyers,
    minNewCount,
    minAddCount,
    minWeightPct,
    hideFragile,
  ]);

  if (!data && !scanning && !error) return null;

  if (scanning && !data) {
    return (
      <section className="rounded-2xl ta-surface border border-[#0066CC]/30 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 text-[13.5px] font-semibold text-[#0066CC]">
            <svg
              className="w-4 h-4 animate-spin"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
            >
              <path d="M21 12a9 9 0 1 1-9-9" />
            </svg>
            <span>
              {progress
                ? `${progress.modeLabel}：${progress.done} / ${progress.total} (${progressPct}%)`
                : isCn
                  ? '正在汇总机构最新一季建仓/增仓名单…'
                  : 'Collecting latest quarter NEW/ADD candidates…'}
            </span>
          </div>
          {onCancelScan && (
            <button
              type="button"
              onClick={onCancelScan}
              className="px-3 py-1 rounded-full text-[11.5px] font-medium bg-white border border-[#D2D2D7] text-[#D93025] hover:bg-[#FDECEC]"
            >
              {isCn ? '停止扫描' : 'Stop'}
            </button>
          )}
        </div>
        {progress && progress.total > 0 && (
          <div className="space-y-1.5">
            <div className="w-full h-2 rounded-full bg-[#E5E5EA] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#0066CC] transition-all duration-300"
                style={{ width: `${Math.max(3, progressPct)}%` }}
              />
            </div>
            {progress.currentTickers.length > 0 && (
              <div className="text-[11px] text-[#6E6E73] font-mono">
                {isCn ? '正在分析：' : 'Evaluating: '}
                {progress.currentTickers.join(', ')}
              </div>
            )}
          </div>
        )}
      </section>
    );
  }

  if (error && !data) {
    return (
      <section className="rounded-2xl bg-[#FDECEC] border border-[#D93025]/25 p-4 text-[13px] text-[#D93025]">
        {error}
      </section>
    );
  }

  if (!data) return null;

  const tabItems: Record<GroupTab, FeaturedScanItem[]> = {
    GE_5X: filteredGroups.ge5x,
    BETWEEN_3X_5X: filteredGroups.between3x5x,
    BETWEEN_1X_3X: filteredGroups.between1x3x,
    LT_3X: filteredGroups.lt3x,
  };

  const currentRows = tabItems[activeTab];

  return (
    <section className="rounded-2xl ta-surface border border-[#E5E5EA] p-5 space-y-4 shadow-[0_1px_4px_rgba(0,0,0,0.03)]">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[16px] font-semibold text-[#1D1D1F]">
              {isCn
                ? `机构最新季建仓/增仓 · 盈亏比扫描汇总 (${data.quarter})`
                : `Institutions NEW/ADD Scan (${data.quarter})`}
            </h3>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#EBF3FE] text-[#0066CC] tabular-nums">
              {isCn
                ? `${data.featuredInstitutionCount} 家机构 · ${data.scannedCount}/${data.totalCandidatesFound} 只标的`
                : `${data.featuredInstitutionCount} Funds · ${data.scannedCount} Tickers`}
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-[#E8F5EE] text-[#065F46]">
              {isCn ? '已持久化至数据库' : 'Saved in DB'}
            </span>
          </div>
          <p className="text-[11.5px] text-[#6E6E73] mt-1 tabular-nums">
            {isCn ? '扫描时间：' : 'Scanned: '}
            {new Date(data.scannedAt).toLocaleString()}
            {isCn
              ? ' · 点击任意标的即可在下方展开完整机构分析与上下行细节'
              : ' · Click any ticker to inspect below'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onRescan}
            disabled={scanning}
            className="inline-flex items-center gap-1.5 rounded-full bg-white hover:bg-[#F5F5F7] text-[#1D1D1F] border border-[#D2D2D7] px-3 py-1.5 text-[12px] font-medium transition-colors disabled:opacity-50"
          >
            <svg
              className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
              <path d="M21 3v5h-5" />
            </svg>
            <span>
              {scanning ? (isCn ? '扫描中...' : 'Scanning...') : isCn ? '重新扫描' : 'Rescan'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className={`rounded-full px-3 py-1.5 text-[12px] font-semibold transition-colors ${
              collapsed
                ? 'bg-[#EBF3FE] hover:bg-[#DCEAFE] text-[#0066CC]'
                : 'bg-[#F5F5F7] hover:bg-[#E8E8ED] text-[#6E6E73]'
            }`}
          >
            {collapsed ? (isCn ? '展开汇总' : 'Expand') : isCn ? '收起' : 'Collapse'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-[#FDECEC] border border-[#D93025]/25 px-3 py-2 text-[12px] text-[#D93025]">
          {error}
        </div>
      )}

      {/* Newly added institutions not yet merged into the saved snapshot */}
      {!scanning && missingInstitutions.length > 0 && onScanMissing && (
        <div className="rounded-xl bg-[#FEF3C7]/80 border border-[#F59E0B]/40 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#92400E]">
          <div className="min-w-0">
            <span className="font-semibold">
              {isCn
                ? `检测到 ${missingInstitutions.length} 家新增机构尚未纳入当前汇总：`
                : `${missingInstitutions.length} newly added institution(s) not yet in this summary: `}
            </span>
            <span className="truncate">
              {missingInstitutions
                .slice(0, 4)
                .map((i) => i.name)
                .join('、')}
              {missingInstitutions.length > 4
                ? isCn
                  ? ` 等 ${missingInstitutions.length} 家`
                  : ` +${missingInstitutions.length - 4} more`
                : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={onScanMissing}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#1D1D1F] hover:bg-[#0066CC] text-white text-[11.5px] font-semibold transition-colors shrink-0"
          >
            <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
              <path d="M12 5v14M5 12h14" />
            </svg>
            <span>{isCn ? '增量补扫并合并' : 'Incremental Sync'}</span>
          </button>
        </div>
      )}

      {/* Live Compact Progress Display while chunked scan is running */}
      {scanning && progress && progress.total > 0 && (
        <div className="rounded-xl bg-[#EBF3FE]/70 border border-[#0066CC]/25 px-3.5 py-2.5 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
            <div className="flex items-center gap-2 font-semibold text-[#0066CC] tabular-nums">
              <svg
                className="w-3.5 h-3.5 animate-spin"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
              >
                <path d="M21 12a9 9 0 1 1-9-9" />
              </svg>
              <span>
                {progress.modeLabel}：{progress.done} / {progress.total} ({progressPct}%)
              </span>
              {progress.currentTickers.length > 0 && (
                <span className="font-mono font-normal text-[11px] text-[#48484A]">
                  · {progress.currentTickers.slice(0, 5).join(', ')}
                </span>
              )}
            </div>
            {onCancelScan && (
              <button
                type="button"
                onClick={onCancelScan}
                className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white border border-[#D2D2D7] text-[#D93025] hover:bg-[#FDECEC]"
              >
                {isCn ? '停止并保存已扫结果' : 'Stop & Save'}
              </button>
            )}
          </div>
          <div className="w-full h-1.5 rounded-full bg-white/90 overflow-hidden">
            <div
              className="h-full rounded-full bg-[#0066CC] transition-all duration-300"
              style={{ width: `${Math.max(2, progressPct)}%` }}
            />
          </div>
        </div>
      )}

      {/* Multi-Dimensional Filter Bar */}
      {!collapsed && (
        <div className="rounded-xl bg-[#F5F5F7]/85 border border-[#E5E5EA] p-3 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {/* Keyword search (ticker / company / institution name) */}
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder={
                isCn ? '搜索代码 / 公司 / 机构名…' : 'Filter ticker / company / fund…'
              }
              className="w-48 sm:w-52 rounded-lg border border-[#D2D2D7] bg-white px-2.5 py-1.5 text-[12px] text-[#1D1D1F] placeholder:text-[#86868B] focus:border-[#0066CC] focus:outline-none"
            />

            {/* Specific Institution Dropdown */}
            <select
              value={selectedInstitution}
              onChange={(e) => setSelectedInstitution(e.target.value)}
              className="max-w-[240px] rounded-lg border border-[#D2D2D7] bg-white px-2.5 py-1.5 text-[12px] text-[#1D1D1F] focus:border-[#0066CC] focus:outline-none"
              title={isCn ? '按指定机构筛选' : 'Filter by institution'}
            >
              <option value="ALL">
                {isCn
                  ? `全部买入机构 (${institutionOptions.length}家)`
                  : `All Institutions (${institutionOptions.length})`}
              </option>
              {institutionOptions.map((opt) => (
                <option key={opt.name} value={opt.name}>
                  {opt.name} ({opt.count})
                </option>
              ))}
            </select>

            {/* Min total buyers (NEW + ADD) */}
            <select
              value={minTotalBuyers}
              onChange={(e) => setMinTotalBuyers(Number(e.target.value))}
              className="rounded-lg border border-[#D2D2D7] bg-white px-2.5 py-1.5 text-[12px] text-[#1D1D1F] focus:border-[#0066CC] focus:outline-none"
            >
              <option value={0}>{isCn ? '买入机构数：不限' : 'Buyers: Any'}</option>
              <option value={2}>{isCn ? '买入机构 ≥ 2 家' : 'Buyers ≥ 2'}</option>
              <option value={3}>{isCn ? '买入机构 ≥ 3 家' : 'Buyers ≥ 3'}</option>
              <option value={5}>{isCn ? '买入机构 ≥ 5 家' : 'Buyers ≥ 5'}</option>
              <option value={8}>{isCn ? '买入机构 ≥ 8 家' : 'Buyers ≥ 8'}</option>
            </select>

            {/* Min NEW count */}
            <select
              value={minNewCount}
              onChange={(e) => setMinNewCount(Number(e.target.value))}
              className="rounded-lg border border-[#D2D2D7] bg-white px-2.5 py-1.5 text-[12px] text-[#1D1D1F] focus:border-[#0066CC] focus:outline-none"
            >
              <option value={0}>{isCn ? '建仓数：不限' : 'NEW: Any'}</option>
              <option value={1}>{isCn ? '建仓机构 ≥ 1 家' : 'NEW ≥ 1'}</option>
              <option value={2}>{isCn ? '建仓机构 ≥ 2 家' : 'NEW ≥ 2'}</option>
              <option value={3}>{isCn ? '建仓机构 ≥ 3 家' : 'NEW ≥ 3'}</option>
            </select>

            {/* Min ADD count */}
            <select
              value={minAddCount}
              onChange={(e) => setMinAddCount(Number(e.target.value))}
              className="rounded-lg border border-[#D2D2D7] bg-white px-2.5 py-1.5 text-[12px] text-[#1D1D1F] focus:border-[#0066CC] focus:outline-none"
            >
              <option value={0}>{isCn ? '增仓数：不限' : 'ADD: Any'}</option>
              <option value={1}>{isCn ? '增仓机构 ≥ 1 家' : 'ADD ≥ 1'}</option>
              <option value={2}>{isCn ? '增仓机构 ≥ 2 家' : 'ADD ≥ 2'}</option>
              <option value={3}>{isCn ? '增仓机构 ≥ 3 家' : 'ADD ≥ 3'}</option>
              <option value={5}>{isCn ? '增仓机构 ≥ 5 家' : 'ADD ≥ 5'}</option>
            </select>

            {/* Min portfolio weight */}
            <select
              value={minWeightPct}
              onChange={(e) => setMinWeightPct(Number(e.target.value))}
              className="rounded-lg border border-[#D2D2D7] bg-white px-2.5 py-1.5 text-[12px] text-[#1D1D1F] focus:border-[#0066CC] focus:outline-none"
            >
              <option value={0}>{isCn ? '最高权重：不限' : 'Max Weight: Any'}</option>
              <option value={1}>{isCn ? '最高权重 ≥ 1%' : 'Weight ≥ 1%'}</option>
              <option value={3}>{isCn ? '最高权重 ≥ 3%' : 'Weight ≥ 3%'}</option>
              <option value={5}>{isCn ? '最高权重 ≥ 5%' : 'Weight ≥ 5%'}</option>
            </select>

            {/* Exclude fragile toggle */}
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#D2D2D7] bg-white text-[12px] text-[#1D1D1F] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={hideFragile}
                onChange={(e) => setHideFragile(e.target.checked)}
                className="rounded border-[#D2D2D7] text-[#0066CC] focus:ring-[#0066CC]"
              />
              <span>{isCn ? '仅看财务排雷通过' : 'Solid Financials Only'}</span>
            </label>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetFilters}
                className="px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium text-[#0066CC] hover:bg-[#EBF3FE] transition-colors"
              >
                {isCn ? '重置筛选' : 'Reset'}
              </button>
            )}
          </div>
        </div>
      )}

      {/* 4 Summary Bucket Cards (dynamically reflect active filters) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {(
          [
            {
              id: 'GE_5X' as const,
              titleCn: '达到 5:1 以上（击球区）',
              titleEn: '≥ 5:1 Strike Zone',
              count: filteredGroups.ge5x.length,
              rawCount: data.counts.ge5x,
              accent: 'text-[#0E9F6E]',
              activeRing: 'border-[#0E9F6E] bg-[#E8F5EE]/55',
            },
            {
              id: 'BETWEEN_3X_5X' as const,
              titleCn: '3:1 ～ 5:1（接近击球）',
              titleEn: '3:1 – 5:1 Near Strike',
              count: filteredGroups.between3x5x.length,
              rawCount: data.counts.between3x5x,
              accent: 'text-[#0066CC]',
              activeRing: 'border-[#0066CC] bg-[#EBF3FE]/65',
            },
            {
              id: 'BETWEEN_1X_3X' as const,
              titleCn: '1:1 ～ 3:1（观察等待）',
              titleEn: '1:1 – 3:1 Watch',
              count: filteredGroups.between1x3x.length,
              rawCount: data.counts.between1x3x,
              accent: 'text-[#B45309]',
              activeRing: 'border-[#F59E0B] bg-[#FEF3C7]/55',
            },
            {
              id: 'LT_3X' as const,
              titleCn: '小于 3:1 全部（含<1:1）',
              titleEn: '< 3:1 All',
              count: filteredGroups.lt3x.length,
              rawCount: data.counts.lt3x,
              accent: 'text-[#48484A]',
              activeRing: 'border-[#1D1D1F] bg-[#F5F5F7]',
            },
          ] as const
        ).map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                setCollapsed(false);
              }}
              className={`text-left rounded-xl p-3 border transition-all ${
                isActive
                  ? `${tab.activeRing} shadow-xs`
                  : 'bg-white border-[#E5E5EA] hover:border-[#C7C7CC]'
              }`}
            >
              <div className="text-[11px] font-medium text-[#6E6E73]">
                {isCn ? tab.titleCn : tab.titleEn}
              </div>
              <div className={`text-[22px] font-bold tabular-nums mt-0.5 ${tab.accent}`}>
                {tab.count}
                <span className="text-[11px] font-normal text-[#86868B] ml-1">
                  {hasActiveFilter ? `/ ${tab.rawCount}` : isCn ? '只' : ''}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Grouped Results Table */}
      {!collapsed && (
        <div className="rounded-xl border border-[#E5E5EA] bg-white overflow-hidden">
          {currentRows.length === 0 ? (
            <div className="py-8 text-center text-[12.5px] text-[#86868B]">
              {hasActiveFilter
                ? isCn
                  ? '当前筛选条件下该分组无匹配标的，可放宽机构数或权重条件'
                  : 'No tickers match the current filters in this group'
                : isCn
                  ? '该盈亏比分组下暂无标的'
                  : 'No tickers in this R/R group'}
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
              <table className="w-full text-left border-collapse text-[12px]">
                <thead className="sticky top-0 bg-[#F5F5F7] text-[#6E6E73] text-[11px] border-b border-[#E5E5EA] z-10">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">{isCn ? '标的' : 'Ticker'}</th>
                    <th className="py-2.5 px-3 font-semibold">
                      {isCn ? '机构动作（建/增仓）' : 'Buyers (NEW/ADD)'}
                    </th>
                    <th className="py-2.5 px-3 font-semibold text-right">
                      {isCn ? '现价 / 5:1击球价' : 'Price / 5x Strike'}
                    </th>
                    <th className="py-2.5 px-3 font-semibold text-right">
                      {isCn ? '3年上行 / 有效下行' : 'Upside / Downside'}
                    </th>
                    <th className="py-2.5 px-3 font-semibold text-right">
                      {isCn ? '盈亏比' : 'R/R'}
                    </th>
                    <th className="py-2.5 px-3 font-semibold text-right">
                      {isCn ? '建议仓位(2%)' : 'Max Pos'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0F0F5]">
                  {currentRows.map((row) => {
                    const isSelected = activeTicker.toUpperCase() === row.ticker.toUpperCase();
                    return (
                      <tr
                        key={row.ticker}
                        onClick={() => onSelectTicker(row.ticker)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-[#EBF3FE]/70' : 'hover:bg-[#F5F5F7]/70'
                        }`}
                      >
                        <td className="py-2.5 px-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-bold text-[#1D1D1F]">
                              {row.ticker}
                            </span>
                            {row.isFragile && (
                              <span
                                title={row.fragilitySummaryCn}
                                className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#FDECEC] text-[#D93025]"
                              >
                                ⚠ 脆弱
                              </span>
                            )}
                            {row.isFinancialModel && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#EBF3FE] text-[#0066CC]">
                                金融
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#6E6E73] truncate max-w-[170px]">
                            {row.companyName}
                          </div>
                        </td>

                        <td className="py-2.5 px-3">
                          <div className="flex flex-wrap items-center gap-1 max-w-[280px]">
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#F5F5F7] text-[#48484A] tabular-nums">
                              {row.featuredBuyers.length}家
                              {row.newCount > 0 ? `(${row.newCount}建` : '('}
                              {row.newCount > 0 && row.addCount > 0 ? '/' : ''}
                              {row.addCount > 0 ? `${row.addCount}增)` : ')'}
                            </span>
                            {row.featuredBuyers.slice(0, 3).map((b) => (
                              <span
                                key={`${row.ticker}-${b.cik}`}
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] font-medium ${
                                  b.action === 'NEW'
                                    ? 'bg-[#E8F5EE] text-[#065F46]'
                                    : 'bg-[#EBF3FE] text-[#0066CC]'
                                }`}
                              >
                                <span className="truncate max-w-[110px]">{b.institutionName}</span>
                                <span>{b.action === 'NEW' ? '建仓' : '增仓'}</span>
                                <span className="tabular-nums">{b.weightPct.toFixed(1)}%</span>
                              </span>
                            ))}
                            {row.featuredBuyers.length > 3 && (
                              <span className="text-[10.5px] text-[#86868B]">
                                +{row.featuredBuyers.length - 3}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                          <div className="font-semibold text-[#1D1D1F]">
                            {formatUsdPrice(row.currentPriceUsd)}
                          </div>
                          <div className="text-[10.5px] text-[#0066CC]">
                            P* {formatUsdPrice(row.strikePrice5xUsd)}
                          </div>
                        </td>

                        <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                          {row.status === 'READY' ? (
                            <>
                              <span className="font-semibold text-[#0E9F6E]">
                                {formatSignedPct(row.baseUpsidePct)}
                              </span>
                              <span className="text-[#D2D2D7] mx-1">/</span>
                              <span className="text-[#D93025]">
                                -{row.effectiveDownsidePct?.toFixed(0)}%
                              </span>
                            </>
                          ) : (
                            <span className="text-[11px] text-[#86868B]">
                              {isCn ? '数据不足' : 'N/A'}
                            </span>
                          )}
                        </td>

                        <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                          {row.riskRewardRatio !== null ? (
                            <span
                              className={`inline-block px-2 py-0.5 rounded-full text-[11.5px] font-bold ${
                                row.riskRewardRatio >= 5
                                  ? 'bg-[#E8F5EE] text-[#0E9F6E]'
                                  : row.riskRewardRatio >= 3
                                    ? 'bg-[#EBF3FE] text-[#0066CC]'
                                    : row.riskRewardRatio >= 1
                                      ? 'bg-[#FEF3C7] text-[#B45309]'
                                      : 'bg-[#F5F5F7] text-[#6E6E73]'
                              }`}
                            >
                              {row.riskRewardRatio.toFixed(1)} : 1
                            </span>
                          ) : (
                            <span className="text-[#86868B]">—</span>
                          )}
                        </td>

                        <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap text-[#48484A]">
                          {row.suggestedMaxPositionPct !== null
                            ? `≤ ${row.suggestedMaxPositionPct.toFixed(1)}%`
                            : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
