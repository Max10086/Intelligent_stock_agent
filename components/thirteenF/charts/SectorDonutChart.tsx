import React, { useMemo } from 'react';
import ReactECharts from 'echarts-for-react';
import type { ThirteenFDistributionSlice } from '../../../types/thirteenF.ts';
import { formatUsdCompact } from '../../../utils/thirteenFFormat.ts';

const CHART_COLORS = [
  '#0066CC',
  '#0E9F6E',
  '#5E9CE6',
  '#6366F1',
  '#B45309',
  '#0891B2',
  '#64748B',
  '#94A3B8',
];

interface SectorDonutChartProps {
  slices: ThirteenFDistributionSlice[];
  title: string;
}

export const SectorDonutChart: React.FC<SectorDonutChartProps> = ({ slices, title }) => {
  const option = useMemo(() => {
    const top = slices.slice(0, 6);
    const otherValue = slices.slice(6).reduce((sum, row) => sum + row.marketValueUsd, 0);
    const data = top.map(row => ({
      name: row.label,
      value: row.marketValueUsd,
    }));
    if (otherValue > 0) {
      data.push({ name: 'Other', value: otherValue });
    }

    return {
      color: CHART_COLORS,
      tooltip: {
        trigger: 'item',
        formatter: (params: { name: string; value: number; percent: number }) =>
          `${params.name}<br/>${formatUsdCompact(params.value)} (${params.percent.toFixed(1)}%)`,
      },
      legend: {
        show: false,
      },
      series: [
        {
          name: title,
          type: 'pie',
          radius: ['42%', '68%'],
          center: ['50%', '50%'],
          avoidLabelOverlap: true,
          itemStyle: {
            borderRadius: 6,
            borderColor: '#FFFFFF',
            borderWidth: 2,
          },
          label: {
            show: true,
            color: '#1D1D1F',
            fontSize: 12,
            fontWeight: 500,
            lineHeight: 17,
            formatter: (params: { name: string; percent: number }) =>
              `${params.name}\n${params.percent.toFixed(1)}%`,
          },
          labelLine: {
            show: true,
            length: 14,
            length2: 10,
            smooth: true,
            lineStyle: { color: '#94A3B8', width: 1.2 },
          },
          data,
        },
      ],
    };
  }, [slices, title]);

  if (slices.length === 0) {
    return <p className="text-sm text-gray-500 py-8 text-center">No sector data</p>;
  }

  return (
    <ReactECharts
      option={option}
      style={{ height: 320, width: '100%' }}
      opts={{ renderer: 'canvas' }}
    />
  );
};
