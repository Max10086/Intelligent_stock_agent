import React from 'react';
import type { Language } from '../types.ts';
import { getUIText } from '../constants.ts';

interface ReportFeedbackBarProps {
  language: Language;
  onPositive: () => void;
  onNegative: () => void;
}

export const ReportFeedbackBar: React.FC<ReportFeedbackBarProps> = ({
  language,
  onPositive,
  onNegative,
}) => {
  const ui = getUIText(language);

  return (
    <div className="mt-6 rounded-lg border border-slate-900/10 bg-white px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <p className="text-sm text-[#3A3A3C]">{ui.feedbackReportHelpful}</p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onPositive}
          className="rounded-md bg-emerald-700/40 px-3 py-1.5 text-sm text-[#0E9F6E] hover:bg-emerald-700/60"
        >
          {ui.feedbackReportYes}
        </button>
        <button
          type="button"
          onClick={onNegative}
          className="rounded-md bg-slate-200/80 px-3 py-1.5 text-sm text-[#1D1D1F] hover:bg-slate-300/70"
        >
          {ui.feedbackReportNo}
        </button>
      </div>
    </div>
  );
};
