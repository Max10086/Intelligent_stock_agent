import React, { useMemo } from 'react';
import ReactECharts from 'echarts-for-react';
import type { ThirteenFPositionChange } from '../../../types/thirteenF.ts';
import { formatUsdCompact } from '../../../utils/thirteenFFormat.ts';
import { buildTopMovers, isBullishChangeCategory } from '../../../utils/thirteenFChangeViz.ts';

const CHART_HEIGHT = 360;

interface TopMoversBarChartProps {
  changes: ThirteenFPositionChange[];
  highlightTicker?: string | null;
  onSelectTicker?: (ticker: string) => void;
}

export const TopMoversBarChart: React.FC<TopMoversBarChartProps> = ({
  changes,
  highlightTicker,
  onSelectTicker,
}) => {
  const ranked = useMemo(() => buildTopMovers(changes, 15), [changes]);

  const option = useMemo(() => {
    if (ranked.length === 0) return null;

    const labels = ranked.map(row => row.ticker);
    const values = ranked.map(row =>
      isBullishChangeCategory(row.category)
        ? Math.abs(row.marketValueDeltaUsd)
        : -Math.abs(row.marketValueDeltaUsd)
    );
    const colors = ranked.map(row =>
      isBullishChangeCategory(row.category) ? '#0E9F6E' : '#D93025'
    );
    const maxAbs = Math.max(...values.map(Math.abs), 1);

    return {
      grid: { left: 56, right: 40, top: 8, bottom: 20 },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        backgroundColor: 'rgba(255,255,255,0.96)',
        borderColor: 'rgba(15,23,42,0.12)',
        textStyle: { color: '#1D1D1F', fontSize: 12 },
        formatter: (params: Array<{ dataIndex: number }>) => {
          const index = params[0]?.dataIndex ?? 0;
          const row = ranked[index];
          if (!row) return '';
          return [
            `<strong>${row.ticker}</strong> · ${row.name}`,
            `${row.category} · ${row.sector}`,
            formatUsdCompact(row.marketValueDeltaUsd),
          ].join('<br/>');
        },
      },
      xAxis: {
        type: 'value',
        min: -maxAbs * 1.08,
        max: maxAbs * 1.08,
        axisLine: { lineStyle: { color: 'rgba(15,23,42,0.14)' } },
        axisLabel: {
          color: '#6E6E73',
          formatter: (value: number) => formatUsdCompact(Math.abs(value)),
        },
        splitLine: { lineStyle: { color: 'rgba(15,23,42,0.07)', type: 'dashed' } },
      },
      yAxis: {
        type: 'category',
        data: labels,
        inverse: true,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: '#1D1D1F',
          fontSize: 12,
          fontWeight: 600,
        },
      },
      series: [
        {
          type: 'bar',
          data: values.map((value, index) => ({
            value,
            itemStyle: {
              color: colors[index],
              borderColor: ranked[index]?.ticker === highlightTicker ? '#fbbf24' : undefined,
              borderWidth: ranked[index]?.ticker === highlightTicker ? 2 : 0,
              borderRadius: value >= 0 ? [0, 4, 4, 0] : [4, 0, 0, 4],
            },
          })),
          barMaxWidth: 20,
        },
      ],
    };
  }, [highlightTicker, ranked]);

  const onChartClick = useMemo(
    () => ({
      click: (params: { dataIndex?: number }) => {
        const index = params.dataIndex;
        if (index == null || index < 0) return;
        const ticker = ranked[index]?.ticker;
        if (ticker) onSelectTicker?.(ticker);
      },
    }),
    [onSelectTicker, ranked]
  );

  if (!option) return null;

  return (
    <ReactECharts
      option={option}
      style={{ height: CHART_HEIGHT, width: '100%' }}
      opts={{ renderer: 'canvas' }}
      onEvents={onChartClick}
    />
  );
};