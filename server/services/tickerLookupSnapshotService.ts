import fs from 'fs';
import path from 'path';
import type {
  QuantAsymmetryAssessment,
  TickerLookupSnapshot,
  TickerLookupSnapshotSummary,
} from '../../types/quantAsymmetry.js';
import type { ThirteenFTickerLookupResponse } from '../../types/thirteenF.js';

const SNAPSHOT_STORE_PATH = path.resolve(
  process.cwd(),
  'server/data/tickerLookupSnapshots.json'
);

interface SnapshotStoreFile {
  version: number;
  snapshots: TickerLookupSnapshot[];
}

let cachedStore: SnapshotStoreFile | null = null;

const normalizeTicker = (ticker: string): string => ticker.trim().toUpperCase();

const todayLocalIso = (): string => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const loadStore = (): SnapshotStoreFile => {
  if (cachedStore) return cachedStore;
  try {
    if (fs.existsSync(SNAPSHOT_STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(SNAPSHOT_STORE_PATH, 'utf8')) as Partial<SnapshotStoreFile>;
      if (Array.isArray(parsed.snapshots)) {
        cachedStore = {
          version: Number(parsed.version) || 1,
          snapshots: parsed.snapshots,
        };
        return cachedStore;
      }
    }
  } catch (err) {
    console.warn('[ticker-snapshots] failed reading store, initializing fresh:', err);
  }
  cachedStore = { version: 1, snapshots: [] };
  return cachedStore;
};

const persistStore = (store: SnapshotStoreFile): void => {
  try {
    fs.mkdirSync(path.dirname(SNAPSHOT_STORE_PATH), { recursive: true });
    fs.writeFileSync(SNAPSHOT_STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
  } catch (err) {
    console.warn('[ticker-snapshots] failed persisting store:', err);
  }
};

export const saveTickerLookupSnapshot = (params: {
  ticker: string;
  lookup: ThirteenFTickerLookupResponse;
  asymmetry: QuantAsymmetryAssessment | null;
  snapshotDate?: string;
}): TickerLookupSnapshot => {
  const ticker = normalizeTicker(params.ticker);
  const snapshotDate = params.snapshotDate?.trim() || todayLocalIso();
  const id = `${ticker}@${snapshotDate}`;
  const savedAt = new Date().toISOString();

  const snapshot: TickerLookupSnapshot = {
    id,
    ticker,
    companyName: params.lookup.companyName || params.asymmetry?.companyName || ticker,
    snapshotDate,
    savedAt,
    priceAtSnapshotUsd:
      params.lookup.currentPriceUsd ?? params.asymmetry?.currentPriceUsd ?? null,
    weightedCostAtSnapshotUsd: params.lookup.weightedEstimatedCostUsd ?? null,
    riskRewardAtSnapshot:
      params.asymmetry?.status === 'READY' ? params.asymmetry.riskRewardRatio : null,
    strikePrice5xAtSnapshotUsd:
      params.asymmetry?.status === 'READY' ? params.asymmetry.strikePrice5xUsd : null,
    isFragileAtSnapshot: Boolean(params.asymmetry?.fragility?.isFragile),
    holdersCount: params.lookup.summary?.totalHolders ?? params.lookup.holders?.length ?? 0,
    lookup: params.lookup,
    asymmetry: params.asymmetry,
  };

  const store = loadStore();
  // Upsert same-day snapshot for this ticker; preserve all other historical dates
  store.snapshots = [
    snapshot,
    ...store.snapshots.filter((s) => s.id !== id),
  ].sort((a, b) => b.savedAt.localeCompare(a.savedAt));

  // Keep up to 500 snapshots total
  if (store.snapshots.length > 500) {
    store.snapshots = store.snapshots.slice(0, 500);
  }
  persistStore(store);
  return snapshot;
};

export const getTickerSnapshotHistory = (
  rawTicker: string,
  requestedDate?: string
): {
  todayIso: string;
  snapshot: TickerLookupSnapshot | null;
  isTodaySnapshot: boolean;
  availableDates: Array<{
    snapshotDate: string;
    savedAt: string;
    priceAtSnapshotUsd: number | null;
    riskRewardAtSnapshot: number | null;
  }>;
} => {
  const ticker = normalizeTicker(rawTicker);
  const todayIso = todayLocalIso();
  const store = loadStore();

  const forTicker = store.snapshots
    .filter((s) => normalizeTicker(s.ticker) === ticker)
    .sort((a, b) => b.snapshotDate.localeCompare(a.snapshotDate));

  const availableDates = forTicker.map((s) => ({
    snapshotDate: s.snapshotDate,
    savedAt: s.savedAt,
    priceAtSnapshotUsd: s.priceAtSnapshotUsd,
    riskRewardAtSnapshot: s.riskRewardAtSnapshot,
  }));

  const selected = requestedDate
    ? forTicker.find((s) => s.snapshotDate === requestedDate) ?? null
    : forTicker[0] ?? null;

  return {
    todayIso,
    snapshot: selected,
    isTodaySnapshot: Boolean(selected && selected.snapshotDate === todayIso),
    availableDates,
  };
};

export const listSavedTickerSnapshotSummaries = (): TickerLookupSnapshotSummary[] => {
  const store = loadStore();
  const countByTicker = new Map<string, number>();
  const latestByTicker = new Map<string, TickerLookupSnapshot>();

  for (const s of store.snapshots) {
    const t = normalizeTicker(s.ticker);
    countByTicker.set(t, (countByTicker.get(t) ?? 0) + 1);
    const existing = latestByTicker.get(t);
    if (!existing || s.snapshotDate > existing.snapshotDate || (s.snapshotDate === existing.snapshotDate && s.savedAt > existing.savedAt)) {
      latestByTicker.set(t, s);
    }
  }

  return [...latestByTicker.values()]
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
    .map((s) => ({
      id: s.id,
      ticker: s.ticker,
      companyName: s.companyName,
      snapshotDate: s.snapshotDate,
      savedAt: s.savedAt,
      priceAtSnapshotUsd: s.priceAtSnapshotUsd,
      weightedCostAtSnapshotUsd: s.weightedCostAtSnapshotUsd,
      riskRewardAtSnapshot: s.riskRewardAtSnapshot,
      strikePrice5xAtSnapshotUsd: s.strikePrice5xAtSnapshotUsd,
      isFragileAtSnapshot: s.isFragileAtSnapshot,
      holdersCount: s.holdersCount,
      totalSnapshotsForTicker: countByTicker.get(normalizeTicker(s.ticker)) ?? 1,
    }));
};

export const deleteTickerLookupSnapshot = (rawTicker: string, snapshotDate: string): boolean => {
  const ticker = normalizeTicker(rawTicker);
  const id = `${ticker}@${snapshotDate.trim()}`;
  const store = loadStore();
  const before = store.snapshots.length;
  store.snapshots = store.snapshots.filter((s) => s.id !== id);
  if (store.snapshots.length === before) return false;
  persistStore(store);
  return true;
};
