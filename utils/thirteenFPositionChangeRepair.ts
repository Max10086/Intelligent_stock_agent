import type { ThirteenFPositionChange } from '../types/thirteenF.ts';

const deltaIsEmpty = (value: number | null | undefined): boolean =>
  value == null || Math.abs(value) < 1e-9;

export const repairPositionChangeDelta = (
  change: ThirteenFPositionChange
): ThirteenFPositionChange => {
  let marketValueDeltaUsd = change.marketValueDeltaUsd;
  let sharesDelta = change.sharesDelta;

  if (change.category === 'NEW') {
    const currentValue = change.currentMarketValueUsd ?? 0;
    if (deltaIsEmpty(marketValueDeltaUsd) && currentValue > 0) {
      marketValueDeltaUsd = currentValue;
    }
    if (deltaIsEmpty(sharesDelta) && (change.currentShares ?? 0) > 0) {
      sharesDelta = change.currentShares ?? 0;
    }
  }

  if (change.category === 'CLEAR') {
    const priorValue = change.priorMarketValueUsd ?? 0;
    if (deltaIsEmpty(marketValueDeltaUsd) && priorValue > 0) {
      marketValueDeltaUsd = -priorValue;
    }
    if (deltaIsEmpty(sharesDelta) && (change.priorShares ?? 0) > 0) {
      sharesDelta = -(change.priorShares ?? 0);
    }
  }

  if (
    marketValueDeltaUsd === change.marketValueDeltaUsd &&
    sharesDelta === change.sharesDelta
  ) {
    return change;
  }

  return { ...change, marketValueDeltaUsd, sharesDelta };
};

export const bundleHasRepairablePositionChanges = (
  changes: ThirteenFPositionChange[]
): boolean =>
  changes.some(change => {
    const repaired = repairPositionChangeDelta(change);
    return (
      repaired.marketValueDeltaUsd !== change.marketValueDeltaUsd ||
      repaired.sharesDelta !== change.sharesDelta
    );
  });