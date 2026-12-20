import type { ThirteenFQuarterId } from '../../types/thirteenF.js';
import { compareThirteenFQuarters } from '../../utils/thirteenFQuarterCalendar.js';
import { prisma, withPrismaRetry } from '../db.js';
import type { ThirteenFEdgarRawBundle } from '../lib/thirteenFEdgarClient.js';

/** 13F quarter snapshots are immutable once filed — keep in DB until manual refresh. */
const PERMANENT_EXPIRES_AT = new Date('2099-12-31T23:59:59.999Z');

export const normalizeThirteenFCik = (cik: string): string => cik.replace(/\D/g, '').padStart(10, '0');

/** @deprecated TTL no longer used; kept for status endpoint compatibility. */
export const getThirteenFCacheTtlMs = (): number => 0;

export const compareQuarters = compareThirteenFQuarters;

const parsePayload = (payload: string): ThirteenFEdgarRawBundle | null => {
  try {
    return JSON.parse(payload) as ThirteenFEdgarRawBundle;
  } catch (error) {
    console.warn(
      '[13f-cache] Failed to parse cached payload:',
      error instanceof Error ? error.message : error
    );
    return null;
  }
};

export const getThirteenFBundleFromDbCache = async (
  cik: string,
  quarter?: ThirteenFQuarterId | null
): Promise<ThirteenFEdgarRawBundle | null> => {
  const normalizedCik = normalizeThirteenFCik(cik);

  const row = await withPrismaRetry(async () => {
    if (quarter) {
      return prisma.thirteenFBundleCache.findUnique({
        where: {
          cik_quarter: {
            cik: normalizedCik,
            quarter,
          },
        },
      });
    }

    return prisma.thirteenFBundleCache.findFirst({
      where: { cik: normalizedCik },
      orderBy: { quarter: 'desc' },
    });
  }, '13f-cache.read');

  if (!row) {
    return null;
  }

  return parsePayload(row.payload);
};

/** Fast DB-cache-only read of up to N most recent cached quarters for an institution (never triggers SEC network fetch). */
export const getRecentCachedBundlesForCik = async (
  cik: string,
  limit = 4
): Promise<ThirteenFEdgarRawBundle[]> => {
  const normalizedCik = normalizeThirteenFCik(cik);
  const rows = await withPrismaRetry(
    () =>
      prisma.thirteenFBundleCache.findMany({
        where: { cik: normalizedCik },
        orderBy: { quarter: 'desc' },
        take: Math.max(1, Math.min(limit, 8)),
      }),
    '13f-cache.readRecent'
  );

  const bundles: ThirteenFEdgarRawBundle[] = [];
  for (const row of rows) {
    const parsed = parsePayload(row.payload);
    if (parsed) bundles.push(parsed);
  }
  return bundles;
};

/**
 * Ultra-fast single-query lookup across many CIKs for a specific ticker:
 * filters on PostgreSQL server (`payload ILIKE '%"TICKER"%'`) so Cloud Run only downloads
 * the ~2-10 institutions that actually hold/changed the ticker instead of 60+ full JSON blobs.
 */
export const getRecentCachedBundlesForTicker = async (
  ciks: string[],
  ticker: string,
  perCikLimit = 4
): Promise<Map<string, ThirteenFEdgarRawBundle[]>> => {
  const normTicker = ticker.trim().toUpperCase();
  const normalizedCiks = [...new Set(ciks.map(normalizeThirteenFCik).filter(Boolean))];
  const out = new Map<string, ThirteenFEdgarRawBundle[]>();
  if (!normTicker || normalizedCiks.length === 0) return out;

  const rows = await withPrismaRetry(
    () =>
      prisma.thirteenFBundleCache.findMany({
        where: {
          cik: { in: normalizedCiks },
          payload: {
            contains: `"${normTicker}"`,
            mode: 'insensitive',
          },
        },
        orderBy: [{ cik: 'asc' }, { quarter: 'desc' }],
      }),
    '13f-cache.readForTicker'
  );

  for (const row of rows) {
    const list = out.get(row.cik) ?? [];
    if (list.length >= perCikLimit) continue;
    const parsed = parsePayload(row.payload);
    if (parsed) {
      list.push(parsed);
      out.set(row.cik, list);
    }
  }
  return out;
};

export const getThirteenFBundleCacheMeta = async (
  cik: string,
  quarter?: ThirteenFQuarterId | null
): Promise<{ fetchedAt: string; quarter: ThirteenFQuarterId } | null> => {
  const normalizedCik = normalizeThirteenFCik(cik);

  const row = await withPrismaRetry(async () => {
    if (quarter) {
      return prisma.thirteenFBundleCache.findUnique({
        where: { cik_quarter: { cik: normalizedCik, quarter } },
        select: { fetchedAt: true, quarter: true },
      });
    }

    return prisma.thirteenFBundleCache.findFirst({
      where: { cik: normalizedCik },
      orderBy: { quarter: 'desc' },
      select: { fetchedAt: true, quarter: true },
    });
  }, '13f-cache.meta');

  if (!row) return null;

  return {
    fetchedAt: row.fetchedAt.toISOString(),
    quarter: row.quarter as ThirteenFQuarterId,
  };
};

export const saveThirteenFBundleToDbCache = async (
  bundle: ThirteenFEdgarRawBundle
): Promise<void> => {
  const cik = normalizeThirteenFCik(bundle.summary.cik);
  const quarter = bundle.summary.quarter;
  const fetchedAt = new Date();

  await withPrismaRetry(
    () =>
      prisma.thirteenFBundleCache.upsert({
        where: {
          cik_quarter: { cik, quarter },
        },
        create: {
          cik,
          quarter,
          institutionName: bundle.summary.institutionName,
          filingDate: bundle.summary.filingDate,
          payload: JSON.stringify(bundle),
          fetchedAt,
          expiresAt: PERMANENT_EXPIRES_AT,
        },
        update: {
          institutionName: bundle.summary.institutionName,
          filingDate: bundle.summary.filingDate,
          payload: JSON.stringify(bundle),
          fetchedAt,
          expiresAt: PERMANENT_EXPIRES_AT,
        },
      }),
    '13f-cache.write'
  );
};

/** Legacy cleanup for rows saved before permanent-cache policy. */
export const purgeExpiredThirteenFCache = async (): Promise<number> => {
  const result = await withPrismaRetry(
    () =>
      prisma.thirteenFBundleCache.deleteMany({
        where: {
          expiresAt: { lte: new Date() },
        },
      }),
    '13f-cache.purge'
  );
  return result.count;
};

export const isThirteenFHistoricalQuarterPermanent = (): boolean => true;

export const isThirteenFCacheManualRefreshOnly = (): boolean => true;
