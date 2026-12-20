
import React from 'react';
import { AnalysisState, CompanyAnalysis, FollowUpBaseline, Language } from '../types.ts';
import { getUIText } from '../constants.ts';
import {
  formatFollowUpDate,
  formatPriceChangePct,
} from '../utils/followUpHelpers.ts';
import type { ComparisonBaselineMode } from '../utils/analysisTimeline.ts';
import { ComparisonModeToggle } from './ComparisonModeToggle.tsx';

interface FollowUpSummaryBannerProps {
  analysisState: AnalysisState;
  language: Language;
  comparisonMode: ComparisonBaselineMode;
  onComparisonModeChange: (mode: ComparisonBaselineMode) => void;
  showInitialOption: boolean;
  baselinesByCompanyId: Record<string, FollowUpBaseline | null>;
  onViewParent?: () => void;
  onViewInitial?: () => void;
}

const getRatingChangeLabel = (
  change: string | undefined,
  language: Language
): { label: string; className: string } => {
  const uiText = getUIText(language);
  switch (change) {
    case 'upgrade':
      return { label: uiText.followUpRatingUpgrade, className: 'text-[#0E9F6E]' };
    case 'downgrade':
      return { label: uiText.followUpRatingDowngrade, className: 'text-[#D93025]' };
    case 'maintain':
      return { label: uiText.followUpRatingMaintain, className: 'text-[#3A3A3C]' };
    default:
      return { label: '', className: 'text-[#6E6E73]' };
  }
};

const CompanyFollowUpRow: React.FC<{
  company: CompanyAnalysis;
  language: Language;
  comparisonMode: ComparisonBaselineMode;
  baseline: FollowUpBaseline | null;
}> = ({ company, language, comparisonMode, baseline }) => {
  const uiText = getUIText(language);
  if (!baseline) return null;

  const priceChange = formatPriceChangePct(baseline.price, company.profile.currentPrice);
  const ratingMeta =
    comparisonMode === 'previous'
      ? getRatingChangeLabel(company.finalConclusion?.vs_prior?.rating_change, language)
      : { label: '', className: '' };

  return (
    <div className="rounded-md bg-white p-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="font-semibold text-[#1D1D1F]">{company.profile.name}</p>
        {ratingMeta.label && (
          <span className={`text-xs font-medium px-2 py-0.5 rounded-full bg-[#F5F5F7] ${ratingMeta.className}`}>
            {ratingMeta.label}
          </span>
        )}
      </div>
      <p className="mt-1 text-[11px] text-[#86868B]">
        {uiText.compareBaselineDate}: {formatFollowUpDate(baseline.analysisDate, language)}
        <span className="ml-2 text-[#86868B]">
          ({comparisonMode === 'previous' ? uiText.compareVsPrevious : uiText.compareVsInitial})
        </span>
      </p>
      <div className="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
        <div>
          <p className="text-[#86868B]">{uiText.followUpPriorPrice}</p>
          <p className="text-[#1D1D1F]">{baseline.price}</p>
        </div>
        <div>
          <p className="text-[#86868B]">{uiText.followUpCurrentPrice}</p>
          <p className="text-[#1D1D1F]">{company.profile.currentPrice}</p>
        </div>
        <div>
          <p className="text-[#86868B]">{uiText.followUpPriceChange}</p>
          <p
            className={
              priceChange?.startsWith('+')
                ? 'text-[#0E9F6E]'
                : priceChange?.startsWith('-')
                  ? 'text-[#D93025]'
                  : 'text-[#3A3A3C]'
            }
          >
            {priceChange || '—'}
          </p>
        </div>
      </div>
      {comparisonMode === 'previous' && company.finalConclusion?.vs_prior?.change_summary && (
        <p className="mt-2 text-xs text-[#3A3A3C]">
          {company.finalConclusion.vs_prior.change_summary}
        </p>
      )}
      {comparisonMode === 'initial' && baseline.overallConclusion && (
        <p className="mt-2 text-xs text-[#6E6E73] line-clamp-2">
          {uiText.followUpPriorConclusion}: {baseline.overallConclusion}
        </p>
      )}
    </div>
  );
};

export const FollowUpSummaryBanner: React.FC<FollowUpSummaryBannerProps> = ({
  analysisState,
  language,
  comparisonMode,
  onComparisonModeChange,
  showInitialOption,
  baselinesByCompanyId,
  onViewParent,
  onViewInitial,
}) => {
  if (analysisState.analysisType !== 'follow_up' || !analysisState.followUpMeta) return null;

  const uiText = getUIText(language);
  const companies = [
    analysisState.focusCompany,
    ...(analysisState.candidateCompanies || []),
  ].filter(Boolean) as CompanyAnalysis[];

  return (
    <section className="mb-6 rounded-lg border border-blue-700/50 bg-[#EBF3FF] p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-[#0066CC]">{uiText.followUpBannerTitle}</h3>
          <div className="mt-2">
            <ComparisonModeToggle
              mode={comparisonMode}
              onChange={onComparisonModeChange}
              language={language}
              showInitialOption={showInitialOption}
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {comparisonMode === 'previous' && onViewParent && (
            <button
              onClick={onViewParent}
              className="text-xs font-medium px-3 py-1.5 rounded-md bg-[#F5F5F7] hover:bg-slate-200/80 text-[#0066CC]"
            >
              {uiText.followUpViewPriorReport}
            </button>
          )}
          {comparisonMode === 'initial' && onViewInitial && (
            <button
              onClick={onViewInitial}
              className="text-xs font-medium px-3 py-1.5 rounded-md bg-[#F5F5F7] hover:bg-slate-200/80 text-[#0E9F6E]"
            >
              {uiText.viewInitialReport}
            </button>
          )}
        </div>
      </div>
      <div className="mt-4 space-y-3">
        {companies.map(company => (
          <CompanyFollowUpRow
            key={company.id}
            company={company}
            language={language}
            comparisonMode={comparisonMode}
            baseline={baselinesByCompanyId[company.id] ?? null}
          />
        ))}
      </div>
    </section>
  );
};
