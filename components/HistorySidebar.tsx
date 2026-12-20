
import React, { useEffect, useMemo, useState } from 'react';
import { AnalysisState, Language } from '../types.ts';
import type { ComparisonSessionSummary } from '../types/compare.ts';
import { getUIText } from '../constants.ts';
import { getFollowUpEligibleCompanies } from '../utils/followUpHelpers.ts';
import {
  buildTickerHistoryGroups,
  truncateConclusion,
} from '../utils/analysisTimeline.ts';
import { formatCompareSessionDate, formatCompareSessionLabel } from '../utils/compareSessionLabel.ts';
import {
  compareSessionMatchesSearch,
  filterTickerHistoryGroups,
  normalizeHistorySearchQuery,
  reportMatchesSearch,
} from '../utils/historySearch.ts';
import { SearchIcon, TrashIcon } from './icons.tsx';

interface HistorySidebarProps {
  isOpen: boolean;
  onClose: () => void;
  history: AnalysisState[];
  isLoading?: boolean;
  isLoadingMore?: boolean;
  historyLoadedCount?: number;
  historyTotalCount?: number | null;
  historyHasMore?: boolean;
  historyError?: string | null;
  onRefreshHistory?: () => void;
  onLoad: (id: string) => void;
  onFollowUpAll: (id: string) => void;
  onDelete: (id: string) => void;
  onClearAll: () => void;
  currentLanguage: Language;
  activeReportId?: string;
  loadingReportId?: string | null;
  compareSessions?: ComparisonSessionSummary[];
  isLoadingCompareSessions?: boolean;
  compareSessionsError?: string | null;
  activeCompareRunId?: string;
  onRefreshCompareSessions?: () => void;
  onOpenCompareRun: (runId: string) => void;
  onOpenNewCompare: () => void;
  openToComparisons?: boolean;
  onOpenToComparisonsHandled?: () => void;
}

export const HistorySidebar: React.FC<HistorySidebarProps> = ({
  isOpen,
  onClose,
  history,
  isLoading = false,
  isLoadingMore = false,
  historyLoadedCount = 0,
  historyTotalCount = null,
  historyHasMore = false,
  historyError = null,
  onRefreshHistory,
  onLoad,
  onFollowUpAll,
  onDelete,
  onClearAll,
  currentLanguage,
  activeReportId,
  loadingReportId = null,
  compareSessions = [],
  isLoadingCompareSessions = false,
  compareSessionsError = null,
  activeCompareRunId,
  onRefreshCompareSessions,
  onOpenCompareRun,
  onOpenNewCompare,
  openToComparisons = false,
  onOpenToComparisonsHandled,
}) => {
  const uiText = getUIText(currentLanguage);
  const [sidebarTab, setSidebarTab] = useState<'reports' | 'comparisons'>('reports');
  const [viewMode, setViewMode] = useState<'grouped' | 'flat'>('flat');
  const [expandedTickers, setExpandedTickers] = useState<Record<string, boolean>>({});
  const [reportSearchQuery, setReportSearchQuery] = useState('');
  const [compareSearchQuery, setCompareSearchQuery] = useState('');

  useEffect(() => {
    if (isOpen && openToComparisons) {
      setSidebarTab('comparisons');
      onOpenToComparisonsHandled?.();
    }
  }, [isOpen, openToComparisons, onOpenToComparisonsHandled]);

  const tickerGroups = useMemo(
    () => buildTickerHistoryGroups(history, currentLanguage),
    [history, currentLanguage]
  );

  const isReportSearchActive = normalizeHistorySearchQuery(reportSearchQuery).length > 0;
  const isCompareSearchActive = normalizeHistorySearchQuery(compareSearchQuery).length > 0;

  const filteredHistory = useMemo(
    () =>
      isReportSearchActive
        ? history.filter(item => reportMatchesSearch(item, reportSearchQuery))
        : history,
    [history, reportSearchQuery, isReportSearchActive]
  );

  const filteredTickerGroups = useMemo(
    () =>
      isReportSearchActive
        ? filterTickerHistoryGroups(tickerGroups, reportSearchQuery)
        : tickerGroups,
    [tickerGroups, reportSearchQuery, isReportSearchActive]
  );

  const filteredCompareSessions = useMemo(
    () =>
      isCompareSearchActive
        ? compareSessions.filter(session => compareSessionMatchesSearch(session, compareSearchQuery))
        : compareSessions,
    [compareSessions, compareSearchQuery, isCompareSearchActive]
  );

  const reportCountLabel = useMemo(() => {
    const loaded = historyLoadedCount || history.length;
    const total = historyTotalCount ?? loaded;
    const base = uiText.historyReportCount
      .replace('{loaded}', String(loaded))
      .replace('{total}', String(total));
    if (!isReportSearchActive) return base;
    const matchCount =
      viewMode === 'grouped'
        ? filteredTickerGroups.reduce((sum, group) => sum + group.entries.length, 0)
        : filteredHistory.length;
    return currentLanguage === 'cn'
      ? `匹配 ${matchCount} 条 · ${base}`
      : `${matchCount} matching · ${base}`;
  }, [
    history.length,
    historyLoadedCount,
    historyTotalCount,
    uiText.historyReportCount,
    isReportSearchActive,
    viewMode,
    filteredTickerGroups,
    filteredHistory.length,
    currentLanguage,
  ]);

  useEffect(() => {
    if (viewMode !== 'grouped' || filteredTickerGroups.length === 0) return;
    setExpandedTickers(prev => {
      const next = { ...prev };
      for (const group of filteredTickerGroups) {
        if (isReportSearchActive || next[group.ticker] === undefined) {
          next[group.ticker] = true;
        }
      }
      return next;
    });
  }, [viewMode, filteredTickerGroups, isReportSearchActive]);

  const isExpanded = (ticker: string) => expandedTickers[ticker] ?? false;

  const toggleTicker = (ticker: string) => {
    setExpandedTickers(prev => ({ ...prev, [ticker]: !isExpanded(ticker) }));
  };

  const handleClearAll = () => {
    if (window.confirm('Are you sure you want to delete all history? This cannot be undone.')) {
      onClearAll();
    }
  };

  const renderTimelineEntry = (entry: ReturnType<typeof buildTickerHistoryGroups>[0]['entries'][0]) => {
    const { report, reportId, sequenceLabel, company } = entry;
    const canFollowUp = getFollowUpEligibleCompanies(report).length > 0;
    const isActive = activeReportId === reportId;
    const isLoading = loadingReportId === reportId;
    const conclusion = truncateConclusion(company.finalConclusion?.overall_conclusion, 42);

    return (
      <div
        key={`${entry.ticker}-${reportId}`}
        className={`relative pl-5 pb-3 last:pb-0 ${
          isActive ? 'bg-[#EBF3FF] -mx-2 px-2 rounded-md' : ''
        }`}
      >
        <div className="absolute left-1 top-1.5 h-2 w-2 rounded-full bg-gray-500 ring-2 ring-gray-800" />

        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={`text-[11px] font-bold ${
                  entry.isFollowUp ? 'text-[#B45309]' : 'text-[#0E9F6E]'
                }`}
              >
                {sequenceLabel}
              </span>
              {isActive && (
                <span className="text-[10px] text-[#0066CC]">{uiText.currentReportMarker}</span>
              )}
            </div>
            <p className="text-[11px] text-[#86868B] mt-0.5">
              {new Date(report.timestamp).toLocaleString()}
            </p>
            {conclusion && (
              <p className="text-[11px] text-[#6E6E73] mt-1 line-clamp-2">{conclusion}</p>
            )}
          </div>
          <button
            onClick={() => onDelete(reportId)}
            className="p-1 rounded-full text-[#86868B] hover:bg-red-500/20 hover:text-[#D93025] shrink-0"
            aria-label={uiText.deleteReport}
          >
            <TrashIcon className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="mt-2 flex gap-1.5">
          <button
            onClick={() => onLoad(reportId)}
            disabled={Boolean(loadingReportId)}
            className="flex-1 text-center text-[11px] font-bold py-1 bg-[#0066CC]/80 text-white rounded hover:bg-[#0066CC] disabled:opacity-60 disabled:cursor-wait"
          >
            {isLoading ? (currentLanguage === 'cn' ? '加载中…' : 'Loading…') : uiText.viewThisReport}
          </button>
          {canFollowUp && (
            <button
              onClick={() => onFollowUpAll(reportId)}
              className="flex-1 text-center text-[11px] font-bold py-1 bg-amber-700/80 text-white rounded hover:bg-amber-600"
            >
              {uiText.followUpAll}
            </button>
          )}
        </div>
      </div>
    );
  };

  const renderFlatItem = (item: AnalysisState) => {
    const canFollowUp = getFollowUpEligibleCompanies(item).length > 0;
    const isActive = activeReportId === item.id;
    const isLoading = loadingReportId === item.id;
    const focusName = item.focusCompany?.profile.name || item.query;

    return (
      <div
        key={item.id}
        className={`p-3 border-b border-slate-900/10 hover:bg-slate-200/80 group ${
          isActive ? 'bg-[#EBF3FF]' : ''
        }`}
      >
        <div className="flex justify-between items-start">
          <div>
            <p className="font-semibold text-[#0066CC] text-sm truncate max-w-[180px]">{item.query}</p>
            <p className="text-xs text-[#6E6E73]">{focusName}</p>
            <p className="text-xs text-[#86868B]">{new Date(item.timestamp).toLocaleString()}</p>
            {item.analysisType === 'follow_up' && (
              <p className="text-[10px] text-[#B45309] mt-0.5">{uiText.followUpAnalysis}</p>
            )}
          </div>
          <button
            onClick={() => onDelete(item.id)}
            className="p-1 rounded-full text-[#86868B] hover:bg-red-500/20 hover:text-[#D93025] opacity-0 group-hover:opacity-100 transition-opacity"
            aria-label={uiText.deleteReport}
          >
            <TrashIcon className="w-4 h-4" />
          </button>
        </div>
        <div className="mt-2 flex gap-2">
          <button
            onClick={() => onLoad(item.id)}
            disabled={Boolean(loadingReportId)}
            className="flex-1 text-center text-xs font-bold py-1.5 bg-[#0066CC]/80 text-white rounded-md hover:bg-[#0066CC] disabled:opacity-60 disabled:cursor-wait"
          >
            {isLoading ? (currentLanguage === 'cn' ? '加载中…' : 'Loading…') : uiText.loadReport}
          </button>
          {canFollowUp && (
            <button
              onClick={() => onFollowUpAll(item.id)}
              className="flex-1 text-center text-xs font-bold py-1.5 bg-amber-700/80 text-white rounded-md hover:bg-amber-600"
            >
              {uiText.followUpAll}
            </button>
          )}
        </div>
      </div>
    );
  };

  const renderCompareSession = (session: ComparisonSessionSummary) => {
    const latest = session.latestRun;
    const isActive = Boolean(latest && activeCompareRunId === latest.runId);
    const runCountLabel = uiText.compareSessionRunCount.replace(
      '{count}',
      String(session.runCount)
    );
    const sessionLabel = formatCompareSessionLabel(session, currentLanguage);
    const sessionDate = formatCompareSessionDate(session, currentLanguage);

    return (
      <div
        key={session.id}
        className={`p-3 border-b border-slate-900/10 hover:bg-slate-200/80 ${
          isActive ? 'bg-[#F3EFFE] border-l-2 border-l-purple-400' : ''
        }`}
      >
        <div className="min-w-0">
          <p className="font-semibold text-purple-200 text-sm leading-snug">{sessionLabel}</p>
          <p className="text-xs text-[#86868B] mt-1">
            {sessionDate} · {runCountLabel} · {session.language.toUpperCase()}
          </p>
        </div>
        {latest && (
          <button
            type="button"
            onClick={() => onOpenCompareRun(latest.runId)}
            className="mt-2 w-full text-center text-xs font-bold py-1.5 bg-purple-600/80 text-white rounded-md hover:bg-purple-600"
          >
            {uiText.compareOpenResult}
          </button>
        )}
      </div>
    );
  };

  const renderSearchInput = (
    value: string,
    onChange: (value: string) => void,
    placeholder: string
  ) => (
    <div className="relative">
      <SearchIcon className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#86868B] pointer-events-none" />
      <input
        type="search"
        value={value}
        onChange={event => onChange(event.target.value)}
        placeholder={placeholder}
        className="w-full pl-8 pr-8 py-1.5 text-xs bg-white border border-slate-900/10 rounded-md text-[#1D1D1F] placeholder:text-[#86868B] focus:outline-none focus:border-blue-500/60"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-[#86868B] hover:text-[#3A3A3C] text-sm leading-none"
          aria-label={currentLanguage === 'cn' ? '清除搜索' : 'Clear search'}
        >
          &times;
        </button>
      )}
    </div>
  );

  const renderReportsContent = () => {
    if (isLoading && history.length === 0) {
      return (
        <div className="flex-grow flex items-center justify-center">
          <div className="text-center">
            <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-blue-400 mb-2" />
            <p className="text-[#6E6E73] text-sm">
              {currentLanguage === 'cn' ? '加载历史中...' : 'Loading history...'}
            </p>
          </div>
        </div>
      );
    }

    if (history.length === 0) {
      if (historyError) {
        return (
          <div className="flex-grow flex flex-col items-center justify-center text-center p-4 gap-3">
            <p className="text-[#D93025] text-sm font-medium">{uiText.historyLoadError}</p>
            <p className="text-[#86868B] text-xs">{historyError}</p>
            <p className="text-[#86868B] text-xs">{uiText.historyEmptyAfterError}</p>
            {onRefreshHistory && (
              <button
                onClick={onRefreshHistory}
                className="px-4 py-2 text-sm font-medium rounded-md bg-[#0066CC] hover:bg-[#0052A3] text-white"
              >
                {uiText.historyRetry}
              </button>
            )}
          </div>
        );
      }
      return (
        <div className="flex-grow flex items-center justify-center text-center p-4">
          <p className="text-[#86868B]">{uiText.emptyHistory}</p>
        </div>
      );
    }

    const hasReportSearchResults =
      viewMode === 'grouped' ? filteredTickerGroups.length > 0 : filteredHistory.length > 0;

    if (isReportSearchActive && !hasReportSearchResults) {
      return (
        <div className="flex-grow flex items-center justify-center text-center p-4">
          <p className="text-[#86868B] text-sm">{uiText.historySearchNoResults}</p>
        </div>
      );
    }

    return (
      <>
        {(isLoading || isLoadingMore) && history.length > 0 && (
          <div className="px-4 py-2 text-xs text-[#0066CC]/90 border-b border-slate-900/10 flex items-center gap-2">
            <div className="inline-block animate-spin rounded-full h-3.5 w-3.5 border-b-2 border-blue-400 shrink-0" />
            {currentLanguage === 'cn' ? '正在同步最新历史…' : 'Syncing latest history…'}
          </div>
        )}
        <div className="flex-grow overflow-y-auto">
          {viewMode === 'grouped' ? (
            filteredTickerGroups.map(group => (
              <div key={group.ticker} className="border-b border-slate-900/10">
                <button
                  type="button"
                  onClick={() => toggleTicker(group.ticker)}
                  className="w-full px-4 py-3 flex items-center justify-between hover:bg-slate-200/80 text-left"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[#1D1D1F] text-sm truncate">{group.name}</p>
                    <p className="text-xs text-[#6E6E73]">
                      {group.ticker} · {group.exchange} · {group.entries.length}{' '}
                      {uiText.timelineReports}
                    </p>
                  </div>
                  <span className="text-[#86868B] text-sm shrink-0 ml-2">
                    {isExpanded(group.ticker) ? '▾' : '▸'}
                  </span>
                </button>
                {isExpanded(group.ticker) && (
                  <div className="px-4 pb-3 border-l border-slate-900/10 ml-5 mr-2">
                    {[...group.entries].reverse().map(entry => renderTimelineEntry(entry))}
                  </div>
                )}
              </div>
            ))
          ) : (
            filteredHistory.map(item => renderFlatItem(item))
          )}
          {(isLoadingMore || historyHasMore) && history.length > 0 && (
            <div className="px-4 py-3 text-center border-t border-slate-900/10">
              <div className="inline-block animate-spin rounded-full h-5 w-5 border-b-2 border-blue-400 mb-1" />
              <p className="text-[#6E6E73] text-xs">{uiText.historyLoadingMore}</p>
            </div>
          )}
        </div>
        <div className="p-4 border-t border-slate-900/10">
          <button
            onClick={handleClearAll}
            className="w-full py-2 text-sm font-medium text-[#D93025] bg-[#FDECEB] rounded-md hover:bg-[#FDECEB]"
          >
            {uiText.clearHistory}
          </button>
        </div>
      </>
    );
  };

  const renderComparisonsContent = () => {
    if (isLoadingCompareSessions && compareSessions.length === 0 && !compareSessionsError) {
      return (
        <div className="flex-grow flex items-center justify-center">
          <div className="text-center">
            <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-purple-400 mb-2" />
            <p className="text-[#6E6E73] text-sm">{uiText.compareLoadingSessions}</p>
          </div>
        </div>
      );
    }

    if (compareSessionsError) {
      return (
        <div className="flex-grow flex flex-col items-center justify-center text-center p-4 gap-3">
          <p className="text-[#D93025] text-sm">{compareSessionsError}</p>
          {onRefreshCompareSessions && (
            <button
              type="button"
              onClick={onRefreshCompareSessions}
              className="px-4 py-2 text-sm font-medium rounded-md bg-purple-600 hover:bg-purple-500 text-white"
            >
              {uiText.historyRetry}
            </button>
          )}
        </div>
      );
    }

    if (compareSessions.length === 0) {
      return (
        <div className="flex-grow flex flex-col items-center justify-center text-center p-4 gap-4">
          <p className="text-[#86868B] text-sm">{uiText.compareNoSessions}</p>
          <p className="text-[#86868B] text-xs">{uiText.compareSidebarHint}</p>
          <button
            type="button"
            onClick={onOpenNewCompare}
            className="px-4 py-2 text-sm font-medium rounded-md bg-purple-600 hover:bg-purple-500 text-white"
          >
            {uiText.compareNewCompare}
          </button>
        </div>
      );
    }

    if (isCompareSearchActive && filteredCompareSessions.length === 0) {
      return (
        <div className="flex-grow flex items-center justify-center text-center p-4">
          <p className="text-[#86868B] text-sm">{uiText.compareSearchNoResults}</p>
        </div>
      );
    }

    return (
      <>
        <p className="px-4 py-2 text-xs text-[#86868B] border-b border-slate-900/10">
          {isCompareSearchActive
            ? currentLanguage === 'cn'
              ? `匹配 ${filteredCompareSessions.length} 条对比`
              : `${filteredCompareSessions.length} matching comparison${filteredCompareSessions.length === 1 ? '' : 's'}`
            : uiText.compareSidebarHint}
        </p>
        <div className="flex-grow overflow-y-auto">
          {filteredCompareSessions.map(session => renderCompareSession(session))}
        </div>
        <div className="p-4 border-t border-slate-900/10 space-y-2">
          <button
            type="button"
            onClick={onOpenNewCompare}
            className="w-full py-2 text-sm font-medium text-white bg-purple-600 rounded-md hover:bg-purple-500"
          >
            {uiText.compareNewCompare}
          </button>
          {onRefreshCompareSessions && (
            <button
              type="button"
              onClick={onRefreshCompareSessions}
              className="w-full py-2 text-sm font-medium text-[#3A3A3C] bg-slate-200/80 rounded-md hover:bg-slate-300/70"
            >
              {uiText.historyRetry}
            </button>
          )}
        </div>
      </>
    );
  };

  return (
    <>
      <div
        className={`fixed inset-0 bg-black/60 z-30 transition-opacity ${
          isOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
        onClick={onClose}
      />
      <aside
        className={`fixed top-0 left-0 h-full w-96 max-w-[92vw] bg-[#F5F5F7] shadow-2xl z-40 transform transition-transform ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex flex-col h-full">
          <div className="p-4 border-b border-slate-900/10">
            <div className="flex justify-between items-center">
              <h2 className="text-lg font-semibold text-[#1D1D1F]">{uiText.history}</h2>
              <button
                onClick={onClose}
                className="p-1 rounded-full text-[#6E6E73] hover:bg-slate-200/80 hover:text-[#1D1D1F]"
              >
                &times;
              </button>
            </div>
            <div className="mt-3 inline-flex rounded-md bg-white p-0.5 border border-slate-900/10 text-xs w-full">
              <button
                type="button"
                onClick={() => setSidebarTab('reports')}
                className={`flex-1 px-2.5 py-1.5 rounded font-medium ${
                  sidebarTab === 'reports' ? 'bg-[#0066CC] text-white' : 'text-[#6E6E73]'
                }`}
              >
                {uiText.historyReportsTab}
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab('comparisons')}
                className={`flex-1 px-2.5 py-1.5 rounded font-medium ${
                  sidebarTab === 'comparisons' ? 'bg-purple-600 text-white' : 'text-[#6E6E73]'
                }`}
              >
                {uiText.historyComparisonsTab}
              </button>
            </div>
            {sidebarTab === 'reports' && (
              <div className="mt-2 space-y-2">
                {renderSearchInput(
                  reportSearchQuery,
                  setReportSearchQuery,
                  uiText.historySearchPlaceholder
                )}
                <p className="text-xs text-[#6E6E73]">{reportCountLabel}</p>
                <div className="inline-flex rounded-md bg-white p-0.5 border border-slate-900/10 text-xs">
                <button
                  type="button"
                  onClick={() => setViewMode('grouped')}
                  className={`px-2.5 py-1 rounded font-medium ${
                    viewMode === 'grouped' ? 'bg-[#0066CC] text-white' : 'text-[#6E6E73]'
                  }`}
                >
                  {uiText.historyGroupedByTicker}
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('flat')}
                  className={`px-2.5 py-1 rounded font-medium ${
                    viewMode === 'flat' ? 'bg-[#0066CC] text-white' : 'text-[#6E6E73]'
                  }`}
                >
                  {uiText.historyFlatList}
                </button>
                </div>
                {onRefreshHistory && (
                  <button
                    type="button"
                    onClick={onRefreshHistory}
                    disabled={isLoading || isLoadingMore}
                    className="text-xs text-[#0066CC] hover:text-[#0066CC] disabled:opacity-50"
                  >
                    {uiText.historyRetry}
                  </button>
                )}
              </div>
            )}
            {sidebarTab === 'comparisons' && (
              <div className="mt-2">
                {renderSearchInput(
                  compareSearchQuery,
                  setCompareSearchQuery,
                  uiText.compareSearchPlaceholder
                )}
              </div>
            )}
          </div>

          {sidebarTab === 'reports' ? renderReportsContent() : renderComparisonsContent()}
        </div>
      </aside>
    </>
  );
};
