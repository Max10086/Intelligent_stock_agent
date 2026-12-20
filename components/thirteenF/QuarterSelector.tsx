import React from 'react';
import type { Language } from '../../types.ts';
import type { ThirteenFQuarterId, ThirteenFQuarterOption } from '../../types/thirteenF.ts';
import { getUIText } from '../../constants.ts';

interface QuarterSelectorProps {
  language: Language;
  quarters: ThirteenFQuarterOption[];
  value: ThirteenFQuarterId | null;
  onChange: (quarter: ThirteenFQuarterId | null) => void;
}

export const QuarterSelector: React.FC<QuarterSelectorProps> = ({
  language,
  quarters,
  value,
  onChange,
}) => {
  const ui = getUIText(language);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="text-xs font-medium text-[#6E6E73]" htmlFor="thirteen-f-quarter">
        {ui.thirteenFQuarter}
      </label>
      <select
        id="thirteen-f-quarter"
        value={value ?? ''}
        onChange={event => {
          const next = event.target.value;
          onChange(next ? (next as ThirteenFQuarterId) : null);
        }}
        className="rounded-xl border border-slate-900/10 bg-white px-3 py-1.5 text-xs font-medium text-[#1D1D1F] focus:outline-none focus:ring-2 focus:ring-[#0066CC]"
      >
        {quarters.map(item => (
          <option key={item.quarter} value={item.quarter}>
            {item.quarter}
            {item.isLatest ? ` (${ui.thirteenFLatest})` : ''}
            {item.noticeOnly ? ' · Notice' : ''}
            {` · filed ${item.filingDate}`}
          </option>
        ))}
      </select>
    </div>
  );
};
