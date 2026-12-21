import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import type {
  CommentaryExcerptQuote,
  CommentaryStance,
  CommentaryTickerMention,
  CreateReadingSourceRequest,
  IngestCommentaryRequest,
  IngestCommentaryResponse,
  IngestCrossMatchItem,
  InsightAssetClass,
  PatrolSourcesResponse,
  ReadingInsightCard,
  ReadingInsightsListResponse,
  ReadingSource,
  ReadingSourceGroup,
  ReadingSourceIngestionMode,
  TickerMentionRole,
  UpdateReadingSourceRequest,
  WordActionAlignment,
} from '../../types/convictionFunnel.js';
import {
  INITIAL_SEED_INSIGHTS,
  READING_SOURCE_MAP,
  READING_SOURCES_SEED,
} from '../data/readingSourcesSeed.js';
import {
  MASTER_WATCHLIST_KEYWORDS,
  MEDIA_CHANNELS_SEED,
} from '../data/mediaSourcesSeed.js';
import {
  fetchYouTubeVideoDetails,
  isYouTubeUrl,
} from './mediaInsightsService.js';
import { DEEPSEEK_API_KEY, DEEPSEEK_BASE_URL, getRuntimeModelConfig } from '../aiModelConfig.js';
import { createGoogleGenAIClient } from '../lib/googleGenAIClient.js';
import { ModelClient } from './modelClient.js';
import { getSmartMoneySignals } from './thirteenFSignalService.js';

const execFileAsync = promisify(execFile);

const STORE_FILE_PATH = path.resolve(
  process.cwd(),
  'server/data/readingInsightsStore.json'
);

interface InsightsStorePayload {
  version: number;
  lastPatrolledAt: string | null;
  insights: ReadingInsightCard[];
  customSources: ReadingSource[];
  sourceOverrides: Record<string, Partial<ReadingSource>>;
}

let cachedStore: InsightsStorePayload | null = null;
let sharedModelClient: ModelClient | null = null;

const getModelClient = (): ModelClient => {
  if (!sharedModelClient) {
    sharedModelClient = new ModelClient(createGoogleGenAIClient());
  }
  return sharedModelClient;
};

const ensureStoreLoaded = (): InsightsStorePayload => {
  if (cachedStore) return cachedStore;

  try {
    if (fs.existsSync(STORE_FILE_PATH)) {
      const raw = fs.readFileSync(STORE_FILE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<InsightsStorePayload>;
      if (Array.isArray(parsed.insights)) {
        cachedStore = {
          version: Number(parsed.version) || 1,
          lastPatrolledAt: parsed.lastPatrolledAt || null,
          insights: parsed.insights,
          customSources: Array.isArray(parsed.customSources) ? parsed.customSources : [],
          sourceOverrides:
            parsed.sourceOverrides && typeof parsed.sourceOverrides === 'object'
              ? parsed.sourceOverrides
              : {},
        };
        return cachedStore;
      }
    }
  } catch (error) {
    console.warn('[reading-insights] Failed to read store, re-seeding:', error);
  }

  cachedStore = {
    version: 1,
    lastPatrolledAt: null,
    insights: [...INITIAL_SEED_INSIGHTS],
    customSources: [],
    sourceOverrides: {},
  };
  persistStore(cachedStore);
  return cachedStore;
};

const persistStore = (store: InsightsStorePayload): void => {
  try {
    fs.mkdirSync(path.dirname(STORE_FILE_PATH), { recursive: true });
    fs.writeFileSync(STORE_FILE_PATH, JSON.stringify(store, null, 2), 'utf8');
  } catch (error) {
    console.warn('[reading-insights] Failed to persist store:', error);
  }
};

export const getReadingSources = (): ReadingSource[] => {
  const store = ensureStoreLoaded();
  const overrides = store.sourceOverrides || {};
  const seedWithOverrides = READING_SOURCES_SEED.map((src) =>
    overrides[src.id] ? { ...src, ...overrides[src.id], id: src.id } : src
  );
  return [...seedWithOverrides, ...store.customSources];
};

const findReadingSourceById = (id: string | undefined): ReadingSource | undefined => {
  if (!id) return undefined;
  return getReadingSources().find((s) => s.id === id);
};

const groupLabelCn = (group: ReadingSourceGroup): string => {
  if (group === 'VALUE') return '深度价值与资源';
  if (group === 'MACRO') return '宏观与大行框架';
  if (group === 'PHASE2_RESERVED') return 'Phase 2 数据源';
  return '成长与商业模式';
};

const generateInstitutionDescriptionWithDeepSeek = async (params: {
  name: string;
  shortName: string;
  group: ReadingSourceGroup;
  url: string | null;
  linkedCik: string | null;
  linkedInstitutionName: string | null;
}): Promise<string> => {
  const fallback = params.linkedCik
    ? `${params.name}（${groupLabelCn(params.group)}），已绑定 SEC 13F（CIK ${params.linkedCik}），支持评论与持仓交叉印证。`
    : `${params.name}（${groupLabelCn(params.group)}），聚焦该风格领域的公开市场评论与投资研究。`;

  if (!DEEPSEEK_API_KEY) {
    return fallback;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const prompt = [
      `请用一句精炼、专业、客观的中文（25~48字）介绍以下投资/投研机构的核心风格与关注方向，不要加引号、前缀或多余解释：`,
      `- 机构名称：${params.name}${params.shortName && params.shortName !== params.name ? `（简称：${params.shortName}）` : ''}`,
      `- 风格分组：${groupLabelCn(params.group)}`,
      params.url ? `- 官网/评论页：${params.url}` : '',
      params.linkedInstitutionName ? `- 绑定 13F 主体：${params.linkedInstitutionName}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const res = await fetch(DEEPSEEK_BASE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${DEEPSEEK_API_KEY}`,
      },
      body: JSON.stringify({
        model: 'deepseek-chat',
        temperature: 0.3,
        max_tokens: 120,
        messages: [
          {
            role: 'system',
            content: '你是资深的买方投研编辑，擅长用一句话精准概括全球知名投资机构的风格与特色。',
          },
          { role: 'user', content: prompt },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      return fallback;
    }
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const raw = (json?.choices?.[0]?.message?.content || '')
      .replace(/^["'“”‘’\s]+|["'“”‘’\s]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (raw.length >= 6 && raw.length <= 120) {
      return raw;
    }
    return fallback;
  } catch (err) {
    console.warn('[reading-insights] DeepSeek institution bio failed:', err);
    return fallback;
  } finally {
    clearTimeout(timer);
  }
};

const normalizeOptionalUrl = (raw: string | undefined | null): string | null => {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
};

const normalizeOptionalCik = (raw: string | undefined | null): string | null => {
  const digits = (raw ?? '').replace(/\D/g, '');
  if (!digits) return null;
  return digits.padStart(10, '0').slice(-10);
};

const makeCustomSourceSlug = (name: string, existingIds: Set<string>): string => {
  const ascii = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  const base = ascii ? `custom-${ascii}` : `custom-${crypto.randomBytes(4).toString('hex')}`;
  if (!existingIds.has(base)) return base;
  let suffix = 2;
  while (existingIds.has(`${base}-${suffix}`)) {
    suffix += 1;
  }
  return `${base}-${suffix}`;
};

export const createCustomReadingSource = async (
  input: CreateReadingSourceRequest
): Promise<ReadingSource> => {
  const name = (input.name ?? '').trim();
  if (!name) {
    throw new Error('请填写机构名称');
  }
  const shortName = (input.shortName ?? '').trim() || name;
  const validGroups: ReadingSourceGroup[] = ['GROWTH', 'VALUE', 'MACRO', 'PHASE2_RESERVED'];
  const group: ReadingSourceGroup = validGroups.includes(input.group) ? input.group : 'GROWTH';

  const normalizedUrl = normalizeOptionalUrl(input.url);
  if (input.url?.trim() && !normalizedUrl) {
    throw new Error('官网链接格式不正确，请输入有效的 http/https 地址');
  }
  const normalizedFeedUrl = normalizeOptionalUrl(input.feedUrl);
  if (input.feedUrl?.trim() && !normalizedFeedUrl) {
    throw new Error('RSS/Atom 订阅链接格式不正确');
  }

  const urls = normalizedUrl ? [normalizedUrl] : [];
  const linkedCik = normalizeOptionalCik(input.linkedCik);
  const linkedInstitutionName =
    (input.linkedInstitutionName ?? '').trim() || (linkedCik ? name : null);

  let ingestionMode: ReadingSourceIngestionMode =
    input.ingestionMode === 'AUTO_PATROL' || input.ingestionMode === 'MANUAL_CLIP'
      ? input.ingestionMode
      : urls.length > 0 || normalizedFeedUrl
        ? 'AUTO_PATROL'
        : 'MANUAL_CLIP';
  if (ingestionMode === 'AUTO_PATROL' && urls.length === 0 && !normalizedFeedUrl) {
    ingestionMode = 'MANUAL_CLIP';
  }

  const store = ensureStoreLoaded();
  const existingIds = new Set<string>([
    ...READING_SOURCES_SEED.map((s) => s.id),
    ...store.customSources.map((s) => s.id),
  ]);
  const id = makeCustomSourceSlug(shortName || name, existingIds);

  const descriptionCn =
    (input.descriptionCn ?? '').trim() ||
    (await generateInstitutionDescriptionWithDeepSeek({
      name,
      shortName,
      group,
      url: normalizedUrl,
      linkedCik,
      linkedInstitutionName,
    }));

  const source: ReadingSource = {
    id,
    name,
    shortName,
    group,
    urls,
    ...(normalizedFeedUrl ? { feedUrl: normalizedFeedUrl } : {}),
    linkedCik,
    linkedInstitutionName,
    ingestionMode,
    descriptionCn,
    descriptionEn: `${name} custom institutional commentary source.`,
    focusStyleCn: (input.focusStyleCn ?? '').trim() || '自定义机构',
    isCustom: true,
  };

  store.customSources = [...store.customSources, source];
  persistStore(store);
  return source;
};

export const updateReadingSource = async (
  id: string,
  input: UpdateReadingSourceRequest
): Promise<ReadingSource> => {
  const store = ensureStoreLoaded();
  const customIdx = store.customSources.findIndex((s) => s.id === id);
  const seedBase = READING_SOURCE_MAP[id];
  const current =
    customIdx >= 0
      ? store.customSources[customIdx]!
      : seedBase
        ? { ...seedBase, ...(store.sourceOverrides?.[id] ?? {}), id: seedBase.id }
        : null;

  if (!current) {
    throw new Error('未找到该机构信源');
  }

  const name = input.name !== undefined ? input.name.trim() : current.name;
  if (!name) {
    throw new Error('机构名称不能为空');
  }
  const shortName =
    input.shortName !== undefined ? input.shortName.trim() || name : current.shortName;

  const validGroups: ReadingSourceGroup[] = ['GROWTH', 'VALUE', 'MACRO', 'PHASE2_RESERVED'];
  const group: ReadingSourceGroup =
    input.group && validGroups.includes(input.group) ? input.group : current.group;

  let urls = current.urls;
  if (input.url !== undefined) {
    const trimmed = input.url.trim();
    if (!trimmed) {
      urls = [];
    } else {
      const normalizedUrl = normalizeOptionalUrl(trimmed);
      if (!normalizedUrl) {
        throw new Error('官网链接格式不正确，请输入有效的 http/https 地址');
      }
      const rest = current.urls.slice(1).filter((u) => u !== normalizedUrl);
      urls = [normalizedUrl, ...rest];
    }
  }

  let feedUrl: string | null | undefined = current.feedUrl;
  if (input.feedUrl !== undefined) {
    const trimmed = input.feedUrl.trim();
    if (!trimmed) {
      feedUrl = null;
    } else {
      const normalizedFeed = normalizeOptionalUrl(trimmed);
      if (!normalizedFeed) {
        throw new Error('RSS/Atom 订阅链接格式不正确');
      }
      feedUrl = normalizedFeed;
    }
  }

  const linkedCik =
    input.linkedCik !== undefined ? normalizeOptionalCik(input.linkedCik) : current.linkedCik;
  const linkedInstitutionName =
    input.linkedInstitutionName !== undefined
      ? input.linkedInstitutionName?.trim() || (linkedCik ? name : null)
      : linkedCik
        ? current.linkedInstitutionName || name
        : null;

  let ingestionMode: ReadingSourceIngestionMode =
    input.ingestionMode === 'AUTO_PATROL' || input.ingestionMode === 'MANUAL_CLIP'
      ? input.ingestionMode
      : current.ingestionMode;
  if (ingestionMode === 'AUTO_PATROL' && urls.length === 0 && !feedUrl) {
    ingestionMode = 'MANUAL_CLIP';
  }

  const identityChanged =
    name !== current.name ||
    group !== current.group ||
    (urls[0] ?? null) !== (current.urls[0] ?? null) ||
    linkedCik !== current.linkedCik;

  const descriptionCn = identityChanged || !current.descriptionCn?.trim()
    ? await generateInstitutionDescriptionWithDeepSeek({
        name,
        shortName,
        group,
        url: urls[0] ?? null,
        linkedCik,
        linkedInstitutionName,
      })
    : current.descriptionCn;

  const updated: ReadingSource = {
    ...current,
    id: current.id,
    name,
    shortName,
    group,
    urls,
    feedUrl: feedUrl ?? null,
    linkedCik,
    linkedInstitutionName,
    ingestionMode,
    descriptionCn,
    focusStyleCn:
      input.focusStyleCn !== undefined
        ? input.focusStyleCn.trim() || current.focusStyleCn
        : current.focusStyleCn,
  };

  if (customIdx >= 0) {
    store.customSources[customIdx] = updated;
  } else {
    store.sourceOverrides = store.sourceOverrides || {};
    store.sourceOverrides[id] = {
      name: updated.name,
      shortName: updated.shortName,
      group: updated.group,
      urls: updated.urls,
      feedUrl: updated.feedUrl,
      linkedCik: updated.linkedCik,
      linkedInstitutionName: updated.linkedInstitutionName,
      ingestionMode: updated.ingestionMode,
      descriptionCn: updated.descriptionCn,
      focusStyleCn: updated.focusStyleCn,
    };
  }

  persistStore(store);
  return updated;
};

export const deleteCustomReadingSource = (id: string): boolean => {
  const store = ensureStoreLoaded();
  const before = store.customSources.length;
  store.customSources = store.customSources.filter((s) => s.id !== id);
  if (store.customSources.length === before) return false;
  persistStore(store);
  return true;
};

export const getStoredInsights = (): ReadingInsightCard[] => {
  const store = ensureStoreLoaded();
  return store.insights;
};

export const listReadingInsights = (): ReadingInsightsListResponse => {
  const store = ensureStoreLoaded();
  const sorted = [...store.insights].sort(
    (a, b) =>
      new Date(b.publishedAt || b.ingestedAt).getTime() -
      new Date(a.publishedAt || a.ingestedAt).getTime()
  );
  return {
    sources: getReadingSources(),
    mediaChannels: MEDIA_CHANNELS_SEED,
    masterWhitelist: MASTER_WATCHLIST_KEYWORDS,
    insights: sorted,
    lastPatrolledAt: store.lastPatrolledAt,
  };
};

export const hasInsightIdInStore = (id: string): boolean => {
  const store = ensureStoreLoaded();
  return store.insights.some((item) => item.id === id);
};

export const appendInsightCardToStore = (card: ReadingInsightCard): void => {
  const store = ensureStoreLoaded();
  store.insights = [
    card,
    ...store.insights.filter((item) => !item.isSeed && item.id !== card.id),
  ].slice(0, 100);
  persistStore(store);
};

export const deleteReadingInsight = (id: string): boolean => {
  const store = ensureStoreLoaded();
  const before = store.insights.length;
  store.insights = store.insights.filter((item) => item.id !== id);
  if (store.insights.length === before) return false;
  persistStore(store);
  return true;
};

const extractTextFromNextData = (html: string): { title: string; text: string } | null => {
  const m = html.match(/<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!m?.[1]) return null;
  try {
    const data = JSON.parse(m[1]) as unknown;
    const chunks: string[] = [];
    const seen = new Set<string>();
    let title = '';

    const visit = (node: unknown, depth = 0, keyName = '') => {
      if (depth > 14 || !node) return;
      if (typeof node === 'string') {
        const trimmed = node.trim();
        if (!trimmed || trimmed.length < 35) return;
        if (/^(https?:\/\/|\/_next\/|data:|#|\{|\[)/.test(trimmed)) return;
        const lowerKey = keyName.toLowerCase();
        if (
          lowerKey === 'title' &&
          !title &&
          trimmed.length < 180
        ) {
          title = trimmed;
        }
        // Collect prose-rich fields (HTML or plain text paragraphs)
        if (
          /(body|processed|value|content|text|summary|excerpt|description|paragraph|quote|intro|subtitle|heading)/i.test(
            lowerKey
          ) ||
          trimmed.includes('<p>') ||
          (trimmed.length >= 90 && /\s/.test(trimmed))
        ) {
          const plain = trimmed
            .replace(/<script[\s\S]*?<\/script>/gi, ' ')
            .replace(/<style[\s\S]*?<\/style>/gi, ' ')
            .replace(/<(br|p|div|li|h1|h2|h3|h4)[^>]*>/gi, '\n')
            .replace(/<[^>]+>/g, ' ')
            .replace(/&nbsp;/g, ' ')
            .replace(/&amp;/g, '&')
            .replace(/&quot;/g, '"')
            .replace(/&#39;|&#039;/g, "'")
            .replace(/\s+/g, ' ')
            .trim();
          if (plain.length >= 40 && !seen.has(plain)) {
            seen.add(plain);
            chunks.push(plain);
          }
        }
        return;
      }
      if (Array.isArray(node)) {
        for (const item of node) visit(item, depth + 1, keyName);
        return;
      }
      if (typeof node === 'object') {
        const obj = node as Record<string, unknown>;
        if (!title && typeof obj.title === 'string' && obj.title.trim().length >= 8 && obj.title.trim().length < 180) {
          title = obj.title.trim();
        }
        for (const [k, v] of Object.entries(obj)) {
          if (/^(menu|nav|navigation|footer|header|cookie|translations|locales|i18n|tracking|analytics)$/i.test(k)) {
            continue;
          }
          visit(v, depth + 1, k);
        }
      }
    };

    const root = (data as { props?: { pageProps?: unknown } })?.props?.pageProps ?? data;
    visit(root, 0, '');
    const joined = chunks.join('\n\n').trim();
    if (joined.length >= 250) {
      return { title, text: joined };
    }
    return null;
  } catch {
    return null;
  }
};

const stripHtmlToText = (html: string): { title: string; text: string } => {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = (titleMatch?.[1] || '')
    .replace(/\s+/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();

  // Prefer <main> over <article> (small sidebar cards often use <article> tags)
  const mainMatch =
    html.match(/<main[^>]*>([\s\S]*?)<\/main>/i) ||
    html.match(/<article[^>]*>([\s\S]*?)<\/article>/i);
  const candidateHtml =
    mainMatch && mainMatch[1].length >= 1000 ? mainMatch[1] : html;

  const cleaned = candidateHtml
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<header[\s\S]*?<\/header>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<(br|p|div|li|h1|h2|h3|h4|tr)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // If visible HTML is thin/empty (e.g. Next.js SSR hydrated pages like Baron Capital), extract full article text from __NEXT_DATA__!
  if (cleaned.length < 600) {
    const nextData = extractTextFromNextData(html);
    if (nextData && nextData.text.length > cleaned.length) {
      return {
        title: title || nextData.title,
        text: nextData.text,
      };
    }
  }

  return { title, text: cleaned };
};

const looksGatedOrEmpty = (text: string): boolean => {
  if (text.length < 220) return true;
  const lower = text.slice(0, 1200).toLowerCase();
  const gatedSignals = [
    'select your investor type',
    'professional investors only',
    'confirm you are an institutional',
    'please confirm your country',
    'verify you are human',
    'enable javascript and cookies',
    'access denied',
    'just a moment...',
  ];
  return gatedSignals.some((phrase) => lower.includes(phrase)) && text.length < 1800;
};

const FETCH_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml,text/plain;q=0.9,*/*;q=0.8',
};

const fetchRawPage = async (
  url: string,
  timeoutMs = 8000
): Promise<{ ok: boolean; html: string; contentType: string; finalUrl: string; reason?: string }> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: FETCH_HEADERS,
      redirect: 'follow',
    });
    if (!res.ok) {
      return { ok: false, html: '', contentType: '', finalUrl: url, reason: `HTTP ${res.status}` };
    }
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const html = await res.text();
    return { ok: true, html, contentType, finalUrl: res.url || url };
  } catch (error) {
    const msg =
      error instanceof Error && error.name === 'AbortError'
        ? '抓取超时'
        : error instanceof Error
        ? error.message
        : '无法访问该链接';
    return { ok: false, html: '', contentType: '', finalUrl: url, reason: msg };
  } finally {
    clearTimeout(timer);
  }
};

const fetchReadableWebPage = async (
  url: string,
  timeoutMs = 8000
): Promise<{ ok: boolean; title: string; text: string; html?: string; finalUrl?: string; reason?: string }> => {
  const raw = await fetchRawPage(url, timeoutMs);
  if (!raw.ok) {
    return { ok: false, title: '', text: '', reason: raw.reason };
  }
  if (raw.contentType.includes('text/plain')) {
    return {
      ok: raw.html.trim().length >= 120,
      title: '',
      text: raw.html.trim(),
      finalUrl: raw.finalUrl,
    };
  }
  const { title, text } = stripHtmlToText(raw.html);
  if (looksGatedOrEmpty(text)) {
    return {
      ok: false,
      title,
      text: '',
      html: raw.html,
      finalUrl: raw.finalUrl,
      reason: '页面包含投资者确认弹窗或需要浏览器渲染，请直接复制正文/上传 PDF 投喂',
    };
  }
  return {
    ok: true,
    title,
    text: text.slice(0, 28000),
    html: raw.html,
    finalUrl: raw.finalUrl,
  };
};

const cleanExtractedPdfText = (raw: string): string => {
  const normalized = raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\uFFFD/g, '-') // common hyphen ligature replacement artifact in pdftotext
    .replace(/\f/g, '\n\n');

  const rawLines = normalized.split('\n');

  // Count repeated short header/footer lines (e.g. browser print-to-PDF running headers)
  const lineFreq = new Map<string, number>();
  for (const line of rawLines) {
    const trimmed = line.trim();
    if (trimmed.length >= 6 && trimmed.length <= 110) {
      lineFreq.set(trimmed, (lineFreq.get(trimmed) || 0) + 1);
    }
  }

  const isPrintNoiseLine = (trimmed: string): boolean => {
    if (!trimmed) return false;
    // Print timestamp like "2026/12/20 04:07" or "12/20/2026, 4:07 AM"
    if (/^\d{2,4}[/-]\d{1,2}[/-]\d{2,4}(?:[,\s]+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?)?$/i.test(trimmed)) {
      return true;
    }
    // Page fraction like "1/4", "Page 2 of 10", "- 3 -"
    if (/^(?:page\s*)?\d+\s*(?:\/|of)\s*\d+$/i.test(trimmed) || /^[-–—\s]*\d{1,3}[-–—\s]*$/.test(trimmed)) {
      return true;
    }
    // Standalone URL line (http(s)://... or domain.com/path/...)
    if (/^(?:https?:\/\/|www\.)\S+$/i.test(trimmed)) return true;
    if (/^[a-z0-9.-]+\.(?:com|org|net|io|co|uk|edu|gov)\/\S+$/i.test(trimmed)) return true;
    return false;
  };

  // Strip noise lines and keep only the FIRST occurrence of repeated running headers
  const seenRepeated = new Set<string>();
  const filteredLines: string[] = [];
  for (const line of rawLines) {
    const trimmed = line.trim();
    if (isPrintNoiseLine(trimmed)) continue;
    const freq = lineFreq.get(trimmed) || 0;
    if (freq >= 3 && trimmed.length <= 100 && !/[。！？.!?]$/.test(trimmed)) {
      if (seenRepeated.has(trimmed)) continue;
      seenRepeated.add(trimmed);
    }
    filteredLines.push(trimmed);
  }

  // Reflow hard-wrapped lines inside paragraphs while preserving blank-line paragraph breaks
  const paragraphs: string[] = [];
  let current = '';
  const flush = () => {
    const cleaned = current.replace(/\s+/g, ' ').trim();
    if (cleaned) paragraphs.push(cleaned);
    current = '';
  };

  for (const line of filteredLines) {
    if (!line) {
      flush();
      continue;
    }
    if (!current) {
      current = line;
      continue;
    }
    // Rejoin hyphenated word wraps (e.g. "month-\non-month" or "expenditure-\nweighted")
    if (/[a-zA-Z]-$/.test(current) && /^[a-z]/.test(line)) {
      current = `${current.slice(0, -1)}-${line}`;
    } else if (/^[\u4e00-\u9fff]/.test(line) && /[\u4e00-\u9fff]$/.test(current)) {
      current = `${current}${line}`;
    } else {
      current = `${current} ${line}`;
    }
  }
  flush();

  return paragraphs.join('\n\n');
};

const extractPdfTextFromBuffer = async (buffer: Buffer, maxPages = 50): Promise<string> => {
  if (buffer.length === 0) {
    throw new Error('PDF 文件为空');
  }
  const tmpFile = path.join(os.tmpdir(), `ta-commentary-${crypto.randomUUID()}.pdf`);
  fs.writeFileSync(tmpFile, buffer);

  try {
    // Prefer native poppler pdftotext if installed (fast, no Python venv needed)
    for (const bin of ['pdftotext', '/opt/homebrew/bin/pdftotext', '/usr/local/bin/pdftotext']) {
      try {
        const { stdout } = await execFileAsync(
          bin,
          ['-f', '1', '-l', String(maxPages), tmpFile, '-'],
          { timeout: 25000, maxBuffer: 20 * 1024 * 1024 }
        );
        const extracted = cleanExtractedPdfText(stdout);
        if (extracted.length >= 80) {
          return extracted.slice(0, 120000);
        }
      } catch {
        // try next binary
      }
    }

    // Fallback to python3 + PyMuPDF (fitz)
    const pyScript = [
      'import sys',
      'import fitz',
      'doc = fitz.open(sys.argv[1])',
      `max_pages = ${maxPages}`,
      'parts = []',
      'for i, page in enumerate(doc):',
      '    if i >= max_pages: break',
      '    parts.append(page.get_text("text"))',
      'print("\\n".join(parts))',
    ].join('\n');

    const { stdout } = await execFileAsync('python3', ['-c', pyScript, tmpFile], {
      timeout: 25000,
      maxBuffer: 20 * 1024 * 1024,
    });
    const extracted = cleanExtractedPdfText(stdout);
    if (extracted.length >= 80) {
      return extracted.slice(0, 120000);
    }
    throw new Error('PDF 未能提取出有效文本（可能为纯扫描图片）');
  } catch (error) {
    console.warn('[reading-insights] PDF extraction failed:', error);
    throw new Error(
      error instanceof Error
        ? `PDF 解析失败：${error.message}。建议直接复制文中关键段落粘贴投喂。`
        : 'PDF 解析失败，建议粘贴文本投喂。'
    );
  } finally {
    try {
      fs.unlinkSync(tmpFile);
    } catch {
      // ignore cleanup errors
    }
  }
};

const extractPdfTextFromBase64 = async (pdfBase64: string): Promise<string> => {
  const cleanBase64 = pdfBase64.replace(/^data:application\/pdf;base64,/, '').trim();
  return extractPdfTextFromBuffer(Buffer.from(cleanBase64, 'base64'), 50);
};

const fetchAndExtractPdfUrl = async (
  pdfUrl: string,
  timeoutMs = 12000
): Promise<{ ok: boolean; title: string; text: string; reason?: string }> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(pdfUrl, {
      signal: controller.signal,
      headers: FETCH_HEADERS,
      redirect: 'follow',
    });
    if (!res.ok) {
      return { ok: false, title: '', text: '', reason: `PDF HTTP ${res.status}` };
    }
    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength > 14 * 1024 * 1024) {
      return { ok: false, title: '', text: '', reason: 'PDF 体积超过 14MB' };
    }
    const text = await extractPdfTextFromBuffer(Buffer.from(arrayBuf), 12);
    const fileTitle = decodeURIComponent(pdfUrl.split('/').pop() || '')
      .replace(/\.pdf.*$/i, '')
      .replace(/[-_]+/g, ' ')
      .trim();
    return { ok: true, title: fileTitle, text };
  } catch (error) {
    return {
      ok: false,
      title: '',
      text: '',
      reason: error instanceof Error ? error.message : 'PDF 抓取失败',
    };
  } finally {
    clearTimeout(timer);
  }
};

const decodeXmlEntities = (raw: string): string =>
  raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#039;/g, "'")
    .replace(/&#8211;|&#8212;/g, '—')
    .replace(/&#8217;/g, "'")
    .trim();

const parseRssItems = (
  xml: string
): Array<{ title: string; link: string; publishedAt: string; bodyText: string }> => {
  const items: Array<{ title: string; link: string; publishedAt: string; bodyText: string }> = [];
  const itemMatches = xml.match(/<item[\s\S]*?<\/item>/gi) || [];
  for (const block of itemMatches.slice(0, 4)) {
    const titleM = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const linkM = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
    const dateM = block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i);
    const contentM =
      block.match(/<content:encoded[^>]*>([\s\S]*?)<\/content:encoded>/i) ||
      block.match(/<description[^>]*>([\s\S]*?)<\/description>/i);

    const title = titleM ? decodeXmlEntities(titleM[1]) : '';
    const link = linkM ? decodeXmlEntities(linkM[1]) : '';
    const rawDate = dateM ? decodeXmlEntities(dateM[1]) : '';
    const parsedDate = rawDate ? new Date(rawDate) : null;
    const publishedAt =
      parsedDate && !Number.isNaN(parsedDate.getTime())
        ? parsedDate.toISOString().slice(0, 10)
        : new Date().toISOString().slice(0, 10);
    const rawContent = contentM ? decodeXmlEntities(contentM[1]) : '';
    const bodyText = stripHtmlToText(rawContent).text;

    if (title && link) {
      items.push({ title, link, publishedAt, bodyText });
    }
  }
  return items;
};

const MAX_PATROL_AGE_DAYS = 110; // ~1 quarter + 20-day quarterly-letter release buffer

const MONTH_NAME_MAP: Record<string, string> = {
  jan: '01', january: '01',
  feb: '02', february: '02',
  mar: '03', march: '03',
  apr: '04', april: '04',
  may: '05',
  jun: '06', june: '06',
  jul: '07', july: '07',
  aug: '08', august: '08',
  sep: '09', sept: '09', september: '09',
  oct: '10', october: '10',
  nov: '11', november: '11',
  dec: '12', december: '12',
};

const quarterToReleaseDate = (quarter: number, year: number): string => {
  // Quarterly letters are typically published ~15 days after quarter end
  if (quarter === 1) return `${year}-04-15`;
  if (quarter === 2) return `${year}-07-15`;
  if (quarter === 3) return `${year}-10-15`;
  return `${year + 1}-01-15`;
};

export const extractDeterministicDate = (
  url: string,
  textSample = ''
): string | null => {
  const head = textSample.slice(0, 2200);

  // 1. Explicit full English date in text header: "December 17, 2026" or "17 December 2026" or "May 11, 2020"
  const fullMonthFirst = head.match(
    /\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+(\d{1,2}),?\s+(20[0-3]\d)\b/i
  );
  if (fullMonthFirst) {
    const mm = MONTH_NAME_MAP[fullMonthFirst[1].toLowerCase()];
    const dd = fullMonthFirst[2].padStart(2, '0');
    if (mm) return `${fullMonthFirst[3]}-${mm}-${dd}`;
  }

  const fullDayFirst = head.match(
    /\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?,?\s+(20[0-3]\d)\b/i
  );
  if (fullDayFirst) {
    const mm = MONTH_NAME_MAP[fullDayFirst[2].toLowerCase()];
    const dd = fullDayFirst[1].padStart(2, '0');
    if (mm) return `${fullDayFirst[3]}-${mm}-${dd}`;
  }

  // 2. Explicit YYYY-MM-DD in URL or header
  const isoMatch = `${url} ${head}`.match(/\b(20[0-3]\d)-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;

  // 3. Explicit quarter in URL or header: Q3 2026 / 3Q26 / 3Q 2026 / Q2-2026
  const qFirst = `${url} ${head}`.match(/\bQ([1-4])[\s_-]*(20[0-3]\d)\b/i);
  if (qFirst) return quarterToReleaseDate(Number(qFirst[1]), Number(qFirst[2]));

  const numQ = `${url} ${head}`.match(/\b([1-4])Q[\s_-]?(20)?([0-3]\d)\b/i);
  if (numQ) {
    const yr = numQ[2] ? Number(`20${numQ[3]}`) : Number(`20${numQ[3]}`);
    return quarterToReleaseDate(Number(numQ[1]), yr);
  }

  // 4. Month + Year in text header or URL: "June 2026", "Jun-2026", "October 2026"
  const monthYear = `${head} ${url}`.match(
    /\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[.\s_-]+(20[0-3]\d)\b/i
  );
  if (monthYear) {
    const mm = MONTH_NAME_MAP[monthYear[1].toLowerCase()];
    if (mm) return `${monthYear[2]}-${mm}-15`;
  }

  // 5. Explicit YYYY/MM or YYYY-MM in URL (e.g. /2026/10/ or /2013-03-)
  const urlYm = url.match(/(?:\/|[_-])(20[0-3]\d)[/-](0[1-9]|1[0-2])(?:\/|[_-])/);
  if (urlYm) return `${urlYm[1]}-${urlYm[2]}-15`;

  // 6. Explicit old year in PDF filename (e.g. 2024ltr.pdf)
  const fileYear = url.match(/(?:\/|[_-])(20[0-2]\d)(?:ltr|letter|annual|report|memo)/i);
  if (fileYear) return `${fileYear[1]}-12-31`;

  return null;
};

export const isWithinFreshnessWindow = (
  publishedAt: string | null | undefined,
  maxAgeDays = MAX_PATROL_AGE_DAYS
): boolean => {
  if (!publishedAt) return false;
  const parsed = new Date(publishedAt);
  if (Number.isNaN(parsed.getTime())) return false;
  const ageMs = Date.now() - parsed.getTime();
  // Allow slight future timezone skew (+7 days), reject anything older than maxAgeDays
  return ageMs <= maxAgeDays * 24 * 60 * 60 * 1000 && ageMs >= -7 * 24 * 60 * 60 * 1000;
};

const discoverLatestPdfUrls = (html: string, baseUrl: string): string[] => {
  const ordered: string[] = [];
  const seen = new Set<string>();
  const addUrl = (u: string) => {
    if (!seen.has(u)) {
      seen.add(u);
      ordered.push(u);
    }
  };

  const hrefRegex = /href=["']([^"']+\.pdf[^"']*)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = hrefRegex.exec(html)) !== null) {
    try {
      addUrl(new URL(m[1], baseUrl).toString());
    } catch {
      // ignore invalid URL
    }
  }
  const rawUrlRegex = /https?:\/\/[^\s"'<>\\]+\.pdf(?:\?[^\s"'<>\\]*)?/gi;
  while ((m = rawUrlRegex.exec(html)) !== null) {
    addUrl(m[0]);
  }

  const currentYear = new Date().getFullYear();

  const scorePdf = (url: string, domIdx: number): number => {
    const lower = url.toLowerCase();
    let score = Math.max(0, 20 - domIdx * 0.5); // Preserve top-of-page newest order
    const detDate = extractDeterministicDate(url, '');
    if (detDate) {
      if (isWithinFreshnessWindow(detDate, MAX_PATROL_AGE_DAYS)) {
        score += 80;
      } else {
        // Definitely older than 1 quarter -> strongly exclude
        return -200;
      }
    } else {
      // Check bare year in URL
      const yrM = lower.match(/(?:^|[^0-9])(20[0-3]\d)(?:[^0-9]|$)/);
      if (yrM) {
        const yr = Number(yrM[1]);
        if (yr < currentYear) return -200;
        if (yr === currentYear) score += 35;
      }
    }

    if (/(investor[_-]?letter|quarterly[_-]?letter|shareholder[_-]?letter)/.test(lower)) {
      score += 45;
    } else if (/(commentary|letter|quarterly|monthly[_-]?report|semi-annual|annual|outlook|insight|review|memo)/.test(lower)) {
      score += 20;
    }
    if (/(privacy|disclaimer|brochure|form-adv|crs|proxy|prospectus|factsheet|1095-c|health-tax|auditor-consent|agm[_-]?results|deferred[_-]?redemption|financial[_-]?statements|interim[_-]?report|interim[_-]?results)/.test(lower)) {
      return -200;
    }
    return score;
  };

  return ordered
    .map((u, idx) => ({ u, score: scorePdf(u, idx) }))
    .filter((item) => item.score >= 0)
    .sort((a, b) => b.score - a.score)
    .map((item) => item.u);
};

const extractPublishedDateFromHtml = (html?: string): string | null => {
  if (!html) return null;
  const patterns = [
    /property=["']article:published_time["'][^>]*content=["'](\d{4}-\d{2}-\d{2})/i,
    /content=["'](\d{4}-\d{2}-\d{2})[^"']*["'][^>]*property=["']article:published_time["']/i,
    /"datePublished"\s*:\s*"(\d{4}-\d{2}-\d{2})/i,
    /<time[^>]*datetime=["'](\d{4}-\d{2}-\d{2})/i,
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m?.[1]) return m[1];
  }
  return null;
};

const parseSitemapArticleUrls = (
  xml: string,
  pathPrefix: string,
  limit = 6
): Array<{ url: string; publishedAt: string }> => {
  const results: Array<{ url: string; publishedAt: string; hasLastmod: boolean; priority: number; idx: number }> = [];
  const urlBlocks = xml.match(/<url>[\s\S]*?<\/url>/gi) || [];
  const seen = new Set<string>();

  for (const block of urlBlocks) {
    const locM = block.match(/<loc>([^<]+)<\/loc>/i);
    if (!locM?.[1]) continue;
    const loc = locM[1].trim();
    if (!loc.includes(pathPrefix)) continue;
    if (loc.endsWith(pathPrefix) || loc.includes('?')) continue;
    if (/(privacy|terms|contact|careers|about|login|cookie|subscribe|disclaimer|distribution-estimates|fund-distributions|book-recommendations)/i.test(loc)) {
      continue;
    }
    if (seen.has(loc)) continue;
    seen.add(loc);

    // If URL slug explicitly encodes an old quarter/year (e.g. q1-2024 batch-edited by CMS), exclude immediately!
    const urlDetDate = extractDeterministicDate(loc, '');
    if (urlDetDate && !isWithinFreshnessWindow(urlDetDate, MAX_PATROL_AGE_DAYS)) {
      continue;
    }

    const lastmodM = block.match(/<lastmod>(\d{4}-\d{2}-\d{2})/i);
    const hasLastmod = Boolean(lastmodM?.[1]);
    const publishedAt = lastmodM?.[1] || '';

    // Prioritize high-signal written insights/whitepapers/letters over event promos
    const lower = loc.toLowerCase();
    let priority = 10;
    if (/(_insights|_whitepaper|_gmoquarterlyletter|_gmo7yearassetclassforecast|_quarterlyemdebtupdate|quarterly-letter|memo)/.test(lower)) {
      priority = 30;
    } else if (/(_events|_gmoconference|_webinar|podcast)/.test(lower)) {
      priority = 5;
    }

    results.push({ url: loc, publishedAt, hasLastmod, priority, idx: results.length });
  }

  // Sort newest <lastmod> first when present (critical for WP post-sitemap.xml & Baron/Ruffer sitemaps!)
  return results
    .sort((a, b) => {
      if (a.hasLastmod && b.hasLastmod && a.publishedAt !== b.publishedAt) {
        return b.publishedAt.localeCompare(a.publishedAt);
      }
      if (b.priority !== a.priority) return b.priority - a.priority;
      return a.idx - b.idx;
    })
    .slice(0, limit)
    .map(({ url, publishedAt }) => ({ url, publishedAt }));
};

const discoverLatestArticleUrls = (
  html: string,
  baseUrl: string,
  limit = 6
): string[] => {
  let baseOrigin = '';
  let basePath = '';
  try {
    const parsed = new URL(baseUrl);
    baseOrigin = parsed.origin;
    basePath = parsed.pathname.replace(/\/$/, '');
  } catch {
    return [];
  }

  // Prefer <main> content so top-nav/footer links don't outrank the actual article feed
  const mainMatch = html.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
  const scanHtml = mainMatch && mainMatch[1].length >= 1000 ? mainMatch[1] : html;

  const hrefRegex = /href=["']([^"'#]+)["']/gi;
  let m: RegExpExecArray | null;
  const ordered: Array<{ url: string; stalePenalty: number; domIdx: number }> = [];
  const seen = new Set<string>();
  const currentYear = new Date().getFullYear();

  while ((m = hrefRegex.exec(scanHtml)) !== null) {
    try {
      const resolved = new URL(m[1], baseUrl);
      if (resolved.origin !== baseOrigin) continue;
      if (resolved.search && /openSubscribeModal|author=|page=/i.test(resolved.search)) continue;
      const pathname = resolved.pathname.replace(/\/$/, '');
      if (!pathname || pathname === basePath || pathname.length < 16) continue;
      if (/\.(pdf|png|jpg|jpeg|svg|css|js|xml|ico)$/i.test(pathname)) continue;
      if (/(privacy|terms|contact|careers|about|login|cookie|subscribe|sitemap|tag\/|category\/|author\/|ic-video\/|\/video\/|distribution-estimates|fund-distributions|book-recommendations)/i.test(pathname)) {
        continue;
      }
      // Skip shallow section-index hubs (e.g. /insights/research, /insights/goldman-sachs-exchanges)
      if (/^\/insights\/(research|markets|economics|investing|outlooks|goldman-sachs-exchanges|global-research)$/i.test(pathname)) {
        continue;
      }

      if (!/\/(research-library|insights|articles|article|research-and-insights|thinking|news-views|commentary|perspectives|perspective|blog|memos|memo|letters|letter)\/[^/]{6,}/i.test(pathname)) {
        continue;
      }

      const full = resolved.origin + pathname;
      if (seen.has(full)) continue;
      seen.add(full);

      // Only penalize clearly historical years in URL slug; otherwise preserve exact top-of-page DOM order!
      let stalePenalty = 0;
      const yrM = pathname.match(/(?:^|[^0-9])(20[0-2]\d)(?:[^0-9]|$)/);
      if (yrM) {
        const yr = Number(yrM[1]);
        if (yr < currentYear) stalePenalty = 1;
      }

      ordered.push({ url: full, stalePenalty, domIdx: ordered.length });
    } catch {
      // ignore
    }
  }

  ordered.sort((a, b) => {
    if (a.stalePenalty !== b.stalePenalty) return a.stalePenalty - b.stalePenalty;
    return a.domIdx - b.domIdx;
  });

  return ordered.slice(0, limit).map((s) => s.url);
};

interface ExtractedInsightDraft {
  hasSubstantiveContent: boolean;
  publishedDate: string | null;
  title: string;
  authorDesk: string | null;
  assetClass: InsightAssetClass;
  conclusionPivotCn: string | null;
  themes: string[];
  mentionedTickers: CommentaryTickerMention[];
  keyArguments: string[];
  keyRisks: string[];
  featuredQuotes: CommentaryExcerptQuote[];
}

const KNOWN_TICKER_STOPWORDS = new Set([
  'THE', 'AND', 'FOR', 'WITH', 'FROM', 'THIS', 'THAT', 'WILL', 'HAVE', 'WERE',
  'BEEN', 'INTO', 'OVER', 'ALSO', 'MORE', 'MOST', 'THAN', 'SOME', 'SUCH', 'VERY',
  'ONLY', 'EVEN', 'MUCH', 'MANY', 'WELL', 'BOTH', 'EACH', 'HIGH', 'LONG', 'TERM',
  'YEAR', 'LAST', 'NEXT', 'REAL', 'GOOD', 'BEST', 'CORE', 'RATE', 'GROW', 'RISK',
  'CASH', 'FLOW', 'DEBT', 'BOND', 'FUND', 'HOLD', 'SELL', 'BUY', 'ETF', 'GDP',
  'CPI', 'FED', 'SEC', 'USA', 'USD', 'EUR', 'GBP', 'JPY', 'CNY', 'IPO', 'ROI',
  'ROE', 'ROIC', 'EPS', 'EBITDA', 'GAAP', 'AUM', 'CAGR', 'YOY', 'QOQ', 'AI',
  'LLM', 'GPU', 'CPU', 'PDF', 'URL', 'CEO', 'CFO', 'CIO', 'ESG', 'CAPEX', 'OPEX',
  'US', 'UK', 'EU', 'EM', 'DM', 'Q1', 'Q2', 'Q3', 'Q4',
]);

const KNOWN_POPULAR_TICKERS = new Set([
  'NVDA', 'MSFT', 'AAPL', 'AMZN', 'GOOGL', 'GOOG', 'META', 'TSLA', 'TSM', 'AVGO',
  'MELI', 'CPNG', 'SE', 'UBER', 'NFLX', 'SPOT', 'SHOP', 'APP', 'PLTR', 'CRWD',
  'NOW', 'ORCL', 'CRM', 'ADBE', 'INTU', 'ANET', 'AMD', 'ASML', 'MU', 'QCOM',
  'TPL', 'FCX', 'CCJ', 'XOM', 'CVX', 'OXY', 'COP', 'SLB', 'BHP', 'RIO', 'NEM',
  'BRK.B', 'JPM', 'V', 'MA', 'BLK', 'GS', 'MS', 'SCHW', 'NU', 'PDD', 'BABA',
  'TCEHY', 'JD', 'BIDU', 'COST', 'WMT', 'LULU', 'NKE', 'CMG', 'CAVA', 'LLY',
  'NVO', 'UNH', 'ISRG', 'VRT', 'ETN', 'GEV', 'CEG', 'VST', 'PWR', 'URI',
]);

const heuristicExtractInsight = (
  text: string,
  fallbackTitle: string
): ExtractedInsightDraft => {
  const tickerMatches = new Set<string>();
  const upperCandidates = text.match(/\b[A-Z]{2,5}\b/g) || [];
  for (const token of upperCandidates) {
    if (KNOWN_TICKER_STOPWORDS.has(token)) continue;
    if (KNOWN_POPULAR_TICKERS.has(token)) {
      tickerMatches.add(token);
    }
    if (tickerMatches.size >= 6) break;
  }

  // Also check explicit ($TICKER) or (NASDAQ: TICKER) patterns
  const explicitRegex = /(?:\$|NYSE:\s*|NASDAQ:\s*)([A-Z]{1,5})\b/g;
  let match: RegExpExecArray | null;
  while ((match = explicitRegex.exec(text)) !== null) {
    const sym = match[1];
    if (!KNOWN_TICKER_STOPWORDS.has(sym)) {
      tickerMatches.add(sym);
    }
    if (tickerMatches.size >= 8) break;
  }

  const lower = text.toLowerCase();
  const themes: string[] = [];
  if (/(ai|artificial intelligence|gpu|data center|datacenter|算力|大模型|电力)/.test(lower)) {
    themes.push('AI 电力与算力瓶颈');
  }
  if (/(e-commerce|ecommerce|marketplace|fulfillment|电商|履约|新兴市场)/.test(lower)) {
    themes.push('新兴市场电商利润释放');
  }
  if (/(copper|uranium|oil|gas|commodity|royalty|hard asset|铜|铀|原油|资源|黄金)/.test(lower)) {
    themes.push('大宗商品与硬资产稀缺');
  }
  if (/(inflation|interest rate|yield|macro|debt|通胀|利率|宏观|债务)/.test(lower)) {
    themes.push('宏观利率与债务周期');
  }
  if (themes.length === 0) {
    themes.push('基本面质量与估值重估');
  }

  const normalizedTitle = fallbackTitle.trim().toLowerCase();
  const seenSentences = new Set<string>();
  const sentences = text
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}|(?<=[。！？.!?])\s+/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => {
      if (s.length < 40 || s.length > 360) return false;
      if (/^(?:https?:\/\/|www\.|[a-z0-9.-]+\.(?:com|org|net|io)\/)/i.test(s)) return false;
      if (normalizedTitle && s.toLowerCase() === normalizedTitle) return false;
      // Require actual sentence structure (punctuation or multiple words)
      const wordCount = s.split(/\s+/).length;
      if (wordCount < 6 && !/[，。！？；：]/.test(s)) return false;
      const key = s.toLowerCase();
      if (seenSentences.has(key)) return false;
      seenSentences.add(key);
      return true;
    });

  const keyArguments = sentences.slice(0, 3);
  if (keyArguments.length === 0) {
    keyArguments.push(text.replace(/\s+/g, ' ').slice(0, 200).trim());
  }

  const mentionedTickers: CommentaryTickerMention[] = Array.from(tickerMatches).map(
    (ticker) => {
      const idx = text.indexOf(ticker);
      const snippet =
        idx >= 0
          ? text.slice(Math.max(0, idx - 40), Math.min(text.length, idx + 120)).replace(/\s+/g, ' ').trim()
          : '文中提及该标的并展开基本面逻辑探讨。';
      const cautious = /(risk|overvalued|trim|sold|exited|cautious|减持|清仓|高估|谨慎)/i.test(snippet);
      return {
        ticker,
        stance: cautious ? 'CAUTIOUS' : 'BULLISH',
        thesisCn: snippet.length > 100 ? `${snippet.slice(0, 98)}…` : snippet,
      };
    }
  );

  return {
    hasSubstantiveContent: true,
    publishedDate: extractDeterministicDate('', text),
    title: fallbackTitle || '机构市场评论摘录',
    authorDesk: null,
    assetClass: 'EQUITY',
    conclusionPivotCn: null,
    themes: themes.slice(0, 2),
    mentionedTickers,
    keyArguments,
    keyRisks: ['建议结合最新 SEC 13F 实际调仓与财报深研进一步交叉验证。'],
    featuredQuotes: keyArguments.slice(0, 2).map((arg, idx) => ({
      topicCn: `核心摘录 ${idx + 1}`,
      originalQuote: arg,
      translationCn: arg,
    })),
  };
};

const parseJsonObject = (raw: string): Record<string, unknown> | null => {
  const trimmed = raw.trim();
  const fenced = trimmed.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
  try {
    return JSON.parse(fenced) as Record<string, unknown>;
  } catch {
    const start = fenced.indexOf('{');
    const end = fenced.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(fenced.slice(start, end + 1)) as Record<string, unknown>;
      } catch {
        return null;
      }
    }
    return null;
  }
};

const prepareTextForLlm = (raw: string, maxChars = 90000): string => {
  // Trim trailing GIPS / Form ADV / standard regulatory boilerplate so budget goes to real investment prose
  let cleaned = raw;
  const gipsIdx = cleaned.search(
    /Performance data quoted represents past performance|claims compliance with the Global Investment Performance Standards/i
  );
  if (gipsIdx > 2500) {
    // Keep any "What This Means" or "Disclaimer" conclusion after GIPS table if present, or trim pure GIPS block
    const afterGips = cleaned.slice(gipsIdx);
    const resumeM = afterGips.search(/What This Means for Investors|Conclusion|Selectivity over/i);
    if (resumeM > 0) {
      cleaned = `${cleaned.slice(0, gipsIdx)}\n\n${afterGips.slice(resumeM)}`;
    } else {
      cleaned = cleaned.slice(0, gipsIdx);
    }
  }

  if (cleaned.length <= maxChars) return cleaned;
  // Preserve both beginning/middle (70%) and closing conclusion/exhibits (30%) so ending pivots are never truncated
  const headLen = Math.floor(maxChars * 0.7);
  const tailLen = maxChars - headLen;
  return `${cleaned.slice(0, headLen)}\n\n[...中间段落省略，以下为文章后半部分与结尾结论...]\n\n${cleaned.slice(-tailLen)}`;
};

const extractInsightViaLlm = async (
  sourceName: string,
  text: string,
  fallbackTitle: string
): Promise<{ draft: ExtractedInsightDraft; mode: 'LLM' | 'HEURISTIC'; warning?: string }> => {
  const runtime = getRuntimeModelConfig();
  const hasDeepseek = Boolean(DEEPSEEK_API_KEY?.trim());

  // Build ordered provider candidates: primary configured analysis provider first, then automatic fallback to the other provider
  const providerCandidates: Array<{ provider: 'deepseek' | 'vertex'; model?: string }> = [];
  if (runtime.analysis.provider === 'deepseek') {
    if (hasDeepseek) {
      providerCandidates.push({ provider: 'deepseek', model: runtime.analysis.model });
    }
    providerCandidates.push({ provider: 'vertex' });
  } else {
    providerCandidates.push({ provider: 'vertex', model: runtime.analysis.model });
    if (hasDeepseek) {
      providerCandidates.push({ provider: 'deepseek', model: 'deepseek-v4-flash' });
    }
  }

  if (providerCandidates.length === 0) {
    return {
      draft: heuristicExtractInsight(text, fallbackTitle),
      mode: 'HEURISTIC',
      warning: '未配置可用的大模型凭证（DeepSeek / Vertex），已降级为本地规则摘要。',
    };
  }

  const preparedText = prepareTextForLlm(text, 90000);

  const prompt = `你是一位严谨、忠于原文的买方投研总监。请精读以下来自【${sourceName}】的研究文章/股东信/访谈全文，提炼高保真结构化投研情报 JSON。

【最高红线纪律——严禁失真与强行贴标签】：
1. 明确团队与资产类别（authorDesk + assetClass）：看清原文署名是固收信用团队（CREDIT，讨论公司债利差/违约风险）、股票权益团队（EQUITY）、宏观/多资产配置团队（MACRO / MULTI_ASSET）还是大宗商品（COMMODITY）。同一机构内部固收看空债券利差、权益看好股票估值完全正常，绝不能把「信用债利差走阔/谨慎」误当成「看空该公司股票」！
2. 严禁把脚注样本或板块共性拆给个股：如果某些公司仅仅出现在脚注样本定义（例如脚注写“超大规模云厂商包括 Amazon, Meta, Alphabet, Microsoft, Oracle”）或板块统称中，而正文并没有逐一点评这些公司，必须将它们的 mentionRole 标为 "FOOTNOTE_UNIVERSE"（或直接不要放进 mentionedTickers）！绝对禁止把针对整个行业的共性论述硬拆成 5 条个股“谨慎/看多”理由！
3. 严格区分「深度个股论点 (THESIS_TARGET)」与「定量模型/图表示例 (MODEL_EXAMPLE)」：
   - 只有作者在正文中实质性讨论了某家公司的业务、估值或持仓动作时，才标为 "THESIS_TARGET" 并给出 BULLISH / CAUTIOUS / NEUTRAL；
   - 如果某公司仅仅出现在某张图表/散点图/表格中用来演示某个量化指标（例如 Exhibit 展示 Mag 7 的 PFV 相对市场倍数：Amazon 0.6、Tesla 5.1），必须将 mentionRole 标为 "MODEL_EXAMPLE"，stance 设为 "NEUTRAL"，并在 thesisCn 中如实写明图表客观读数（如“Exhibit 4 模型示例：PFV 相对美股市场为 0.6x”），严禁脑补原文没写的定性看多/看空故事！
4. 必抓结尾反转与最新边际动作（conclusionPivotCn）：仔细阅读文章后 1/3 和结尾章节！如果作者前文分析了风险/利差走阔，但结尾话锋一转指出“随着估值吸引力显现已开始选择性建仓”或“某板块信号近期下移”，必须在 conclusionPivotCn 中完整、准确点出这一边际转折，绝不能只摘前半段问题而漏掉结尾结论！
5. 前提条件不能丢：引用对比数据时保留关键前提（例如“头部基金整体仍相对基准低配，但年内有所增持”，不能简写成“大举增持”）。

严格输出 JSON，不要包含额外说明，Schema 如下：
{
  "hasSubstantiveContent": true或false（若仅为导航菜单/免责声明/空白目录无实质观点则返回 false）,
  "publishedDate": "YYYY-MM-DD（从原文抬头识别精确到日的真实发布日期；若原文只有月份如 December 2026 则填 null 交由外部精确日期处理；严禁编造今天日期）",
  "title": "忠于原文核心论点与资产视角的精炼中文标题（30字以内，固收文章须体现信用/债券视角，方法论文章须体现框架视角）",
  "authorDesk": "具体作者与所属细分团队（如：James Donaldson & Rachna Ramachandran · 系统性投资级信用团队；或 GMO 系统性权益团队）",
  "assetClass": "EQUITY | CREDIT | MACRO | COMMODITY | MULTI_ASSET",
  "themes": ["1到2个精准母题"],
  "mentionedTickers": [
    {
      "ticker": "标准大写股票代码（若全文只讨论板块/宏观而无实质个股分析，请返回空数组 []！）",
      "companyName": "公司名",
      "mentionRole": "THESIS_TARGET | MODEL_EXAMPLE | FOOTNOTE_UNIVERSE",
      "targetAsset": "EQUITY | BOND_CREDIT",
      "stance": "BULLISH | CAUTIOUS | NEUTRAL",
      "thesisCn": "严格忠于原文的一句话说明（55字以内，MODEL_EXAMPLE 必须注明‘模型/图表示例’及具体读数）"
    }
  ],
  "keyArguments": ["核心论点1（保留关键数据与前提条件，65字以内）", "核心论点2", "核心论点3"],
  "conclusionPivotCn": "文章结尾的最终落点、最新仓位边际转向或重要反转提示（75字以内，必须核对全文最后两节）",
  "keyRisks": ["主要风险点或策略边界条件（55字以内）"],
  "featuredQuotes": [
    {
      "topicCn": "该段精彩论述的主题小标题（16字以内，其中至少一段应覆盖文章核心结论或结尾转折）",
      "originalQuote": "逐字摘录原文中最具洞察力的2到4句关键原话（保持英文原话，不要改写）",
      "translationCn": "精准流畅、符合专业金融语境的中文翻译"
    }
  ]
}

原文全文（${fallbackTitle || '未命名'}）：
${preparedText}`;

  const client = getModelClient();
  let parsed: Record<string, unknown> | null = null;
  const attemptErrors: string[] = [];

  for (const candidate of providerCandidates) {
    try {
      const response = await client.generateContent({
        step: 'reading_insight_extract',
        provider: candidate.provider,
        ...(candidate.model ? { model: candidate.model } : {}),
        contents: { role: 'user', parts: [{ text: prompt }] },
        config: { responseMimeType: 'application/json' },
      });

      const maybeParsed = parseJsonObject(response.text || '');
      if (maybeParsed) {
        parsed = maybeParsed;
        break;
      }
      const errMsg = `${candidate.provider} returned empty/invalid JSON (${(response.text || '').length} chars)`;
      console.warn(`[reading-insights] ${errMsg}`);
      attemptErrors.push(errMsg);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.warn(`[reading-insights] LLM extraction failed on ${candidate.provider}:`, msg);
      attemptErrors.push(`${candidate.provider}: ${msg}`);
    }
  }

  if (!parsed) {
    return {
      draft: heuristicExtractInsight(text, fallbackTitle),
      mode: 'HEURISTIC',
      warning: `大模型提炼失败（${attemptErrors.join('；')}），已降级为本地规则摘要。`,
    };
  }

  try {

    const validStance = (s: unknown): CommentaryStance => {
      const upper = String(s || '').toUpperCase();
      if (upper === 'CAUTIOUS' || upper === 'NEUTRAL') return upper;
      return 'BULLISH';
    };

    const validAssetClass = (s: unknown): InsightAssetClass => {
      const upper = String(s || '').toUpperCase();
      if (
        upper === 'CREDIT' ||
        upper === 'MACRO' ||
        upper === 'COMMODITY' ||
        upper === 'MULTI_ASSET'
      ) {
        return upper;
      }
      return 'EQUITY';
    };

    const validMentionRole = (s: unknown): TickerMentionRole => {
      const upper = String(s || '').toUpperCase();
      if (upper === 'MODEL_EXAMPLE' || upper === 'FOOTNOTE_UNIVERSE') return upper;
      return 'THESIS_TARGET';
    };

    const assetClass = validAssetClass(parsed.assetClass);
    const authorDesk = parsed.authorDesk ? String(parsed.authorDesk).trim() : null;
    const conclusionPivotCn = parsed.conclusionPivotCn
      ? String(parsed.conclusionPivotCn).trim()
      : null;

    const rawTickers = Array.isArray(parsed.mentionedTickers) ? parsed.mentionedTickers : [];
    const mentionedTickers: CommentaryTickerMention[] = [];
    for (const item of rawTickers) {
      const obj = item as Record<string, unknown>;
      const ticker = String(obj.ticker || '').trim().toUpperCase().replace(/[^A-Z0-9.-]/g, '');
      if (!ticker || ticker.length > 8 || ticker === 'NA' || ticker === 'NONE' || ticker === 'NULL' || ticker === 'UNKNOWN') continue;
      const mentionRole = validMentionRole(obj.mentionRole);
      // Hard filter: NEVER expose footnote/universe-definition lists as stock opinions!
      if (mentionRole === 'FOOTNOTE_UNIVERSE') continue;

      const targetAsset =
        String(obj.targetAsset || '').toUpperCase() === 'BOND_CREDIT' || assetClass === 'CREDIT'
          ? 'BOND_CREDIT'
          : 'EQUITY';

      // Model/chart examples should never masquerade as active directional stock calls
      const stance: CommentaryStance =
        mentionRole === 'MODEL_EXAMPLE' ? 'NEUTRAL' : validStance(obj.stance);

      mentionedTickers.push({
        ticker,
        ...(obj.companyName ? { companyName: String(obj.companyName).trim() } : {}),
        stance,
        mentionRole,
        targetAsset,
        thesisCn: String(obj.thesisCn || '机构文中提及该标的。').trim(),
      });
      if (mentionedTickers.length >= 8) break;
    }

    const themes = Array.isArray(parsed.themes)
      ? parsed.themes.map((t) => String(t).trim()).filter(Boolean).slice(0, 3)
      : [];

    const keyArguments = Array.isArray(parsed.keyArguments)
      ? parsed.keyArguments.map((t) => String(t).trim()).filter(Boolean).slice(0, 4)
      : [];

    const keyRisks = Array.isArray(parsed.keyRisks)
      ? parsed.keyRisks.map((t) => String(t).trim()).filter(Boolean).slice(0, 3)
      : [];

    const rawQuotes = Array.isArray(parsed.featuredQuotes) ? parsed.featuredQuotes : [];
    const featuredQuotes: CommentaryExcerptQuote[] = [];
    for (const q of rawQuotes) {
      const obj = q as Record<string, unknown>;
      const originalQuote = String(obj.originalQuote || '').trim();
      const translationCn = String(obj.translationCn || '').trim();
      if (!originalQuote || !translationCn) continue;
      featuredQuotes.push({
        topicCn: String(obj.topicCn || '核心观点摘录').trim(),
        originalQuote,
        translationCn,
      });
      if (featuredQuotes.length >= 3) break;
    }

    const rawPubDate =
      typeof parsed.publishedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.publishedDate.trim())
        ? parsed.publishedDate.trim()
        : null;

    return {
      mode: 'LLM',
      draft: {
        hasSubstantiveContent: parsed.hasSubstantiveContent !== false,
        publishedDate: rawPubDate,
        title: String(parsed.title || fallbackTitle || `${sourceName} 观点提炼`).trim(),
        authorDesk,
        assetClass,
        conclusionPivotCn,
        themes: themes.length > 0 ? themes : ['基本面与周期洞察'],
        mentionedTickers,
        keyArguments:
          keyArguments.length > 0
            ? keyArguments
            : [text.slice(0, 120).replace(/\s+/g, ' ').trim()],
        keyRisks:
          keyRisks.length > 0
            ? keyRisks
            : ['需结合 13F 实际调仓与最新财报交叉验证。'],
        featuredQuotes,
      },
    };
  } catch (error) {
    console.warn(
      '[reading-insights] LLM extraction failed, falling back to heuristic:',
      error instanceof Error ? error.message : error
    );
    return { draft: heuristicExtractInsight(text, fallbackTitle), mode: 'HEURISTIC' };
  }
};

export const extractStructuredInsightFromText = async (
  sourceName: string,
  text: string,
  fallbackTitle: string
): Promise<{ draft: ExtractedInsightDraft; mode: 'LLM' | 'HEURISTIC' }> =>
  extractInsightViaLlm(sourceName, text, fallbackTitle);

const computeCrossMatches = async (
  insight: ReadingInsightCard,
  watchlistCiks: string[]
): Promise<IngestCrossMatchItem[]> => {
  if (insight.mentionedTickers.length === 0 || watchlistCiks.length === 0) {
    return [];
  }

  try {
    const signalsRes = await getSmartMoneySignals({ ciks: watchlistCiks });
    const signalByTicker = new Map(
      signalsRes.signals.map((sig) => [sig.ticker.toUpperCase(), sig])
    );

    return insight.mentionedTickers.map((mention) => {
      const ticker = mention.ticker.toUpperCase();
      const sig = signalByTicker.get(ticker);
      if (!sig) {
        return {
          ticker,
          stance: mention.stance,
          holderCount: 0,
          holdersSummaryCn: '当前关注池 13F 暂无最新异动记录，可进入「反查」进一步核验',
          wordActionAlignment: 'NONE' as WordActionAlignment,
          priceVsCostPct: null,
        };
      }

      const linkedMatch = insight.linkedCik
        ? sig.institutions.find((inst) => inst.cik === insight.linkedCik) ||
          sig.coHolders.find((inst) => inst.cik === insight.linkedCik)
        : null;

      let alignment: WordActionAlignment = 'CROSS_MATCH';
      if (linkedMatch) {
        if (
          mention.stance === 'BULLISH' &&
          (linkedMatch.action === 'NEW' || linkedMatch.action === 'ADD')
        ) {
          alignment = 'ALIGNED';
        } else if (
          mention.stance === 'BULLISH' &&
          (linkedMatch.action === 'REDUCE' || linkedMatch.action === 'CLEAR')
        ) {
          alignment = 'DIVERGENT';
        }
      }

      const topNames = sig.institutions
        .slice(0, 2)
        .map((i) => `${i.name} (${i.action})`)
        .join('、');

      return {
        ticker,
        stance: mention.stance,
        holderCount: sig.institutions.length + sig.coHolders.length,
        holdersSummaryCn: topNames || sig.primaryInstitutionName,
        wordActionAlignment: alignment,
        priceVsCostPct: sig.replicability.priceVsCostPct,
      };
    });
  } catch (error) {
    console.warn('[reading-insights] Cross-match failed:', error);
    return [];
  }
};

export const ingestCustomCommentary = async (
  input: IngestCommentaryRequest
): Promise<IngestCommentaryResponse> => {
  const source = findReadingSourceById(input.sourceId);
  const sourceId = source?.id || 'custom-note';
  const sourceName = source?.name || input.sourceName?.trim() || '自定义投研剪藏';
  const sourceGroup: ReadingSourceGroup = source?.group || 'GROWTH';
  const linkedCik = source?.linkedCik || null;

  let extractedText = (input.rawText || '').trim();
  const userProvidedTitle = (input.title || '').trim();
  let pageTitle = userProvidedTitle;
  let inputMethod: ReadingInsightCard['inputMethod'] = 'PASTE';
  let mediaType: ReadingInsightCard['mediaType'] = 'ARTICLE';
  let publishedDate = input.publishedAt?.trim() || '';

  if (input.pdfBase64 && input.pdfBase64.trim()) {
    inputMethod = 'PDF';
    mediaType = 'PDF';
    extractedText = await extractPdfTextFromBase64(input.pdfBase64);
    if (!pageTitle && input.fileName) {
      pageTitle = input.fileName.replace(/\.pdf$/i, '');
    }
  } else if (!extractedText && input.url && input.url.trim()) {
    inputMethod = 'URL';
    const trimmedUrl = input.url.trim();
    if (isYouTubeUrl(trimmedUrl)) {
      mediaType = 'VIDEO';
      const yt = await fetchYouTubeVideoDetails(trimmedUrl);
      if (!yt.ok) {
        throw new Error(yt.reason || '无法读取该 YouTube 视频信息，请粘贴文字稿投喂。');
      }
      extractedText = yt.text;
      if (!pageTitle) pageTitle = yt.title;
      if (!publishedDate) publishedDate = yt.publishedAt;
    } else {
      const fetched = await fetchReadableWebPage(trimmedUrl, 7000);
      if (!fetched.ok) {
        throw new Error(fetched.reason || '该链接无法直接抓取正文，请复制正文或上传 PDF 投喂。');
      }
      extractedText = fetched.text;
      if (!pageTitle && fetched.title) {
        pageTitle = fetched.title;
      }
    }
  }

  if (extractedText.length < 25) {
    throw new Error('请输入至少 25 字以上的评论正文、有效文章链接或 PDF 文件。');
  }

  const { draft, mode, warning } = await extractInsightViaLlm(sourceName, extractedText, pageTitle);

  const nowIso = new Date().toISOString();
  const resolvedPublishedAt =
    publishedDate ||
    draft.publishedDate ||
    extractDeterministicDate(input.url || input.fileName || '', extractedText) ||
    nowIso.slice(0, 10);

  const insight: ReadingInsightCard = {
    id: `ins-${crypto.randomUUID().slice(0, 10)}`,
    sourceId,
    sourceName,
    sourceGroup,
    linkedCik,
    title: userProvidedTitle || draft.title || pageTitle || `${sourceName} 观点提炼`,
    authorDesk: draft.authorDesk,
    assetClass: draft.assetClass,
    conclusionPivotCn: draft.conclusionPivotCn,
    url: input.url?.trim() || source?.urls[0] || null,
    publishedAt: resolvedPublishedAt,
    ingestedAt: nowIso,
    inputMethod,
    mediaType,
    isSeed: false,
    themes: draft.themes,
    mentionedTickers: draft.mentionedTickers,
    keyArguments: draft.keyArguments,
    keyRisks: draft.keyRisks,
    featuredQuotes: draft.featuredQuotes,
    rawExcerpt: extractedText.slice(0, 320).replace(/\s+/g, ' ').trim(),
  };

  const store = ensureStoreLoaded();
  store.insights = [insight, ...store.insights].slice(0, 180);
  persistStore(store);

  const crossMatches = await computeCrossMatches(
    insight,
    Array.isArray(input.watchlistCiks) ? input.watchlistCiks : []
  );

  return {
    insight,
    crossMatches,
    extractionMode: mode,
    ...(warning ? { extractionWarning: warning } : {}),
  };
};

interface PatrolCandidate {
  title: string;
  url: string;
  publishedAt: string;
  text: string;
}

const fetchLatestCandidatesForSource = async (
  src: ReadingSource,
  maxItems = 3
): Promise<{ candidates: PatrolCandidate[]; reason?: string }> => {
  const candidates: PatrolCandidate[] = [];

  // Strategy 1: Official RSS feed (GQG Partners, Pzena, Oakmark, Alluvial, GoRozen)
  if (src.feedUrl) {
    const rssRaw = await fetchRawPage(src.feedUrl, 8000);
    if (rssRaw.ok && /<item/i.test(rssRaw.html)) {
      const items = parseRssItems(rssRaw.html);
      for (const item of items.slice(0, maxItems + 3)) {
        if (/(distribution-estimates|fund-distributions|book-recommendations)/i.test(`${item.title} ${item.link}`)) {
          continue;
        }
        if (!isWithinFreshnessWindow(item.publishedAt, MAX_PATROL_AGE_DAYS)) {
          continue;
        }
        let fullText = item.bodyText;
        if (fullText.length < 700 && item.link) {
          const detail = await fetchReadableWebPage(item.link, 8000);
          if (detail.ok && detail.text.length > fullText.length) {
            fullText = detail.text;
          }
        }
        if (fullText.length >= 160) {
          candidates.push({
            title: item.title,
            url: item.link,
            publishedAt: item.publishedAt,
            text: fullText.slice(0, 26000),
          });
        }
        if (candidates.length >= maxItems) break;
      }
      if (candidates.length > 0) {
        return { candidates };
      }
    }
  }

  // Strategy 1.5: Official Sitemap discovery (e.g. GMO Research Library — 400+ newest-first articles!)
  if (src.sitemapUrl && src.sitemapPathPrefix) {
    const smRaw = await fetchRawPage(src.sitemapUrl, 10000);
    if (smRaw.ok && /<urlset/i.test(smRaw.html)) {
      const smEntries = parseSitemapArticleUrls(
        smRaw.html,
        src.sitemapPathPrefix,
        maxItems + 2
      );
      for (const entry of smEntries) {
        if (entry.publishedAt && !isWithinFreshnessWindow(entry.publishedAt, MAX_PATROL_AGE_DAYS)) {
          continue;
        }
        const article = await fetchReadableWebPage(entry.url, 8000);
        if (!article.ok) continue;
        // Extract exact day-level date from HTML wrapper ("Insights | December 17, 2026") BEFORE replacing text with PDF (which often only says "December 2026")!
        const wrapperDate =
          extractPublishedDateFromHtml(article.html) ||
          extractDeterministicDate(entry.url, article.text);
        let finalText = article.text;
        // If the article wrapper embeds a direct full-paper PDF (e.g. GMO /globalassets/articles/...pdf), parse the full PDF!
        if (article.html) {
          const embeddedPdfs = discoverLatestPdfUrls(article.html, article.finalUrl || entry.url);
          if (embeddedPdfs[0]) {
            const pdfRes = await fetchAndExtractPdfUrl(embeddedPdfs[0], 12000);
            if (pdfRes.ok && pdfRes.text.length >= 400) {
              finalText = pdfRes.text;
            }
          }
        }
        const realDate =
          wrapperDate ||
          extractDeterministicDate(entry.url, finalText) ||
          entry.publishedAt;
        if (!isWithinFreshnessWindow(realDate, MAX_PATROL_AGE_DAYS)) {
          continue;
        }
        if (finalText.length >= 300) {
          candidates.push({
            title: article.title || `${src.shortName} 研究洞察`,
            url: entry.url,
            publishedAt: realDate,
            text: finalText.slice(0, 26000),
          });
        }
        if (candidates.length >= maxItems) break;
      }
      if (candidates.length > 0) {
        return { candidates };
      }
    }
  }

  const primaryUrl = src.urls[0];
  const raw = await fetchRawPage(primaryUrl, 8000);
  if (!raw.ok) {
    return { candidates: [], reason: raw.reason || '页面访问失败' };
  }

  // Strategy 2: Latest Quarterly Letter / Commentary PDF discovery (up to maxItems PDFs, strictly within 1 quarter)
  if (src.preferPdf) {
    const pdfUrls = discoverLatestPdfUrls(raw.html, raw.finalUrl);
    for (const pdfUrl of pdfUrls.slice(0, maxItems + 3)) {
      const pdfRes = await fetchAndExtractPdfUrl(pdfUrl, 12000);
      if (pdfRes.ok && pdfRes.text.length >= 200) {
        const detDate = extractDeterministicDate(pdfUrl, pdfRes.text);
        if (detDate && !isWithinFreshnessWindow(detDate, MAX_PATROL_AGE_DAYS)) {
          // Stale historical PDF (e.g. 2020 or 2024 memo) -> skip before LLM!
          continue;
        }
        candidates.push({
          title: pdfRes.title || `${src.shortName} 最新季报 PDF`,
          url: pdfUrl,
          publishedAt: detDate || '',
          text: pdfRes.text.slice(0, 26000),
        });
      }
      if (candidates.length >= maxItems) break;
    }
    if (candidates.length > 0) {
      return { candidates };
    }
  }

  // Strategy 3: 2-Hop latest article link discovery across source hub pages (up to maxItems articles)
  const discoveredArticleUrls: string[] = [];
  const seenDiscovered = new Set<string>();
  const addDiscovered = (urls: string[]) => {
    for (const u of urls) {
      if (!seenDiscovered.has(u)) {
        seenDiscovered.add(u);
        discoveredArticleUrls.push(u);
      }
    }
  };
  addDiscovered(discoverLatestArticleUrls(raw.html, raw.finalUrl, maxItems + 3));
  // If source configures multiple fund/category insight tabs (e.g. Baillie Gifford EM + US Growth), scan the 2nd URL too
  if (src.urls.length > 1 && discoveredArticleUrls.length < maxItems + 4) {
    const secondRaw = await fetchRawPage(src.urls[1], 8000);
    if (secondRaw.ok) {
      addDiscovered(discoverLatestArticleUrls(secondRaw.html, secondRaw.finalUrl, maxItems + 2));
    }
  }

  for (const articleUrl of discoveredArticleUrls) {
    const article = await fetchReadableWebPage(articleUrl, 8000);
    if (article.ok) {
      let finalText = article.text;
      // If an article page embeds a direct PDF paper (e.g. Oakmark / GMO), parse it when richer
      if (article.html) {
        const embeddedPdfs = discoverLatestPdfUrls(article.html, article.finalUrl || articleUrl);
        if (embeddedPdfs[0] && finalText.length < 2500) {
          const pdfRes = await fetchAndExtractPdfUrl(embeddedPdfs[0], 12000);
          if (pdfRes.ok && pdfRes.text.length > finalText.length) {
            finalText = pdfRes.text;
          }
        }
      }
      if (finalText.length < 300) continue;
      const detDate =
        extractPublishedDateFromHtml(article.html) ||
        extractDeterministicDate(articleUrl, article.text) ||
        extractDeterministicDate(articleUrl, finalText);
      if (detDate && !isWithinFreshnessWindow(detDate, MAX_PATROL_AGE_DAYS)) {
        continue;
      }
      candidates.push({
        title: article.title || `${src.shortName} 最新洞察`,
        url: articleUrl,
        publishedAt: detDate || '',
        text: finalText.slice(0, 26000),
      });
    }
    if (candidates.length >= maxItems) break;
  }
  if (candidates.length > 0) {
    return { candidates };
  }

  // Strategy 4: Fallback to hub page readable text
  const { title, text } = stripHtmlToText(raw.html);
  if (looksGatedOrEmpty(text)) {
    return {
      candidates: [],
      reason: '页面包含投资者确认弹窗或需要浏览器渲染，请通过剪藏舱投喂',
    };
  }
  return {
    candidates: [
      {
        title: title || `${src.shortName} 最新公开观点`,
        url: primaryUrl,
        publishedAt: extractPublishedDateFromHtml(raw.html) || new Date().toISOString().slice(0, 10),
        text: text.slice(0, 24000),
      },
    ],
  };
};

export const patrolOpenSources = async (
  sourceIds?: string[],
  maxItemsPerSource?: number
): Promise<PatrolSourcesResponse> => {
  const store = ensureStoreLoaded();
  const targets = getReadingSources().filter((src) => {
    if (src.ingestionMode !== 'AUTO_PATROL') return false;
    if (sourceIds && sourceIds.length > 0) {
      return sourceIds.includes(src.id);
    }
    return true;
  });

  const perSourceLimit =
    maxItemsPerSource ?? (sourceIds && sourceIds.length <= 2 ? 5 : 3);

  const results: PatrolSourcesResponse['results'] = [];
  let addedCount = 0;
  let skippedGatedCount = 0;

  // Run with bounded concurrency (4)
  const queue = [...targets];
  const worker = async () => {
    while (queue.length > 0) {
      const src = queue.shift();
      if (!src) break;
      const { candidates, reason } = await fetchLatestCandidatesForSource(src, perSourceLimit);
      if (candidates.length === 0) {
        skippedGatedCount += 1;
        results.push({
          sourceId: src.id,
          sourceName: src.shortName,
          status: 'GATED_OR_MANUAL',
          detail: reason || '需手动剪藏投喂',
        });
        continue;
      }

      let sourceAdded = 0;
      let sourceUnchanged = 0;
      const addedTitles: string[] = [];

      for (const candidate of candidates) {
        const fingerprint = crypto
          .createHash('sha1')
          .update(`${src.id}:${candidate.url}:${candidate.title}`)
          .digest('hex')
          .slice(0, 10);
        const patrolId = `patrol-${src.id}-${fingerprint}`;

        if (
          store.insights.some(
            (i) => i.id === patrolId || (i.sourceId === src.id && i.url === candidate.url)
          )
        ) {
          sourceUnchanged += 1;
          continue;
        }

        const { draft } = await extractInsightViaLlm(
          src.name,
          candidate.text,
          candidate.title
        );
        if (!draft.hasSubstantiveContent) {
          continue;
        }
        // Prefer exact wrapper/feed date if available over month-15 approximations
        const verifiedDate =
          (candidate.publishedAt && !candidate.publishedAt.endsWith('-15')
            ? candidate.publishedAt
            : null) ||
          draft.publishedDate ||
          candidate.publishedAt ||
          extractDeterministicDate(candidate.url, candidate.text);
        // Strictly enforce 1-quarter recency window (~110 days) for patrolled insights
        if (!verifiedDate || !isWithinFreshnessWindow(verifiedDate, MAX_PATROL_AGE_DAYS)) {
          continue;
        }
        const nowIso = new Date().toISOString();
        const isPdf = /\.pdf(\?|$)/i.test(candidate.url);
        const newCard: ReadingInsightCard = {
          id: patrolId,
          sourceId: src.id,
          sourceName: src.name,
          sourceGroup: src.group,
          linkedCik: src.linkedCik,
          title: draft.title || candidate.title,
          authorDesk: draft.authorDesk,
          assetClass: draft.assetClass,
          conclusionPivotCn: draft.conclusionPivotCn,
          url: candidate.url,
          publishedAt: verifiedDate,
          ingestedAt: nowIso,
          inputMethod: 'PATROL',
          mediaType: isPdf ? 'PDF' : 'ARTICLE',
          isSeed: false,
          themes: draft.themes,
          mentionedTickers: draft.mentionedTickers,
          keyArguments: draft.keyArguments,
          keyRisks: draft.keyRisks,
          featuredQuotes: draft.featuredQuotes,
          rawExcerpt: candidate.text.slice(0, 280).replace(/\s+/g, ' ').trim(),
        };

        // If we now have real deep articles for this source, retire any old bare-index fallback card
        store.insights = [
          newCard,
          ...store.insights.filter(
            (existing) =>
              !(
                existing.sourceId === src.id &&
                existing.url === src.urls[0] &&
                candidate.url !== src.urls[0]
              )
          ),
        ].slice(0, 180);

        addedCount += 1;
        sourceAdded += 1;
        addedTitles.push(newCard.title);
      }

      if (sourceAdded > 0) {
        results.push({
          sourceId: src.id,
          sourceName: src.shortName,
          status: 'ADDED',
          detail: `新增 ${sourceAdded} 篇：${addedTitles.slice(0, 2).join('；')}`,
        });
      } else if (sourceUnchanged > 0) {
        results.push({
          sourceId: src.id,
          sourceName: src.shortName,
          status: 'UNCHANGED',
          detail: `最新 ${sourceUnchanged} 篇均已入库`,
        });
      } else {
        skippedGatedCount += 1;
        results.push({
          sourceId: src.id,
          sourceName: src.shortName,
          status: 'GATED_OR_MANUAL',
          detail: '页面主要为目录或合规声明，建议直接粘贴文章正文或 PDF 投喂',
        });
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(4, targets.length) }, () => worker()));

  // Once real articles are fetched, automatically retire placeholder seed examples
  if (addedCount > 0) {
    store.insights = store.insights.filter((item) => !item.isSeed);
  }

  const nowIso = new Date().toISOString();
  store.lastPatrolledAt = nowIso;
  persistStore(store);

  return {
    checkedCount: targets.length,
    addedCount,
    skippedGatedCount,
    results,
    lastPatrolledAt: nowIso,
  };
};

export const backfillFeaturedQuotesForExistingInsights = async (): Promise<{
  total: number;
  enriched: number;
}> => {
  const store = ensureStoreLoaded();
  const targets = store.insights.filter(
    (card) => !card.isSeed && (!card.featuredQuotes || card.featuredQuotes.length === 0) && card.url
  );
  let enriched = 0;

  const queue = [...targets];
  const worker = async () => {
    while (queue.length > 0) {
      const card = queue.shift();
      if (!card || !card.url) break;
      let text = '';
      if (/\.pdf(\?|$)/i.test(card.url)) {
        const pdfRes = await fetchAndExtractPdfUrl(card.url, 12000);
        if (pdfRes.ok) text = pdfRes.text;
      } else {
        const webRes = await fetchReadableWebPage(card.url, 8000);
        if (webRes.ok) text = webRes.text;
      }
      if (text.length < 200) continue;
      const { draft } = await extractInsightViaLlm(card.sourceName, text, card.title);
      if (draft.featuredQuotes.length > 0) {
        card.featuredQuotes = draft.featuredQuotes;
        if (draft.mentionedTickers.length > card.mentionedTickers.length) {
          card.mentionedTickers = draft.mentionedTickers;
        }
        enriched += 1;
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(4, targets.length) }, () => worker()));
  if (enriched > 0) {
    persistStore(store);
  }
  return { total: targets.length, enriched };
};

export const reextractStoredInsightsHighFidelity = async (
  filterSourceId?: string
): Promise<{ total: number; updated: number }> => {
  const store = ensureStoreLoaded();
  const targets = store.insights.filter((card) => {
    if (card.isSeed || !card.url) return false;
    if (card.mediaType === 'VIDEO' || card.mediaType === 'PODCAST') return false;
    if (filterSourceId && card.sourceId !== filterSourceId) return false;
    return true;
  });

  let updated = 0;
  const queue = [...targets];
  const worker = async () => {
    while (queue.length > 0) {
      const card = queue.shift();
      if (!card || !card.url) break;
      let text = '';
      let wrapperExactDate: string | null = null;

      if (/\.pdf(\?|$)/i.test(card.url)) {
        const pdfRes = await fetchAndExtractPdfUrl(card.url, 14000);
        if (pdfRes.ok) {
          text = pdfRes.text;
          wrapperExactDate = extractDeterministicDate(card.url, text);
        }
      } else {
        const webRes = await fetchReadableWebPage(card.url, 9000);
        if (webRes.ok) {
          wrapperExactDate =
            extractPublishedDateFromHtml(webRes.html) ||
            extractDeterministicDate(card.url, webRes.text);
          text = webRes.text;
          if (webRes.html) {
            const embeddedPdfs = discoverLatestPdfUrls(webRes.html, webRes.finalUrl || card.url);
            if (embeddedPdfs[0]) {
              const pdfRes = await fetchAndExtractPdfUrl(embeddedPdfs[0], 14000);
              if (pdfRes.ok && pdfRes.text.length >= 400) {
                text = pdfRes.text;
              }
            }
          }
        }
      }

      if (text.length < 250) continue;
      const { draft } = await extractInsightViaLlm(card.sourceName, text, card.title);
      if (!draft.hasSubstantiveContent) continue;

      card.title = draft.title || card.title;
      card.authorDesk = draft.authorDesk;
      card.assetClass = draft.assetClass;
      card.conclusionPivotCn = draft.conclusionPivotCn;
      card.themes = draft.themes;
      card.mentionedTickers = draft.mentionedTickers;
      card.keyArguments = draft.keyArguments;
      card.keyRisks = draft.keyRisks;
      if (draft.featuredQuotes.length > 0) {
        card.featuredQuotes = draft.featuredQuotes;
      }
      if (wrapperExactDate && !wrapperExactDate.endsWith('-15')) {
        card.publishedAt = wrapperExactDate;
      } else if (draft.publishedDate) {
        card.publishedAt = draft.publishedDate;
      }
      updated += 1;
    }
  };

  await Promise.all(Array.from({ length: Math.min(4, targets.length) }, () => worker()));
  if (updated > 0) {
    persistStore(store);
  }
  return { total: targets.length, updated };
};
