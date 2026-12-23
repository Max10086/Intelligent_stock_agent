import fs from 'fs';
import path from 'path';
import { prisma, withPrismaRetry } from '../db.js';
import type {
  QuantAsymmetryAssessment,
  TickerLookupSnapshot,
  TickerLookupSnapshotSummary,
} from '../../types/quantAsymmetry.js';
import type { ThirteenFTickerLookupResponse } from '../../types/thirteenF.js';
import { parseStockTicker } from '../../utils/marketDetect.js';

const SNAPSHOT_STORE_PATH = path.resolve(
  process.cwd(),
  'server/data/tickerLookupSnapshots.json'
);

interface SnapshotStoreFile {
  version: number;
  snapshots: TickerLookupSnapshot[];
}

let cachedDiskStore: SnapshotStoreFile | null = null;
const snapshotMemCache = new Map<string, { data: TickerLookupSnapshot; cachedAt: number }>();
const SNAPSHOT_MEM_TTL_MS = 10 * 60 * 1000;

const normalizeTicker = (ticker: string): string =>
  parseStockTicker(ticker).normalizedTicker;

const todayLocalIso = (): string => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const loadDiskStore = (): SnapshotStoreFile => {
  if (cachedDiskStore) return cachedDiskStore;
  try {
    if (fs.existsSync(SNAPSHOT_STORE_PATH)) {
      const parsed = JSON.parse(
        fs.readFileSync(SNAPSHOT_STORE_PATH, 'utf8')
      ) as Partial<SnapshotStoreFile>;
      if (Array.isArray(parsed.snapshots)) {
        cachedDiskStore = {
          version: Number(parsed.version) || 1,
          snapshots: parsed.snapshots,
        };
        return cachedDiskStore;
      }
    }
  } catch (err) {
    console.warn('[ticker-snapshots] failed reading local disk fallback:', err);
  }
  cachedDiskStore = { version: 1, snapshots: [] };
  return cachedDiskStore;
};

const persistDiskStore = (store: SnapshotStoreFile): void => {
  try {
    fs.mkdirSync(path.dirname(SNAPSHOT_STORE_PATH), { recursive: true });
    fs.writeFileSync(SNAPSHOT_STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
  } catch {
    // ignore on read-only / ephemeral Cloud Run filesystems
  }
};

export const saveTickerLookupSnapshot = async (params: {
  ticker: string;
  lookup: ThirteenFTickerLookupResponse;
  asymmetry: QuantAsymmetryAssessment | null;
  snapshotDate?: string;
  savedAt?: string;
}): Promise<TickerLookupSnapshot> => {
  const ticker = normalizeTicker(params.ticker);
  const snapshotDate = params.snapshotDate?.trim() || todayLocalIso();
  const id = `${ticker}@${snapshotDate}`;
  const savedAt = params.savedAt || new Date().toISOString();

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

  snapshotMemCache.set(id, { data: snapshot, cachedAt: Date.now() });

  // 1. Primary persistence: shared PostgreSQL database (syncs local & Google Cloud Run)
  try {
    const payload = JSON.stringify(snapshot);
    await withPrismaRetry(
      () =>
        prisma.thirteenFTickerLookupSnapshot.upsert({
          where: { id },
          create: {
            id,
            ticker,
            companyName: snapshot.companyName,
            snapshotDate,
            savedAt: new Date(savedAt),
            priceAtSnapshotUsd: snapshot.priceAtSnapshotUsd,
            weightedCostAtSnapshotUsd: snapshot.weightedCostAtSnapshotUsd,
            riskRewardAtSnapshot: snapshot.riskRewardAtSnapshot,
            strikePrice5xAtSnapshotUsd: snapshot.strikePrice5xAtSnapshotUsd,
            isFragileAtSnapshot: snapshot.isFragileAtSnapshot,
            holdersCount: snapshot.holdersCount,
            payload,
          },
          update: {
            companyName: snapshot.companyName,
            savedAt: new Date(savedAt),
            priceAtSnapshotUsd: snapshot.priceAtSnapshotUsd,
            weightedCostAtSnapshotUsd: snapshot.weightedCostAtSnapshotUsd,
            riskRewardAtSnapshot: snapshot.riskRewardAtSnapshot,
            strikePrice5xAtSnapshotUsd: snapshot.strikePrice5xAtSnapshotUsd,
            isFragileAtSnapshot: snapshot.isFragileAtSnapshot,
            holdersCount: snapshot.holdersCount,
            payload,
          },
        }),
      'ticker-snapshots.upsert'
    );
  } catch (err) {
    console.warn(`[ticker-snapshots] DB save failed for ${id}:`, err);
  }

  // 2. Local disk mirror (best-effort)
  const store = loadDiskStore();
  store.snapshots = [snapshot, ...store.snapshots.filter((s) => s.id !== id)]
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
    .slice(0, 500);
  persistDiskStore(store);

  return snapshot;
};

export const getTickerSnapshotHistory = async (
  rawTicker: string,
  requestedDate?: string
): Promise<{
  todayIso: string;
  snapshot: TickerLookupSnapshot | null;
  isTodaySnapshot: boolean;
  availableDates: Array<{
    snapshotDate: string;
    savedAt: string;
    priceAtSnapshotUsd: number | null;
    riskRewardAtSnapshot: number | null;
  }>;
}> => {
  const ticker = normalizeTicker(rawTicker);
  const todayIso = todayLocalIso();

  try {
    const metaRows = await withPrismaRetry(
      () =>
        prisma.thirteenFTickerLookupSnapshot.findMany({
          where: { ticker },
          orderBy: { snapshotDate: 'desc' },
          select: {
            id: true,
            snapshotDate: true,
            savedAt: true,
            priceAtSnapshotUsd: true,
            riskRewardAtSnapshot: true,
          },
          take: 30,
        }),
      'ticker-snapshots.listDates'
    );

    const availableDates = metaRows.map((r) => ({
      snapshotDate: r.snapshotDate,
      savedAt: r.savedAt.toISOString(),
      priceAtSnapshotUsd: r.priceAtSnapshotUsd,
      riskRewardAtSnapshot: r.riskRewardAtSnapshot,
    }));

    const targetMeta = requestedDate
      ? metaRows.find((r) => r.snapshotDate === requestedDate) ?? null
      : metaRows[0] ?? null;

    if (!targetMeta) {
      return {
        todayIso,
        snapshot: null,
        isTodaySnapshot: false,
        availableDates,
      };
    }

    const mem = snapshotMemCache.get(targetMeta.id);
    if (mem && Date.now() - mem.cachedAt < SNAPSHOT_MEM_TTL_MS) {
      return {
        todayIso,
        snapshot: mem.data,
        isTodaySnapshot: mem.data.snapshotDate === todayIso,
        availableDates,
      };
    }

    const fullRow = await withPrismaRetry(
      () =>
        prisma.thirteenFTickerLookupSnapshot.findUnique({
          where: { id: targetMeta.id },
          select: { payload: true },
        }),
      'ticker-snapshots.readOne'
    );

    const parsed = fullRow?.payload ? (JSON.parse(fullRow.payload) as TickerLookupSnapshot) : null;
    if (parsed) {
      snapshotMemCache.set(targetMeta.id, { data: parsed, cachedAt: Date.now() });
    }

    return {
      todayIso,
      snapshot: parsed,
      isTodaySnapshot: Boolean(parsed && parsed.snapshotDate === todayIso),
      availableDates,
    };
  } catch (err) {
    console.warn(`[ticker-snapshots] DB read failed for ${ticker}, falling back to disk:`, err);
    const store = loadDiskStore();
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
  }
};

export const listSavedTickerSnapshotSummaries = async (): Promise<
  TickerLookupSnapshotSummary[]
> => {
  try {
    // Select metadata columns ONLY (no giant payload blobs!) — super fast even with 500 snapshots
    const rows = await withPrismaRetry(
      () =>
        prisma.thirteenFTickerLookupSnapshot.findMany({
          orderBy: [{ savedAt: 'desc' }],
          select: {
            id: true,
            ticker: true,
            companyName: true,
            snapshotDate: true,
            savedAt: true,
            priceAtSnapshotUsd: true,
            weightedCostAtSnapshotUsd: true,
            riskRewardAtSnapshot: true,
            strikePrice5xAtSnapshotUsd: true,
            isFragileAtSnapshot: true,
            holdersCount: true,
          },
          take: 500,
        }),
      'ticker-snapshots.listSummaries'
    );

    const countByTicker = new Map<string, number>();
    const latestByTicker = new Map<string, (typeof rows)[number]>();

    for (const r of rows) {
      const t = normalizeTicker(r.ticker);
      countByTicker.set(t, (countByTicker.get(t) ?? 0) + 1);
      const existing = latestByTicker.get(t);
      if (
        !existing ||
        r.snapshotDate > existing.snapshotDate ||
        (r.snapshotDate === existing.snapshotDate && r.savedAt > existing.savedAt)
      ) {
        latestByTicker.set(t, r);
      }
    }

    return [...latestByTicker.values()]
      .sort((a, b) => b.savedAt.getTime() - a.savedAt.getTime())
      .map((s) => {
        const parsed = parseStockTicker(s.ticker);
        return {
          id: s.id,
          ticker: s.ticker,
          companyName: s.companyName,
          market: parsed.market,
          currencySymbol: parsed.currencySymbol,
          snapshotDate: s.snapshotDate,
          savedAt: s.savedAt.toISOString(),
          priceAtSnapshotUsd: s.priceAtSnapshotUsd,
          weightedCostAtSnapshotUsd: s.weightedCostAtSnapshotUsd,
          riskRewardAtSnapshot: s.riskRewardAtSnapshot,
          strikePrice5xAtSnapshotUsd: s.strikePrice5xAtSnapshotUsd,
          isFragileAtSnapshot: s.isFragileAtSnapshot,
          holdersCount: s.holdersCount,
          totalSnapshotsForTicker: countByTicker.get(normalizeTicker(s.ticker)) ?? 1,
        };
      });
  } catch (err) {
    console.warn('[ticker-snapshots] DB listSummaries failed, falling back to disk:', err);
    const store = loadDiskStore();
    const countByTicker = new Map<string, number>();
    const latestByTicker = new Map<string, TickerLookupSnapshot>();
    for (const s of store.snapshots) {
      const t = normalizeTicker(s.ticker);
      countByTicker.set(t, (countByTicker.get(t) ?? 0) + 1);
      const existing = latestByTicker.get(t);
      if (!existing || s.snapshotDate > existing.snapshotDate) {
        latestByTicker.set(t, s);
      }
    }
    return [...latestByTicker.values()]
      .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
      .map((s) => {
        const parsed = parseStockTicker(s.ticker);
        return {
          id: s.id,
          ticker: s.ticker,
          companyName: s.companyName,
          market: s.asymmetry?.market ?? parsed.market,
          currencySymbol: s.asymmetry?.currencySymbol ?? parsed.currencySymbol,
          snapshotDate: s.snapshotDate,
          savedAt: s.savedAt,
          priceAtSnapshotUsd: s.priceAtSnapshotUsd,
          weightedCostAtSnapshotUsd: s.weightedCostAtSnapshotUsd,
          riskRewardAtSnapshot: s.riskRewardAtSnapshot,
          strikePrice5xAtSnapshotUsd: s.strikePrice5xAtSnapshotUsd,
          isFragileAtSnapshot: s.isFragileAtSnapshot,
          holdersCount: s.holdersCount,
          totalSnapshotsForTicker: countByTicker.get(normalizeTicker(s.ticker)) ?? 1,
          volRegime: s.asymmetry?.volatility?.regime ?? null,
          volRegimeLabelCn: s.asymmetry?.volatility?.regimeLabelCn ?? null,
          volPercentile3Y: s.asymmetry?.volatility?.volPercentile3Y ?? null,
        };
      });
  }
};

export const deleteTickerLookupSnapshot = async (
  rawTicker: string,
  snapshotDate: string
): Promise<boolean> => {
  const ticker = normalizeTicker(rawTicker);
  const id = `${ticker}@${snapshotDate.trim()}`;
  snapshotMemCache.delete(id);

  let deletedDb = false;
  try {
    const res = await withPrismaRetry(
      () => prisma.thirteenFTickerLookupSnapshot.deleteMany({ where: { id } }),
      'ticker-snapshots.delete'
    );
    deletedDb = res.count > 0;
  } catch (err) {
    console.warn(`[ticker-snapshots] DB delete failed for ${id}:`, err);
  }

  const store = loadDiskStore();
  const before = store.snapshots.length;
  store.snapshots = store.snapshots.filter((s) => s.id !== id);
  if (store.snapshots.length < before) {
    persistDiskStore(store);
    return true;
  }
  return deletedDb;
};
