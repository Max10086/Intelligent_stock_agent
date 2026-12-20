import React from 'react';
import { resolveInstitutionCik } from '../../utils/thirteenFInstitutionSearch.ts';

export const WatchlistInstitutionRow: React.FC<{
  name: string;
  selected: boolean;
  starred: boolean;
  starLabel: string;
  unstarLabel: string;
  removeLabel: string;
  onSelect: () => void;
  onToggleStar: () => void;
  onRemove: () => void;
}> = ({
  name,
  selected,
  starred,
  starLabel,
  unstarLabel,
  removeLabel,
  onSelect,
  onToggleStar,
  onRemove,
}) => (
  <div
    className={`flex items-center gap-1.5 rounded-xl px-2 py-1.5 transition-colors ${
      selected ? 'bg-[#EBF3FF] text-[#0066CC]' : 'hover:bg-black/[0.04] text-[#1D1D1F]'
    }`}
  >
    <button
      type="button"
      onClick={onToggleStar}
      className={`shrink-0 rounded p-0.5 transition-colors ${
        starred
          ? 'text-[#B45309] hover:text-[#92400E]'
          : 'text-[#86868B] hover:text-[#B45309]'
      }`}
      aria-label={starred ? unstarLabel : starLabel}
      title={starred ? unstarLabel : starLabel}
    >
      <svg
        className="w-3.5 h-3.5"
        viewBox="0 0 24 24"
        fill={starred ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="2"
      >
        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
      </svg>
    </button>
    <button
      type="button"
      onClick={onSelect}
      className={`min-w-0 flex-1 truncate text-left text-xs ${
        selected ? 'font-semibold text-[#0066CC]' : 'font-medium text-[#1D1D1F]'
      }`}
    >
      {name}
    </button>
    <button
      type="button"
      onClick={onRemove}
      className="shrink-0 px-1 text-xs text-[#86868B] hover:text-[#D93025] transition-colors"
      aria-label={removeLabel}
    >
      ×
    </button>
  </div>
);

export const isWatchlistItemSelected = (
  selectedCik: string,
  itemCik: string
): boolean => resolveInstitutionCik(selectedCik) === resolveInstitutionCik(itemCik);
