import React, { useMemo } from 'react';
import type { Language } from '../types.ts';
import type { GainerBadge, MarketGainerEntryDto } from '../types/marketGainers.ts';
import { getUIText } from '../constants.ts';
import { useMarketGainers } from '../hooks/useMarketGainers.ts';

interface GainerLeaderboardPageProps {
  language: Language;
  onAnalyzeStarted?: (batchJobId: string) => void;
}

const badgeClass = (badge: GainerBadge): string => {
  if (badge === 'trending') return 'border-red-700/60 bg-[#FDECEB] text-[#D93025]';
  if (badge === 'hot') return 'border-orange-700/60 bg-orange-950/40 text-orange-300';
  if (badge === 'recurring') return 'border-amber-700/60 bg-[#FEF4E6] text-[#B45309]';
  return 'border-slate-900/10 bg-white text-[#86868B]';
};

const badgeLabel = (badge: GainerBadge, language: Language): string | null => {
  const ui = getUIText(language);
  if (badge === 'trending') return ui.gainerBadgeTrending;
  if (badge === 'hot') return ui.gainerBadgeHot;
  if (badge === 'recurring') return ui.gainerBadgeRecurring;
  return null;
};

const formatPct = (value: number): string => {
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}%`;
};

const EntryTable: React.FC<{
  language: Language;
  entries: MarketGainerEntryDto[];
  selected: Set<string>;
  onToggle: (ticker: string) => void;
}> = ({ language, entries, selected, onToggle }) => {
  const ui = getUIText(language);

  if (entries.length === 0) {
    return <p className="text-base text-[#86868B] py-8 text-center">{ui.gainerEmpty}</p>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-left text-base">
        <thead className="text-sm uppercase tracking-wide text-[#86868B]">
          <tr>
            <th className="px-4 py-3">{ui.gainerColSelect}</th>
            <th className="px-4 py-3">{ui.gainerColRank}</th>
            <th className="px-4 py-3">{ui.gainerColCompany}</th>
            <th className="px-4 py-3">{ui.gainerColTicker}</th>
            <th className="px-4 py-3">{ui.gainerColChange}</th>
            <th className="px-4 py-3">{ui.gainerColFrequency}</th>
            <th className="px-4 py-3">{ui.gainerColBlurb}</th>
          </tr>
        </thead>
        <tbody>
          {entries.map(entry => {
            const label = badgeLabel(entry.badge, language);
            return (
              <tr key={`${entry.ticker}-${entry.id}`} className="border-t border-slate-900/10 text-[#3A3A3C]">
                <td className="px-4 py-3">
                  <input
                    type="checkbox"
                    checked={selected.has(entry.ticker)}
                    onChange={() => onToggle(entry.ticker)}
                    className="h-4 w-4 rounded border-slate-900/15 bg-[#F5F5F7]"
                  />
                </td>
                <td className="px-4 py-3 text-[#6E6E73]">{entry.displayRank}</td>
                <td className="px-4 py-3 font-medium text-[#1D1D1F]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span>{entry.name}</span>
                    {label && (
                      <span className={`rounded-full border px-2.5 py-0.5 text-xs ${badgeClass(entry.badge)}`}>
                        {label}
                      </span>
                    )}
                    {entry.autoAnalyzeEligible && (
                      <span className="rounded-full border border-blue-700/60 bg-[#EBF3FF] px-2.5 py-0.5 text-xs text-[#0066CC]">
                        {ui.gainerAutoEligible}
                      </span>
                    )}
                  </div>
                </td>
                <td className="px-4 py-3 font-medium">{entry.ticker}</td>
                <td className="px-4 py-3 text-lg font-semibold text-[#0E9F6E]">{formatPct(entry.changePct)}</td>
                <td className="px-4 py-3 text-sm">
                  {entry.dailyAppearances14d}d / {entry.weeklyAppearances14d}w
                  <span className="ml-1 text-[#86868B]">({entry.appearanceScore})</span>
                </td>
                <td className="px-4 py-3 max-w-md text-[#3A3A3C] leading-relaxed">{entry.blurb}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

export const GainerLeaderboardPage: React.FC<GainerLeaderboardPageProps> = ({
  language,
  onAnalyzeStarted,
}) => {
  const ui = getUIText(language);
  const gainers = useMarketGainers(language, true);
  const entries = gainers.data?.snapshot?.entries ?? [];
  const highAttention = gainers.data?.highAttention ?? [];

  const primaryTabLabel = useMemo(
    () => (gainers.market === 'CN' ? ui.gainerThreeDay : ui.gainerDaily),
    [gainers.market, ui.gainerDaily, ui.gainerThreeDay]
  );

  const handleAnalyze = async (tickers: string[]) => {
    const result = await gainers.analyzeTickers(tickers);
    if (result?.batchJobId) {
      onAnalyzeStarted?.(result.batchJobId);
    }
  };

  return (
    <div className="max-w-6xl mx-auto py-6 space-y-6">
      <div className="rounded-xl border border-slate-900/10 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-[#1D1D1F]">{ui.gainerTitle}</h1>
            <p className="mt-1 text-base text-[#6E6E73]">{ui.gainerSubtitle}</p>
            {gainers.data?.snapshot && (
              <p className="mt-2 text-sm text-[#86868B]">
                {ui.gainerSessionDate}:{' '}
                <span className="text-[#3A3A3C] font-medium">
                  {gainers.data.snapshot.tradingDateStart
                    ? `${gainers.data.snapshot.tradingDateStart} → ${gainers.data.snapshot.tradingDateEnd}`
                    : gainers.data.snapshot.tradingDateEnd}
                </span>
                {' · '}
                {ui.gainerLastUpdated}: {new Date(gainers.data.snapshot.fetchedAt).toLocaleString()}
                {' · '}
                {gainers.data.snapshot.modelProvider === 'yahoo'
                  ? 'Yahoo top gainers'
                  : gainers.data.snapshot.modelName}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={gainers.fetching}
              onClick={() => void gainers.fetchGainers()}
              className="rounded-md bg-[#0066CC] px-4 py-2.5 text-base hover:bg-[#0052A3] disabled:cursor-not-allowed disabled:opacity-50"
              title={ui.gainerFetchHint}
            >
              {gainers.fetching ? ui.gainerFetching : ui.gainerFetch}
            </button>
            <button
              type="button"
              disabled={gainers.fetching}
              onClick={() => void gainers.fetchGainers({ fetchAll: true })}
              className="rounded-md bg-indigo-700 px-4 py-2.5 text-base hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-50"
              title={ui.gainerFetchHint}
            >
              {ui.gainerFetchAll}
            </button>
            <button
              type="button"
              disabled={gainers.loading || gainers.fetching}
              onClick={() => void gainers.load()}
              className="rounded-md bg-slate-200/80 px-4 py-2.5 text-base hover:bg-slate-300/70 disabled:opacity-50"
            >
              {ui.gainerRefresh}
            </button>
          </div>
        </div>
        {gainers.fetchMessage && (
          <p className="mt-3 text-base text-[#0E9F6E]">{gainers.fetchMessage}</p>
        )}
        <label className="mt-3 flex items-center gap-2 text-base text-[#6E6E73]">
          <input
            type="checkbox"
            checked={gainers.validateQuotes}
            onChange={event => gainers.setValidateQuotes(event.target.checked)}
            className="rounded border-slate-900/15 bg-[#F5F5F7]"
          />
          <span>{ui.gainerValidateQuotes}</span>
        </label>
        <p className="mt-2 text-sm text-[#86868B]">{ui.gainerFetchHint}</p>

        <div className="mt-4 flex flex-wrap gap-2">
          {(['US', 'CN'] as const).map(option => (
            <button
              key={option}
              type="button"
              onClick={() => gainers.setMarket(option)}
              className={`rounded-md px-4 py-2 text-base ${
                gainers.market === option
                  ? 'bg-[#0066CC] text-white'
                  : 'bg-[#F5F5F7] text-[#3A3A3C] hover:text-[#1D1D1F]'
              }`}
            >
              {option === 'US' ? ui.gainerMarketUs : ui.gainerMarketCn}
            </button>
          ))}
          <button
            type="button"
            disabled
            className="rounded-md px-4 py-2 text-base bg-white text-[#86868B] cursor-not-allowed"
            title={ui.gainerMarketHkSoon}
          >
            {ui.gainerMarketHk}
          </button>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => gainers.setPeriodTab('primary')}
            className={`rounded-md px-4 py-2 text-base ${
              gainers.periodTab === 'primary'
                ? 'bg-emerald-700 text-white'
                : 'bg-[#F5F5F7] text-[#3A3A3C] hover:text-[#1D1D1F]'
            }`}
          >
            {primaryTabLabel}
          </button>
          <button
            type="button"
            onClick={() => gainers.setPeriodTab('weekly')}
            className={`rounded-md px-4 py-2 text-base ${
              gainers.periodTab === 'weekly'
                ? 'bg-emerald-700 text-white'
                : 'bg-[#F5F5F7] text-[#3A3A3C] hover:text-[#1D1D1F]'
            }`}
          >
            {ui.gainerWeekly}
          </button>
        </div>

        <div className="mt-5 border-t border-slate-900/10 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-medium text-[#1D1D1F]">{ui.gainerHistoryTitle}</h2>
            {gainers.selectedTradingDateEnd && (
              <span className="rounded-full border border-amber-700/50 bg-[#FEF4E6] px-3 py-1 text-sm text-[#B45309]">
                {ui.gainerViewingHistorical}
              </span>
            )}
          </div>

          {gainers.history.length === 0 ? (
            <p className="mt-3 text-sm text-[#86868B]">{ui.gainerHistoryEmpty}</p>
          ) : (
            <>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <label className="text-sm text-[#6E6E73]" htmlFor="gainer-history-select">
                  {ui.gainerSessionDate}
                </label>
                <select
                  id="gainer-history-select"
                  value={gainers.selectedTradingDateEnd ?? ''}
                  onChange={event => {
                    const value = event.target.value;
                    gainers.setSelectedTradingDateEnd(value || null);
                  }}
                  className="rounded-md border border-slate-900/10 bg-[#F5F5F7] px-3 py-2 text-base text-[#1D1D1F]"
                >
                  <option value="">{ui.gainerLatestSnapshot}</option>
                  {gainers.history.map(item => (
                    <option key={item.id} value={item.tradingDateEnd}>
                      {item.tradingDateStart
                        ? `${item.tradingDateStart} → ${item.tradingDateEnd}`
                        : item.tradingDateEnd}
                      {` (${ui.gainerHistoryEntries.replace('{count}', String(item.entryCount))})`}
                    </option>
                  ))}
                </select>
                {gainers.selectedTradingDateEnd && (
                  <button
                    type="button"
                    onClick={() => gainers.loadLatest()}
                    className="rounded-md bg-slate-200/80 px-3 py-2 text-sm hover:bg-slate-300/70"
                  >
                    {ui.gainerLatestSnapshot}
                  </button>
                )}
              </div>

              <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => gainers.loadLatest()}
                  className={`shrink-0 rounded-full border px-3 py-1.5 text-sm ${
                    !gainers.selectedTradingDateEnd
                      ? 'border-[#0066CC] bg-[#EBF3FF] text-[#0066CC] font-semibold'
                      : 'border-slate-900/10 bg-[#F5F5F7] text-[#3A3A3C] hover:text-[#1D1D1F]'
                  }`}
                >
                  {ui.gainerLatestSnapshot}
                </button>
                {gainers.history.map(item => {
                  const label = item.tradingDateStart
                    ? `${item.tradingDateStart} → ${item.tradingDateEnd}`
                    : item.tradingDateEnd;
                  const isActive = gainers.selectedTradingDateEnd === item.tradingDateEnd;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => gainers.setSelectedTradingDateEnd(item.tradingDateEnd)}
                      className={`shrink-0 rounded-full border px-3 py-1.5 text-sm ${
                        isActive
                          ? 'border-[#0066CC] bg-[#EBF3FF] text-[#0066CC] font-semibold'
                          : 'border-slate-900/10 bg-[#F5F5F7] text-[#3A3A3C] hover:text-[#1D1D1F]'
                      }`}
                      title={new Date(item.fetchedAt).toLocaleString()}
                    >
                      {label}
                      <span className="ml-1 text-[#86868B]">({item.entryCount})</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>

      {gainers.error && (
        <div className="rounded-lg border border-red-700/50 bg-[#FDECEB] px-4 py-3 text-base text-[#D93025]">
          {gainers.error}
        </div>
      )}

      {highAttention.length > 0 && (
        <div className="rounded-xl border border-amber-700/40 bg-[#FEF4E6] p-4">
          <h2 className="text-base font-medium text-[#B45309] mb-3">{ui.gainerHighAttention}</h2>
          <div className="flex flex-wrap gap-2">
            {highAttention.map(entry => (
              <button
                key={`hot-${entry.ticker}`}
                type="button"
                onClick={() => gainers.toggleSelected(entry.ticker)}
                className={`rounded-full border px-3 py-1.5 text-sm ${
                  gainers.selected.has(entry.ticker)
                    ? 'border-[#B45309] bg-[#FEF4E6] text-[#B45309] font-semibold'
                    : 'border-amber-700/50 bg-white text-[#B45309]'
                }`}
              >
                {entry.name} ({entry.ticker}) · {entry.appearanceScore}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-xl border border-slate-900/10 bg-white p-4">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => gainers.selectAll(entries)}
            className="rounded-md bg-slate-200/80 px-4 py-2.5 text-base hover:bg-slate-300/70"
          >
            {ui.gainerSelectAll}
          </button>
          <button
            type="button"
            disabled={gainers.submitting || gainers.selected.size === 0}
            onClick={() => void handleAnalyze(Array.from(gainers.selected))}
            className="rounded-md bg-[#0066CC] px-4 py-2.5 text-base hover:bg-[#0052A3] disabled:opacity-50"
          >
            {gainers.submitting
              ? ui.gainerAnalyzing
              : ui.gainerAnalyzeSelected.replace('{count}', String(gainers.selected.size))}
          </button>
          <button
            type="button"
            disabled={gainers.submitting || entries.length === 0}
            onClick={() => void handleAnalyze(entries.map(entry => entry.ticker))}
            className="rounded-md bg-emerald-700 px-4 py-2.5 text-base hover:bg-emerald-600 disabled:opacity-50"
          >
            {ui.gainerAnalyzeAll}
          </button>
        </div>

        {gainers.loading && !gainers.data ? (
          <p className="text-base text-[#6E6E73] py-8 text-center">{ui.gainerLoading}</p>
        ) : (
          <EntryTable
            language={language}
            entries={entries}
            selected={gainers.selected}
            onToggle={gainers.toggleSelected}
          />
        )}
      </div>

      <div className="rounded-xl border border-slate-900/10 bg-white p-4">
        <h2 className="text-base font-medium text-[#1D1D1F] mb-3">{ui.gainerAutoSettingsTitle}</h2>
        <p className="text-sm text-[#86868B] mb-4">{ui.gainerAutoSettingsHint}</p>
        <label className="flex items-center gap-2 text-base text-[#3A3A3C]">
          <input
            type="checkbox"
            checked={gainers.preferences?.autoAnalyzeEnabled ?? false}
            disabled={gainers.savingPrefs}
            onChange={event =>
              void gainers.savePreferences({ autoAnalyzeEnabled: event.target.checked })
            }
            className="rounded border-slate-900/15 bg-[#F5F5F7]"
          />
          {ui.gainerAutoAnalyzeEnabled}
        </label>
        <p className="mt-3 text-sm text-[#86868B]">{ui.gainerAutoAnalyzeRule}</p>
      </div>
    </div>
  );
};
