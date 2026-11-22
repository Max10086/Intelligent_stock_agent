import type { ThirteenFPositionChange } from '../types/thirteenF.ts';

export type ThirteenFChangeSortField =
  | 'ticker'
  | 'category'
  | 'sharesDelta'
  | 'marketValueDeltaUsd'
  | 'weightDeltaPct'
  | 'sector';

export const buildTopMovers = (
  changes: ThirteenFPositionChange[],
  limit = 15
): ThirteenFPositionChange[] =>
  [...changes]
    .sort(
      (a, b) =>
        Math.abs(b.marketValueDeltaUsd) - Math.abs(a.marketValueDeltaUsd) ||
        a.ticker.localeCompare(b.ticker)
    )
    .slice(0, limit);

const compareNullableNumber = (a: number | null, b: number | null): number => {
  const av = a ?? Number.NEGATIVE_INFINITY;
  const bv = b ?? Number.NEGATIVE_INFINITY;
  return av - bv;
};

export const sortPositionChanges = (
  changes: ThirteenFPositionChange[],
  field: ThirteenFChangeSortField,
  dir: 'asc' | 'desc'
): ThirteenFPositionChange[] => {
  const sign = dir === 'asc' ? 1 : -1;
  return [...changes].sort((a, b) => {
    let cmp = 0;
    switch (field) {
      case 'ticker':
        cmp = a.ticker.localeCompare(b.ticker);
        break;
      case 'category':
        cmp = a.category.localeCompare(b.category);
        break;
      case 'sharesDelta':
        cmp = a.sharesDelta - b.sharesDelta;
        break;
      case 'marketValueDeltaUsd':
        cmp =
          Math.abs(a.marketValueDeltaUsd) - Math.abs(b.marketValueDeltaUsd) ||
          a.marketValueDeltaUsd - b.marketValueDeltaUsd;
        break;
      case 'weightDeltaPct':
        cmp = compareNullableNumber(a.weightDeltaPct, b.weightDeltaPct);
        break;
      case 'sector':
        cmp = a.sector.localeCompare(b.sector);
        break;
      default:
        cmp = 0;
    }
    return cmp * sign;
  });
};

export const filterChangesByTicker = (
  changes: ThirteenFPositionChange[],
  query: string
): ThirteenFPositionChange[] => {
  const q = query.trim().toUpperCase();
  if (!q) return changes;
  return changes.filter(
    change =>
      change.ticker.toUpperCase().includes(q) || change.name.toUpperCase().includes(q)
  );
};

export const isBullishChangeCategory = (category: ThirteenFPositionChange['category']): boolean =>
  category === 'NEW' || category === 'ADD';