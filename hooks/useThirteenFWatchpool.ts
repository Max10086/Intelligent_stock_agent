import { useCallback, useEffect, useState } from 'react';
import type {
  ThirteenFSignalType,
  ThirteenFWatchpoolItem,
  ThirteenFWatchpoolStatus,
} from '../types/thirteenF.ts';

const WATCHPOOL_STORAGE_KEY = 'trade_alpha_13f_watchpool_v1';

const readWatchpoolFromStorage = (): ThirteenFWatchpoolItem[] => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(WATCHPOOL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ThirteenFWatchpoolItem[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(item => Boolean(item && typeof item.ticker === 'string'));
  } catch {
    return [];
  }
};

const writeWatchpoolToStorage = (items: ThirteenFWatchpoolItem[]) => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(WATCHPOOL_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota issues.
  }
};

export interface AddWatchpoolPayload {
  ticker: string;
  companyName: string;
  sector?: string;
  trackedCiks: string[];
  trackedInstitutionNames: string[];
  sourceSignalType: ThirteenFSignalType | 'MANUAL';
  addedPriceUsd: number | null;
  addedEstCostUsd: number | null;
  statusTag?: ThirteenFWatchpoolStatus;
  note?: string;
}

export const useThirteenFWatchpool = () => {
  const [items, setItems] = useState<ThirteenFWatchpoolItem[]>(() => readWatchpoolFromStorage());

  useEffect(() => {
    writeWatchpoolToStorage(items);
  }, [items]);

  const isInWatchpool = useCallback(
    (ticker: string) => {
      const norm = ticker.trim().toUpperCase();
      return items.some(item => item.ticker.toUpperCase() === norm);
    },
    [items]
  );

  const addOrUpdateWatchpool = useCallback((payload: AddWatchpoolPayload) => {
    const norm = payload.ticker.trim().toUpperCase();
    if (!norm) return;
    setItems(prev => {
      const existing = prev.find(item => item.ticker.toUpperCase() === norm);
      if (existing) {
        return prev.map(item =>
          item.ticker.toUpperCase() === norm
            ? {
                ...item,
                companyName: payload.companyName || item.companyName,
                trackedCiks: [...new Set([...item.trackedCiks, ...payload.trackedCiks])],
                trackedInstitutionNames: [
                  ...new Set([
                    ...item.trackedInstitutionNames,
                    ...payload.trackedInstitutionNames,
                  ]),
                ],
              }
            : item
        );
      }
      const next: ThirteenFWatchpoolItem = {
        ticker: norm,
        companyName: payload.companyName || norm,
        sector: payload.sector,
        trackedCiks: payload.trackedCiks,
        trackedInstitutionNames: payload.trackedInstitutionNames,
        sourceSignalType: payload.sourceSignalType,
        addedAt: new Date().toISOString(),
        addedPriceUsd: payload.addedPriceUsd,
        addedEstCostUsd: payload.addedEstCostUsd,
        targetBuyPriceUsd:
          payload.addedEstCostUsd != null
            ? Math.round(payload.addedEstCostUsd * 1.03 * 100) / 100
            : payload.addedPriceUsd,
        statusTag: payload.statusTag ?? 'TO_RESEARCH',
        note: payload.note ?? '',
      };
      return [next, ...prev];
    });
  }, []);

  const removeFromWatchpool = useCallback((ticker: string) => {
    const norm = ticker.trim().toUpperCase();
    setItems(prev => prev.filter(item => item.ticker.toUpperCase() !== norm));
  }, []);

  const toggleWatchpool = useCallback(
    (payload: AddWatchpoolPayload) => {
      const norm = payload.ticker.trim().toUpperCase();
      if (items.some(item => item.ticker.toUpperCase() === norm)) {
        removeFromWatchpool(norm);
      } else {
        addOrUpdateWatchpool(payload);
      }
    },
    [items, addOrUpdateWatchpool, removeFromWatchpool]
  );

  const updateWatchpoolItem = useCallback(
    (
      ticker: string,
      patch: Partial<
        Pick<
          ThirteenFWatchpoolItem,
          'targetBuyPriceUsd' | 'statusTag' | 'note' | 'linkedReportId' | 'linkedReportConclusion'
        >
      >
    ) => {
      const norm = ticker.trim().toUpperCase();
      setItems(prev =>
        prev.map(item =>
          item.ticker.toUpperCase() === norm ? { ...item, ...patch } : item
        )
      );
    },
    []
  );

  return {
    items,
    isInWatchpool,
    addOrUpdateWatchpool,
    removeFromWatchpool,
    toggleWatchpool,
    updateWatchpoolItem,
  };
};
