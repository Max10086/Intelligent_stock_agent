
import React from 'react';
import { Language } from '../types.ts';
import { getUIText } from '../constants.ts';
import type { ComparisonBaselineMode } from '../utils/analysisTimeline.ts';

interface ComparisonModeToggleProps {
  mode: ComparisonBaselineMode;
  onChange: (mode: ComparisonBaselineMode) => void;
  language: Language;
  showInitialOption: boolean;
}

export const ComparisonModeToggle: React.FC<ComparisonModeToggleProps> = ({
  mode,
  onChange,
  language,
  showInitialOption,
}) => {
  const uiText = getUIText(language);

  return (
    <div className="inline-flex items-center gap-2 text-xs">
      <span className="text-[#86868B]">{uiText.comparisonModeLabel}</span>
      <div className="inline-flex rounded-md bg-white p-0.5 border border-slate-900/10">
        <button
          type="button"
          onClick={() => onChange('previous')}
          className={`px-2.5 py-1 rounded font-medium transition-colors ${
            mode === 'previous'
              ? 'bg-[#0066CC] text-white'
              : 'text-[#6E6E73] hover:text-[#1D1D1F]'
          }`}
        >
          {uiText.compareVsPrevious}
        </button>
        {showInitialOption && (
          <button
            type="button"
            onClick={() => onChange('initial')}
            className={`px-2.5 py-1 rounded font-medium transition-colors ${
              mode === 'initial'
                ? 'bg-[#0066CC] text-white'
                : 'text-[#6E6E73] hover:text-[#1D1D1F]'
            }`}
          >
            {uiText.compareVsInitial}
          </button>
        )}
      </div>
    </div>
  );
};
