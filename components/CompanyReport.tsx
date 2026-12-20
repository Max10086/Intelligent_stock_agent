
import React, { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CompanyAnalysis, FollowUpBaseline, Language, QnAResult } from '../types.ts';
import { getUIText } from '../constants.ts';
import { formatFollowUpDate, formatPriceChangePct } from '../utils/followUpHelpers.ts';
import { useReturnTracking } from '../hooks/useReturnTracking.ts';
import { ReturnTrackingPanel } from './ReturnTrackingPanel.tsx';
import { formatDisplayPrice, formatMarketCapDisplay } from '../utils/priceFormat.ts';
import { sanitizeQuickTakeMarketCap } from '../utils/marketCapTextSanitize.ts';
import type { ComparisonBaselineMode } from '../utils/analysisTimeline.ts';
import { normalizeDisplayText, mergeBrokenEvidenceFragments } from '../utils/textNormalize.ts';
import { THESIS_SECTION_KEYS } from '../utils/synthesizeConclusionPrompt.ts';
import { classifyConclusion, getConclusionTagStyle } from '../utils/conclusionCategory.ts';
import { extractOfficialRating } from '../utils/analysisComplete.ts';
import { ChevronDownIcon, LinkIcon, LightBulbIcon, DocumentTextIcon, ChartBarIcon, BriefcaseIcon, ScaleIcon, ShieldExclamationIcon, StarIcon, CurrencyDollarIcon, BrainCircuitIcon, CalendarDaysIcon } from './icons.tsx';

interface CompanyReportProps {
  companyAnalysis: CompanyAnalysis;
  language: Language;
  reportId?: string;
  analysisTimestamp?: string;
  canFollowUp?: boolean;
  onFollowUp?: () => void;
  onStartAnalysis?: () => void;
  isCandidateRunning?: boolean;
  comparisonBaseline?: FollowUpBaseline | null;
  comparisonMode?: ComparisonBaselineMode;
  isLoadingDetails?: boolean;
}

interface PeriodPoint {
  score: number;
  label: string;
}

const parsePeriods = (text: string): PeriodPoint[] => {
  const periods: PeriodPoint[] = [];
  const seen = new Set<string>();

  const addPeriod = (label: string, score: number) => {
    const key = `${label}-${score}`;
    if (!seen.has(key)) {
      seen.add(key);
      periods.push({ label, score });
    }
  };

  const monthMatches = text.matchAll(/\b(20\d{2})[-/.](0?[1-9]|1[0-2])\b/g);
  for (const match of monthMatches) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    addPeriod(`${year}-${String(month).padStart(2, '0')}`, year * 100 + month);
  }

  // Chinese month format, e.g. 2026年3月
  const monthCnMatches = text.matchAll(/(20\d{2})年\s*(0?[1-9]|1[0-2])月/g);
  for (const match of monthCnMatches) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    addPeriod(`${year}-${String(month).padStart(2, '0')}`, year * 100 + month);
  }

  const quarterMatches = text.matchAll(/\b(20\d{2})\s*[- ]?Q([1-4])\b/gi);
  for (const match of quarterMatches) {
    const year = Number(match[1]);
    const quarter = Number(match[2]);
    addPeriod(`${year}-Q${quarter}`, year * 100 + quarter * 3);
  }

  const quarterCnMatches = text.matchAll(/(20\d{2})年\s*([1-4])季度/g);
  for (const match of quarterCnMatches) {
    const year = Number(match[1]);
    const quarter = Number(match[2]);
    addPeriod(`${year}-Q${quarter}`, year * 100 + quarter * 3);
  }

  // Chinese quarter format with numerals, e.g. 2026年第一季度 / 2026年一季度
  const quarterCnWordMatches = text.matchAll(/(20\d{2})年\s*第?\s*([一二三四])\s*季度/g);
  const quarterWordMap: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4 };
  for (const match of quarterCnWordMatches) {
    const year = Number(match[1]);
    const quarter = quarterWordMap[match[2]];
    if (quarter) {
      addPeriod(`${year}-Q${quarter}`, year * 100 + quarter * 3);
    }
  }

  const annualMatches = text.matchAll(/(20\d{2})\s*(annual|year-end|fy|fiscal year|年报|财年|年度报告)/gi);
  for (const match of annualMatches) {
    const year = Number(match[1]);
    addPeriod(`${year}-FY`, year * 100 + 12);
  }

  return periods;
};

const buildFreshnessAudit = (qna: QnAResult[]) => {
  const now = new Date();
  const cutoff = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
  const cutoffScore = cutoff.getFullYear() * 100 + (cutoff.getMonth() + 1);
  const currentYear = now.getFullYear();
  const month = now.getMonth() + 1;
  const latestQuarterTarget =
    month <= 4 ? { year: currentYear - 1, quarter: 3 } :
    month <= 7 ? { year: currentYear, quarter: 1 } :
    month <= 10 ? { year: currentYear, quarter: 2 } :
    { year: currentYear, quarter: 3 };
  const latestAnnualYearTarget = currentYear - 1;

  let latest: PeriodPoint | null = null;
  let recentCount = 0;
  let fallbackCount = 0;
  let hasLatestQuarter = false;
  let hasLatestAnnual = false;

  for (const item of qna) {
    const sourceText = (item.sources || [])
      .map((source) => `${source.title || ''} ${source.uri || ''}`)
      .join(' ');
    const combinedText = `${item.question || ''}\n${item.answer || ''}\n${sourceText}`;
    const periods = parsePeriods(combinedText);

    if (periods.some((period) => period.score >= cutoffScore)) {
      recentCount += 1;
    }

    if (periods.some((period) => period.label.startsWith(`${latestQuarterTarget.year}-Q${latestQuarterTarget.quarter}`))) {
      hasLatestQuarter = true;
    }
    if (new RegExp(`(${latestAnnualYearTarget}[\\s-]*(annual|year-end|fy|fiscal year|年报|财年|年度报告))`, 'i').test(combinedText)) {
      hasLatestAnnual = true;
    }

    const bestForAnswer = periods.sort((a, b) => b.score - a.score)[0];
    if (bestForAnswer) {
      if (!latest || bestForAnswer.score > latest.score) {
        latest = bestForAnswer;
      }
      const year = Math.floor(bestForAnswer.score / 100);
      if (year <= currentYear - 2) {
        fallbackCount += 1;
      }
    } else {
      fallbackCount += 1;
    }
  }

  return {
    latestLabel: latest?.label || 'N/A',
    recentCoverage: qna.length > 0 ? `${recentCount}/${qna.length}` : '0/0',
    hasLatestQuarter,
    hasLatestAnnual,
    latestQuarterLabel: `${latestQuarterTarget.year}-Q${latestQuarterTarget.quarter}`,
    latestAnnualLabel: `${latestAnnualYearTarget}-FY`,
    fallbackCount,
  };
};

const AccordionItem: React.FC<{ item: QnAResult; language: Language }> = ({ item, language }) => {
  const [isOpen, setIsOpen] = useState(false);
  const uiText = getUIText(language);

  return (
    <div className="border-b border-slate-900/10">
      <h3>
        <button
          onClick={() => setIsOpen(!isOpen)}
          className="flex justify-between items-center w-full py-4 px-2 text-left text-[#3A3A3C] hover:bg-[#F5F5F7]"
          aria-expanded={isOpen}
        >
          <span className="font-medium">{item.question}</span>
          <ChevronDownIcon className={`w-5 h-5 transform transition-transform ${isOpen ? 'rotate-180' : ''}`} />
        </button>
      </h3>
      {isOpen && (
        <div className="p-4 bg-[#F5F5F7] fade-in">
          <div className="prose prose-slate prose-sm max-w-none text-[#3A3A3C]">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{item.answer}</ReactMarkdown>
          </div>
          {item.sources && item.sources.length > 0 && (
            <div className="mt-4">
              <h4 className="text-xs font-semibold text-[#6E6E73] uppercase tracking-wider">{uiText.sources}</h4>
              <ul className="mt-2 space-y-1">
                {item.sources.map((source, i) => (
                  <li key={i} className="flex items-center">
                    <LinkIcon className="w-3 h-3 mr-2 text-[#86868B]" />
                    <a href={source.uri} target="_blank" rel="noopener noreferrer" className="text-xs text-[#0066CC] hover:underline truncate">
                      {source.title || source.uri}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const ConclusionSection: React.FC<{ title: string; data: { summary: string; evidence: string[] }; language: Language }> = ({ title, data, language }) => {
    const uiText = getUIText(language);
    const iconMap: { [key: string]: React.FC<any> } = {
        [uiText.conclusion.UpstreamSupplyChain]: BriefcaseIcon,
        [uiText.conclusion.MarketPosition]: ChartBarIcon,
        [uiText.conclusion.BusinessModel]: LightBulbIcon,
        [uiText.conclusion.Financials]: ScaleIcon,
        [uiText.conclusion.OutlookRisks]: ShieldExclamationIcon,
        [uiText.conclusion.MarketSentiment]: BrainCircuitIcon,
        [uiText.conclusion.IndustryCycle]: CalendarDaysIcon,
        [uiText.conclusion.ExpectationGap]: StarIcon,
    };
    const Icon = iconMap[title] || DocumentTextIcon;

    const evidenceList = mergeBrokenEvidenceFragments(
      Array.isArray(data?.evidence) ? data.evidence.map(e => String(e || '')) : []
    );
    return (
        <div className="bg-[#F5F5F7] p-4 rounded-lg">
            <h4 className="text-lg font-semibold text-[#1D1D1F] flex items-center gap-2"><Icon className="w-5 h-5 text-[#0066CC]" /> {title}</h4>
            <div className="mt-2 prose prose-slate prose-sm max-w-none text-[#3A3A3C]">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{normalizeDisplayText(data.summary)}</ReactMarkdown>
            </div>
            <details className="mt-3 text-xs">
                <summary className="cursor-pointer font-medium text-[#6E6E73] hover:text-[#1D1D1F]">{uiText.conclusion.evidence}</summary>
                <ul className="mt-2 pl-5 list-disc space-y-1 text-[#6E6E73]">
                    {evidenceList.map((e, i) => <li key={i}>{normalizeDisplayText(e)}</li>)}
                </ul>
            </details>
        </div>
    );
};

export const CompanyReport: React.FC<CompanyReportProps> = ({
  companyAnalysis,
  language,
  reportId,
  analysisTimestamp,
  canFollowUp = false,
  onFollowUp,
  onStartAnalysis,
  isCandidateRunning = false,
  comparisonBaseline = null,
  comparisonMode = 'previous',
  isLoadingDetails = false,
}) => {
  const uiText = getUIText(language);
  const { profile, quickTake, status, qna, conclusion, finalConclusion, error: companyError } = companyAnalysis;
  const [isLaunching, setIsLaunching] = useState(false);
  const { openAndTrack, getCompanyResult, isRefreshing } = useReturnTracking();
  const tracking = getCompanyResult(companyAnalysis.id);
  const freshnessAudit = buildFreshnessAudit(qna);
  const yesLabel = language === 'cn' ? '是' : 'Yes';
  const noLabel = language === 'cn' ? '否' : 'No';

  const handleStartAnalysis = () => {
    if (!onStartAnalysis || isLaunching || isCandidateRunning) return;
    setIsLaunching(true);
    void Promise.resolve(onStartAnalysis()).catch(() => undefined).finally(() => setIsLaunching(false));
  };

  const conclusionSections = conclusion
    ? THESIS_SECTION_KEYS.map(key => ({
        title: uiText.conclusion[key],
        data: conclusion[key],
      }))
    : [];
  const finalBulletPoints = Array.isArray(finalConclusion?.bullet_points)
    ? finalConclusion!.bullet_points
    : [];

  const getRatingTextColor = (category: ReturnType<typeof classifyConclusion>): string => {
    if (category === 'sell') return 'text-[#D93025]';
    if (category === 'strong_buy' || category === 'buy' || category === 'overweight') {
      return 'text-[#0E9F6E]';
    }
    return 'text-[#0066CC]';
  };

  const renderOverallConclusion = (text: string, conclusionForRating?: typeof finalConclusion) => {
    const normalized = normalizeDisplayText(text);
    if (!normalized) return <p className="text-[#6E6E73]">N/A</p>;

    const ratingCategory = classifyConclusion(
      extractOfficialRating(conclusionForRating ?? text) || text
    );
    const ratingColor = getRatingTextColor(ratingCategory);
    const bodyColor = 'text-[#0066CC]';

    const leadMatch = normalized.match(/^(.+?[。.!？?])\s*(.*)$/s);
    if (!leadMatch) {
      return (
        <p className={`text-lg font-bold ${bodyColor} leading-relaxed`}>{normalized}</p>
      );
    }

    const [, lead, rest] = leadMatch;
    const ratingPrefixMatch = lead.match(
      /^((?:强烈买入|强力买入|买入|增持|卖出|减持|持有|Strong Buy|Buy|Overweight|Hold|Reduce|Sell)(?:[（(][^）)]+[）)])?)([。.!？?]?)([\s\S]*)$/i
    );

    const ratingSpan = ratingPrefixMatch ? (
      <>
        <span className={ratingColor}>
          {ratingPrefixMatch[1]}
          {ratingPrefixMatch[2]}
        </span>
        {ratingPrefixMatch[3]?.trim() ? (
          <span className={bodyColor}>{ratingPrefixMatch[3].trim()}</span>
        ) : null}
      </>
    ) : (
      <span className={bodyColor}>{lead}</span>
    );

    return (
      <>
        <p className="text-xl font-bold leading-snug mb-3">{ratingSpan}</p>
        {rest?.trim() ? (
          <p className={`text-lg font-bold ${bodyColor} leading-relaxed`}>{rest.trim()}</p>
        ) : null}
      </>
    );
  };

  const formatPrice = (priceStr: string) => {
    if (!priceStr) return 'N/A';
    const price = parseFloat(priceStr);
    if (isNaN(price) || price === 0) return 'N/A';
    const currency = profile.exchange === 'HKEX' ? 'HKD' : (profile.exchange === 'SSE' || profile.exchange === 'SZSE') ? 'CNY' : 'USD';
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(price);
  }

  const getChangeColor = (changeStr?: string) => {
    if (!changeStr) return 'text-[#6E6E73]';
    const change = parseFloat(changeStr);
    if (isNaN(change)) return 'text-[#6E6E73]';
    if (change > 0) return 'text-[#0E9F6E]';
    if (change < 0) return 'text-[#D93025]';
    return 'text-[#6E6E73]';
  };

  const formatMetricNumber = (value?: string) => {
    if (!value) return 'N/A';
    const parsed = parseFloat(value);
    if (isNaN(parsed)) return 'N/A';
    return parsed.toFixed(2);
  };

  const formatPe = (value?: string) => {
    if (!value) return 'N/A';
    const parsed = parseFloat(value);
    if (isNaN(parsed)) return 'N/A';
    if (parsed < 0) return uiText.profitLoss;
    return parsed.toFixed(2);
  };

  const getDisplayMarketCaps = () => {
    const totalRaw = parseFloat((profile.marketCap || '').replace(/,/g, ''));
    const floatRaw = parseFloat((profile.floatMarketCap || '').replace(/,/g, ''));

    const totalValid = Number.isFinite(totalRaw) && totalRaw > 0;
    const floatValid = Number.isFinite(floatRaw) && floatRaw > 0;

    // Safety normalization:
    // if both exist but are reversed in historical payloads, ensure total >= float.
    if (totalValid && floatValid && floatRaw > totalRaw) {
      return {
        total: profile.floatMarketCap,
        float: profile.marketCap,
      };
    }

    return {
      total: profile.marketCap,
      float: profile.floatMarketCap,
    };
  };

  const displayCaps = getDisplayMarketCaps();
  const displayQuickTake = sanitizeQuickTakeMarketCap(
    (quickTake || '').trim(),
    profile,
    language
  );
  const priceChange = comparisonBaseline
    ? formatPriceChangePct(comparisonBaseline.price, profile.currentPrice)
    : null;
  const livePrice = tracking?.currentPrice || profile.currentPrice;

  const followUpBanner = canFollowUp && onFollowUp ? (
    <div className="rounded-lg border border-amber-700/40 bg-[#FEF4E6] p-4 flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-[#B45309]">
        {language === 'cn'
          ? '股价与市场环境可能已变化，可基于上次报告发起跟进分析。'
          : 'Price and market context may have changed. Start a follow-up from the prior report.'}
      </p>
      <button
        onClick={onFollowUp}
        className="px-4 py-2 rounded-md bg-amber-700 hover:bg-amber-600 text-white text-sm font-semibold shrink-0"
      >
        {uiText.followUpCompany}
      </button>
    </div>
  ) : null;

  useEffect(() => {
    if (!reportId || !analysisTimestamp || !profile.currentPrice) return;
    void openAndTrack({
      sourceType: 'analysis_report',
      sourceId: reportId,
      companies: [
        {
          companyKey: companyAnalysis.id,
          ticker: profile.ticker,
          exchange: profile.exchange,
          name: profile.name,
          anchorPrice: profile.currentPrice,
          anchorDate: analysisTimestamp,
        },
      ],
    }).catch(error => {
      console.warn('Failed to record report return tracking:', error);
    });
  }, [
    reportId,
    analysisTimestamp,
    companyAnalysis.id,
    profile.ticker,
    profile.exchange,
    profile.name,
    profile.currentPrice,
    openAndTrack,
  ]);

  return (
    <div className="space-y-8 fade-in">
      {status === 'awaiting_user' && onStartAnalysis && (
        <div className="rounded-lg border border-blue-700/40 bg-[#EBF3FF] p-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-[#0066CC]">{uiText.startCandidateAnalysisHint}</p>
          <button
            type="button"
            onClick={handleStartAnalysis}
            disabled={isLaunching}
            className="px-4 py-2 rounded-md bg-[#0066CC] hover:bg-[#0052A3] text-white text-sm font-semibold disabled:opacity-70 disabled:cursor-not-allowed inline-flex items-center gap-2"
          >
            {isLaunching && <span className="spinner w-4 h-4" aria-hidden="true" />}
            {isLaunching ? uiText.candidateAnalyzing : uiText.startCandidateAnalysis}
          </button>
        </div>
      )}

      {status === 'error' && onStartAnalysis && (
        <div className="rounded-lg border border-red-700/40 bg-[#FDECEB] p-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-[#D93025]">
            {companyError ||
              (language === 'cn' ? '候选公司分析失败，可重试。' : 'Candidate analysis failed. You can retry.')}
          </p>
          <button
            type="button"
            onClick={handleStartAnalysis}
            disabled={isLaunching}
            className="px-4 py-2 rounded-md bg-[#0066CC] hover:bg-[#0052A3] text-white text-sm font-semibold disabled:opacity-70 disabled:cursor-not-allowed inline-flex items-center gap-2"
          >
            {isLaunching && <span className="spinner w-4 h-4" aria-hidden="true" />}
            {isLaunching
              ? uiText.candidateAnalyzing
              : language === 'cn'
                ? '重试分析'
                : 'Retry Analysis'}
          </button>
        </div>
      )}

      {isCandidateRunning && (
        <div className="text-center py-8 bg-[#F5F5F7] rounded-lg border border-slate-900/10">
          <div className="spinner w-8 h-8 mx-auto"></div>
          <p className="mt-2 text-[#6E6E73]">
            {language === 'cn' ? '正在分析候选公司…' : 'Analyzing candidate company…'}
          </p>
        </div>
      )}

      {comparisonBaseline && (
        <section className="rounded-lg border border-blue-800/40 bg-[#EBF3FF] p-4 text-sm">
          <p className="text-[#0066CC] font-semibold">
            {comparisonMode === 'previous' ? uiText.compareVsPrevious : uiText.compareVsInitial}
          </p>
          <p className="text-[11px] text-[#86868B] mt-1">
            {uiText.compareBaselineDate}: {formatFollowUpDate(comparisonBaseline.analysisDate, language)}
          </p>
          <div className="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <p className="text-[#86868B]">{uiText.followUpPriorPrice}</p>
              <p className="text-[#1D1D1F]">{comparisonBaseline.price}</p>
            </div>
            <div>
              <p className="text-[#86868B]">{uiText.followUpCurrentPrice}</p>
              <p className="text-[#1D1D1F]">{profile.currentPrice}</p>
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
          {comparisonBaseline.overallConclusion && (
            <p className="mt-2 text-xs text-[#6E6E73] line-clamp-2">
              {uiText.followUpPriorConclusion}: {comparisonBaseline.overallConclusion}
            </p>
          )}
        </section>
      )}

      {reportId && analysisTimestamp && profile.currentPrice && (
        <ReturnTrackingPanel
          language={language}
          ticker={profile.ticker}
          exchange={profile.exchange}
          anchorPrice={tracking?.anchorPrice || profile.currentPrice}
          anchorDate={tracking?.anchorDate || analysisTimestamp}
          currentPrice={livePrice}
          returnPct={tracking?.returnPct}
          timeline={tracking?.timeline}
          isLoading={isRefreshing && !tracking}
        />
      )}

      <section className="bg-[#F5F5F7] p-6 rounded-lg shadow-lg">
        <h3 className="text-xl font-bold text-[#1D1D1F] mb-4">{uiText.companyProfile}</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-sm">
          <div className="md:col-span-1">
              <p className="text-[#6E6E73]">{profile.name}</p>
              <p className="text-lg font-semibold text-[#1D1D1F]">{profile.ticker} ({profile.exchange})</p>
              {displayQuickTake && (
                <p className="mt-4 text-sm leading-6 text-[#3A3A3C]">
                  {displayQuickTake}
                </p>
              )}
          </div>
          <div className="md:col-span-2 grid grid-cols-2 lg:grid-cols-3 gap-3">
              <div className="rounded-md bg-white p-3 min-h-[84px] flex flex-col justify-between">
                  <p className="text-[#6E6E73] flex items-center gap-1"><CurrencyDollarIcon className="w-4 h-4"/> {uiText.currentPrice}</p>
                  <p className="text-lg font-semibold text-[#1D1D1F]">
                    {formatDisplayPrice(livePrice, profile.exchange)}
                    {isRefreshing && !tracking?.currentPrice && (
                      <span className="ml-1 text-[10px] text-[#86868B] font-normal">
                        {language === 'cn' ? '更新中…' : 'updating…'}
                      </span>
                    )}
                  </p>
              </div>
              <div className="rounded-md bg-white p-3 min-h-[84px] flex flex-col justify-between">
                  <p className="text-[#6E6E73]">{uiText.dayChangePct}</p>
                  <p className={`text-lg font-semibold ${getChangeColor(profile.dayChangePct)}`}>{profile.dayChangePct || 'N/A'}</p>
              </div>
              <div className="rounded-md bg-white p-3 min-h-[84px] flex flex-col justify-between">
                  <p className="text-[#6E6E73]">{uiText.high52w}/{uiText.low52w}</p>
                  <p className="text-lg font-semibold text-[#1D1D1F]">
                    {formatPrice(profile.high52w || '')} / {formatPrice(profile.low52w || '')}
                  </p>
              </div>
              <div className="rounded-md bg-white p-3 min-h-[84px] flex flex-col justify-between">
                  <p className="text-[#6E6E73]">{uiText.peTtm}</p>
                  <p className="text-lg font-semibold text-[#1D1D1F]">{formatPe(profile.peTtm)}</p>
              </div>
              <div className="rounded-md bg-white p-3 min-h-[84px] flex flex-col justify-between">
                  <p className="text-[#6E6E73]">{uiText.marketCap}</p>
                  <p className="text-lg font-semibold text-[#1D1D1F]">{formatMarketCapDisplay(displayCaps.total, profile.exchange, profile.currency)}</p>
              </div>
              <div className="rounded-md bg-white p-3 min-h-[84px] flex flex-col justify-between">
                  <p className="text-[#6E6E73]">{uiText.floatMarketCap}</p>
                  <p className="text-lg font-semibold text-[#1D1D1F]">{formatMarketCapDisplay(displayCaps.float, profile.exchange, profile.currency)}</p>
              </div>
          </div>
        </div>
      </section>

      {qna.length > 0 && (
        <section className="bg-[#F5F5F7] p-4 rounded-lg border border-blue-900/60">
          <h3 className="text-sm font-semibold text-[#0066CC] mb-2">{uiText.freshnessAuditTitle}</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs text-[#3A3A3C]">
            <p>{uiText.freshnessLatestPeriod}: <span className="text-[#1D1D1F]">{freshnessAudit.latestLabel}</span></p>
            <p>{uiText.freshnessRecentCoverage}: <span className="text-[#1D1D1F]">{freshnessAudit.recentCoverage}</span></p>
            <p>{uiText.freshnessLatestQuarter}: <span className={freshnessAudit.hasLatestQuarter ? 'text-[#0E9F6E]' : 'text-yellow-300'}>{freshnessAudit.hasLatestQuarter ? yesLabel : noLabel}</span> <span className="text-[#6E6E73]">({freshnessAudit.latestQuarterLabel})</span></p>
            <p>{uiText.freshnessLatestAnnual}: <span className={freshnessAudit.hasLatestAnnual ? 'text-[#0E9F6E]' : 'text-yellow-300'}>{freshnessAudit.hasLatestAnnual ? yesLabel : noLabel}</span> <span className="text-[#6E6E73]">({freshnessAudit.latestAnnualLabel})</span></p>
            <p>{uiText.freshnessFallbackCount}: <span className={freshnessAudit.fallbackCount > 0 ? 'text-yellow-300' : 'text-[#0E9F6E]'}>{freshnessAudit.fallbackCount}</span></p>
          </div>
        </section>
      )}

      {finalConclusion && (
        <section className="bg-[#F5F5F7] p-6 rounded-lg shadow-lg">
            <h3 className="text-xl font-bold text-[#1D1D1F] mb-4 flex items-center gap-2">
                <StarIcon className="w-6 h-6 text-[#B45309]" /> {uiText.finalConclusion}
            </h3>
            {finalConclusion.decision && (
              <div className="mb-4 flex flex-wrap items-center gap-2">
                {(() => {
                  const ratingCategory = classifyConclusion(extractOfficialRating(finalConclusion) || finalConclusion.overall_conclusion);
                  const ratingStyle = getConclusionTagStyle(ratingCategory);
                  return (
                    <span className={`px-2.5 py-1 rounded border text-sm font-medium ${ratingStyle.className}`}>
                      {uiText[ratingStyle.labelKey]}
                    </span>
                  );
                })()}
                <span className="px-2.5 py-1 rounded border border-slate-500/40 bg-slate-700/40 text-slate-200 text-sm">
                  {uiText.finalConclusionConfidence}: {finalConclusion.decision.confidence_score}/5
                </span>
                <span className="px-2.5 py-1 rounded border border-slate-500/40 bg-slate-700/40 text-slate-200 text-sm">
                  {uiText.finalConclusionBearDownside}: {finalConclusion.decision.bear_case_downside}
                </span>
                {finalConclusion.decision.gap_assessment && (
                  <span className={`px-2.5 py-1 rounded border text-sm ${
                    finalConclusion.decision.gap_assessment === 'Limited'
                      ? 'border-amber-500/40 bg-amber-500/10 text-[#B45309]'
                      : 'border-emerald-500/40 bg-emerald-500/10 text-[#0E9F6E]'
                  }`}>
                    {finalConclusion.decision.gap_assessment === 'Limited'
                      ? uiText.finalConclusionGapLimited
                      : uiText.finalConclusionGapSignificant}
                  </span>
                )}
              </div>
            )}
            {finalConclusion.decision?.thesis_invalidation && (
              <p className="mb-4 text-sm text-[#6E6E73]">
                <span className="text-[#86868B]">{uiText.finalConclusionInvalidation}: </span>
                {normalizeDisplayText(finalConclusion.decision.thesis_invalidation)}
              </p>
            )}
            <div className="mb-5 rounded-lg border border-blue-500/35 bg-[#EBF3FF] p-5 shadow-inner">
              {renderOverallConclusion(finalConclusion.overall_conclusion, finalConclusion)}
            </div>
            {finalConclusion.vs_prior && (
              <div className="mb-4 rounded-md bg-white p-3 text-sm space-y-2">
                {finalConclusion.vs_prior.prior_overall_conclusion && (
                  <p className="text-[#6E6E73]">
                    {uiText.followUpPriorConclusion}:{' '}
                    <span className="text-[#1D1D1F]">{normalizeDisplayText(finalConclusion.vs_prior.prior_overall_conclusion)}</span>
                  </p>
                )}
                {finalConclusion.vs_prior.rating_change && (
                  <p className={
                    finalConclusion.vs_prior.rating_change === 'upgrade'
                      ? 'text-[#0E9F6E]'
                      : finalConclusion.vs_prior.rating_change === 'downgrade'
                        ? 'text-[#D93025]'
                        : 'text-[#3A3A3C]'
                  }>
                    {finalConclusion.vs_prior.rating_change === 'upgrade'
                      ? uiText.followUpRatingUpgrade
                      : finalConclusion.vs_prior.rating_change === 'downgrade'
                        ? uiText.followUpRatingDowngrade
                        : uiText.followUpRatingMaintain}
                  </p>
                )}
                {finalConclusion.vs_prior.change_summary && (
                  <p className="text-[#3A3A3C]">{normalizeDisplayText(finalConclusion.vs_prior.change_summary)}</p>
                )}
              </div>
            )}
            <div className="space-y-5">
                <h4 className="text-sm font-semibold uppercase tracking-wide text-[#6E6E73]">
                  {uiText.finalConclusionKeyArguments}
                </h4>
                {finalBulletPoints.map((point, index) => {
                    const evidenceList = mergeBrokenEvidenceFragments(
                      Array.isArray(point?.evidence) ? point.evidence.map(e => String(e || '')) : []
                    );
                    return (
                    <div key={index} className="border-l-4 border-blue-500/80 pl-4">
                        <p className="text-base font-semibold text-gray-50">{normalizeDisplayText(point?.argument) || '-'}</p>
                        <ul className="mt-2 pl-5 list-disc space-y-1.5 text-[#3A3A3C] text-sm leading-relaxed">
                            {evidenceList.map((e, i) => <li key={i}>{normalizeDisplayText(e)}</li>)}
                        </ul>
                    </div>
                )})}
            </div>
        </section>
      )}

      {followUpBanner}

      {conclusion && (
        <section>
          <h3 className="text-xl font-bold text-[#1D1D1F] mb-4">{uiText.investmentThesis}</h3>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {conclusionSections.filter(s => s && s.data).map(section => (
                <ConclusionSection key={section.title} title={section.title} data={section.data} language={language} />
            ))}
          </div>
        </section>
      )}

      {qna.length > 0 && (
        <section>
          <h3 className="text-xl font-bold text-[#1D1D1F] mb-4">{uiText.detailedAnalysis}</h3>
          <div className="bg-[#F5F5F7] rounded-lg shadow-lg overflow-hidden">
            {qna.map((item, index) => (
              <AccordionItem key={index} item={item} language={language} />
            ))}
          </div>
        </section>
      )}

      {status !== 'pending' &&
        status !== 'generating_questions' &&
        status !== 'awaiting_user' &&
        !isCandidateRunning &&
        qna.length === 0 &&
        status !== 'complete' &&
        status !== 'error' && (
        <div className="text-center py-8">
          <div className="spinner w-8 h-8 mx-auto"></div>
          <p className="mt-2 text-[#6E6E73]">Fetching detailed analysis...</p>
        </div>
      )}

      {status === 'complete' && qna.length > 0 && (!conclusion || !finalConclusion) && (
        <div className="text-center py-6 bg-yellow-900/20 border border-yellow-600/50 rounded-lg mb-6">
          <p className="text-yellow-300">
            {language === 'cn'
              ? '详细问答已完成，但投资论点或最终结论缺失。请使用上方「补全未完成部分」按钮继续。'
              : 'Q&A is complete, but the investment thesis or final conclusion is missing. Use "Complete Missing Sections" above to resume.'}
          </p>
        </div>
      )}

      {status === 'complete' && qna.length === 0 && !conclusion && !finalConclusion && (
        <div className="text-center py-8 bg-yellow-900/20 border border-yellow-600/50 rounded-lg">
          <p className="text-yellow-300">
            {language === 'cn'
              ? '分析已完成，但报告内容未能正确加载。请尝试重新分析。'
              : 'Analysis completed, but report content failed to load. Please try running the analysis again.'}
          </p>
        </div>
      )}

      {status === 'complete' && qna.length === 0 && (conclusion || finalConclusion) && isLoadingDetails && (
        <div className="text-center py-8 border border-blue-500/30 bg-[#EBF3FF] rounded-lg">
          <div className="spinner w-8 h-8 mx-auto"></div>
          <p className="mt-2 text-[#0066CC] text-sm">
            {language === 'cn' ? '正在加载问答详情…' : 'Loading Q&A details…'}
          </p>
        </div>
      )}
    </div>
  );
};
