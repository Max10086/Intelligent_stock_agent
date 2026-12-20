import React from 'react';
import type { Language } from '../../types.ts';
import type {
  ThirteenFPositionChangeCategory,
  ThirteenFReplicabilityTier,
} from '../../types/thirteenF.ts';

export const replicabilityTierMeta = (
  tier: ThirteenFReplicabilityTier,
  language: Language
): { label: string; badgeClass: string; accentColor: string } => {
  switch (tier) {
    case 'IN_COST_ZONE':
      return {
        label: language === 'cn' ? '仍在成本区' : 'In Cost Zone',
        badgeClass: 'bg-[#E8F7F0] text-[#0E9F6E]',
        accentColor: '#0E9F6E',
      };
    case 'MODERATE_PREMIUM':
      return {
        label: language === 'cn' ? '温和溢价 · 可观察' : 'Moderate Premium',
        badgeClass: 'bg-[#EBF3FF] text-[#0066CC]',
        accentColor: '#0066CC',
      };
    case 'STRETCHED':
      return {
        label: language === 'cn' ? '空间收窄' : 'Stretched',
        badgeClass: 'bg-[#FEF4E6] text-[#B45309]',
        accentColor: '#B45309',
      };
    default:
      return {
        label: language === 'cn' ? '已失效 / 撤退' : 'Expired / Exit',
        badgeClass: 'bg-slate-900/[0.06] text-[#6E6E73]',
        accentColor: '#86868B',
      };
  }
};

export const actionPillMeta = (
  action: ThirteenFPositionChangeCategory | 'HOLD',
  language: Language
): { label: string; className: string } => {
  switch (action) {
    case 'NEW':
      return {
        label: language === 'cn' ? '新建仓' : 'New',
        className: 'bg-[#EBF3FF] text-[#0066CC]',
      };
    case 'ADD':
      return {
        label: language === 'cn' ? '增持' : 'Add',
        className: 'bg-[#E8F7F0] text-[#0E9F6E]',
      };
    case 'REDUCE':
      return {
        label: language === 'cn' ? '减持' : 'Trim',
        className: 'bg-[#FDECEB] text-[#D93025]',
      };
    case 'CLEAR':
      return {
        label: language === 'cn' ? '清仓' : 'Exit',
        className: 'bg-[#FDECEB] text-[#D93025]',
      };
    default:
      return {
        label: language === 'cn' ? '持平' : 'Hold',
        className: 'bg-slate-900/[0.05] text-[#6E6E73]',
      };
  }
};

export const formatSignedPct = (value: number | null | undefined): string => {
  if (value == null || !Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(1)}%`;
};

export const formatUsdPrice = (value: number | null | undefined): string => {
  if (value == null || !Number.isFinite(value)) return '—';
  return `$${value.toFixed(2)}`;
};

export const ReplicabilityGauge: React.FC<{
  score: number;
  tier: ThirteenFReplicabilityTier;
  language: Language;
  subtitle?: string;
}> = ({ score, tier, language, subtitle }) => {
  const meta = replicabilityTierMeta(tier, language);
  const clamped = Math.max(0, Math.min(100, score));
  const radius = 42;
  const circumference = Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);

  return (
    <div className="flex flex-col items-center">
      <div className="relative w-32 h-20 flex items-end justify-center">
        <svg viewBox="0 0 100 58" className="w-32 h-20 overflow-visible">
          <path
            d="M 8 50 A 42 42 0 0 1 92 50"
            fill="none"
            stroke="rgba(15, 23, 42, 0.08)"
            strokeWidth="8"
            strokeLinecap="round"
          />
          <path
            d="M 8 50 A 42 42 0 0 1 92 50"
            fill="none"
            stroke={meta.accentColor}
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
          />
        </svg>
        <div className="absolute bottom-0 text-center">
          <div className="text-3xl font-bold tracking-tight text-[#1D1D1F] tabular-nums leading-none">
            {clamped}
          </div>
        </div>
      </div>
      <span className={`mt-2 px-2.5 py-0.5 rounded-full text-xs font-medium ${meta.badgeClass}`}>
        {meta.label}
      </span>
      {subtitle && (
        <span className="mt-1 text-xs text-[#6E6E73] tabular-nums">{subtitle}</span>
      )}
    </div>
  );
};

export const MiniSparkline: React.FC<{
  values: number[];
  stroke?: string;
  width?: number;
  height?: number;
}> = ({ values, stroke = '#0066CC', width = 68, height = 24 }) => {
  if (!values || values.length === 0) {
    return <span className="text-xs text-[#86868B]">—</span>;
  }
  const safe = values.length === 1 ? [values[0]!, values[0]!] : values;
  const min = Math.min(...safe);
  const max = Math.max(...safe);
  const span = max - min || 1;
  const points = safe
    .map((v, i) => {
      const x = 3 + (i / (safe.length - 1)) * (width - 6);
      const y = height - 4 - ((v - min) / span) * (height - 8);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="shrink-0">
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
};
