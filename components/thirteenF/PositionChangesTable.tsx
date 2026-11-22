import React, { useMemo } from 'react';
import type { Language } from '../../types.ts';
import type { ThirteenFPositionChange } from '../../types/thirteenF.ts';
import { getUIText } from '../../constants.ts';
import {
  CHANGE_BADGE_CLASS,
  deltaTextClass,
  formatPct,
  formatSharesDelta,
  formatUsdCompact,
} from '../../utils/thirteenFFormat.ts';
import type { ThirteenFChangeSortField } from '../../utils/thirteenFChangeViz.ts';
import { sortPositionChanges } from '../../utils/thirteenFChangeViz.ts';

const categoryLabel = (
  category: ThirteenFPositionChange['category'],
  language: Language
): string => {
  const ui = getUIText(language);
  if (category === 'NEW') return ui.thirteenFChangeNew;
  if (category === 'ADD') return ui.thirteenFChangeAdd;
  if (category === 'REDUCE') return ui.thirteenFChangeReduce;
  return ui.thirteenFChangeClear;
};

const SortHeader: React.FC<{
  label: string;
  field: ThirteenFChangeSortField;
  activeField: ThirteenFChangeSortField;
  dir: 'asc' | 'desc';
  onClick: (field: ThirteenFChangeSortField) => void;
}> = ({ label, field, activeField, dir, onClick }) => (
  <button
    type="button"
    onClick={() => onClick(field)}
    className="inline-flex items-center gap-1 whitespace-nowrap hover:text-white"
  >
    {label}
    {activeField === field ? <span className="text-xs">{dir === 'asc' ? '↑' : '↓'}</span> : null}
  </button>
);

interface PositionChangesTableProps {
  language: Language;
  changes: ThirteenFPositionChange[];
  sortField: ThirteenFChangeSortField;
  sortDir: 'asc' | 'desc';
  onSortChange: (field: ThirteenFChangeSortField) => void;
  highlightTicker?: string | null;
  onSelectTicker?: (ticker: string) => void;
}

export const PositionChangesTable: React.FC<PositionChangesTableProps> = ({
  language,
  changes,
  sortField,
  sortDir,
  onSortChange,
  highlightTicker,
  onSelectTicker,
}) => {
  const ui = getUIText(language);

  const rows = useMemo(
    () => sortPositionChanges(changes, sortField, sortDir),
    [changes, sortDir, sortField]
  );

  if (rows.length === 0) {
    return (
      <p className="text-sm text-gray-500 py-8 text-center">{ui.thirteenFChangesEmpty}</p>
    );
  }

  return (
    <div className="max-h-[min(60vh,28rem)] overflow-auto rounded-md border border-gray-800">
      <table className="min-w-[900px] w-full text-left text-sm">
        <thead className="sticky top-0 z-10 bg-gray-950/95 text-xs uppercase tracking-wide text-gray-500 border-b border-gray-800 backdrop-blur">
          <tr>
            <th className="px-3 py-2.5 whitespace-nowrap">
              <SortHeader
                label={ui.thirteenFColCategory}
                field="category"
                activeField={sortField}
                dir={sortDir}
                onClick={onSortChange}
              />
            </th>
            <th className="px-3 py-2.5 whitespace-nowrap">
              <SortHeader
                label={ui.thirteenFColTicker}
                field="ticker"
                activeField={sortField}
                dir={sortDir}
                onClick={onSortChange}
              />
            </th>
            <th className="px-3 py-2.5 min-w-[8rem]">{ui.thirteenFColName}</th>
            <th className="px-3 py-2.5 whitespace-nowrap">
              <SortHeader
                label={ui.thirteenFColSharesDelta}
                field="sharesDelta"
                activeField={sortField}
                dir={sortDir}
                onClick={onSortChange}
              />
            </th>
            <th className="px-3 py-2.5 whitespace-nowrap">
              <SortHeader
                label={ui.thirteenFColMarketValueDelta}
                field="marketValueDeltaUsd"
                activeField={sortField}
                dir={sortDir}
                onClick={onSortChange}
              />
            </th>
            <th className="px-3 py-2.5 whitespace-nowrap">
              <SortHeader
                label={ui.thirteenFColWeightDelta}
                field="weightDeltaPct"
                activeField={sortField}
                dir={sortDir}
                onClick={onSortChange}
              />
            </th>
            <th className="px-3 py-2.5 whitespace-nowrap">
              <SortHeader
                label={ui.thirteenFColSector}
                field="sector"
                activeField={sortField}
                dir={sortDir}
                onClick={onSortChange}
              />
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(change => {
            const highlighted = highlightTicker === change.ticker;
            return (
              <tr
                key={change.id}
                className={`border-b border-gray-800/80 cursor-pointer transition-colors ${
                  highlighted ? 'bg-blue-950/40' : 'hover:bg-gray-900/60'
                }`}
                onClick={() => onSelectTicker?.(change.ticker)}
              >
                <td className="px-3 py-2">
                  <span
                    className={`rounded-full border px-2 py-0.5 text-xs ${
                      CHANGE_BADGE_CLASS[change.category]
                    }`}
                  >
                    {categoryLabel(change.category, language)}
                  </span>
                </td>
                <td className="px-3 py-2 font-medium text-gray-100 whitespace-nowrap">
                  {change.ticker}
                </td>
                <td className="px-3 py-2 text-gray-300 max-w-[14rem] truncate">{change.name}</td>
                <td className={`px-3 py-2 whitespace-nowrap ${deltaTextClass(change.sharesDelta)}`}>
                  {formatSharesDelta(change.sharesDelta)}
                </td>
                <td
                  className={`px-3 py-2 whitespace-nowrap ${deltaTextClass(change.marketValueDeltaUsd)}`}
                >
                  {formatUsdCompact(change.marketValueDeltaUsd)}
                </td>
                <td
                  className={`px-3 py-2 whitespace-nowrap ${
                    change.weightDeltaPct != null ? deltaTextClass(change.weightDeltaPct) : 'text-gray-500'
                  }`}
                >
                  {change.weightDeltaPct != null ? formatPct(change.weightDeltaPct) : '—'}
                </td>
                <td className="px-3 py-2 text-gray-500 whitespace-nowrap">{change.sector}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};