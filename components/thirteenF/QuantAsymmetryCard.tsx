import React, { useState } from 'react';
import type { Language } from '../../types.ts';
import type {
  QuantAsymmetryAssessment,
  QualityMetricsReport,
  ShareholderCountReport,
  VolatilityRegimeReport,
} from '../../types/quantAsymmetry.ts';
import { formatUsdCompact } from '../../utils/thirteenFFormat.ts';
import { formatMarketPrice } from '../../utils/marketDetect.ts';
import { formatSignedPct } from './replicabilityUi.tsx';
import { MetricInfoButton } from './MetricInfoPopover.tsx';

interface QuantAsymmetryCardProps {
  language: Language;
  data: QuantAsymmetryAssessment | null;
  loading: boolean;
  onRefresh?: () => void;
}

const LOSS_BUDGET_PRESETS = [1, 2, 3, 5];

const MARKET_BADGE_MAP: Record<string, { cn: string; en: string; cls: string }> = {
  US: { cn: '美股 · USD', en: 'US · USD', cls: 'bg-[#F5F5F7] text-[#48484A] border-[#D2D2D7]' },
  HK: { cn: '港股 · HKD', en: 'HK · HKD', cls: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]' },
  CN: { cn: 'A 股 · CNY', en: 'A-Share · CNY', cls: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]' },
};

const formatCompactCurrency = (val: number | null | undefined, sym: string): string => {
  if (val == null || !Number.isFinite(val)) return '—';
  if (sym === '$') return formatUsdCompact(val);
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1e12) return `${sign}${sym}${(abs / 1e12).toFixed(2)}万亿`;
  if (abs >= 1e8) return `${sign}${sym}${(abs / 1e8).toFixed(2)}亿`;
  if (abs >= 1e4) return `${sign}${sym}${(abs / 1e4).toFixed(1)}万`;
  return `${sign}${sym}${abs.toFixed(0)}`;
};

const VolatilityAndQualitySection: React.FC<{
  isCn: boolean;
  volatility: VolatilityRegimeReport | null | undefined;
  quality: QualityMetricsReport | null | undefined;
  market: 'US' | 'HK' | 'CN';
}> = ({ isCn, volatility, quality, market }) => {
  if (!volatility && !quality) return null;

  const regimeBadgeCls =
    volatility?.regime === 'GOLDEN_LOW_VOL'
      ? 'bg-[#E8F5EE] text-[#0E9F6E] border-[#0E9F6E]/30'
      : volatility?.regime === 'VOL_COMPRESSION'
        ? 'bg-[#EBF3FE] text-[#0066CC] border-[#0066CC]/30'
        : volatility?.regime === 'DOWNTREND_LOW_VOL'
          ? 'bg-[#FEF3C7] text-[#B45309] border-[#F59E0B]/35'
          : volatility?.regime === 'HIGH_VOL_EXPANSION'
            ? 'bg-[#FDECEC] text-[#D93025] border-[#D93025]/30'
            : 'bg-[#F5F5F7] text-[#6E6E73] border-[#D2D2D7]';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* Volatility Compression Radar */}
      {volatility && (
        <div className="rounded-xl bg-[#F5F5F7]/60 border border-[#E5E5EA] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-[13px] font-semibold text-[#1D1D1F]">
              {isCn ? '波动率压缩与风险状态雷达' : 'Volatility Regime & Compression'}
            </h4>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${regimeBadgeCls}`}
            >
              {isCn ? volatility.regimeLabelCn : volatility.regimeLabelEn}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 tabular-nums">
            <div className="rounded-lg bg-white border border-[#E5E5EA] p-2.5">
              <div className="flex items-center justify-between gap-1 text-[10.5px] text-[#6E6E73]">
                <span>{isCn ? '3 年波动率分位' : '3Y Vol %ile'}</span>
                <MetricInfoButton metricKey="vol_percentile" />
              </div>
              <div
                className={`text-[16px] font-bold mt-0.5 ${
                  volatility.volPercentile3Y !== null && volatility.volPercentile3Y < 25
                    ? 'text-[#0E9F6E]'
                    : volatility.volPercentile3Y !== null && volatility.volPercentile3Y >= 80
                      ? 'text-[#D93025]'
                      : 'text-[#1D1D1F]'
                }`}
              >
                {volatility.volPercentile3Y !== null ? `${volatility.volPercentile3Y}%` : '—'}
              </div>
              <div className="text-[10px] text-[#86868B]">
                {isCn ? '<25% 为低波压缩' : '<25% low-vol'}
              </div>
            </div>

            <div className="rounded-lg bg-white border border-[#E5E5EA] p-2.5">
              <div className="flex items-center justify-between gap-1 text-[10.5px] text-[#6E6E73]">
                <span>{isCn ? '持续低波周数' : 'Low-Vol Streak'}</span>
                <MetricInfoButton metricKey="vol_persistence" />
              </div>
              <div
                className={`text-[16px] font-bold mt-0.5 ${
                  volatility.lowVolPersistenceWeeks >= 6 ? 'text-[#0E9F6E]' : 'text-[#1D1D1F]'
                }`}
              >
                {volatility.lowVolPersistenceWeeks} {isCn ? '周' : 'w'}
              </div>
              <div className="text-[10px] text-[#86868B]">
                {isCn ? '压缩比 ' : 'Ratio '}
                {volatility.compressionRatio !== null ? `${volatility.compressionRatio}x` : '—'}
              </div>
            </div>

            <div className="rounded-lg bg-white border border-[#E5E5EA] p-2.5">
              <div className="flex items-center justify-between gap-1 text-[10.5px] text-[#6E6E73]">
                <span>{isCn ? 'RV20 / RV60 / RV252' : 'RV20/60/252'}</span>
                <MetricInfoButton metricKey="vol_rv" />
              </div>
              <div className="text-[13px] font-bold text-[#1D1D1F] mt-1">
                {volatility.rv20Pct ?? '—'}% / {volatility.rv60Pct ?? '—'}%
              </div>
              <div className="text-[10px] text-[#86868B]">
                {isCn ? '年波 ' : '1Y '}
                {volatility.rv252Pct ?? '—'}% · {isCn ? '下行 ' : 'DD '}
                {volatility.downsideDeviationPct ?? '—'}%
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#6E6E73] tabular-nums">
            <span>
              {isCn ? '距 3 年高点：' : 'From 3Y High: '}
              <strong className="text-[#1D1D1F]">
                {volatility.drawdownFrom3YHighPct !== null
                  ? `${volatility.drawdownFrom3YHighPct}%`
                  : '—'}
              </strong>
            </span>
            <span>
              {isCn ? '相对 200 日线：' : 'vs MA200: '}
              <strong
                className={
                  (volatility.priceVsMa200Pct ?? 0) >= 0 ? 'text-[#0E9F6E]' : 'text-[#D93025]'
                }
              >
                {volatility.priceVsMa200Pct !== null
                  ? formatSignedPct(volatility.priceVsMa200Pct)
                  : '—'}
              </strong>
            </span>
            <span>
              {isCn ? '年线斜率：' : 'MA200 Slope: '}
              <strong className="text-[#1D1D1F]">
                {volatility.ma200Slope60dPct !== null
                  ? formatSignedPct(volatility.ma200Slope60dPct)
                  : '—'}
              </strong>
            </span>
            {volatility.sortino1y != null && (
              <span className="inline-flex items-center gap-1">
                {isCn ? '1Y 索提诺：' : '1Y Sortino: '}
                <strong
                  className={
                    volatility.sortino1y >= 1.2
                      ? 'text-[#0E9F6E]'
                      : volatility.sortino1y < 0
                        ? 'text-[#D93025]'
                        : 'text-[#1D1D1F]'
                  }
                >
                  {volatility.sortino1y}
                </strong>
                <MetricInfoButton metricKey="vol_sortino" />
              </span>
            )}
            {volatility.momentum12m1mPct != null && (
              <span>
                {isCn ? '12-1M 动量：' : '12-1M Mom: '}
                <strong
                  className={
                    volatility.momentum12m1mPct >= 0 ? 'text-[#0E9F6E]' : 'text-[#D93025]'
                  }
                >
                  {formatSignedPct(volatility.momentum12m1mPct)}
                </strong>
              </span>
            )}
            {volatility.turnoverRatePct != null && (
              <span>
                {isCn ? '日换手率：' : 'Turnover: '}
                <strong className="text-[#1D1D1F]">{volatility.turnoverRatePct}%</strong>
              </span>
            )}
          </div>

          <p className="text-[11.5px] text-[#48484A] leading-relaxed bg-white/80 rounded-lg border border-[#E5E5EA] px-3 py-2">
            {volatility.summaryCn}
          </p>
        </div>
      )}

      {/* Institutional Quality & Valuation Anchor */}
      {quality && (
        <div className="rounded-xl bg-[#F5F5F7]/60 border border-[#E5E5EA] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-[13px] font-semibold text-[#1D1D1F]">
                {market === 'HK'
                  ? isCn
                    ? '机构级多因子质量与港股估值锚'
                    : 'Institutional Factors & HK Valuation'
                  : isCn
                    ? '机构级多因子质量与景气体检'
                    : 'Institutional Multi-Factor Quality'}
              </h4>
              {quality.piotroskiFScore != null && quality.piotroskiMaxScore != null && (
                <span className="inline-flex items-center gap-1">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold border tabular-nums ${
                      quality.piotroskiFScore / quality.piotroskiMaxScore >= 0.72
                        ? 'bg-[#E8F5EE] text-[#0E9F6E] border-[#0E9F6E]/30'
                        : quality.piotroskiFScore / quality.piotroskiMaxScore <= 0.38
                          ? 'bg-[#FDECEC] text-[#D93025] border-[#D93025]/30'
                          : 'bg-white text-[#48484A] border-[#D2D2D7]'
                    }`}
                  >
                    F-Score {quality.piotroskiFScore}/{quality.piotroskiMaxScore}
                  </span>
                  <MetricInfoButton metricKey="f_score" />
                </span>
              )}
            </div>
            {quality.peTtm !== null && (
              <span className="text-[11px] font-medium text-[#0066CC] tabular-nums">
                PE {quality.peTtm}x{quality.pbMrq !== null ? ` · PB ${quality.pbMrq}x` : ''}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 tabular-nums">
            {/* Tile 1: Latest & 3Y ROIC / ROE */}
            <div className="rounded-lg bg-white border border-[#E5E5EA] p-2.5">
              <div className="flex items-center justify-between gap-1 text-[10.5px] text-[#6E6E73]">
                <span>{isCn ? '最新 ROIC / ROE' : 'Latest ROIC / ROE'}</span>
                <MetricInfoButton metricKey="roic_roe" />
              </div>
              <div
                className={`text-[15px] font-bold mt-0.5 ${
                  (quality.roicLatestPct ?? quality.roeLatestPct ?? quality.roic3yAvgPct ?? 0) >= 15
                    ? 'text-[#0E9F6E]'
                    : 'text-[#1D1D1F]'
                }`}
              >
                {quality.roicLatestPct != null
                  ? `${quality.roicLatestPct}%`
                  : quality.roeLatestPct != null
                    ? `${quality.roeLatestPct}%`
                    : quality.roic3yAvgPct !== null
                      ? `${quality.roic3yAvgPct}%`
                      : '—'}
              </div>
              <div className="text-[10px] text-[#86868B]">
                {quality.roic3yAvgPct !== null
                  ? `3Y均值 ${quality.roic3yAvgPct}%`
                  : quality.roe3yAvgPct !== null
                    ? `3Y ROE ${quality.roe3yAvgPct}%`
                    : '资本回报率'}
              </div>
            </div>

            {/* Tile 2: EV/EBITDA & FCF Yield */}
            <div className="rounded-lg bg-white border border-[#E5E5EA] p-2.5">
              <div className="flex items-center justify-between gap-1 text-[10.5px] text-[#6E6E73]">
                <span>{isCn ? 'EV/EBITDA & FCF 收益率' : 'EV/EBITDA & FCF Yield'}</span>
                <MetricInfoButton metricKey="ev_ebitda_fcf" />
              </div>
              <div className="text-[15px] font-bold text-[#1D1D1F] mt-0.5">
                {quality.evToEbitda != null
                  ? `${quality.evToEbitda}x`
                  : quality.fcfYieldPct != null
                    ? `${quality.fcfYieldPct}%`
                    : '—'}
              </div>
              <div className="text-[10px] text-[#86868B]">
                {quality.fcfYieldPct != null
                  ? `FCF Yield ${formatSignedPct(quality.fcfYieldPct)}`
                  : isCn
                    ? '企业价值倍数'
                    : 'Enterprise multiple'}
              </div>
            </div>

            {/* Tile 3: Cash Conversion & Sloan Accruals */}
            <div className="rounded-lg bg-white border border-[#E5E5EA] p-2.5">
              <div className="flex items-center justify-between gap-1 text-[10.5px] text-[#6E6E73]">
                <span>{isCn ? '盈利收现比 (OCF/净利)' : 'Cash Conversion'}</span>
                <MetricInfoButton metricKey="cash_conversion" />
              </div>
              <div
                className={`text-[15px] font-bold mt-0.5 ${
                  quality.cashConversionRatio !== null && quality.cashConversionRatio >= 0.9
                    ? 'text-[#0E9F6E]'
                    : quality.cashConversionRatio !== null && quality.cashConversionRatio < 0.7
                      ? 'text-[#D93025]'
                      : 'text-[#1D1D1F]'
                }`}
              >
                {quality.cashConversionRatio !== null ? `${quality.cashConversionRatio}x` : '—'}
              </div>
              <div className="text-[10px] text-[#86868B]">
                {quality.accrualsRatioPct != null
                  ? `应计率 ${quality.accrualsRatioPct}%`
                  : quality.cashConversionRatio !== null && quality.cashConversionRatio < 0.7
                    ? '⚠ 警惕纸面利润'
                    : '≥0.9x 现金含金量高'}
              </div>
            </div>

            {/* Tile 4: Latest YoY Earnings & Revenue Acceleration */}
            <div className="rounded-lg bg-white border border-[#E5E5EA] p-2.5">
              <div className="flex items-center justify-between gap-1 text-[10.5px] text-[#6E6E73]">
                <span>
                  {isCn
                    ? `最新景气同比 (${quality.latestPeriodLabel?.replace(' TTM', '') || 'YoY'})`
                    : 'Latest YoY Growth'}
                </span>
                <MetricInfoButton metricKey="yoy_growth" />
              </div>
              <div
                className={`text-[15px] font-bold mt-0.5 ${
                  (quality.revenueYoYPct ?? 0) >= 20
                    ? 'text-[#0E9F6E]'
                    : (quality.revenueYoYPct ?? 0) < 0
                      ? 'text-[#D93025]'
                      : 'text-[#1D1D1F]'
                }`}
              >
                {quality.revenueYoYPct != null ? `营收 ${formatSignedPct(quality.revenueYoYPct)}` : '—'}
              </div>
              <div className="text-[10px] text-[#86868B]">
                {quality.netIncomeYoYPct != null
                  ? `净利 ${formatSignedPct(quality.netIncomeYoYPct)}`
                  : '同比增速'}
              </div>
            </div>

            {/* Tile 5: Gross Margin & YoY Delta / Operating Margin / R&D */}
            <div className="rounded-lg bg-white border border-[#E5E5EA] p-2.5">
              <div className="flex items-center justify-between gap-1 text-[10.5px] text-[#6E6E73]">
                <span>{isCn ? '毛利率 / 营业利润率' : 'Gross / Op Margin'}</span>
                <MetricInfoButton metricKey="margins_rd" />
              </div>
              <div className="text-[15px] font-bold text-[#1D1D1F] mt-0.5">
                {quality.grossMarginPct !== null
                  ? `${quality.grossMarginPct}%`
                  : quality.operatingMarginPct != null
                    ? `${quality.operatingMarginPct}%`
                    : '—'}
              </div>
              <div className="text-[10px] text-[#86868B]">
                {quality.grossMarginDeltaPct != null
                  ? `同比 ${formatSignedPct(quality.grossMarginDeltaPct)}pp`
                  : quality.operatingMarginPct != null
                    ? `营业率 ${quality.operatingMarginPct}%`
                    : '盈利护城河'}
                {quality.rdExpenseRatioPct != null ? ` · 研发 ${quality.rdExpenseRatioPct}%` : ''}
              </div>
            </div>

            {/* Tile 6: Shareholder Yield & Core Profit Purity */}
            <div className="rounded-lg bg-white border border-[#E5E5EA] p-2.5">
              <div className="flex items-center justify-between gap-1 text-[10.5px] text-[#6E6E73]">
                <span>{isCn ? '股东回报 / 扣非纯度' : 'Yield / Core Purity'}</span>
                <MetricInfoButton metricKey="shareholder_core" />
              </div>
              <div
                className={`text-[15px] font-bold mt-0.5 ${
                  (quality.totalShareholderYieldPct ?? quality.dividendYieldPct ?? 0) >= 3.5
                    ? 'text-[#0E9F6E]'
                    : 'text-[#1D1D1F]'
                }`}
              >
                {quality.totalShareholderYieldPct !== null
                  ? `${quality.totalShareholderYieldPct}%`
                  : quality.dividendYieldPct !== null
                    ? `${quality.dividendYieldPct}%`
                    : '—'}
              </div>
              <div className="text-[10px] text-[#86868B]">
                {quality.coreProfitRatioPct != null
                  ? `扣非占比 ${quality.coreProfitRatioPct}%`
                  : quality.dividendYieldPct !== null
                    ? `${isCn ? '股息率' : 'Div'} ${quality.dividendYieldPct}%`
                    : '分红+净回购'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#6E6E73] tabular-nums">
            {quality.pe5yPercentile !== null && (
              <span className="inline-flex items-center gap-1">
                {isCn ? '5 年历史 PE 分位：' : '5Y PE %ile: '}
                <strong
                  className={
                    quality.pe5yPercentile <= 30
                      ? 'text-[#0E9F6E]'
                      : quality.pe5yPercentile >= 75
                        ? 'text-[#D93025]'
                        : 'text-[#1D1D1F]'
                  }
                >
                  {quality.pe5yPercentile}%
                </strong>
                <MetricInfoButton metricKey="val_percentiles" />
              </span>
            )}
            {quality.pb5yPercentile !== null && (
              <span>
                {isCn ? '5 年历史 PB 分位：' : '5Y PB %ile: '}
                <strong
                  className={
                    quality.pb5yPercentile <= 30
                      ? 'text-[#0E9F6E]'
                      : quality.pb5yPercentile >= 75
                        ? 'text-[#D93025]'
                        : 'text-[#1D1D1F]'
                  }
                >
                  {quality.pb5yPercentile}%
                </strong>
              </span>
            )}
            {quality.price5yPercentile != null && (
              <span>
                {isCn ? '5 年股价位置：' : '5Y Price %ile: '}
                <strong className="text-[#1D1D1F]">{quality.price5yPercentile}%</strong>
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const ShareholderCountSection: React.FC<{
  isCn: boolean;
  report: ShareholderCountReport;
}> = ({ isCn, report }) => {
  const badgeCls =
    report.trend === 'CONCENTRATING'
      ? 'bg-[#E8F5EE] text-[#0E9F6E] border-[#0E9F6E]/30'
      : report.trend === 'DISPERSING'
        ? 'bg-[#FDECEC] text-[#D93025] border-[#D93025]/30'
        : 'bg-[#F5F5F7] text-[#6E6E73] border-[#D2D2D7]';

  const maxCount = Math.max(1, ...report.history.map((h) => h.count));
  const minCount = Math.min(...report.history.map((h) => h.count));
  const span = Math.max(1, maxCount - minCount);

  return (
    <div className="rounded-xl bg-[#F5F5F7]/60 border border-[#E5E5EA] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h4 className="text-[13px] font-semibold text-[#1D1D1F]">
            {isCn ? 'A 股筹码追踪 · 股东户数变化趋势' : 'A-Share Shareholder Count Trend'}
          </h4>
          <MetricInfoButton metricKey="shareholder_count" />
          <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${badgeCls}`}>
            {report.trendLabelCn}
          </span>
        </div>
        <span className="text-[11px] text-[#86868B] tabular-nums">
          {isCn ? `最新统计日 ${report.latestDate}` : `As of ${report.latestDate}`}
        </span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 tabular-nums">
        <div className="rounded-lg bg-white border border-[#E5E5EA] p-2.5">
          <div className="text-[10.5px] text-[#6E6E73]">{isCn ? '最新股东户数' : 'Shareholders'}</div>
          <div className="text-[16px] font-bold text-[#1D1D1F] mt-0.5">
            {(report.latestCount / 10000).toFixed(2)}万户
          </div>
          <div className="text-[10px] text-[#86868B]">{report.latestCount.toLocaleString()} 户</div>
        </div>
        <div className="rounded-lg bg-white border border-[#E5E5EA] p-2.5">
          <div className="text-[10.5px] text-[#6E6E73]">{isCn ? '较上期环比' : 'QoQ Change'}</div>
          <div
            className={`text-[16px] font-bold mt-0.5 ${
              (report.qoqChangePct ?? 0) < 0
                ? 'text-[#0E9F6E]'
                : (report.qoqChangePct ?? 0) > 8
                  ? 'text-[#D93025]'
                  : 'text-[#1D1D1F]'
            }`}
          >
            {report.qoqChangePct !== null ? formatSignedPct(report.qoqChangePct) : '—'}
          </div>
          <div className="text-[10px] text-[#86868B]">
            {report.consecutiveDeclinePeriods > 0
              ? `连续减少 ${report.consecutiveDeclinePeriods} 期`
              : '户数减少=筹码集中'}
          </div>
        </div>
        <div className="rounded-lg bg-white border border-[#E5E5EA] p-2.5">
          <div className="text-[10.5px] text-[#6E6E73]">{isCn ? '近 1 年累计变化' : '1Y Change'}</div>
          <div
            className={`text-[16px] font-bold mt-0.5 ${
              (report.oneYearChangePct ?? 0) < 0
                ? 'text-[#0E9F6E]'
                : (report.oneYearChangePct ?? 0) > 15
                  ? 'text-[#D93025]'
                  : 'text-[#1D1D1F]'
            }`}
          >
            {report.oneYearChangePct !== null ? formatSignedPct(report.oneYearChangePct) : '—'}
          </div>
          <div className="text-[10px] text-[#86868B]">
            {report.concentrationLabel || '筹码分布'}
          </div>
        </div>
        <div className="rounded-lg bg-white border border-[#E5E5EA] p-2.5">
          <div className="text-[10.5px] text-[#6E6E73]">{isCn ? '户均持股金额' : 'Avg Holding'}</div>
          <div className="text-[16px] font-bold text-[#1D1D1F] mt-0.5">
            {report.avgHoldingValueCny !== null
              ? `¥${(report.avgHoldingValueCny / 10000).toFixed(1)}万`
              : '—'}
          </div>
          <div className="text-[10px] text-[#86868B]">户均越高机构占比越高</div>
        </div>
      </div>

      {/* Mini Bar Chart of Shareholder Count over recent periods */}
      {report.history.length >= 2 && (
        <div className="rounded-lg bg-white border border-[#E5E5EA] px-3 py-2.5">
          <div className="flex items-end gap-1.5 h-20">
            {report.history.map((pt, idx) => {
              const heightPct = Math.max(18, Math.round(((pt.count - minCount) / span) * 78 + 22));
              const isDecline = pt.changePct !== null && pt.changePct < 0;
              const isLast = idx === report.history.length - 1;
              return (
                <div
                  key={pt.date}
                  className="flex-1 flex flex-col items-center justify-end h-full group"
                  title={`${pt.date}：${pt.count.toLocaleString()} 户 (${
                    pt.changePct !== null ? formatSignedPct(pt.changePct) : '—'
                  })${pt.priceCny ? ` · 股价 ¥${pt.priceCny}` : ''}`}
                >
                  <div
                    className={`w-full max-w-[34px] rounded-t transition-all ${
                      isLast
                        ? isDecline
                          ? 'bg-[#0E9F6E]'
                          : 'bg-[#0066CC]'
                        : isDecline
                          ? 'bg-[#0E9F6E]/45 group-hover:bg-[#0E9F6E]/75'
                          : 'bg-[#CBD5E1] group-hover:bg-[#94A3B8]'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                </div>
              );
            })}
          </div>
          <div className="flex items-center justify-between text-[10px] text-[#86868B] mt-1.5 tabular-nums">
            <span>{report.history[0]?.date}</span>
            <span>{isCn ? '绿色柱 = 当期股东户数环比减少（筹码集中）' : 'Green = Declining count'}</span>
            <span>{report.history[report.history.length - 1]?.date}</span>
          </div>
        </div>
      )}

      <p className="text-[11.5px] text-[#48484A] leading-relaxed">{report.summaryCn}</p>
    </div>
  );
};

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

  const market = data.market ?? 'US';
  const sym = data.currencySymbol ?? (market === 'CN' ? '¥' : market === 'HK' ? 'HK$' : '$');
  const fmtPrice = (v: number | null | undefined) => formatMarketPrice(v, sym);
  const marketBadge = MARKET_BADGE_MAP[market] ?? MARKET_BADGE_MAP.US!;
  const currencyLabelCn =
    market === 'CN' ? '每股人民币' : market === 'HK' ? '每股港元' : '每股美元';

  if (data.status !== 'READY') {
    return (
      <section className="rounded-2xl ta-surface border border-[#E5E5EA] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[15px] font-semibold text-[#1D1D1F]">
              {isCn ? '量 · 多维量化评估' : 'Quant Multi-Factor Assessment'}
            </h3>
            <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ${marketBadge.cls}`}>
              {isCn ? marketBadge.cn : marketBadge.en}
            </span>
            {data.fragility.isFragile && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#FDECEC] text-[#D93025] border border-[#D93025]/25">
                {isCn ? '⚠ 财务脆弱' : '⚠ Fragile'}
              </span>
            )}
          </div>
          <span className="text-[11px] text-[#86868B]">{data.dataSourcesCn}</span>
        </div>
        <p className="text-[12.5px] text-[#6E6E73]">
          {data.statusNoteCn ||
            (isCn ? '暂无足够年报数据计算 5:1 盈亏比。' : 'Insufficient annual financial data.')}
        </p>
        <VolatilityAndQualitySection
          isCn={isCn}
          volatility={data.volatility}
          quality={data.quality}
          market={market}
        />
        {data.shareholderCount && (
          <ShareholderCountSection isCn={isCn} report={data.shareholderCount} />
        )}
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
              className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ${marketBadge.cls}`}
            >
              {isCn ? marketBadge.cn : marketBadge.en}
            </span>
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
          <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[#6E6E73]">
            <span>{isCn ? '基准盈亏比 (目标 ≥5:1)' : 'Base Risk/Reward (≥5:1)'}</span>
            <MetricInfoButton metricKey="risk_reward" language={language} />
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
          <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[#6E6E73]">
            <span>{isCn ? '5:1 击球买入价 P*' : '5:1 Strike Price P*'}</span>
            <MetricInfoButton metricKey="strike_price" language={language} />
          </div>
          <div className="text-[22px] font-bold text-[#0066CC] tabular-nums mt-0.5">
            {fmtPrice(data.strikePrice5xUsd)}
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
          <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[#6E6E73]">
            <span>{isCn ? `以损定仓上限（按 ${lossBudgetPct}% 预算）` : `Max Position (${lossBudgetPct}% risk)`}</span>
            <MetricInfoButton metricKey="position_sizing" language={language} />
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
          <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[#6E6E73]">
            <span>{isCn ? '概率加权 3 年期望年化' : 'Expected 3Y CAGR'}</span>
            <MetricInfoButton metricKey="expected_cagr" language={language} />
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
            {isCn ? `3 年价值标尺（${currencyLabelCn}）` : '3-Year Intrinsic Value Ruler'}
          </span>
          <div className="flex flex-wrap items-center gap-3 text-[11px] tabular-nums">
            <span className="text-[#D93025]">
              {isCn ? '熊市底价' : 'Bear'}: <strong>{fmtPrice(data.vBearUsd)}</strong>
            </span>
            <span className="text-[#0066CC]">
              {isCn ? '5:1 击球价' : '5x Strike'}: <strong>{fmtPrice(data.strikePrice5xUsd)}</strong>
            </span>
            <span className="text-[#1D1D1F]">
              {isCn ? '现价' : 'Now'}: <strong>{fmtPrice(data.currentPriceUsd)}</strong>
            </span>
            <span className="text-[#0E9F6E]">
              {isCn ? '3年基准' : 'Base'}: <strong>{fmtPrice(data.vBaseUsd)}</strong>
            </span>
            <span className="text-[#065F46]">
              {isCn ? '乐观' : 'Bull'}: <strong>{fmtPrice(data.vBullUsd)}</strong>
            </span>
          </div>
        </div>

        <div className="relative h-8 flex items-center">
          <div className="w-full h-2 rounded-full bg-gradient-to-r from-[#FDECEC] via-[#EBF3FE] to-[#E8F5EE] border border-[#E5E5EA]" />
          {/* Bear marker */}
          <div
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-[#D93025] ring-2 ring-white shadow"
            style={{ left: `${toPct(data.vBearUsd)}%` }}
            title={`熊市底价 ${fmtPrice(data.vBearUsd)}`}
          />
          {/* 5x Strike marker */}
          <div
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-sm rotate-45 bg-[#0066CC] ring-2 ring-white shadow"
            style={{ left: `${toPct(data.strikePrice5xUsd)}%` }}
            title={`5:1 击球价 ${fmtPrice(data.strikePrice5xUsd)}`}
          />
          {/* Base marker */}
          <div
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-[#0E9F6E] ring-2 ring-white shadow"
            style={{ left: `${toPct(data.vBaseUsd)}%` }}
            title={`3年基准价 ${fmtPrice(data.vBaseUsd)}`}
          />
          {/* Current price pin */}
          <div
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rounded-full bg-[#1D1D1F] ring-2 ring-white shadow-md"
            style={{ left: `${toPct(data.currentPriceUsd)}%` }}
            title={`现价 ${fmtPrice(data.currentPriceUsd)}`}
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
                <div className="flex items-center justify-between gap-1 text-[10.5px] text-[#6E6E73]">
                  <span>{isCn ? '① 盈利/现金流复利' : '① Compounding'}</span>
                  <MetricInfoButton metricKey="upside_compounding" language={language} />
                </div>
                <div className="text-[15px] font-bold text-[#1D1D1F] tabular-nums mt-0.5">
                  {formatSignedPct(data.upsideAttribution.earningsCompoundingPct)}
                </div>
                <div className="text-[10px] text-[#86868B] tabular-nums">
                  {data.upsideAttribution.growthRateBasePct}% / 年
                </div>
              </div>
              <div className="rounded-lg bg-white border border-[#E5E5EA] p-2.5">
                <div className="flex items-center justify-between gap-1 text-[10.5px] text-[#6E6E73]">
                  <span>{isCn ? '② 估值倍数回归' : '② Multiple'}</span>
                  <MetricInfoButton metricKey="upside_multiple" language={language} />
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
                <div className="flex items-center justify-between gap-1 text-[10.5px] text-[#6E6E73]">
                  <span>{isCn ? '③ 净股东回报' : '③ Net Yield'}</span>
                  <MetricInfoButton metricKey="upside_yield" language={language} />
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
                <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#1D1D1F]">
                  <span>{isCn ? '反向 DCF 预期差校验' : 'Reverse DCF Expectation Gap'}</span>
                  <MetricInfoButton metricKey="reverse_dcf" language={language} />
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
            <h4 className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#1D1D1F]">
              <span>{isCn ? '下行安全垫与财务排雷' : 'Downside Anchors & Fragility Gate'}</span>
              <MetricInfoButton metricKey="downside_anchors" language={language} />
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
                        {fmtPrice(anchor.valueUsd)}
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
                {fmtPrice(data.extremeStressFloorUsd)} (-{data.extremeStressDownsidePct.toFixed(1)}%)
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

      {/* Volatility Regime Radar + Institutional Quality Metrics */}
      <VolatilityAndQualitySection
        isCn={isCn}
        volatility={data.volatility}
        quality={data.quality}
        market={market}
      />

      {/* A-Share Shareholder Count Trend (CN only) */}
      {data.shareholderCount && (
        <ShareholderCountSection isCn={isCn} report={data.shareholderCount} />
      )}

      {/* Expandable Audit Drawer */}
      <div className="pt-2 border-t border-[#F0F0F5]">
        <button
          type="button"
          onClick={() => setShowAudit((prev) => !prev)}
          className="text-[11.5px] font-medium text-[#0066CC] hover:underline"
        >
          {showAudit
            ? isCn
              ? '收起公式与原始财报数据 ▲'
              : 'Hide Formulas & Raw Fundamentals ▲'
            : isCn
              ? '展开核对完整公式与原始财报数据 ▼'
              : 'Inspect Formulas & Raw Fundamentals ▼'}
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
                <span className="text-[#86868B]">口径期：</span>
                {data.fundamentals.latestPeriodLabel || `FY${data.fundamentals.latestFiscalYear}`}
              </div>
              <div>
                <span className="text-[#86868B]">营收：</span>
                {formatCompactCurrency(data.fundamentals.revenueUsd, sym)}
              </div>
              <div>
                <span className="text-[#86868B]">EBITDA：</span>
                {formatCompactCurrency(data.fundamentals.ebitdaUsd, sym)}
              </div>
              <div>
                <span className="text-[#86868B]">自由现金流：</span>
                {formatCompactCurrency(data.fundamentals.fcfUsd, sym)}
              </div>
              <div>
                <span className="text-[#86868B]">净现金/负债：</span>
                {formatCompactCurrency(data.fundamentals.netCashUsd, sym)}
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
                {formatCompactCurrency(data.marketCapUsd, sym)}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
