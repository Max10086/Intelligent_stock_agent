import React, { useMemo, useState } from 'react';
import type { Language } from '../../types.ts';
import type {
  InstitutionalResearchContext,
  ThirteenFSignalType,
} from '../../types/thirteenF.ts';
import type {
  ConvictionDossier,
  ConvictionFunnelResponse,
  StrikeZoneSlot,
} from '../../types/convictionFunnel.ts';
import type { AddWatchpoolPayload } from '../../hooks/useThirteenFWatchpool.ts';
import { MAX_STRIKE_ZONE_SLOTS } from '../../hooks/useStrikeZone.ts';
import { formatUsdCompact } from '../../utils/thirteenFFormat.ts';
import {
  formatSignedPct,
  formatUsdPrice,
  MiniSparkline,
  ReplicabilityGauge,
  replicabilityTierMeta,
} from './replicabilityUi.tsx';
import { AsymmetryScatterMap } from './AsymmetryScatterMap.tsx';

interface SmartMoneySignalsViewProps {
  language: Language;
  data: ConvictionFunnelResponse | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  strikeZoneSlots: StrikeZoneSlot[];
  remainingStrikeSlots: number;
  isInStrikeZone: (ticker: string) => boolean;
  onPromoteToStrikeZone: (params: {
    dossier: ConvictionDossier;
    userThesisNote: string;
    replaceTicker?: string | null;
  }) => void;
  onDemoteStrikeSlotToWatchpool: (slot: StrikeZoneSlot) => void;
  isInWatchpool: (ticker: string) => boolean;
  onToggleWatchpool: (payload: AddWatchpoolPayload) => void;
  onLookupTicker: (ticker: string) => void;
  onOpenInstitution: (cik: string) => void;
  onOpenInsightsTab: () => void;
  onOpenIngestModal: (prefillTicker?: string) => void;
  onLaunchAiResearch: (context: InstitutionalResearchContext) => void;
}

type FunnelFilterKey =
  | 'ALL'
  | 'STRIKE_5X'
  | 'WATCH_3X'
  | 'THREE_PLUS'
  | 'ALIGNED'
  | 'DIVERGENT';

const signalTypeLabel = (type: ThirteenFSignalType, language: Language): string => {
  if (language === 'cn') {
    if (type === 'NEW') return '重仓新建';
    if (type === 'ADD_STREAK') return '连续加仓';
    if (type === 'CONSENSUS') return '多机构共识';
    if (type === 'STAKE_13D') return '13D 举牌';
    return '撤退警示';
  }
  if (type === 'NEW') return 'New Stake';
  if (type === 'ADD_STREAK') return 'Add Streak';
  if (type === 'CONSENSUS') return 'Consensus';
  if (type === 'STAKE_13D') return '13D Filing';
  return 'Exit Alert';
};

const PillarDot: React.FC<{
  label: string;
  lit: boolean;
  tone?: 'blue' | 'emerald';
  title: string;
}> = ({ label, lit, tone = 'blue', title }) => {
  const litClass =
    tone === 'emerald'
      ? 'bg-[#0E9F6E] text-white border-[#0E9F6E]'
      : 'bg-[#0066CC] text-white border-[#0066CC]';
  return (
    <span
      title={title}
      className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-[11px] font-semibold border transition-colors ${
        lit
          ? litClass
          : 'bg-white text-[#86868B] border-[#D2D2D7]'
      }`}
    >
      {label}
    </span>
  );
};

export const SmartMoneySignalsView: React.FC<SmartMoneySignalsViewProps> = ({
  language,
  data,
  loading,
  error,
  onRefresh,
  strikeZoneSlots,
  remainingStrikeSlots,
  isInStrikeZone,
  onPromoteToStrikeZone,
  onDemoteStrikeSlotToWatchpool,
  isInWatchpool,
  onToggleWatchpool,
  onLookupTicker,
  onOpenInstitution,
  onOpenInsightsTab,
  onOpenIngestModal,
  onLaunchAiResearch,
}) => {
  const isCn = language === 'cn';
  const [selectedTheme, setSelectedTheme] = useState<string | null>(null);
  const [filterKey, setFilterKey] = useState<FunnelFilterKey>('ALL');
  const [viewMode, setViewMode] = useState<'list' | 'map'>('list');
  const [selectedTicker, setSelectedTicker] = useState<string | null>(null);
  const [showOverflow, setShowOverflow] = useState(false);

  // Promotion modal state
  const [promotingDossier, setPromotingDossier] = useState<ConvictionDossier | null>(null);
  const [thesisDraft, setThesisDraft] = useState('');
  const [replaceTicker, setReplaceTicker] = useState<string | null>(null);

  const topDossiers = data?.topDossiers ?? [];
  const overflowDossiers = data?.overflowDossiers ?? [];
  const themes = data?.themes ?? [];

  const filteredDossiers = useMemo(() => {
    const base = showOverflow ? [...topDossiers, ...overflowDossiers] : topDossiers;
    return base.filter((d) => {
      if (selectedTheme && !d.themes.includes(selectedTheme)) {
        return false;
      }
      if (filterKey === 'STRIKE_5X') {
        return (d.asymmetry?.riskRewardRatio ?? 0) >= 5.0;
      }
      if (filterKey === 'WATCH_3X') {
        return (d.asymmetry?.riskRewardRatio ?? 0) >= 3.0;
      }
      if (filterKey === 'THREE_PLUS') return d.litPillarsCount >= 3;
      if (filterKey === 'ALIGNED') {
        return d.wordActionAlignment === 'ALIGNED' || d.wordActionAlignment === 'CROSS_MATCH';
      }
      if (filterKey === 'DIVERGENT') {
        return d.wordActionAlignment === 'DIVERGENT' || d.signalType === 'EXIT_ALERT';
      }
      return true;
    });
  }, [topDossiers, overflowDossiers, showOverflow, selectedTheme, filterKey]);

  const activeDossier: ConvictionDossier | null = useMemo(() => {
    if (selectedTicker) {
      const fromFiltered = filteredDossiers.find((d) => d.ticker === selectedTicker);
      if (fromFiltered) return fromFiltered;
      const fromAll = [...topDossiers, ...overflowDossiers].find(
        (d) => d.ticker === selectedTicker
      );
      if (fromAll) return fromAll;
    }
    return filteredDossiers[0] ?? topDossiers[0] ?? null;
  }, [filteredDossiers, topDossiers, overflowDossiers, selectedTicker]);

  const toWatchpoolPayload = (d: ConvictionDossier): AddWatchpoolPayload => ({
    ticker: d.ticker,
    companyName: d.companyName,
    sector: d.sector,
    trackedCiks: d.institutions.map((i) => i.cik),
    trackedInstitutionNames: d.institutions.map((i) => i.name),
    sourceSignalType: d.signalType,
    addedPriceUsd: d.replicability.currentPriceUsd,
    addedEstCostUsd: d.replicability.estimatedCostUsd,
    statusTag: d.pillars.price.lit ? 'TO_RESEARCH' : 'WAITING_DIP',
  });

  const toAiContext = (
    d: ConvictionDossier,
    userNote?: string | null
  ): InstitutionalResearchContext => ({
    ticker: d.ticker,
    companyName: d.companyName,
    quarter: d.quarter,
    replicabilityScore: d.replicability.score,
    estimatedCostUsd: d.replicability.estimatedCostUsd,
    currentPriceUsd: d.replicability.currentPriceUsd,
    priceVsCostPct: d.replicability.priceVsCostPct,
    holders: d.institutions.map((i) => ({
      institutionName: i.name,
      action: i.action,
      portfolioWeightPct: i.portfolioWeightPct,
      holdingQuarters: i.holdingQuarters,
      convictionScore: d.convictionScore,
    })),
    userNote: userNote ?? null,
    commentaryExcerpts: d.commentaries.map((c) => ({
      sourceName: c.sourceName,
      title: c.title,
      stance: c.stance,
      thesisCn: c.thesisCn,
    })),
  });

  const openPromoteModal = (dossier: ConvictionDossier) => {
    const existingSlot = strikeZoneSlots.find((s) => s.ticker === dossier.ticker);
    setPromotingDossier(dossier);
    setThesisDraft(
      existingSlot?.userThesisNote ||
        (dossier.commentaries[0]?.thesisCn
          ? `${dossier.commentaries[0].thesisCn}`
          : '')
    );
    setReplaceTicker(
      !existingSlot && strikeZoneSlots.length >= MAX_STRIKE_ZONE_SLOTS
        ? strikeZoneSlots[0]?.ticker ?? null
        : null
    );
  };

  const handleConfirmPromote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!promotingDossier || !thesisDraft.trim()) return;
    const isAlreadyIn = isInStrikeZone(promotingDossier.ticker);
    if (!isAlreadyIn && strikeZoneSlots.length >= MAX_STRIKE_ZONE_SLOTS && !replaceTicker) {
      return;
    }
    onPromoteToStrikeZone({
      dossier: promotingDossier,
      userThesisNote: thesisDraft.trim(),
      replaceTicker: isAlreadyIn ? null : replaceTicker,
    });
    setPromotingDossier(null);
    setThesisDraft('');
    setReplaceTicker(null);
  };

  const handleSlotAiFollowUp = (slot: StrikeZoneSlot) => {
    const matched = [...topDossiers, ...overflowDossiers].find(
      (d) => d.ticker === slot.ticker
    );
    if (matched) {
      onLaunchAiResearch(toAiContext(matched, slot.userThesisNote));
      return;
    }
    onLaunchAiResearch({
      ticker: slot.ticker,
      companyName: slot.companyName,
      quarter: data?.quarter ?? '2025-Q4',
      replicabilityScore: null,
      estimatedCostUsd: slot.estimatedCostUsd,
      currentPriceUsd: slot.currentPriceUsd,
      priceVsCostPct: slot.priceVsCostPct,
      holders: slot.primaryInstitutionName
        ? [
            {
              institutionName: slot.primaryInstitutionName,
              action: 'HOLD',
              portfolioWeightPct: 0,
              holdingQuarters: 1,
              convictionScore: slot.convergenceScore,
            },
          ]
        : [],
      userNote: slot.userThesisNote,
    });
  };

  return (
    <div className="space-y-5">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight text-[#1D1D1F] leading-tight">
            {isCn ? '三阶信念漏斗' : 'Conviction Funnel'}
          </h1>
          <p className="text-[13px] text-[#6E6E73] mt-1">
            {isCn
              ? `言（机构评论）× 行（13F 仓位）× 实（AI 财报深研）× 价（成本安全垫）四维收敛至 Top 20 与 ≤3 黄金击球区`
              : 'Converging Words, 13F Action, AI Fundamental Research, and Cost-Zone Price into Top 20 & ≤3 Strike Zone.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenIngestModal()}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#0066CC] hover:bg-[#0055B3] text-white px-4 py-2 text-[13px] font-medium shadow-sm transition-colors"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 5v14M5 12h14" />
            </svg>
            <span>{isCn ? '10 秒投喂评论 / PDF' : 'Ingest Commentary'}</span>
          </button>
          <button
            type="button"
            onClick={onOpenInsightsTab}
            className="inline-flex items-center gap-1.5 rounded-full bg-white hover:bg-[#F5F5F7] text-[#1D1D1F] border border-[#D2D2D7] px-3.5 py-2 text-[13px] font-medium transition-colors"
          >
            <span>
              {isCn
                ? `洞见库 (${data?.stats.insightsCount ?? 0})`
                : `Insights (${data?.stats.insightsCount ?? 0})`}
            </span>
          </button>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-full bg-white hover:bg-[#F5F5F7] text-[#1D1D1F] border border-[#D2D2D7] px-3.5 py-2 text-[13px] font-medium transition-colors disabled:opacity-50"
          >
            <svg
              className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
              <path d="M21 3v5h-5" />
            </svg>
            <span>{loading ? (isCn ? '收敛中' : 'Syncing') : isCn ? '刷新' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* Stage 1: Persistent ≤3 Strike-Zone Slots */}
      <section className="rounded-2xl ta-surface p-4 sm:p-5 border border-[#E5E5EA]">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center justify-center w-7 h-7 rounded-xl bg-[#1D1D1F] text-white">
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="9" />
                <circle cx="12" cy="12" r="5" />
                <circle cx="12" cy="12" r="1.5" fill="currentColor" />
              </svg>
            </span>
            <div>
              <h2 className="text-[15px] font-semibold text-[#1D1D1F] leading-snug">
                {isCn ? '黄金击球区 · 严控 ≤3 专属席位' : 'Golden Strike Zone · Max 3 Slots'}
              </h2>
              <p className="text-[12px] text-[#6E6E73]">
                {isCn
                  ? `已占 ${strikeZoneSlots.length} / 3 席 · 仅在你看懂商业逻辑且多维印证后手动晋升，满 3 席需先淘汰 1 席`
                  : `${strikeZoneSlots.length} / 3 occupied · Promote only high-conviction ideas you truly understand.`}
              </p>
            </div>
          </div>
          {data && (
            <div className="flex items-center gap-2 text-[12px] text-[#6E6E73] tabular-nums">
              <span className="px-2.5 py-1 rounded-full bg-[#F5F5F7] border border-[#E5E5EA]">
                {isCn
                  ? `${data.totalRawCandidates} 条原始信号 → 收敛 Top ${data.topDossiers.length}`
                  : `${data.totalRawCandidates} raw → Top ${data.topDossiers.length}`}
              </span>
              <span className="px-2.5 py-1 rounded-full bg-[#E8F5EE] text-[#0E9F6E] font-medium">
                {isCn ? `3+维共振 ${data.stats.threePlusPillarCount}` : `3+ Pillars ${data.stats.threePlusPillarCount}`}
              </span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {[0, 1, 2].map((slotIdx) => {
            const slot = strikeZoneSlots[slotIdx];
            if (!slot) {
              return (
                <div
                  key={slotIdx}
                  className="rounded-xl border border-dashed border-[#D2D2D7] bg-[#F5F5F7]/60 p-4 flex flex-col justify-between min-h-[132px]"
                >
                  <div className="flex items-center justify-between text-[11px] font-medium text-[#86868B]">
                    <span>{isCn ? `击球席位 ${slotIdx + 1} / 3` : `Slot ${slotIdx + 1} / 3`}</span>
                    <span>{isCn ? '虚位以待' : 'Open'}</span>
                  </div>
                  <p className="text-[12px] text-[#6E6E73] leading-relaxed my-2">
                    {isCn
                      ? '宁缺毋滥。从下方 Top 20 四维印证池中筛选真正看懂、赔率合适的标的手动晋升。'
                      : 'Reserved for multi-pillar opportunities with clear margin of safety.'}
                  </p>
                  <span className="text-[11px] text-[#86868B]">
                    {isCn ? '在右侧证据链面板点击「晋升至黄金击球区」' : 'Promote from the right inspector'}
                  </span>
                </div>
              );
            }

            const liveDossier = [...topDossiers, ...overflowDossiers].find(
              (d) => d.ticker === slot.ticker
            );
            const litCount = liveDossier?.litPillarsCount ?? slot.litPillarsCount;
            const priceVsCost =
              liveDossier?.replicability.priceVsCostPct ?? slot.priceVsCostPct;
            const currentPrice =
              liveDossier?.replicability.currentPriceUsd ?? slot.currentPriceUsd;
            const estCost =
              liveDossier?.replicability.estimatedCostUsd ?? slot.estimatedCostUsd;

            return (
              <div
                key={slot.ticker}
                onClick={() => setSelectedTicker(slot.ticker)}
                className="rounded-xl bg-white border border-[#0066CC]/30 shadow-[0_2px_10px_rgba(0,102,204,0.06)] p-4 flex flex-col justify-between min-h-[132px] cursor-pointer hover:border-[#0066CC] transition-colors"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-[15px] font-semibold text-[#1D1D1F] tracking-tight">
                        {slot.ticker}
                      </span>
                      <span className="text-[12px] text-[#6E6E73] truncate">
                        {slot.companyName}
                      </span>
                    </div>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums ${
                        litCount >= 4
                          ? 'bg-[#0E9F6E] text-white'
                          : 'bg-[#0066CC] text-white'
                      }`}
                    >
                      {litCount}/4 {isCn ? '灯' : 'P'}
                    </span>
                  </div>

                  <p className="mt-2 text-[12px] text-[#1D1D1F] bg-[#F5F5F7] rounded-lg px-2.5 py-1.5 line-clamp-2 leading-relaxed">
                    “{slot.userThesisNote}”
                  </p>
                </div>

                <div className="mt-3 pt-2.5 border-t border-[#F0F0F5] flex items-center justify-between gap-2">
                  <div className="text-[11px] text-[#6E6E73] tabular-nums">
                    {formatUsdPrice(currentPrice)}
                    {estCost !== null && (
                      <span className="ml-1.5 text-[#86868B]">
                        vs {formatUsdPrice(estCost)} ({formatSignedPct(priceVsCost)})
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => handleSlotAiFollowUp(slot)}
                      className="text-[11px] font-medium text-[#0066CC] hover:underline"
                    >
                      {isCn ? 'AI 追问' : 'AI'}
                    </button>
                    <span className="text-[#D2D2D7]">·</span>
                    <button
                      type="button"
                      onClick={() => onDemoteStrikeSlotToWatchpool(slot)}
                      className="text-[11px] font-medium text-[#6E6E73] hover:text-[#D93025]"
                    >
                      {isCn ? '移回观察池' : 'Demote'}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Stage 2: Cross-Institution Theme Radar & Pillar Filters */}
      <section className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedTheme(null)}
            className={`px-3 py-1.5 rounded-full text-[12px] font-medium transition-colors ${
              selectedTheme === null
                ? 'bg-[#1D1D1F] text-white'
                : 'bg-white text-[#1D1D1F] border border-[#D2D2D7] hover:bg-[#F5F5F7]'
            }`}
          >
            {isCn ? `全部母题 (${topDossiers.length})` : `All Themes (${topDossiers.length})`}
          </button>
          {themes.map((theme) => {
            const active = selectedTheme === theme.name;
            return (
              <button
                key={theme.id}
                type="button"
                onClick={() => setSelectedTheme(active ? null : theme.name)}
                className={`px-3 py-1.5 rounded-full text-[12px] font-medium transition-colors ${
                  active
                    ? 'bg-[#0066CC] text-white'
                    : 'bg-white text-[#1D1D1F] border border-[#D2D2D7] hover:border-[#0066CC]/50'
                }`}
              >
                {theme.name}
                <span
                  className={`ml-1.5 tabular-nums text-[11px] ${
                    active ? 'text-white/85' : 'text-[#6E6E73]'
                  }`}
                >
                  {theme.sourceCount}源
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 bg-[#E8E8ED]/80 p-1 rounded-full">
            {(
              [
                { id: 'ALL', cn: 'Top 20', en: 'Top 20' },
                { id: 'STRIKE_5X', cn: '5:1 击球区', en: '≥5:1 Strike' },
                { id: 'WATCH_3X', cn: '≥3:1 观察', en: '≥3:1 Watch' },
                { id: 'THREE_PLUS', cn: '3+ 维共振', en: '3+ Pillars' },
                { id: 'ALIGNED', cn: '知行合一', en: 'Aligned' },
                { id: 'DIVERGENT', cn: '背离排雷', en: 'Alerts' },
              ] as Array<{ id: FunnelFilterKey; cn: string; en: string }>
            ).map((item) => {
              const active = filterKey === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFilterKey(item.id)}
                  className={`px-3 py-1 rounded-full text-[12px] font-medium transition-all ${
                    active
                      ? 'bg-white text-[#1D1D1F] shadow-sm'
                      : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                  }`}
                >
                  {isCn ? item.cn : item.en}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 bg-[#E8E8ED]/80 p-1 rounded-full">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`px-3 py-1 rounded-full text-[12px] font-medium transition-all ${
                viewMode === 'list'
                  ? 'bg-white text-[#1D1D1F] shadow-sm'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              {isCn ? '列表' : 'List'}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('map')}
              className={`px-3 py-1 rounded-full text-[12px] font-medium transition-all ${
                viewMode === 'map'
                  ? 'bg-white text-[#0066CC] shadow-sm'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              {isCn ? '5:1 地图' : '5:1 Map'}
            </button>
          </div>
        </div>
      </section>

      {/* Error / Loading states */}
      {error && (
        <div className="rounded-xl bg-[#FDECEC] border border-[#D93025]/25 px-4 py-3 text-[13px] text-[#B91C1C]">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] gap-4">
          <div className="space-y-2.5">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-24 rounded-2xl bg-white/80 border border-[#E5E5EA] animate-pulse" />
            ))}
          </div>
          <div className="h-[480px] rounded-2xl bg-white/80 border border-[#E5E5EA] animate-pulse" />
        </div>
      ) : (
        /* Stage 3: Main Split Workspace (Top-20 Dossiers + 380px 4-Pillar Inspector) */
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] gap-4 items-start">
          {/* Left: Top-20 4-Pillar Candidates or 5:1 Asymmetry Map */}
          <div className="space-y-2.5">
            {viewMode === 'map' ? (
              <AsymmetryScatterMap
                language={language}
                dossiers={filteredDossiers}
                selectedTicker={activeDossier?.ticker ?? null}
                onSelectTicker={(sym) => setSelectedTicker(sym)}
              />
            ) : filteredDossiers.length === 0 ? (
              <div className="rounded-2xl ta-surface border border-[#E5E5EA] p-10 text-center">
                <p className="text-[14px] font-medium text-[#1D1D1F]">
                  {isCn ? '当前筛选条件下暂无四维候选标的' : 'No matching candidates in this filter'}
                </p>
                <p className="text-[12px] text-[#6E6E73] mt-1">
                  {isCn
                    ? '可切换回「全部母题 / Top 20」，或点击右上角投喂机构最新评论触发交叉印证。'
                    : 'Reset filters or ingest a fresh institutional commentary.'}
                </p>
              </div>
            ) : (
              filteredDossiers.map((dossier) => {
                const selected = activeDossier?.ticker === dossier.ticker;
                const inStrike = isInStrikeZone(dossier.ticker);
                const tierMeta = replicabilityTierMeta(dossier.replicability.tier, language);

                return (
                  <article
                    key={dossier.id}
                    onClick={() => setSelectedTicker(dossier.ticker)}
                    className={`rounded-2xl p-4 cursor-pointer transition-all border ${
                      selected
                        ? 'bg-white border-[#0066CC] shadow-[0_4px_18px_rgba(0,102,204,0.10)]'
                        : 'bg-white/90 border-[#E5E5EA] hover:border-[#C7C7CC] hover:bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[16px] font-semibold text-[#1D1D1F] tracking-tight">
                            {dossier.ticker}
                          </span>
                          <span className="text-[13px] text-[#6E6E73] truncate max-w-[200px]">
                            {dossier.companyName}
                          </span>

                          {inStrike && (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#1D1D1F] text-white">
                              {isCn ? '击球区' : 'Strike Zone'}
                            </span>
                          )}

                          {dossier.wordActionAlignment === 'ALIGNED' && (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#E8F5EE] text-[#0E9F6E]">
                              {isCn ? '知行合一' : 'Words = 13F'}
                            </span>
                          )}

                          {dossier.wordActionAlignment === 'CROSS_MATCH' && (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#EBF3FE] text-[#0066CC]">
                              {isCn ? '跨源共振' : 'Cross-Match'}
                            </span>
                          )}

                          {dossier.wordActionAlignment === 'DIVERGENT' && (
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#FDECEC] text-[#D93025]">
                              {isCn ? '言行背离排雷' : 'Divergence Alert'}
                            </span>
                          )}

                          <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#F5F5F7] text-[#6E6E73]">
                            {signalTypeLabel(dossier.signalType, language)}
                          </span>

                          {dossier.asymmetry?.status === 'READY' &&
                            dossier.asymmetry.riskRewardRatio !== null && (
                              <span
                                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums ${
                                  dossier.asymmetry.riskRewardRatio >= 5
                                    ? 'bg-[#E8F5EE] text-[#0E9F6E]'
                                    : dossier.asymmetry.riskRewardRatio >= 3
                                      ? 'bg-[#FEF3C7] text-[#B45309]'
                                      : 'bg-[#F5F5F7] text-[#6E6E73]'
                                }`}
                              >
                                {isCn ? '盈亏比 ' : 'R/R '}
                                {dossier.asymmetry.riskRewardRatio.toFixed(1)}:1
                              </span>
                            )}

                          {dossier.asymmetry?.fragility.isFragile && (
                            <span
                              title={dossier.asymmetry.fragility.summaryCn}
                              className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#FDECEC] text-[#D93025] border border-[#D93025]/25"
                            >
                              {isCn ? '⚠ 财务脆弱' : '⚠ Fragile'}
                            </span>
                          )}
                        </div>

                        <p className="text-[12px] text-[#48484A] mt-1.5 line-clamp-1">
                          {dossier.wordActionNoteCn || dossier.summaryLineCn}
                        </p>

                        <div className="mt-2.5 flex flex-wrap items-center gap-3 text-[12px] text-[#6E6E73] tabular-nums">
                          <span>
                            {dossier.primaryInstitutionName} · {dossier.portfolioWeightPct.toFixed(1)}%
                          </span>
                          <span className="text-[#D2D2D7]">|</span>
                          <span style={{ color: tierMeta.accentColor }} className="font-medium">
                            {isCn ? '较成本' : 'vs Cost'}{' '}
                            {formatSignedPct(dossier.replicability.priceVsCostPct)}
                          </span>
                          {dossier.themes[0] && (
                            <>
                              <span className="text-[#D2D2D7]">|</span>
                              <span className="text-[#0066CC]">{dossier.themes[0]}</span>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Right side of card: 4-Pillar Lights + Score */}
                      <div className="shrink-0 flex flex-col items-end gap-1.5">
                        <div className="flex items-center gap-1">
                          <PillarDot
                            label={isCn ? '言' : 'W'}
                            lit={dossier.pillars.words.lit}
                            title={dossier.pillars.words.summaryCn}
                          />
                          <PillarDot
                            label={isCn ? '行' : 'A'}
                            lit={dossier.pillars.action.lit}
                            title={dossier.pillars.action.summaryCn}
                          />
                          <PillarDot
                            label={isCn ? '实' : 'R'}
                            lit={dossier.pillars.research.lit}
                            tone="emerald"
                            title={dossier.pillars.research.summaryCn}
                          />
                          <PillarDot
                            label={isCn ? '量' : 'Q'}
                            lit={dossier.pillars.price.lit}
                            tone="emerald"
                            title={dossier.pillars.price.summaryCn}
                          />
                        </div>
                        <div className="text-[11px] text-[#6E6E73] tabular-nums">
                          {isCn ? '共振分' : 'Score'}{' '}
                          <span className="font-semibold text-[#1D1D1F]">
                            {dossier.convergenceScore}
                          </span>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })
            )}

            {/* Quiet disclosure for filtered single-pillar noise */}
            {(data?.filteredNoiseCount ?? 0) > 0 && (
              <div className="rounded-xl bg-[#F5F5F7] border border-[#E5E5EA] px-4 py-2.5 flex items-center justify-between text-[12px] text-[#6E6E73]">
                <span>
                  {isCn
                    ? `漏斗已自动折叠 ${data?.filteredNoiseCount} 条低权重或单维噪音信号，聚焦 Top 20 高确定性机会`
                    : `${data?.filteredNoiseCount} low-weight single-pillar signals folded to protect focus.`}
                </span>
                <button
                  type="button"
                  onClick={() => setShowOverflow((v) => !v)}
                  className="font-medium text-[#0066CC] hover:underline shrink-0 ml-3"
                >
                  {showOverflow
                    ? isCn
                      ? '收起噪音'
                      : 'Fold'
                    : isCn
                    ? '按需展开'
                    : 'Show All'}
                </button>
              </div>
            )}
          </div>

          {/* Right: 380px Persistent 4-Pillar Evidence Inspector */}
          {activeDossier ? (
            <aside className="rounded-2xl ta-surface border border-[#E5E5EA] p-5 lg:sticky lg:top-4 space-y-4">
              {/* Top Identity */}
              <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#F0F0F5]">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-[20px] font-semibold text-[#1D1D1F] tracking-tight">
                      {activeDossier.ticker}
                    </h3>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums ${
                        activeDossier.litPillarsCount >= 3
                          ? 'bg-[#0E9F6E] text-white'
                          : 'bg-[#0066CC] text-white'
                      }`}
                    >
                      {activeDossier.litPillarsCount}/4 {isCn ? '维点亮' : 'Pillars'} ·{' '}
                      {activeDossier.convergenceScore}
                    </span>
                  </div>
                  <p className="text-[12px] text-[#6E6E73] mt-0.5">
                    {activeDossier.companyName} · {activeDossier.sector}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onLookupTicker(activeDossier.ticker)}
                  className="text-[12px] font-medium text-[#0066CC] hover:underline shrink-0"
                >
                  {isCn ? '深度分析 →' : 'Analyze →'}
                </button>
              </div>

              {/* Alignment Callout Banner */}
              {activeDossier.wordActionNoteCn && (
                <div
                  className={`rounded-xl px-3 py-2.5 text-[12px] leading-relaxed border ${
                    activeDossier.wordActionAlignment === 'DIVERGENT'
                      ? 'bg-[#FDECEC] border-[#D93025]/25 text-[#B91C1C]'
                      : activeDossier.wordActionAlignment === 'ALIGNED'
                      ? 'bg-[#E8F5EE] border-[#0E9F6E]/25 text-[#065F46]'
                      : 'bg-[#EBF3FE] border-[#0066CC]/25 text-[#004999]'
                  }`}
                >
                  {activeDossier.wordActionNoteCn}
                </div>
              )}

              {/* Pillar 4: Price / Replicability */}
              <div className="rounded-xl bg-[#F5F5F7] p-3.5">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[12px] font-semibold text-[#1D1D1F]">
                    {isCn ? '【价】成本安全垫与可复制性' : '[Price] Cost Zone & Replicability'}
                  </span>
                  <span
                    className={`text-[11px] font-semibold ${
                      activeDossier.pillars.price.lit ? 'text-[#0E9F6E]' : 'text-[#86868B]'
                    }`}
                  >
                    {activeDossier.pillars.price.lit
                      ? isCn
                        ? '已点亮'
                        : 'Lit'
                      : isCn
                      ? '等待更佳赔率'
                      : 'Wait'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <ReplicabilityGauge
                    score={activeDossier.replicability.score}
                    tier={activeDossier.replicability.tier}
                    language={language}
                  />
                  <div className="flex-1 text-right text-[12px] tabular-nums space-y-1">
                    <div className="text-[#6E6E73]">
                      {isCn ? '现价 ' : 'Now '}
                      <span className="font-semibold text-[#1D1D1F]">
                        {formatUsdPrice(activeDossier.replicability.currentPriceUsd)}
                      </span>
                    </div>
                    <div className="text-[#6E6E73]">
                      {isCn ? '机构估算成本 ' : 'Est. Cost '}
                      <span className="font-semibold text-[#1D1D1F]">
                        {formatUsdPrice(activeDossier.replicability.estimatedCostUsd)}
                      </span>
                    </div>
                    <div className="text-[11px] font-medium text-[#0066CC]">
                      {isCn ? '偏离 ' : 'Delta '}
                      {formatSignedPct(activeDossier.replicability.priceVsCostPct)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Pillar 4: Quant 5:1 Asymmetry Summary Box */}
              {activeDossier.asymmetry?.status === 'READY' && (
                <div className="rounded-xl bg-[#F5F5F7] border border-[#E5E5EA] p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-[#1D1D1F]">
                      {isCn ? '【量】5:1 盈亏比与安全垫' : '[Quant] 5:1 Asymmetry'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {activeDossier.asymmetry.fragility.isFragile && (
                        <span
                          title={activeDossier.asymmetry.fragility.summaryCn}
                          className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#FDECEC] text-[#D93025]"
                        >
                          ⚠ 财务脆弱
                        </span>
                      )}
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                          (activeDossier.asymmetry.riskRewardRatio ?? 0) >= 5
                            ? 'bg-[#E8F5EE] text-[#0E9F6E]'
                            : (activeDossier.asymmetry.riskRewardRatio ?? 0) >= 3
                              ? 'bg-[#FEF3C7] text-[#B45309]'
                              : 'bg-white text-[#6E6E73]'
                        }`}
                      >
                        {activeDossier.asymmetry.riskRewardRatio?.toFixed(1)}:1
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-[11.5px] tabular-nums">
                    <div className="rounded-lg bg-white px-2.5 py-1.5 border border-[#E5E5EA]">
                      <div className="text-[10px] text-[#86868B]">
                        {isCn ? '3年基准上行 / 有效下行' : 'Base Up / Eff Down'}
                      </div>
                      <div className="font-semibold text-[#1D1D1F] mt-0.5">
                        <span className="text-[#0E9F6E]">
                          {formatSignedPct(activeDossier.asymmetry.baseUpsidePct)}
                        </span>{' '}
                        /{' '}
                        <span className="text-[#D93025]">
                          -{activeDossier.asymmetry.effectiveDownsidePct?.toFixed(0)}%
                        </span>
                      </div>
                    </div>
                    <div className="rounded-lg bg-white px-2.5 py-1.5 border border-[#E5E5EA]">
                      <div className="text-[10px] text-[#86868B]">
                        {isCn ? '5:1 击球价 / 建议仓位' : '5x Strike / Max Pos'}
                      </div>
                      <div className="font-semibold text-[#0066CC] mt-0.5">
                        {formatUsdPrice(activeDossier.asymmetry.strikePrice5xUsd)}{' '}
                        <span className="text-[#6E6E73] font-normal">
                          · ≤{activeDossier.asymmetry.suggestedMaxPositionPct}%
                        </span>
                      </div>
                    </div>
                  </div>
                  {activeDossier.asymmetry.reverseDcf && (
                    <div className="text-[11px] text-[#6E6E73]">
                      {activeDossier.asymmetry.reverseDcf.verdictCn}
                    </div>
                  )}
                </div>
              )}

              {/* Pillar 1: Words (Institutional Commentaries) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-[#1D1D1F]">
                    {isCn ? '【言】大师书信与评论印证' : '[Words] Institutional Commentary'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenIngestModal(activeDossier.ticker)}
                    className="text-[11px] font-medium text-[#0066CC] hover:underline"
                  >
                    {isCn ? '+ 补充投喂' : '+ Add'}
                  </button>
                </div>
                {activeDossier.commentaries.length > 0 ? (
                  <div className="space-y-2">
                    {activeDossier.commentaries.slice(0, 2).map((ref) => (
                      <div
                        key={`${ref.insightId}-${ref.matchType}`}
                        className="rounded-xl border border-[#E5E5EA] bg-white p-3 text-[12px]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#1D1D1F] truncate">
                            {ref.sourceName}
                          </span>
                          <span
                            className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                              ref.stance === 'BULLISH'
                                ? 'bg-[#E8F5EE] text-[#0E9F6E]'
                                : ref.stance === 'CAUTIOUS'
                                ? 'bg-[#FEF3C7] text-[#B45309]'
                                : 'bg-[#F5F5F7] text-[#6E6E73]'
                            }`}
                          >
                            {ref.matchType === 'DIRECT_TICKER'
                              ? isCn
                                ? '直指看多'
                                : 'Direct'
                              : isCn
                              ? '母题共振'
                              : 'Theme'}
                          </span>
                        </div>
                        <p className="text-[#48484A] mt-1 leading-relaxed">
                          {ref.thesisCn}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-[#D2D2D7] p-3 text-[12px] text-[#6E6E73]">
                    {isCn
                      ? '书单评论库暂无该股观点，点击上方「+ 补充投喂」粘贴相关季报即可点亮【言】灯。'
                      : 'No commentary matched yet. Paste a letter to light up Words.'}
                  </div>
                )}
              </div>

              {/* Pillar 2: Action (13F Holdings) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-[#1D1D1F]">
                    {isCn ? '【行】13F 真金白银仓位' : '[Action] 13F Holdings'}
                  </span>
                  {activeDossier.weightTrend.length >= 2 && (
                    <MiniSparkline
                      values={activeDossier.weightTrend.map((w) => w.weightPct)}
                    />
                  )}
                </div>
                <div className="space-y-1.5">
                  {activeDossier.institutions.slice(0, 3).map((inst) => (
                    <button
                      key={inst.cik}
                      type="button"
                      onClick={() => onOpenInstitution(inst.cik)}
                      className="w-full flex items-center justify-between rounded-xl bg-[#F5F5F7] hover:bg-[#EBEBF0] px-3 py-2 text-left transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-[12px] font-medium text-[#1D1D1F] truncate">
                          {inst.name}
                        </div>
                        <div className="text-[11px] text-[#6E6E73] tabular-nums">
                          {inst.action} · {formatUsdCompact(inst.marketValueUsd)}
                        </div>
                      </div>
                      <span className="text-[12px] font-semibold text-[#1D1D1F] tabular-nums shrink-0 ml-2">
                        {inst.portfolioWeightPct.toFixed(1)}%
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Pillar 3: Research (AI Fundamental Report) */}
              <div className="space-y-2">
                <span className="text-[12px] font-semibold text-[#1D1D1F] block">
                  {isCn ? '【实】AI 财报深研验真' : '[Research] AI Fundamental Verification'}
                </span>
                {activeDossier.researchReport ? (
                  <div className="rounded-xl bg-[#E8F5EE] border border-[#0E9F6E]/25 p-3 text-[12px]">
                    <div className="font-semibold text-[#065F46]">
                      {activeDossier.researchReport.rating || (isCn ? '已完成深度研报' : 'Completed Report')}
                    </div>
                    {activeDossier.researchReport.summarySnippet && (
                      <p className="text-[#065F46]/90 mt-1 leading-relaxed">
                        {activeDossier.researchReport.summarySnippet}
                      </p>
                    )}
                  </div>
                ) : null}
                <button
                  type="button"
                  onClick={() => onLaunchAiResearch(toAiContext(activeDossier))}
                  className="w-full rounded-xl bg-[#1D1D1F] hover:bg-[#0066CC] text-white px-3.5 py-2.5 text-[12px] font-medium transition-colors flex items-center justify-center gap-1.5"
                >
                  <span>
                    {isCn
                      ? '带「评论 + 13F」双背景发起 AI 财报深研 →'
                      : 'Launch AI Research with Commentary + 13F →'}
                  </span>
                </button>
              </div>

              {/* Footer Action Bar: Promote to Strike Zone + Watchpool */}
              <div className="pt-3 border-t border-[#F0F0F5] flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openPromoteModal(activeDossier)}
                  className="flex-1 rounded-xl bg-[#0066CC] hover:bg-[#0055B3] text-white px-3.5 py-2.5 text-[13px] font-semibold transition-colors"
                >
                  {isInStrikeZone(activeDossier.ticker)
                    ? isCn
                      ? '编辑击球区逻辑'
                      : 'Edit Strike Note'
                    : remainingStrikeSlots > 0
                    ? isCn
                      ? `晋升至击球区 (余 ${remainingStrikeSlots} 席)`
                      : `Promote (${remainingStrikeSlots} left)`
                    : isCn
                    ? '替换进入击球区 (已满 3 席)'
                    : 'Replace Strike Slot (Full)'}
                </button>
                <button
                  type="button"
                  onClick={() => onToggleWatchpool(toWatchpoolPayload(activeDossier))}
                  className={`rounded-xl px-3.5 py-2.5 text-[13px] font-medium border transition-colors ${
                    isInWatchpool(activeDossier.ticker)
                      ? 'bg-[#EBF3FE] text-[#0066CC] border-[#0066CC]/30'
                      : 'bg-white text-[#1D1D1F] border-[#D2D2D7] hover:bg-[#F5F5F7]'
                  }`}
                >
                  {isInWatchpool(activeDossier.ticker)
                    ? isCn
                      ? '已在观察池'
                      : 'Saved'
                    : isCn
                    ? '+ 观察池'
                    : '+ Watch'}
                </button>
              </div>
            </aside>
          ) : null}
        </div>
      )}

      {/* Strike-Zone Promotion & 3-Slot Eviction Modal */}
      {promotingDossier && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm p-4"
          onClick={() => setPromotingDossier(null)}
        >
          <form
            onSubmit={handleConfirmPromote}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white border border-[#E5E5EA] shadow-2xl p-5 space-y-4"
          >
            <div>
              <h3 className="text-[17px] font-semibold text-[#1D1D1F]">
                {isCn
                  ? `晋升 ${promotingDossier.ticker} 至黄金击球区`
                  : `Promote ${promotingDossier.ticker} to Strike Zone`}
              </h3>
              <p className="text-[12px] text-[#6E6E73] mt-1">
                {isCn
                  ? '请用一句话写下你真正理解的核心逻辑与安全边际（防止盲目抄作业）。'
                  : 'Write one clear sentence capturing your conviction thesis and margin of safety.'}
              </p>
            </div>

            {!isInStrikeZone(promotingDossier.ticker) &&
              strikeZoneSlots.length >= MAX_STRIKE_ZONE_SLOTS && (
                <div className="space-y-2 rounded-xl bg-[#FEF3C7]/60 border border-[#B45309]/25 p-3">
                  <div className="text-[12px] font-semibold text-[#92400E]">
                    {isCn
                      ? '当前 3 个黄金击球席位已满，请先选择 1 个降级回观察池：'
                      : 'All 3 Strike Zone slots are full. Choose 1 slot to demote:'}
                  </div>
                  <div className="space-y-1.5">
                    {strikeZoneSlots.map((slot) => (
                      <label
                        key={slot.ticker}
                        className={`flex items-start gap-2.5 rounded-lg p-2 cursor-pointer border transition-colors ${
                          replaceTicker === slot.ticker
                            ? 'bg-white border-[#0066CC]'
                            : 'bg-white/60 border-transparent hover:bg-white'
                        }`}
                      >
                        <input
                          type="radio"
                          name="replaceSlot"
                          checked={replaceTicker === slot.ticker}
                          onChange={() => setReplaceTicker(slot.ticker)}
                          className="mt-0.5 accent-[#0066CC]"
                        />
                        <div className="min-w-0">
                          <div className="text-[12px] font-semibold text-[#1D1D1F]">
                            {slot.ticker} · {slot.companyName}
                          </div>
                          <div className="text-[11px] text-[#6E6E73] truncate">
                            {slot.userThesisNote}
                          </div>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
              )}

            <div>
              <label className="block text-[12px] font-medium text-[#1D1D1F] mb-1.5">
                {isCn ? '我理解的核心逻辑与安全边际（必填）' : 'My Conviction Thesis (Required)'}
              </label>
              <textarea
                rows={3}
                required
                value={thesisDraft}
                onChange={(e) => setThesisDraft(e.target.value)}
                placeholder={
                  isCn
                    ? '例如：履约密度跨越临界点带来利润率非线性释放，且现价低于机构估算成本 5%...'
                    : 'e.g. Margin inflection from fulfillment scale + trading below institutional cost...'
                }
                className="w-full rounded-xl border border-[#D2D2D7] bg-[#F5F5F7]/50 focus:bg-white focus:border-[#0066CC] focus:outline-none px-3 py-2 text-[13px] text-[#1D1D1F]"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPromotingDossier(null)}
                className="rounded-xl px-4 py-2 text-[13px] font-medium text-[#6E6E73] hover:bg-[#F5F5F7]"
              >
                {isCn ? '取消' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={!thesisDraft.trim()}
                className="rounded-xl bg-[#0066CC] hover:bg-[#0055B3] disabled:opacity-50 text-white px-4 py-2 text-[13px] font-semibold"
              >
                {isCn ? '确认晋升' : 'Confirm Promotion'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
