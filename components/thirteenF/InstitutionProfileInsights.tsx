import React, { useEffect, useState } from 'react';
import type { Language } from '../../types.ts';
import type {
  InstitutionalResearchContext,
  ThirteenFInstitutionProfile,
  ThirteenFQuarterId,
} from '../../types/thirteenF.ts';
import { apiFetch } from '../../utils/authenticatedFetch.ts';
import { formatUsdCompact } from '../../utils/thirteenFFormat.ts';
import {
  actionPillMeta,
  formatSignedPct,
  formatUsdPrice,
  replicabilityTierMeta,
} from './replicabilityUi.tsx';

interface InstitutionProfileInsightsProps {
  language: Language;
  cik: string;
  quarter: ThirteenFQuarterId | null;
  onLookupTicker: (ticker: string) => void;
  onLaunchAiResearch: (context: InstitutionalResearchContext) => void;
}

const PROFILE_CLIENT_CACHE_TTL_MS = 30 * 60 * 1000;
const profileClientCache = new Map<
  string,
  { data: ThirteenFInstitutionProfile; cachedAt: number }
>();

export const InstitutionProfileInsights: React.FC<InstitutionProfileInsightsProps> = ({
  language,
  cik,
  quarter,
  onLookupTicker,
  onLaunchAiResearch,
}) => {
  const cacheKey = `${cik}|${quarter ?? 'latest'}`;
  const [profile, setProfile] = useState<ThirteenFInstitutionProfile | null>(() => {
    const hit = profileClientCache.get(cacheKey);
    return hit && Date.now() - hit.cachedAt < PROFILE_CLIENT_CACHE_TTL_MS ? hit.data : null;
  });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!cik) return;
    const hit = profileClientCache.get(cacheKey);
    if (hit && Date.now() - hit.cachedAt < PROFILE_CLIENT_CACHE_TTL_MS) {
      setProfile(hit.data);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const qs = quarter ? `?quarter=${encodeURIComponent(quarter)}` : '';
    apiFetch(`/api/13f/institutions/${encodeURIComponent(cik)}/profile${qs}`)
      .then(async res => {
        if (!res.ok) return null;
        const json = (await res.json()) as { ok: boolean; data?: ThirteenFInstitutionProfile };
        return json.data ?? null;
      })
      .then(data => {
        if (!cancelled) {
          if (data) {
            profileClientCache.set(cacheKey, { data, cachedAt: Date.now() });
          }
          setProfile(data);
        }
      })
      .catch(() => {
        if (!cancelled) setProfile(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [cik, quarter, cacheKey]);

  if (loading && !profile) {
    return (
      <div className="space-y-4">
        <div className="h-24 rounded-2xl ta-surface animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="h-64 rounded-2xl ta-surface animate-pulse" />
          <div className="h-64 rounded-2xl ta-surface animate-pulse" />
        </div>
      </div>
    );
  }

  if (!profile) return null;

  const topConviction = profile.convictionRanking.slice(0, 8);
  const treemapItems = profile.convictionRanking.slice(0, 7);

  return (
    <div className="space-y-4">
      {/* 5-item Institution Style Profile Strip */}
      <div className="rounded-2xl ta-surface p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="px-3 py-1 rounded-full bg-[#EBF3FF] text-[#0066CC] text-xs font-semibold">
              {language === 'cn' ? profile.styleTagCn : profile.styleTagEn}
            </span>
            <span className="text-xs text-[#6E6E73]">
              {language === 'cn' ? '主导行业：' : 'Core Sector: '}
              <strong className="text-[#1D1D1F]">{profile.dominantSector}</strong>
            </span>
          </div>
          <span className="text-xs text-[#86868B] tabular-nums">{profile.quarter}</span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-slate-900/[0.07] tabular-nums">
          <div>
            <div className="text-xs text-[#6E6E73]">
              {language === 'cn' ? '披露总市值 AUM' : 'Disclosed AUM'}
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-xl font-bold text-[#1D1D1F]">
                {formatUsdCompact(profile.totalAumUsd)}
              </span>
              {profile.aumQoqPct != null && (
                <span
                  className={`text-xs font-medium ${
                    profile.aumQoqPct >= 0 ? 'text-[#0E9F6E]' : 'text-[#D93025]'
                  }`}
                >
                  {formatSignedPct(profile.aumQoqPct)}
                </span>
              )}
            </div>
          </div>

          <div className="sm:border-l sm:border-slate-900/[0.07] sm:pl-4">
            <div className="text-xs text-[#6E6E73]">
              {language === 'cn' ? '前十大集中度' : 'Top-10 Concentration'}
            </div>
            <div className="mt-1 text-xl font-bold text-[#1D1D1F]">
              {profile.top10ConcentrationPct.toFixed(1)}%
            </div>
          </div>

          <div className="sm:border-l sm:border-slate-900/[0.07] sm:pl-4">
            <div className="text-xs text-[#6E6E73]">
              {language === 'cn' ? '估算季度换手率' : 'Est. Quarterly Turnover'}
            </div>
            <div className="mt-1 text-xl font-bold text-[#1D1D1F]">
              {profile.quarterlyTurnoverPct.toFixed(1)}%
            </div>
          </div>

          <div className="sm:border-l sm:border-slate-900/[0.07] sm:pl-4">
            <div className="text-xs text-[#6E6E73]">
              {language === 'cn' ? '估算平均持有周期' : 'Est. Avg Hold Span'}
            </div>
            <div className="mt-1 text-xl font-bold text-[#1D1D1F]">
              {profile.avgHoldingQuarters} {language === 'cn' ? '季' : 'Qtrs'}
            </div>
          </div>
        </div>
      </div>

      {/* Conviction Ranking + Portfolio Weight x Delta Heatmap Treemap */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Left: Conviction Ranking */}
        <div className="rounded-2xl ta-surface p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#1D1D1F]">
              {language === 'cn' ? '核心信念强度排行' : 'Conviction Strength Ranking'}
            </h3>
            <span className="text-xs text-[#86868B]">
              {language === 'cn' ? '圆点 = 近 4 季加仓节奏' : 'Dots = 4Q add cadence'}
            </span>
          </div>

          <div className="divide-y divide-slate-900/[0.06]">
            {topConviction.map((row, idx) => {
              const pill = actionPillMeta(row.action, language);
              const repMeta = row.replicabilityTier
                ? replicabilityTierMeta(row.replicabilityTier, language)
                : null;
              return (
                <div
                  key={row.ticker}
                  className="py-2.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-4 text-[#86868B] tabular-nums">{idx + 1}</span>
                    <button
                      type="button"
                      onClick={() => onLookupTicker(row.ticker)}
                      className="font-bold font-mono text-[#1D1D1F] hover:text-[#0066CC]"
                    >
                      {row.ticker}
                    </button>
                    <span className="text-[#6E6E73] truncate max-w-[110px]">{row.name}</span>
                    <span className={`px-1.5 py-0.5 rounded-full text-[11px] font-medium ${pill.className}`}>
                      {pill.label}
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
                    <div className="hidden sm:flex items-center gap-1" title="4Q Add Streak">
                      {(row.streakMask.length > 0 ? row.streakMask : [false, false, false, false]).map(
                        (on, i) => (
                          <span
                            key={i}
                            className={`w-1.5 h-1.5 rounded-full ${
                              on ? 'bg-[#0066CC]' : 'bg-slate-900/15'
                            }`}
                          />
                        )
                      )}
                    </div>
                    <span className="w-11 text-right font-medium text-[#1D1D1F]">
                      {row.portfolioWeightPct.toFixed(1)}%
                    </span>
                    {repMeta && row.replicabilityScore != null && (
                      <span
                        className={`hidden md:inline px-2 py-0.5 rounded-full text-[11px] font-medium ${repMeta.badgeClass}`}
                      >
                        {row.replicabilityScore}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        onLaunchAiResearch({
                          ticker: row.ticker,
                          companyName: row.name,
                          quarter: profile.quarter,
                          replicabilityScore: row.replicabilityScore,
                          estimatedCostUsd: row.estimatedCostUsd,
                          currentPriceUsd: row.currentPriceUsd,
                          priceVsCostPct: row.priceVsCostPct,
                          holders: [
                            {
                              institutionName: profile.institutionName,
                              action: row.action,
                              portfolioWeightPct: row.portfolioWeightPct,
                              holdingQuarters: Math.max(1, row.consecutiveAddQuarters),
                              convictionScore: row.convictionScore,
                            },
                          ],
                        })
                      }
                      className="text-[#0066CC] hover:underline font-medium"
                    >
                      {language === 'cn' ? '深研' : 'AI'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Light Apple-style Weight x Delta Heatmap Treemap */}
        <div className="rounded-2xl ta-surface p-5 flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#1D1D1F]">
              {language === 'cn' ? '持仓权重 × 本季调仓热力图' : 'Weight × Quarterly Action Map'}
            </h3>
            <span className="text-xs text-[#86868B]">
              {language === 'cn' ? '点击色块分析机构共识' : 'Click tile to analyze'}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 flex-1 min-h-[240px]">
            {treemapItems.map((item, idx) => {
              const isAdd = item.action === 'NEW' || item.action === 'ADD';
              const isCut = item.action === 'REDUCE' || item.action === 'CLEAR';
              const toneClass = isAdd
                ? 'bg-[#E8F7F0] border-[#0E9F6E]/25 text-[#0E9F6E]'
                : isCut
                  ? 'bg-[#FDECEB] border-[#D93025]/25 text-[#D93025]'
                  : 'bg-[#F5F5F7] border-slate-900/[0.08] text-[#6E6E73]';

              return (
                <button
                  key={item.ticker}
                  type="button"
                  onClick={() => onLookupTicker(item.ticker)}
                  className={`${
                    idx === 0 ? 'col-span-2 row-span-2' : idx === 1 ? 'row-span-2' : ''
                  } rounded-xl border p-3 text-left flex flex-col justify-between hover:shadow-sm transition-all ${toneClass}`}
                >
                  <div>
                    <div className="font-bold font-mono text-sm text-[#1D1D1F]">
                      {item.ticker}
                    </div>
                    <div className="text-xs text-[#6E6E73] tabular-nums mt-0.5">
                      {item.portfolioWeightPct.toFixed(1)}%
                    </div>
                  </div>
                  <div className="space-y-0.5 tabular-nums">
                    <div className="text-xs font-semibold">
                      {item.action === 'NEW'
                        ? language === 'cn'
                          ? '新建仓'
                          : 'New'
                        : formatSignedPct(item.sharesDeltaPct)}
                    </div>
                    {item.estimatedCostUsd != null && (
                      <div className="text-[11px] text-[#6E6E73]">
                        {language === 'cn' ? '成本' : 'Cost'} {formatUsdPrice(item.estimatedCostUsd)}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
