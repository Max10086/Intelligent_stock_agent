import React, { useMemo, useState } from 'react';
import type { Language } from '../../types.ts';
import type {
  ThirteenFPositionChange,
  ThirteenFPositionChangeCategory,
} from '../../types/thirteenF.ts';
import { getUIText } from '../../constants.ts';
import {
  CHANGE_BADGE_CLASS,
  formatChangesTruncatedHint,
  isChangeCountsTruncated,
  sumChangeCounts,
} from '../../utils/thirteenFFormat.ts';
import type { ThirteenFChangeSortField } from '../../utils/thirteenFChangeViz.ts';
import { filterChangesByTicker } from '../../utils/thirteenFChangeViz.ts';
import { TopMoversBarChart } from './charts/TopMoversBarChart.tsx';
import { PositionChangesTable } from './PositionChangesTable.tsx';

interface PositionChangesPanelProps {
  language: Language;
  changes: ThirteenFPositionChange[];
  counts: Record<ThirteenFPositionChangeCategory, number>;
  totalCounts?: Record<ThirteenFPositionChangeCategory, number>;
  changesLimitPerCategory?: number;
  filter: ThirteenFPositionChangeCategory | 'ALL';
  onFilterChange: (filter: ThirteenFPositionChangeCategory | 'ALL') => void;
  onSelectTicker?: (ticker: string) => void;
  highlightTicker?: string | null;
}

const categoryLabel = (
  category: ThirteenFPositionChangeCategory | 'ALL',
  language: Language
): string => {
  const ui = getUIText(language);
  if (category === 'ALL') return ui.thirteenFChangeAll;
  if (category === 'NEW') return ui.thirteenFChangeNew;
  if (category === 'ADD') return ui.thirteenFChangeAdd;
  if (category === 'REDUCE') return ui.thirteenFChangeReduce;
  return ui.thirteenFChangeClear;
};

export const PositionChangesPanel: React.FC<PositionChangesPanelProps> = ({
  language,
  changes,
  counts,
  totalCounts,
  changesLimitPerCategory,
  filter,
  onFilterChange,
  onSelectTicker,
  highlightTicker,
}) => {
  const ui = getUIText(language);
  const truncated = isChangeCountsTruncated(counts, totalCounts);
  const tabs: Array<ThirteenFPositionChangeCategory | 'ALL'> = [
    'ALL',
    'ADD',
    'REDUCE',
    'NEW',
    'CLEAR',
  ];

  const [tickerQuery, setTickerQuery] = useState('');
  const [sortField, setSortField] = useState<ThirteenFChangeSortField>('marketValueDeltaUsd');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const filteredRows = useMemo(
    () => filterChangesByTicker(changes, tickerQuery),
    [changes, tickerQuery]
  );

  const handleSortChange = (field: ThirteenFChangeSortField) => {
    if (field === sortField) {
      setSortDir(prev => (prev === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setSortField(field);
    setSortDir(
      field === 'ticker' || field === 'sector' || field === 'category' ? 'asc' : 'desc'
    );
  };

  const showTopChart = filteredRows.length > 0;

  return (
    <section className="rounded-lg border border-slate-900/10 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-base font-medium text-[#1D1D1F]">{ui.thirteenFChangesTitle}</h3>
        <div className="flex flex-wrap gap-2">
          {tabs.map(tab => {
            const count =
              tab === 'ALL'
                ? sumChangeCounts(counts)
                : counts[tab as ThirteenFPositionChangeCategory] ?? 0;
            const active = filter === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => onFilterChange(tab)}
                className={`rounded-full border px-3 py-1 text-sm transition-colors ${
                  active
                    ? CHANGE_BADGE_CLASS[tab === 'ALL' ? 'ADD' : tab]
                    : 'border-slate-900/10 bg-[#F5F5F7] text-[#3A3A3C] hover:text-[#1D1D1F]'
                }`}
              >
                {categoryLabel(tab, language)} ({count})
              </button>
            );
          })}
        </div>
      </div>

      {truncated && totalCounts && changesLimitPerCategory ? (
        <p className="mt-3 text-xs text-[#86868B] leading-relaxed">
          {formatChangesTruncatedHint(
            ui.thirteenFChangesTruncatedHint,
            changesLimitPerCategory,
            totalCounts
          )}
        </p>
      ) : null}

      <p className="mt-3 text-xs text-[#86868B]">{ui.thirteenFChangesPriceEffectHint}</p>

      {changes.length === 0 ? (
        <p className="mt-4 text-sm text-[#86868B] py-6 text-center">{ui.thirteenFChangesEmpty}</p>
      ) : (
        <>
          {showTopChart ? (
            <div className="mt-4 rounded-md border border-slate-900/10 bg-[#F5F5F7] p-3">
              <h4 className="text-sm font-medium text-[#3A3A3C] mb-2">
                {ui.thirteenFChangesTopMovers}
              </h4>
              <TopMoversBarChart
                changes={filteredRows}
                highlightTicker={highlightTicker}
                onSelectTicker={onSelectTicker}
              />
            </div>
          ) : null}

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <label className="text-sm text-[#6E6E73]" htmlFor="position-change-ticker-filter">
              {ui.thirteenFChangesTickerFilter}
            </label>
            <input
              id="position-change-ticker-filter"
              type="search"
              value={tickerQuery}
              onChange={event => setTickerQuery(event.target.value)}
              placeholder={ui.thirteenFChangesTickerFilterPlaceholder}
              className="w-full max-w-xs rounded-md border border-slate-900/10 bg-[#F5F5F7] px-3 py-2 text-sm text-[#1D1D1F]"
            />
          </div>

          <div className="mt-3">
            <PositionChangesTable
              language={language}
              changes={filteredRows}
              sortField={sortField}
              sortDir={sortDir}
              onSortChange={handleSortChange}
              highlightTicker={highlightTicker}
              onSelectTicker={onSelectTicker}
            />
          </div>
        </>
      )}
    </section>
  );
};