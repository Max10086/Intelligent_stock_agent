import React, { useState } from 'react';
import type { Language } from '../../types.ts';
import type { QuantAsymmetryAssessment } from '../../types/quantAsymmetry.ts';
import { formatUsdCompact } from '../../utils/thirteenFFormat.ts';
import { formatSignedPct, formatUsdPrice } from './replicabilityUi.tsx';

interface QuantAsymmetryCardProps {
  language: Language;
  data: QuantAsymmetryAssessment | null;
  loading: boolean;
  onRefresh?: () => void;
}

const LOSS_BUDGET_PRESETS = [1, 2, 3, 5];

export const QuantAsymmetryCard: React.FC<QuantAsymmetryCardProps> = ({
  language,
  data,
  loading,
  onRefresh,
}) => {
  const isCn = language === 'cn';
  const [lossBudgetPct, setLossBudgetPct] = useState<number>(2);
  const [showAudit, setShowAudit] = useState(false);

  if (loading && !data) {
    return (
      <section className="rounded-2xl ta-surface border border-[#E5E5EA] p-6 animate-pulse space-y-4">
        <div className="h-5 w-52 bg-slate-200 rounded" />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-16 bg-slate-100 rounded-xl" />
          ))}
        </div>
        <div className="h-24 bg-slate-100 rounded-xl" />
      </section>
    );
  }

  if (!data) return null;

  if (data.status !== 'READY') {
    return (
      <section className="rounded-2xl ta-surface border border-[#E5E5EA] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="text-[15px] font-semibold text-[#1D1D1F]">
              {isCn ? '量 · 5:1 上下行盈亏比评估' : 'Quant 5:1 Asymmetry Assessment'}
            </h3>
            {data.fragility.isFragile && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#FDECEC] text-[#D93025] border border-[#D93025]/25">
                {isCn ? '⚠ 财务脆弱' : '⚠ Fragile'}
              </span>
            )}
          </div>
          <span className="text-[11px] text-[#86868B]">{data.dataSourcesCn}</span>
        </div>
        <p className="text-[12.5px] text-[#6E6E73] mt-2">
          {data.statusNoteCn ||
            (isCn ? '暂无足够 SEC XBRL 年报数据计算 5:1 盈亏比。' : 'Insufficient SEC XBRL data.')}
        </p>
      </section>
    );
  }

  const rr = data.riskRewardRatio ?? 0;
  const effDownside = data.effectiveDownsidePct ?? 12;
  const dynamicMaxPosPct = Math.min(
    15,
    Math.round((lossBudgetPct / Math.max(1, effDownside)) * 1000) / 10
  );

  const tierMeta =
    data.tier === 'STRIKE_5X'
      ? {
          label: isCn ? '达到 5:1 击球区' : '≥5:1 Strike Zone',
          pillClass: 'bg-[#E8F5EE] text-[#0E9F6E] border-[#0E9F6E]/30',
          ratioColor: 'text-[#0E9F6E]',
        }
      : data.tier === 'WATCH_3X'
        ? {
            label: isCn ? '3~5:1 · 好公司等好价' : '3–5:1 · Wait for Price',
            pillClass: 'bg-[#FEF3C7] text-[#B45309] border-[#F59E0B]/30',
            ratioColor: 'text-[#B45309]',
          }
        : {
            label: isCn ? '< 3:1 · 赔率不足' : '< 3:1 · Pass / Wait',
            pillClass: 'bg-[#F5F5F7] text-[#6E6E73] border-[#D2D2D7]',
            ratioColor: 'text-[#1D1D1F]',
          };

  // Price ruler positioning
  const rulerPrices = [
    data.vBearUsd,
    data.strikePrice5xUsd,
    data.currentPriceUsd,
    data.vBaseUsd,
    data.vBullUsd,
  ].filter((v): v is number => v !== null && v > 0);
  const minRuler = rulerPrices.length > 0 ? Math.min(...rulerPrices) * 0.9 : 0;
  const maxRuler = rulerPrices.length > 0 ? Math.max(...rulerPrices) * 1.08 : 100;
  const spanRuler = maxRuler - minRuler || 1;
  const toPct = (v: number | null) =>
    v !== null ? Math.max(2, Math.min(98, ((v - minRuler) / spanRuler) * 100)) : 50;

  return (
    <section className="rounded-2xl ta-surface border border-[#E5E5EA] p-5 sm:p-6 space-y-5 shadow-[0_1px_4px_rgba(0,0,0,0.03)]">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[16px] font-semibold text-[#1D1D1F]">
              {isCn ? '量 · 5:1 上下行盈亏比评估' : 'Quant 5:1 Risk/Reward Engine'}
            </h3>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${tierMeta.pillClass}`}
            >
              {tierMeta.label}
            </span>
            {data.isFinancialModel && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#EBF3FE] text-[#0066CC]">
                {isCn ? '银行/金融专属口径' : 'Financials Model'}
              </span>
            )}
            {data.fragility.isFragile ? (
              <span
                className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#FDECEC] text-[#D93025] border border-[#D93025]/30"
                title={data.fragility.summaryCn}
              >
                {isCn
                  ? `⚠ 财务脆弱 (${data.fragility.failedCount} 项红线)`
                  : `⚠ Fragile (${data.fragility.failedCount})`}
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#E8F5EE] text-[#065F46]">
                {isCn
                  ? `财务排雷 ${data.fragility.passedCount}/${data.fragility.passedCount} 通过`
                  : 'Financials Solid'}
              </span>
            )}
          </div>
          <p className="text-[12px] text-[#6E6E73] mt-1">
            {isCn
              ? `3 年持有期口径 · 最小下行容错底 ${data.minDownsideFloorPct}% · 数据源：${data.dataSourcesCn}`
              : `3Y Horizon · ${data.minDownsideFloorPct}% Min Downside Floor · ${data.dataSourcesCn}`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 bg-[#F5F5F7] rounded-full p-0.5 border border-[#E5E5EA]">
            <span className="text-[11px] text-[#6E6E73] pl-2 pr-1">
              {isCn ? '亏损预算' : 'Max Loss'}
            </span>
            {LOSS_BUDGET_PRESETS.map((pct) => (
              <button
                key={pct}
                type="button"
                onClick={() => setLossBudgetPct(pct)}
                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums transition-colors ${
                  lossBudgetPct === pct
                    ? 'bg-[#1D1D1F] text-white'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                {pct}%
              </button>
            ))}
          </div>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-white border border-[#D2D2D7] text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-[#F5F5F7]"
            >
              {isCn ? '重算' : 'Refresh'}
            </button>
          )}
        </div>
      </div>

      {/* Top 4 KPI Tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl bg-[#F5F5F7]/80 border border-[#E5E5EA] p-3.5">
          <div className="text-[11px] font-medium text-[#6E6E73]">
            {isCn ? '基准盈亏比 (目标 ≥5:1)' : 'Base Risk/Reward (≥5:1)'}
          </div>
          <div className={`text-[24px] font-bold tabular-nums mt-0.5 ${tierMeta.ratioColor}`}>
            {rr.toFixed(1)} : 1
          </div>
          <div className="text-[11px] text-[#6E6E73] mt-0.5 tabular-nums">
            {isCn
              ? `上行 ${formatSignedPct(data.baseUpsidePct)} / 有效下行 -${effDownside.toFixed(1)}%`
              : `Up ${formatSignedPct(data.baseUpsidePct)} / Down -${effDownside.toFixed(1)}%`}
          </div>
        </div>

        <div className="rounded-xl bg-[#F5F5F7]/80 border border-[#E5E5EA] p-3.5">
          <div className="text-[11px] font-medium text-[#6E6E73]">
            {isCn ? '5:1 击球买入价 P*' : '5:1 Strike Price P*'}
          </div>
          <div className="text-[22px] font-bold text-[#0066CC] tabular-nums mt-0.5">
            {formatUsdPrice(data.strikePrice5xUsd)}
          </div>
          <div className="text-[11px] mt-0.5 tabular-nums">
            {data.distanceToStrike5xPct !== null && data.distanceToStrike5xPct <= 0 ? (
              <span className="font-semibold text-[#0E9F6E]">
                {isCn ? '现价已进入 5:1 击球区' : 'In 5:1 Strike Zone'}
              </span>
            ) : (
              <span className="text-[#6E6E73]">
                {isCn
                  ? `距击球价还需回调 -${data.distanceToStrike5xPct?.toFixed(1)}%`
                  : `-${data.distanceToStrike5xPct?.toFixed(1)}% to strike`}
              </span>
            )}
          </div>
        </div>

        <div className="rounded-xl bg-[#F5F5F7]/80 border border-[#E5E5EA] p-3.5">
          <div className="text-[11px] font-medium text-[#6E6E73]">
            {isCn ? `以损定仓上限（按 ${lossBudgetPct}% 预算）` : `Max Position (${lossBudgetPct}% risk)`}
          </div>
          <div className="text-[22px] font-bold text-[#1D1D1F] tabular-nums mt-0.5">
            ≤ {dynamicMaxPosPct.toFixed(1)}%
          </div>
          <div className="text-[11px] text-[#6E6E73] mt-0.5 tabular-nums">
            {isCn
              ? `看错跌至底价最多亏总资产 ${lossBudgetPct}%`
              : `Caps portfolio loss at ${lossBudgetPct}%`}
          </div>
        </div>

        <div className="rounded-xl bg-[#F5F5F7]/80 border border-[#E5E5EA] p-3.5">
          <div className="text-[11px] font-medium text-[#6E6E73]">
            {isCn ? '概率加权 3 年期望年化' : 'Expected 3Y CAGR'}
          </div>
          <div
            className={`text-[22px] font-bold tabular-nums mt-0.5 ${
              (data.expectedCagrPct ?? 0) >= 15
                ? 'text-[#0E9F6E]'
                : (data.expectedCagrPct ?? 0) > 0
                  ? 'text-[#1D1D1F]'
                  : 'text-[#D93025]'
            }`}
          >
            {data.expectedCagrPct !== null ? `${formatSignedPct(data.expectedCagrPct)}/年` : '—'}
          </div>
          <div className="text-[11px] text-[#6E6E73] mt-0.5 tabular-nums">
            {data.historicalMaxDrawdown5yPct !== null
              ? isCn
                ? `近5年历史最大回撤 -${data.historicalMaxDrawdown5yPct}%`
                : `5Y Max DD -${data.historicalMaxDrawdown5yPct}%`
              : '—'}
          </div>
        </div>
      </div>

      {/* Price Ruler: Bear Floor -> Strike 5x -> Current -> Base -> Bull */}
      <div className="rounded-xl bg-white border border-[#E5E5EA] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
          <span className="font-semibold text-[#1D1D1F]">
            {isCn ? '3 年价值标尺（每股美元）' : '3-Year Intrinsic Value Ruler'}
          </span>
          <div className="flex flex-wrap items-center gap-3 text-[11px] tabular-nums">
            <span className="text-[#D93025]">
              {isCn ? '熊市底价' : 'Bear'}: <strong>{formatUsdPrice(data.vBearUsd)}</strong>
            </span>
            <span className="text-[#0066CC]">
              {isCn ? '5:1 击球价' : '5x Strike'}: <strong>{formatUsdPrice(data.strikePrice5xUsd)}</strong>
            </span>
            <span className="text-[#1D1D1F]">
              {isCn ? '现价' : 'Now'}: <strong>{formatUsdPrice(data.currentPriceUsd)}</strong>
            </span>
            <span className="text-[#0E9F6E]">
              {isCn ? '3年基准' : 'Base'}: <strong>{formatUsdPrice(data.vBaseUsd)}</strong>
            </span>
            <span className="text-[#065F46]">
              {isCn ? '乐观' : 'Bull'}: <strong>{formatUsdPrice(data.vBullUsd)}</strong>
            </span>
          </div>
        </div>

        <div className="relative h-8 flex items-center">
          <div className="w-full h-2 rounded-full bg-gradient-to-r from-[#FDECEC] via-[#EBF3FE] to-[#E8F5EE] border border-[#E5E5EA]" />
          {/* Bear marker */}
          <div
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-[#D93025] ring-2 ring-white shadow"
            style={{ left: `${toPct(data.vBearUsd)}%` }}
            title={`熊市底价 ${formatUsdPrice(data.vBearUsd)}`}
          />
          {/* 5x Strike marker */}
          <div
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-sm rotate-45 bg-[#0066CC] ring-2 ring-white shadow"
            style={{ left: `${toPct(data.strikePrice5xUsd)}%` }}
            title={`5:1 击球价 ${formatUsdPrice(data.strikePrice5xUsd)}`}
          />
          {/* Base marker */}
          <div
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-[#0E9F6E] ring-2 ring-white shadow"
            style={{ left: `${toPct(data.vBaseUsd)}%` }}
            title={`3年基准价 ${formatUsdPrice(data.vBaseUsd)}`}
          />
          {/* Current price pin */}
          <div
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rounded-full bg-[#1D1D1F] ring-2 ring-white shadow-md"
            style={{ left: `${toPct(data.currentPriceUsd)}%` }}
            title={`现价 ${formatUsdPrice(data.currentPriceUsd)}`}
          />
        </div>
      </div>

      {/* Two-Column Breakdown: Upside Attribution + Downside & Fragility */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Left: Upside Attribution + Reverse DCF */}
        <div className="rounded-xl bg-[#F5F5F7]/60 border border-[#E5E5EA] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-[13px] font-semibold text-[#1D1D1F]">
              {isCn ? '上行空间拆解（3 年基准驱动）' : '3Y Upside Attribution'}
            </h4>
            {data.upsideAttribution && (
              <span className="text-[11px] font-medium text-[#0066CC] tabular-nums">
                {data.upsideAttribution.multipleMetricLabel}: {data.upsideAttribution.currentMultiple}x →{' '}
                {data.upsideAttribution.exitMultipleBase}x
              </span>
            )}
          </div>

          {data.upsideAttribution && (
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-lg bg-white border border-[#E5E5EA] p-2.5">
                <div className="text-[10.5px] text-[#6E6E73]">
                  {isCn ? '① 盈利/现金流复利' : '① Compounding'}
                </div>
                <div className="text-[15px] font-bold text-[#1D1D1F] tabular-nums mt-0.5">
                  {formatSignedPct(data.upsideAttribution.earningsCompoundingPct)}
                </div>
                <div className="text-[10px] text-[#86868B] tabular-nums">
                  {data.upsideAttribution.growthRateBasePct}% / 年
                </div>
              </div>
              <div className="rounded-lg bg-white border border-[#E5E5EA] p-2.5">
                <div className="text-[10.5px] text-[#6E6E73]">
                  {isCn ? '② 估值倍数回归' : '② Multiple'}
                </div>
                <div
                  className={`text-[15px] font-bold tabular-nums mt-0.5 ${
                    data.upsideAttribution.multipleReratingPct >= 0
                      ? 'text-[#0E9F6E]'
                      : 'text-[#D93025]'
                  }`}
                >
                  {formatSignedPct(data.upsideAttribution.multipleReratingPct)}
                </div>
                <div className="text-[10px] text-[#86868B] tabular-nums">
                  {isCn ? '向历史中枢回归' : 'To hist median'}
                </div>
              </div>
              <div className="rounded-lg bg-white border border-[#E5E5EA] p-2.5">
                <div className="text-[10.5px] text-[#6E6E73]">
                  {isCn ? '③ 净股东回报' : '③ Net Yield'}
                </div>
                <div
                  className={`text-[15px] font-bold tabular-nums mt-0.5 ${
                    data.upsideAttribution.shareholderYield3yPct >= 0
                      ? 'text-[#0E9F6E]'
                      : 'text-[#D93025]'
                  }`}
                >
                  {formatSignedPct(data.upsideAttribution.shareholderYield3yPct)}
                </div>
                <div className="text-[10px] text-[#86868B] tabular-nums">
                  {isCn ? '回购+分红-SBC' : 'Buyback+Div-SBC'}
                </div>
              </div>
            </div>
          )}

          {data.reverseDcf && (
            <div className="rounded-lg bg-white border border-[#E5E5EA] p-3 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-semibold text-[#1D1D1F]">
                  {isCn ? '反向 DCF 预期差校验' : 'Reverse DCF Expectation Gap'}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                    data.reverseDcf.verdict === 'LOW_EXPECTATION'
                      ? 'bg-[#E8F5EE] text-[#0E9F6E]'
                      : data.reverseDcf.verdict === 'PRICED_FOR_PERFECTION'
                        ? 'bg-[#FDECEC] text-[#D93025]'
                        : 'bg-[#F5F5F7] text-[#6E6E73]'
                  }`}
                >
                  {isCn
                    ? `隐含增速 ${data.reverseDcf.implied10yGrowthPct}% vs 历史 ${data.reverseDcf.historicalGrowthPct ?? '—'}%`
                    : `Implied ${data.reverseDcf.implied10yGrowthPct}% vs Hist ${data.reverseDcf.historicalGrowthPct ?? '—'}%`}
                </span>
              </div>
              <p className="text-[11.5px] text-[#6E6E73] leading-relaxed">
                {data.reverseDcf.verdictCn}
              </p>
            </div>
          )}
        </div>

        {/* Right: Downside Anchors & Fragility Checklist */}
        <div className="rounded-xl bg-[#F5F5F7]/60 border border-[#E5E5EA] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-[13px] font-semibold text-[#1D1D1F]">
              {isCn ? '下行安全垫与财务排雷' : 'Downside Anchors & Fragility Gate'}
            </h4>
            <span className="text-[11px] text-[#6E6E73] tabular-nums">
              {isCn ? `有效下行 -${effDownside.toFixed(1)}%` : `Eff. Downside -${effDownside.toFixed(1)}%`}
            </span>
          </div>

          <div className="space-y-1.5">
            {data.downsideAnchors.map((anchor) => (
              <div
                key={anchor.id}
                className={`rounded-lg px-3 py-2 border text-[11.5px] flex items-center justify-between gap-2 ${
                  anchor.selected
                    ? 'bg-white border-[#0066CC]/45 shadow-xs'
                    : 'bg-white/70 border-[#E5E5EA]'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-[#1D1D1F]">{anchor.labelCn}</span>
                    {anchor.selected && (
                      <span className="px-1.5 py-0.5 rounded text-[9.5px] font-semibold bg-[#EBF3FE] text-[#0066CC]">
                        {isCn ? '已采纳最保守锚' : 'Selected Floor'}
                      </span>
                    )}
                  </div>
                  <div className="text-[10.5px] text-[#6E6E73] truncate mt-0.5">
                    {anchor.formulaCn}
                  </div>
                </div>
                <div className="text-right shrink-0 tabular-nums">
                  {anchor.applicable && anchor.valueUsd !== null ? (
                    <>
                      <div className="font-semibold text-[#1D1D1F]">
                        {formatUsdPrice(anchor.valueUsd)}
                      </div>
                      {anchor.aboveCurrentPrice ? (
                        <div className="text-[10.5px] font-medium text-[#0E9F6E]">
                          {isCn ? '现价已低于该支撑' : 'Below Support'}
                        </div>
                      ) : (
                        <div className="text-[10.5px] text-[#D93025]">
                          -{anchor.downsidePct?.toFixed(1)}%
                        </div>
                      )}
                    </>
                  ) : (
                    <span className="text-[10.5px] text-[#86868B]">{isCn ? '不适用' : 'N/A'}</span>
                  )}
                </div>
              </div>
            ))}
          </div>

          {data.extremeStressFloorUsd != null && data.extremeStressDownsidePct != null && (
            <div className="rounded-lg bg-white/60 border border-dashed border-[#D2D2D7] px-3 py-1.5 flex items-center justify-between text-[11px] text-[#6E6E73] tabular-nums">
              <span>
                {isCn
                  ? '极端黑天鹅压力测试位（业绩与估值极端双杀 / 5年最大回撤参考，不计入常态盈亏比）'
                  : 'Extreme Tail Stress Reference (not used in base R/R)'}
              </span>
              <span className="font-semibold text-[#48484A] shrink-0 ml-2">
                {formatUsdPrice(data.extremeStressFloorUsd)} (-{data.extremeStressDownsidePct.toFixed(1)}%)
              </span>
            </div>
          )}

          {/* Fragility 5-check pills */}
          <div className="flex flex-wrap gap-1.5 pt-1">
            {data.fragility.checks.map((chk) => (
              <span
                key={chk.id}
                title={`${chk.labelCn}（${chk.valueLabel}，标准 ${chk.thresholdLabel}）：${chk.reasonCn}`}
                className={`px-2 py-1 rounded-lg text-[10.5px] font-medium border ${
                  !chk.applicable
                    ? 'bg-white text-[#86868B] border-[#E5E5EA]'
                    : chk.passed
                      ? 'bg-[#E8F5EE] text-[#065F46] border-[#0E9F6E]/25'
                      : 'bg-[#FDECEC] text-[#D93025] border-[#D93025]/30 font-semibold'
                }`}
              >
                {chk.passed ? '✓' : '✕'} {chk.labelCn}: {chk.valueLabel}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Expandable Audit Drawer */}
      <div className="pt-2 border-t border-[#F0F0F5]">
        <button
          type="button"
          onClick={() => setShowAudit((prev) => !prev)}
          className="text-[11.5px] font-medium text-[#0066CC] hover:underline"
        >
          {showAudit
            ? isCn
              ? '收起公式与 SEC XBRL 原始财报数据 ▲'
              : 'Hide Formulas & SEC XBRL Data ▲'
            : isCn
              ? '展开核对完整公式与 SEC XBRL 原始财报数据 ▼'
              : 'Inspect Formulas & SEC XBRL Fundamentals ▼'}
        </button>

        {showAudit && (
          <div className="mt-3 rounded-xl bg-[#F5F5F7] border border-[#E5E5EA] p-3.5 text-[11.5px] text-[#48484A] space-y-2">
            {data.upsideAttribution && (
              <div>
                <span className="font-semibold text-[#1D1D1F]">上行公式：</span>
                {data.upsideAttribution.formulaCn}
              </div>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 tabular-nums">
              <div>
                <span className="text-[#86868B]">财年：</span>FY{data.fundamentals.latestFiscalYear}
              </div>
              <div>
                <span className="text-[#86868B]">营收：</span>
                {data.fundamentals.revenueUsd ? formatUsdCompact(data.fundamentals.revenueUsd) : '—'}
              </div>
              <div>
                <span className="text-[#86868B]">自由现金流：</span>
                {data.fundamentals.fcfUsd !== null ? formatUsdCompact(data.fundamentals.fcfUsd) : '—'}
              </div>
              <div>
                <span className="text-[#86868B]">净现金/负债：</span>
                {data.fundamentals.netCashUsd !== null
                  ? formatUsdCompact(data.fundamentals.netCashUsd)
                  : '—'}
              </div>
              <div>
                <span className="text-[#86868B]">5Y 营收 CAGR：</span>
                {data.fundamentals.revenueCagr5yPct !== null
                  ? `${data.fundamentals.revenueCagr5yPct}%`
                  : '—'}
              </div>
              <div>
                <span className="text-[#86868B]">5Y FCF CAGR：</span>
                {data.fundamentals.fcfCagr5yPct !== null
                  ? `${data.fundamentals.fcfCagr5yPct}%`
                  : '—'}
              </div>
              <div>
                <span className="text-[#86868B]">FCF 利润率：</span>
                {data.fundamentals.fcfMarginPct !== null
                  ? `${data.fundamentals.fcfMarginPct}%`
                  : '—'}
              </div>
              <div>
                <span className="text-[#86868B]">总市值：</span>
                {data.marketCapUsd ? formatUsdCompact(data.marketCapUsd) : '—'}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
