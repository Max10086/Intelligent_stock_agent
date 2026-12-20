import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import type {
  MediaChannelSource,
  MediaPatrolResponse,
  ReadingInsightCard,
} from '../../types/convictionFunnel.js';
import {
  MASTER_WATCHLIST_KEYWORDS,
  MEDIA_CHANNELS_SEED,
} from '../data/mediaSourcesSeed.js';
import {
  appendInsightCardToStore,
  extractStructuredInsightFromText,
  hasInsightIdInStore,
  isWithinFreshnessWindow,
} from './readingInsightsService.js';

const execFileAsync = promisify(execFile);

const YT_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
};

const decodeXml = (raw: string): string =>
  raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#039;/g, "'")
    .trim();

export interface YouTubeRssEntry {
  videoId: string;
  title: string;
  url: string;
  publishedAt: string;
  description: string;
}

export const extractYouTubeVideoId = (url: string): string | null => {
  const m =
    url.match(/[?&]v=([a-zA-Z0-9_-]{11})/) ||
    url.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/) ||
    url.match(/youtube\.com\/(?:shorts|live|embed)\/([a-zA-Z0-9_-]{11})/);
  return m ? m[1] : null;
};

export const isYouTubeUrl = (url: string): boolean => Boolean(extractYouTubeVideoId(url));

const parseYouTubeRss = (xml: string): YouTubeRssEntry[] => {
  const entries: YouTubeRssEntry[] = [];
  const blocks = xml.match(/<entry>[\s\S]*?<\/entry>/gi) || [];
  for (const block of blocks) {
    const vidM = block.match(/<yt:videoId>([^<]+)<\/yt:videoId>/i);
    const titleM = block.match(/<title>([\s\S]*?)<\/title>/i);
    const pubM = block.match(/<published>([^<]+)<\/published>/i);
    const descM = block.match(/<media:description>([\s\S]*?)<\/media:description>/i);
    const videoId = vidM?.[1]?.trim();
    const title = titleM ? decodeXml(titleM[1]) : '';
    if (!videoId || !title) continue;
    const publishedAt = pubM?.[1]?.slice(0, 10) || new Date().toISOString().slice(0, 10);
    const description = descM ? decodeXml(descM[1]) : '';
    entries.push({
      videoId,
      title,
      url: `https://www.youtube.com/watch?v=${videoId}`,
      publishedAt,
      description,
    });
  }
  return entries;
};

const isNonEnglishDubTitle = (title: string): boolean =>
  /\((hindi|spanish|french|german|japanese|korean|portuguese|arabic|italian)\s+version\)/i.test(
    title
  );

const matchMasterKeyword = (title: string, description: string): string | null => {
  const haystack = `${title}\n${description.slice(0, 600)}`.toLowerCase();
  for (const kw of MASTER_WATCHLIST_KEYWORDS) {
    if (haystack.includes(kw.toLowerCase())) {
      return kw;
    }
  }
  return null;
};

let ytDlpAvailable: boolean | null = null;

const tryFetchYtDlpTranscript = async (videoUrl: string): Promise<string | null> => {
  if (ytDlpAvailable === false) return null;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ta-yt-'));
  try {
    await execFileAsync(
      'yt-dlp',
      [
        '--write-auto-sub',
        '--write-sub',
        '--sub-lang',
        'en',
        '--skip-download',
        '--sub-format',
        'vtt',
        '-o',
        path.join(tmpDir, 'sub'),
        videoUrl,
      ],
      { timeout: 15000 }
    );
    ytDlpAvailable = true;
    const files = fs.readdirSync(tmpDir).filter((f) => f.endsWith('.vtt'));
    if (files.length === 0) return null;
    const vtt = fs.readFileSync(path.join(tmpDir, files[0]), 'utf8');
    const cleaned = vtt
      .replace(/^WEBVTT[\s\S]*?\n\n/, '')
      .replace(/\d{2}:\d{2}:\d{2}\.\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}\.\d{3}[^\n]*/g, '')
      .replace(/<[^>]+>/g, '')
      .replace(/\n{2,}/g, '\n')
      .trim();
    return cleaned.length >= 200 ? cleaned.slice(0, 24000) : null;
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      ytDlpAvailable = false;
    }
    return null;
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
};

export const fetchYouTubeVideoDetails = async (
  videoUrl: string
): Promise<{
  ok: boolean;
  videoId: string;
  title: string;
  channelName: string;
  publishedAt: string;
  text: string;
  reason?: string;
}> => {
  const videoId = extractYouTubeVideoId(videoUrl);
  if (!videoId) {
    return {
      ok: false,
      videoId: '',
      title: '',
      channelName: '',
      publishedAt: '',
      text: '',
      reason: '无效的 YouTube 链接',
    };
  }

  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(canonicalUrl, {
      signal: controller.signal,
      headers: YT_HEADERS,
    });
    if (!res.ok) {
      return {
        ok: false,
        videoId,
        title: '',
        channelName: '',
        publishedAt: '',
        text: '',
        reason: `YouTube HTTP ${res.status}`,
      };
    }
    const html = await res.text();
    const titleM =
      html.match(/"title":"((?:[^"\\]|\\.)+)"/) ||
      html.match(/<title>([^<]+)<\/title>/i);
    const authorM = html.match(/"author":"((?:[^"\\]|\\.)+)"/);
    const descM = html.match(/"shortDescription":"((?:[^"\\]|\\.)+)"/);
    const dateM = html.match(/"publishDate":"(\d{4}-\d{2}-\d{2})"/);

    const unescapeJson = (s: string) => {
      try {
        return JSON.parse(`"${s}"`) as string;
      } catch {
        return s.replace(/\\n/g, '\n').replace(/\\"/g, '"');
      }
    };

    const title = titleM ? unescapeJson(titleM[1]).replace(/\s*-\s*YouTube$/i, '').trim() : `YouTube ${videoId}`;
    const channelName = authorM ? unescapeJson(authorM[1]).trim() : 'YouTube 访谈';
    const description = descM ? unescapeJson(descM[1]).trim() : '';
    const publishedAt = dateM?.[1] || new Date().toISOString().slice(0, 10);

    const transcript = await tryFetchYtDlpTranscript(canonicalUrl);
    const combined = [
      `Video Title: ${title}`,
      `Channel: ${channelName}`,
      description ? `Show Notes & Chapters:\n${description}` : '',
      transcript ? `Full Transcript Excerpt:\n${transcript}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    if (combined.length < 120) {
      return {
        ok: false,
        videoId,
        title,
        channelName,
        publishedAt,
        text: '',
        reason: '该视频简介过短且未检测到字幕，建议直接粘贴采访文字稿投喂',
      };
    }

    return {
      ok: true,
      videoId,
      title,
      channelName,
      publishedAt,
      text: combined.slice(0, 26000),
    };
  } catch (error) {
    return {
      ok: false,
      videoId,
      title: '',
      channelName: '',
      publishedAt: '',
      text: '',
      reason: error instanceof Error ? error.message : '抓取 YouTube 视频信息失败',
    };
  } finally {
    clearTimeout(timer);
  }
};

export const patrolMediaChannels = async (
  channelIds?: string[]
): Promise<MediaPatrolResponse> => {
  const targets: MediaChannelSource[] = MEDIA_CHANNELS_SEED.filter((ch) => {
    if (channelIds && channelIds.length > 0) {
      return channelIds.includes(ch.id) || channelIds.includes(ch.channelId);
    }
    return true;
  });

  const results: MediaPatrolResponse['results'] = [];
  let scannedEntries = 0;
  let addedCount = 0;
  let skippedNoiseCount = 0;

  const queue = [...targets];
  const worker = async () => {
    while (queue.length > 0) {
      const ch = queue.shift();
      if (!ch) break;

      const rssUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${ch.channelId}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      let xml = '';
      try {
        const res = await fetch(rssUrl, { signal: controller.signal, headers: YT_HEADERS });
        if (!res.ok) {
          results.push({
            channelId: ch.id,
            channelName: ch.shortName,
            status: 'ERROR',
            detail: `YouTube RSS HTTP ${res.status}`,
          });
          continue;
        }
        xml = await res.text();
      } catch (err) {
        results.push({
          channelId: ch.id,
          channelName: ch.shortName,
          status: 'ERROR',
          detail: err instanceof Error ? err.message : 'RSS 访问失败',
        });
        continue;
      } finally {
        clearTimeout(timer);
      }

      const entries = parseYouTubeRss(xml);
      scannedEntries += entries.length;

      // Pick the freshest qualifying entry
      let picked: { entry: YouTubeRssEntry; matchedMaster: string | null } | null = null;
      for (const entry of entries) {
        if (!isWithinFreshnessWindow(entry.publishedAt)) {
          skippedNoiseCount += 1;
          continue;
        }
        if (isNonEnglishDubTitle(entry.title)) {
          skippedNoiseCount += 1;
          continue;
        }
        const matchedMaster = matchMasterKeyword(entry.title, entry.description);
        if (ch.filterMode === 'MASTER_WHITELIST' && !matchedMaster) {
          skippedNoiseCount += 1;
          continue;
        }
        // Require meaningful description for rich extraction
        if (entry.description.trim().length < 180) {
          skippedNoiseCount += 1;
          continue;
        }
        picked = { entry, matchedMaster };
        break;
      }

      if (!picked) {
        results.push({
          channelId: ch.id,
          channelName: ch.shortName,
          status: 'NO_MATCH',
          detail:
            ch.filterMode === 'MASTER_WHITELIST'
              ? `近期 ${entries.length} 条更新未命中大师白名单，已自动过滤噪音`
              : '暂无符合条件的新增深度期数',
        });
        continue;
      }

      const { entry, matchedMaster } = picked;
      const hash = crypto
        .createHash('sha1')
        .update(`${ch.id}:${entry.videoId}`)
        .digest('hex')
        .slice(0, 10);
      const cardId = `media-${ch.id}-${hash}`;

      if (hasInsightIdInStore(cardId)) {
        results.push({
          channelId: ch.id,
          channelName: ch.shortName,
          status: 'UNCHANGED',
          detail: `已是最新：${entry.title.slice(0, 40)}`,
        });
        continue;
      }

      const transcript = await tryFetchYtDlpTranscript(entry.url);
      const fullContent = [
        `Podcast/Video Title: ${entry.title}`,
        `Channel: ${ch.name}`,
        matchedMaster ? `Featured Master/Institution: ${matchedMaster}` : '',
        `Show Notes & Chapters:\n${entry.description}`,
        transcript ? `Transcript Excerpt:\n${transcript}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const { draft } = await extractStructuredInsightFromText(
        ch.name,
        fullContent,
        entry.title
      );
      if (!draft.hasSubstantiveContent) {
        results.push({
          channelId: ch.id,
          channelName: ch.shortName,
          status: 'NO_MATCH',
          detail: '该期节目简介缺少实质市场/公司观点，已跳过',
        });
        continue;
      }

      const nowIso = new Date().toISOString();
      const newCard: ReadingInsightCard = {
        id: cardId,
        sourceId: ch.id,
        sourceName: ch.name,
        sourceGroup: ch.sourceGroup,
        linkedCik: ch.linkedCik,
        title: draft.title || entry.title,
        authorDesk: draft.authorDesk,
        assetClass: draft.assetClass,
        conclusionPivotCn: draft.conclusionPivotCn,
        url: entry.url,
        publishedAt: entry.publishedAt,
        ingestedAt: nowIso,
        inputMethod: 'MEDIA_PATROL',
        mediaType: ch.mediaType,
        matchedMaster,
        isSeed: false,
        themes: draft.themes,
        mentionedTickers: draft.mentionedTickers,
        keyArguments: draft.keyArguments,
        keyRisks: draft.keyRisks,
        featuredQuotes: draft.featuredQuotes,
        rawExcerpt: entry.description.slice(0, 280).replace(/\s+/g, ' ').trim(),
      };

      appendInsightCardToStore(newCard);
      addedCount += 1;
      results.push({
        channelId: ch.id,
        channelName: ch.shortName,
        status: 'ADDED',
        detail: `${matchedMaster ? `[命中 ${matchedMaster}] ` : ''}${newCard.title}`,
      });
    }
  };

  await Promise.all(Array.from({ length: Math.min(4, targets.length) }, () => worker()));

  return {
    checkedChannels: targets.length,
    scannedEntries,
    addedCount,
    skippedNoiseCount,
    results,
    lastMediaPatrolledAt: new Date().toISOString(),
  };
};
