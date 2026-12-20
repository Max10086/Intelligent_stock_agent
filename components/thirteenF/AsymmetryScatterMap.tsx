import React from 'react';
import type { Language } from '../../types.ts';
import type { ConvictionDossier } from '../../types/convictionFunnel.ts';
import { formatUsdPrice } from './replicabilityUi.tsx';

interface AsymmetryScatterMapProps {
  language: Language;
  dossiers: ConvictionDossier[];
  selectedTicker: string | null;
  onSelectTicker: (ticker: string) => void;
}

export const AsymmetryScatterMap: React.FC<AsymmetryScatterMapProps> = ({
  language,
  dossiers,
  selectedTicker,
  onSelectTicker,
}) => {
  const isCn = language === 'cn';

  const points = dossiers
    .filter(
      (d) =>
        d.asymmetry &&
        d.asymmetry.status === 'READY' &&
        d.asymmetry.effectiveDownsidePct !== null &&
        d.asymmetry.baseUpsidePct !== null
    )
    .map((d) => ({
      dossier: d,
      x: Math.min(85, Math.max(10, d.asymmetry!.effectiveDownsidePct!)),
      y: Math.min(220, Math.max(-45, d.asymmetry!.baseUpsidePct!)),
      rr: d.asymmetry!.riskRewardRatio ?? 0,
      fragile: d.asymmetry!.fragility.isFragile,
      strike5x: d.asymmetry!.strikePrice5xUsd,
    }));

  if (points.length === 0) {
    return (
      <div className="rounded-2xl ta-surface border border-[#E5E5EA] p-10 text-center text-[13px] text-[#6E6E73]">
        {isCn
          ? '当前筛选下暂无具备 SEC XBRL 量化盈亏比数据的标的。'
          : 'No candidates with quant asymmetry data in this filter.'}
      </div>
    );
  }

  // SVG coordinate system
  const W = 720;
  const H = 400;
  const padL = 56;
  const padR = 24;
  const padT = 24;
  const padB = 44;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xMin = 8;
  const xMax = 88;
  const yMin = -50;
  const yMax = 225;

  const toX = (downsidePct: number) => padL + ((downsidePct - xMin) / (xMax - xMin)) * plotW;
  const toY = (upsidePct: number) => padT + ((yMax - upsidePct) / (yMax - yMin)) * plotH;

  // 5:1 line: y = 5 * x (clipped to plot bounds)
  const line5xStart = { x: xMin, y: Math.min(yMax, 5 * xMin) };
  const line5xEnd = { x: Math.min(xMax, yMax / 5), y: yMax };

  // 3:1 line: y = 3 * x
  const line3xStart = { x: xMin, y: Math.min(yMax, 3 * xMin) };
  const line3xEnd = { x: Math.min(xMax, yMax / 3), y: yMax };

  // Shaded polygon for >= 5:1 zone (top-left)
  const strikePoly = [
    `${toX(xMin)},${toY(yMax)}`,
    `${toX(line5xEnd.x)},${toY(yMax)}`,
    `${toX(line5xStart.x)},${toY(line5xStart.y)}`,
  ].join(' ');

  return (
    <div className="rounded-2xl bg-white border border-[#E5E5EA] p-4 sm:p-5 space-y-3 shadow-[0_1px_4px_rgba(0,0,0,0.03)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-[14px] font-semibold text-[#1D1D1F]">
            {isCn ? '5:1 风险收益散点地图（左上象限 = 低风险高赔率击球区）' : '5:1 Risk/Reward Asymmetry Map'}
          </h3>
          <p className="text-[11.5px] text-[#6E6E73] mt-0.5">
            {isCn
              ? '横轴 = 有效下行风险（越靠左越安全）· 纵轴 = 3年基准上行（越靠上赚越多）· 红色虚线外圈 = 财务脆弱警示'
              : 'X = Effective Downside · Y = 3Y Base Upside · Red dashed ring = Financial Fragility Warning'}
          </p>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-[#6E6E73]">
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-[#0E9F6E]" />
            ≥ 5:1
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-[#F59E0B]" />
            3–5:1
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-full bg-[#6E6E73]" />
            &lt; 3:1
          </span>
        </div>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto select-none">
        {/* >= 5:1 Shaded Strike Zone */}
        <polygon points={strikePoly} fill="#0E9F6E" fillOpacity="0.08" />

        {/* Grid lines */}
        {[0, 50, 100, 150, 200].map((yv) => (
          <g key={`y-${yv}`}>
            <line
              x1={padL}
              y1={toY(yv)}
              x2={W - padR}
              y2={toY(yv)}
              stroke={yv === 0 ? '#9CA3AF' : '#E5E5EA'}
              strokeDasharray={yv === 0 ? undefined : '3 3'}
            />
            <text
              x={padL - 8}
              y={toY(yv) + 4}
              textAnchor="end"
              fontSize="10.5"
              fill="#6E6E73"
            >
              {yv > 0 ? `+${yv}%` : `${yv}%`}
            </text>
          </g>
        ))}

        {[12, 25, 40, 55, 70, 85].map((xv) => (
          <g key={`x-${xv}`}>
            <line
              x1={toX(xv)}
              y1={padT}
              x2={toX(xv)}
              y2={H - padB}
              stroke="#E5E5EA"
              strokeDasharray="3 3"
            />
            <text
              x={toX(xv)}
              y={H - padB + 16}
              textAnchor="middle"
              fontSize="10.5"
              fill="#6E6E73"
            >
              -{xv}%
            </text>
          </g>
        ))}

        {/* 5:1 Slope Line */}
        <line
          x1={toX(line5xStart.x)}
          y1={toY(line5xStart.y)}
          x2={toX(line5xEnd.x)}
          y2={toY(line5xEnd.y)}
          stroke="#0E9F6E"
          strokeWidth="1.8"
          strokeDasharray="5 4"
        />
        <text
          x={toX(line5xEnd.x) + 6}
          y={toY(yMax) + 14}
          fontSize="11"
          fontWeight="600"
          fill="#0E9F6E"
        >
          5:1 击球线
        </text>

        {/* 3:1 Slope Line */}
        <line
          x1={toX(line3xStart.x)}
          y1={toY(line3xStart.y)}
          x2={toX(line3xEnd.x)}
          y2={toY(line3xEnd.y)}
          stroke="#F59E0B"
          strokeWidth="1.2"
          strokeDasharray="4 4"
        />
        <text
          x={toX(line3xEnd.x) + 6}
          y={toY(yMax) + 14}
          fontSize="10.5"
          fontWeight="500"
          fill="#B45309"
        >
          3:1 观察线
        </text>

        {/* Axis labels */}
        <text
          x={padL + plotW / 2}
          y={H - 8}
          textAnchor="middle"
          fontSize="11"
          fontWeight="500"
          fill="#48484A"
        >
          {isCn ? '有效下行风险 Downside %（含 12% 容错底）' : 'Effective Downside % (12% floor)'}
        </text>

        {/* Points */}
        {points.map((pt) => {
          const cx = toX(pt.x);
          const cy = toY(pt.y);
          const isSelected = selectedTicker === pt.dossier.ticker;
          const r = Math.max(7, Math.min(13, 6 + pt.dossier.convictionScore / 15));
          const fill =
            pt.rr >= 5 ? '#0E9F6E' : pt.rr >= 3 ? '#F59E0B' : '#6E6E73';

          return (
            <g
              key={pt.dossier.ticker}
              onClick={() => onSelectTicker(pt.dossier.ticker)}
              className="cursor-pointer"
            >
              <title>
                {`${pt.dossier.ticker} (${pt.dossier.companyName}) | 盈亏比 ${pt.rr.toFixed(
                  1
                )}:1 | 上行 ${pt.y > 0 ? '+' : ''}${pt.y.toFixed(0)}% / 下行 -${pt.x.toFixed(
                  0
                )}% | 5:1击球价 ${formatUsdPrice(pt.strike5x)}${
                  pt.fragile ? ' | ⚠财务脆弱' : ''
                }`}
              </title>
              {pt.fragile && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={r + 4}
                  fill="none"
                  stroke="#D93025"
                  strokeWidth="1.8"
                  strokeDasharray="3 2"
                />
              )}
              <circle
                cx={cx}
                cy={cy}
                r={r}
                fill={fill}
                fillOpacity={isSelected ? 0.95 : 0.78}
                stroke={isSelected ? '#0066CC' : '#FFFFFF'}
                strokeWidth={isSelected ? 2.5 : 1.5}
              />
              <text
                x={cx}
                y={cy - r - 4}
                textAnchor="middle"
                fontSize="10.5"
                fontWeight={isSelected ? '700' : '600'}
                fill={isSelected ? '#0066CC' : '#1D1D1F'}
              >
                {pt.dossier.ticker}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
