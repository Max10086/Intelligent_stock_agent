import React, { useEffect, useMemo, useState } from 'react';
import type { Language } from '../../types.ts';
import type {
  InsightAssetClass,
  MediaChannelSource,
  MediaPatrolResponse,
  PatrolSourcesResponse,
  ReadingInsightCard,
  ReadingSource,
  ReadingSourceGroup,
} from '../../types/convictionFunnel.ts';
import { AddReadingSourceModal } from './AddReadingSourceModal.tsx';

interface ReadingInsightsHubViewProps {
  language: Language;
  sources: ReadingSource[];
  mediaChannels?: MediaChannelSource[];
  masterWhitelist?: string[];
  insights: ReadingInsightCard[];
  lastPatrolledAt: string | null;
  loading: boolean;
  patrolling: boolean;
  patrolSummary: PatrolSourcesResponse | null;
  patrollingMedia?: boolean;
  mediaPatrolSummary?: MediaPatrolResponse | null;
  onPatrol: (sourceIds?: string[], maxItemsPerSource?: number) => void;
  onPatrolMedia?: () => void;
  onOpenIngestModal: (sourceId?: string) => void;
  onSourceCreated?: (source: ReadingSource, options: { patrolNow: boolean }) => void;
  onSourceUpdated?: (source: ReadingSource) => void;
  onDeleteCustomSource?: (sourceId: string) => void;
  onDeleteInsight: (id: string) => void;
  onLookupTicker: (ticker: string) => void;
  onOpenInstitution: (cik: string) => void;
}

type SourceFilter = 'ALL' | ReadingSourceGroup;
type MediaModeFilter = 'ALL' | 'TEXT' | 'MEDIA';

const groupLabel = (group: ReadingSourceGroup, isCn: boolean): string => {
  if (group === 'GROWTH') return isCn ? '成长与商业模式' : 'Growth';
  if (group === 'VALUE') return isCn ? '深度价值与资源' : 'Deep Value';
  if (group === 'MACRO') return isCn ? '宏观与大行框架' : 'Macro & Banks';
  return isCn ? 'Phase 2 预留' : 'Phase 2';
};

const assetClassMeta = (
  assetClass: InsightAssetClass | undefined,
  isCn: boolean
): { label: string; badgeClass: string } | null => {
  if (!assetClass) return null;
  if (assetClass === 'CREDIT') {
    return {
      label: isCn ? '固收与信用债视角' : 'Credit / Fixed Income',
      badgeClass: 'bg-[#FEF3C7] text-[#92400E] border border-[#F59E0B]/30',
    };
  }
  if (assetClass === 'EQUITY') {
    return {
      label: isCn ? '股票权益视角' : 'Equity',
      badgeClass: 'bg-[#EBF3FE] text-[#0066CC]',
    };
  }
  if (assetClass === 'COMMODITY') {
    return {
      label: isCn ? '大宗商品与硬资产' : 'Commodities',
      badgeClass: 'bg-[#E8F5EE] text-[#065F46]',
    };
  }
  if (assetClass === 'MULTI_ASSET') {
    return {
      label: isCn ? '跨资产配置' : 'Multi-Asset',
      badgeClass: 'bg-[#F5F5F7] text-[#1D1D1F] border border-[#D2D2D7]',
    };
  }
  return {
    label: isCn ? '宏观策略视角' : 'Macro Strategy',
    badgeClass: 'bg-[#F5F5F7] text-[#48484A]',
  };
};

const FAVORITE_SOURCES_STORAGE_KEY = 'trade_alpha_favorite_reading_sources_v1';
const HIDDEN_SOURCES_STORAGE_KEY = 'trade_alpha_hidden_reading_sources_v1';

const readStringArrayStorage = (key: string): string[] => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

const compareByAlpha = (a: { shortName: string }, b: { shortName: string }): number =>
  a.shortName.localeCompare(b.shortName, 'en', { sensitivity: 'base', numeric: true });

export const ReadingInsightsHubView: React.FC<ReadingInsightsHubViewProps> = ({
  language,
  sources,
  mediaChannels = [],
  masterWhitelist = [],
  insights,
  lastPatrolledAt,
  loading,
  patrolling,
  patrolSummary,
  patrollingMedia = false,
  mediaPatrolSummary = null,
  onPatrol,
  onPatrolMedia,
  onOpenIngestModal,
  onSourceCreated,
  onSourceUpdated,
  onDeleteCustomSource,
  onDeleteInsight,
  onLookupTicker,
  onOpenInstitution,
}) => {
  const isCn = language === 'cn';
  const [groupFilter, setGroupFilter] = useState<SourceFilter>('ALL');
  const [mediaFilter, setMediaFilter] = useState<MediaModeFilter>('ALL');
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);
  const [addSourceModalOpen, setAddSourceModalOpen] = useState(false);
  const [editingSource, setEditingSource] = useState<ReadingSource | null>(null);
  const [expandedQuoteCards, setExpandedQuoteCards] = useState<Record<string, boolean>>({});
  const [favoriteSourceIds, setFavoriteSourceIds] = useState<string[]>(() =>
    readStringArrayStorage(FAVORITE_SOURCES_STORAGE_KEY)
  );
  const [hiddenSourceIds, setHiddenSourceIds] = useState<string[]>(() =>
    readStringArrayStorage(HIDDEN_SOURCES_STORAGE_KEY)
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        FAVORITE_SOURCES_STORAGE_KEY,
        JSON.stringify(favoriteSourceIds)
      );
    } catch {
      // ignore storage errors
    }
  }, [favoriteSourceIds]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        HIDDEN_SOURCES_STORAGE_KEY,
        JSON.stringify(hiddenSourceIds)
      );
    } catch {
      // ignore storage errors
    }
  }, [hiddenSourceIds]);

  const favoriteSet = useMemo(() => new Set(favoriteSourceIds), [favoriteSourceIds]);
  const hiddenSet = useMemo(() => new Set(hiddenSourceIds), [hiddenSourceIds]);

  const toggleFavoriteSource = (sourceId: string) => {
    setFavoriteSourceIds((prev) =>
      prev.includes(sourceId) ? prev.filter((id) => id !== sourceId) : [...prev, sourceId]
    );
  };

  const handleRemoveSource = (sourceId: string) => {
    const targetSource = sources.find((s) => s.id === sourceId);
    setFavoriteSourceIds((prev) => prev.filter((id) => id !== sourceId));
    setSelectedSourceId((prev) => (prev === sourceId ? null : prev));
    if (targetSource?.isCustom && onDeleteCustomSource) {
      onDeleteCustomSource(sourceId);
      return;
    }
    setHiddenSourceIds((prev) => (prev.includes(sourceId) ? prev : [...prev, sourceId]));
  };

  const handleRestoreAllSources = () => {
    setHiddenSourceIds([]);
  };

  const toggleQuoteExpand = (cardId: string) => {
    setExpandedQuoteCards((prev) => ({ ...prev, [cardId]: !prev[cardId] }));
  };

  const filteredSources = useMemo(() => {
    const visible = sources.filter((s) => !hiddenSet.has(s.id));
    const base = groupFilter === 'ALL' ? visible : visible.filter((s) => s.group === groupFilter);
    return [...base].sort((a, b) => {
      const aFav = favoriteSet.has(a.id) ? 0 : 1;
      const bFav = favoriteSet.has(b.id) ? 0 : 1;
      if (aFav !== bFav) return aFav - bFav;
      return compareByAlpha(a, b);
    });
  }, [sources, groupFilter, favoriteSet, hiddenSet]);

  const sortedMediaChannels = useMemo(() => {
    return mediaChannels
      .filter((ch) => !hiddenSet.has(ch.id))
      .sort((a, b) => {
        const aFav = favoriteSet.has(a.id) ? 0 : 1;
        const bFav = favoriteSet.has(b.id) ? 0 : 1;
        if (aFav !== bFav) return aFav - bFav;
        return compareByAlpha(a, b);
      });
  }, [mediaChannels, favoriteSet, hiddenSet]);

  const selectedSource = useMemo(
    () => (selectedSourceId ? sources.find((s) => s.id === selectedSourceId) ?? null : null),
    [sources, selectedSourceId]
  );

  const selectedMediaChannel = useMemo(
    () =>
      selectedSourceId ? mediaChannels.find((ch) => ch.id === selectedSourceId) ?? null : null,
    [mediaChannels, selectedSourceId]
  );

  const filteredInsights = useMemo(() => {
    return insights.filter((card) => {
      if (hiddenSet.has(card.sourceId)) return false;
      if (selectedSourceId && card.sourceId !== selectedSourceId) return false;
      if (groupFilter !== 'ALL' && card.sourceGroup !== groupFilter) return false;
      const isMedia = card.mediaType === 'VIDEO' || card.mediaType === 'PODCAST' || card.inputMethod === 'MEDIA_PATROL';
      if (mediaFilter === 'MEDIA' && !isMedia) return false;
      if (mediaFilter === 'TEXT' && isMedia) return false;
      return true;
    });
  }, [insights, groupFilter, mediaFilter, selectedSourceId, hiddenSet]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight text-[#1D1D1F] leading-tight">
            {isCn ? '大师思想库与信源中心' : 'Institutional Commentary Hub'}
          </h1>
          <p className="text-[13px] text-[#6E6E73] mt-1">
            {isCn
              ? `内置 readinglist.txt ${sources.length} 项权威投研信源 · 与 SEC 13F 实时联动实现「言行合一」交叉印证`
              : `${sources.length} curated institutional sources linked to SEC 13F for words-vs-action checks.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onPatrol()}
            disabled={patrolling}
            className="inline-flex items-center gap-1.5 rounded-full bg-white hover:bg-[#F5F5F7] text-[#1D1D1F] border border-[#D2D2D7] px-3.5 py-2 text-[13px] font-medium transition-colors disabled:opacity-50"
          >
            <svg
              className={`w-3.5 h-3.5 ${patrolling ? 'animate-spin' : ''}`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
              <path d="M21 3v5h-5" />
            </svg>
            <span>
              {patrolling
                ? isCn
                  ? '巡检文章/PDF中...'
                  : 'Patrolling...'
                : isCn
                ? '巡检文章/PDF'
                : 'Patrol Letters'}
            </span>
          </button>

          {onPatrolMedia && (
            <button
              type="button"
              onClick={onPatrolMedia}
              disabled={patrollingMedia}
              className="inline-flex items-center gap-1.5 rounded-full bg-white hover:bg-[#F5F5F7] text-[#1D1D1F] border border-[#D2D2D7] px-3.5 py-2 text-[13px] font-medium transition-colors disabled:opacity-50"
            >
              <svg
                className={`w-3.5 h-3.5 text-[#0066CC] ${patrollingMedia ? 'animate-spin' : ''}`}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polygon points="5 3 19 12 5 21 5 3" />
              </svg>
              <span>
                {patrollingMedia
                  ? isCn
                    ? '巡检访谈/播客中...'
                    : 'Patrolling Media...'
                  : isCn
                  ? '巡检大师访谈'
                  : 'Patrol Podcasts'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onOpenIngestModal(selectedSource?.id)}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#0066CC] hover:bg-[#0055B3] text-white px-4 py-2 text-[13px] font-medium shadow-sm transition-colors"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M12 5v14M5 12h14" />
            </svg>
            <span>{isCn ? '10 秒投喂 / YouTube' : 'Ingest / YouTube'}</span>
          </button>
        </div>
      </div>

      {/* Patrol Result Banner */}
      {patrolSummary && (
        <div className="rounded-xl bg-[#EBF3FE] border border-[#0066CC]/25 px-4 py-3 text-[12px] text-[#004999] flex flex-wrap items-center justify-between gap-2">
          <span>
            {isCn
              ? `本次共巡检 ${patrolSummary.checkedCount} 个开放信源：新提炼 ${patrolSummary.addedCount} 篇观点，${patrolSummary.skippedGatedCount} 个站点需通过剪藏舱手动投喂。`
              : `Patrolled ${patrolSummary.checkedCount} sources: ${patrolSummary.addedCount} added, ${patrolSummary.skippedGatedCount} gated/manual.`}
          </span>
          {lastPatrolledAt && (
            <span className="text-[11px] text-[#6E6E73] tabular-nums">
              {new Date(lastPatrolledAt).toLocaleString()}
            </span>
          )}
        </div>
      )}

      {mediaPatrolSummary && (
        <div className="rounded-xl bg-[#E8F5EE] border border-[#0E9F6E]/25 px-4 py-3 text-[12px] text-[#065F46] flex flex-wrap items-center justify-between gap-2">
          <span>
            {isCn
              ? `本次共巡检 ${mediaPatrolSummary.checkedChannels} 个播客/访谈频道（扫描 ${mediaPatrolSummary.scannedEntries} 条视频，自动过滤 ${mediaPatrolSummary.skippedNoiseCount} 条非白名单噪音）：新提炼 ${mediaPatrolSummary.addedCount} 期大师洞见。`
              : `Patrolled ${mediaPatrolSummary.checkedChannels} channels (${mediaPatrolSummary.scannedEntries} entries, ${mediaPatrolSummary.skippedNoiseCount} filtered): ${mediaPatrolSummary.addedCount} added.`}
          </span>
          <span className="text-[11px] text-[#065F46]/80 tabular-nums">
            {new Date(mediaPatrolSummary.lastMediaPatrolledAt).toLocaleString()}
          </span>
        </div>
      )}

      {/* Group Filter Pills + Media Mode Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'ALL', cn: `全部信源 (${sources.length + mediaChannels.length})`, en: `All (${sources.length + mediaChannels.length})` },
              { id: 'GROWTH', cn: '成长买方书信', en: 'Growth Letters' },
              { id: 'VALUE', cn: '深度价值与资源', en: 'Deep Value' },
              { id: 'MACRO', cn: '宏观与大行', en: 'Macro & Banks' },
              { id: 'PHASE2_RESERVED', cn: 'Phase 2 数据预留', en: 'Phase 2 Data' },
            ] as Array<{ id: SourceFilter; cn: string; en: string }>
          ).map((tab) => {
            const active = groupFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setGroupFilter(tab.id);
                  setSelectedSourceId(null);
                }}
                className={`px-3.5 py-1.5 rounded-full text-[12px] font-medium transition-colors ${
                  active
                    ? 'bg-[#1D1D1F] text-white'
                    : 'bg-white text-[#1D1D1F] border border-[#D2D2D7] hover:bg-[#F5F5F7]'
                }`}
              >
                {isCn ? tab.cn : tab.en}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1 bg-[#E8E8ED]/80 p-1 rounded-full">
          {(
            [
              { id: 'ALL', cn: '全部形态', en: 'All Media' },
              { id: 'TEXT', cn: '文章与季报', en: 'Letters' },
              { id: 'MEDIA', cn: '访谈与播客', en: 'Podcasts & Video' },
            ] as Array<{ id: MediaModeFilter; cn: string; en: string }>
          ).map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => {
                setMediaFilter(mode.id);
                setSelectedSourceId(null);
              }}
              className={`px-3 py-1 rounded-full text-[12px] font-medium transition-all ${
                mediaFilter === mode.id
                  ? 'bg-white text-[#1D1D1F] shadow-sm'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              {isCn ? mode.cn : mode.en}
            </button>
          ))}
        </div>
      </div>

      {/* Main Split: Left Source Registry (340px) + Right Insight Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-[340px_minmax(0,1fr)] gap-4 items-start">
        {/* Left: Reading Sources Directory */}
        <aside className="rounded-2xl ta-surface border border-[#E5E5EA] p-3.5 space-y-2 max-h-[72vh] overflow-y-auto">
          <div className="flex items-center justify-between px-1 pb-1 gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[12px] font-semibold text-[#1D1D1F]">
                {isCn ? '机构列表' : 'Institutions'}
              </span>
              {favoriteSourceIds.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-[#FEF3C7] text-[#B45309] tabular-nums">
                  {isCn ? `已收藏 ${favoriteSourceIds.length}` : `${favoriteSourceIds.length} pinned`}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setEditingSource(null);
                  setAddSourceModalOpen(true);
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#EBF3FE] text-[#0066CC] hover:bg-[#DCEBFE] transition-colors"
                title={isCn ? '新增关注机构' : 'Add institution'}
              >
                <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                  <path d="M12 5v14M5 12h14" />
                </svg>
                <span>{isCn ? '新增' : 'Add'}</span>
              </button>
              {hiddenSourceIds.length > 0 && (
                <button
                  type="button"
                  onClick={handleRestoreAllSources}
                  className="text-[11px] font-medium text-[#6E6E73] hover:text-[#0066CC] hover:underline"
                  title={isCn ? '恢复已删除的机构' : 'Restore removed institutions'}
                >
                  {isCn ? `恢复 (${hiddenSourceIds.length})` : `Restore (${hiddenSourceIds.length})`}
                </button>
              )}
              {selectedSourceId && (
                <button
                  type="button"
                  onClick={() => setSelectedSourceId(null)}
                  className="text-[11px] font-medium text-[#0066CC] hover:underline"
                >
                  {isCn ? '显示全部' : 'Clear'}
                </button>
              )}
            </div>
          </div>

          {filteredSources.map((src) => {
            const active = selectedSourceId === src.id;
            const isFav = favoriteSet.has(src.id);
            const count = insights.filter((i) => i.sourceId === src.id).length;
            return (
              <div
                key={src.id}
                onClick={() => setSelectedSourceId(active ? null : src.id)}
                className={`rounded-xl p-3 cursor-pointer border transition-all ${
                  active
                    ? 'bg-[#EBF3FE]/70 border-[#0066CC]'
                    : isFav
                    ? 'bg-[#FFFDF5] border-[#F59E0B]/35 hover:border-[#F59E0B]/70'
                    : 'bg-white border-[#E5E5EA] hover:border-[#C7C7CC]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleFavoriteSource(src.id);
                      }}
                      className={`shrink-0 p-0.5 rounded transition-colors ${
                        isFav
                          ? 'text-[#F59E0B] hover:text-[#D97706]'
                          : 'text-[#C7C7CC] hover:text-[#F59E0B]'
                      }`}
                      title={
                        isFav
                          ? isCn
                            ? '取消收藏置顶'
                            : 'Unpin favorite'
                          : isCn
                          ? '收藏并置顶'
                          : 'Pin to top'
                      }
                      aria-label={isFav ? 'Unfavorite' : 'Favorite'}
                    >
                      <svg
                        className="w-3.5 h-3.5"
                        viewBox="0 0 24 24"
                        fill={isFav ? 'currentColor' : 'none'}
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                      </svg>
                    </button>
                    <span className="text-[13px] font-semibold text-[#1D1D1F] truncate">
                      {src.shortName}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {src.isCustom && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#EBF3FE] text-[#0066CC]">
                        {isCn ? '自建' : 'Custom'}
                      </span>
                    )}
                    {src.linkedCik && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenInstitution(src.linkedCik!);
                        }}
                        className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#E8F5EE] text-[#0E9F6E] hover:bg-[#0E9F6E] hover:text-white transition-colors"
                        title={isCn ? '查看该机构 13F 持仓' : 'View 13F Holdings'}
                      >
                        13F
                      </button>
                    )}
                    {count > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-[#F5F5F7] text-[#1D1D1F] tabular-nums">
                        {count}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingSource(src);
                        setAddSourceModalOpen(true);
                      }}
                      className="p-0.5 rounded text-[#C7C7CC] hover:text-[#0066CC] transition-colors"
                      title={isCn ? '编辑机构信息' : 'Edit institution'}
                      aria-label={isCn ? `编辑 ${src.shortName}` : `Edit ${src.shortName}`}
                    >
                      <svg
                        className="w-3.5 h-3.5"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M12 20h9" />
                        <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRemoveSource(src.id);
                      }}
                      className="p-0.5 rounded text-[#C7C7CC] hover:text-[#D93025] transition-colors"
                      title={isCn ? '从机构列表移除' : 'Remove institution'}
                      aria-label={isCn ? `删除 ${src.shortName}` : `Remove ${src.shortName}`}
                    >
                      <svg
                        className="w-3.5 h-3.5"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M18 6 6 18M6 6l12 12" />
                      </svg>
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-[#6E6E73] mt-1 line-clamp-2 leading-relaxed">
                  {isCn ? src.descriptionCn : src.descriptionEn}
                </p>
                <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-[#86868B] truncate">{src.focusStyleCn}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    {src.ingestionMode === 'AUTO_PATROL' && (
                      <button
                        type="button"
                        disabled={patrolling}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedSourceId(src.id);
                          onPatrol([src.id], 5);
                        }}
                        className="text-[#0E9F6E] hover:underline font-medium disabled:opacity-50"
                        title={isCn ? '深度抓取该机构最新 5 篇文章/季报' : 'Fetch latest 5 articles'}
                      >
                        {isCn ? '抓最新5篇' : 'Fetch 5'}
                      </button>
                    )}
                    <a
                      href={src.urls[0]}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="text-[#0066CC] hover:underline font-medium"
                    >
                      {isCn ? '官网 ↗' : 'Visit ↗'}
                    </a>
                  </div>
                </div>
              </div>
            );
          })}
          {/* Media Channels Section in Left Directory */}
          {mediaChannels.length > 0 && mediaFilter !== 'TEXT' && (
            <div className="pt-2 mt-2 border-t border-[#E5E5EA] space-y-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-semibold text-[#6E6E73]">
                  {isCn
                    ? `大师访谈与播客频道 (${mediaChannels.length})`
                    : `Podcast & Interview Channels (${mediaChannels.length})`}
                </span>
                {masterWhitelist.length > 0 && (
                  <span
                    title={masterWhitelist.join(' / ')}
                    className="text-[10px] text-[#0066CC] cursor-help"
                  >
                    {isCn ? `白名单 ${masterWhitelist.length} 人` : `${masterWhitelist.length} Masters`}
                  </span>
                )}
              </div>
              {sortedMediaChannels.map((ch) => {
                const active = selectedSourceId === ch.id;
                const isFav = favoriteSet.has(ch.id);
                const count = insights.filter((i) => i.sourceId === ch.id).length;
                return (
                  <div
                    key={ch.id}
                    onClick={() => setSelectedSourceId(active ? null : ch.id)}
                    className={`rounded-xl p-3 cursor-pointer border transition-all ${
                      active
                        ? 'bg-[#EBF3FE]/70 border-[#0066CC]'
                        : isFav
                        ? 'bg-[#FFFDF5] border-[#F59E0B]/35 hover:border-[#F59E0B]/70'
                        : 'bg-white border-[#E5E5EA] hover:border-[#C7C7CC]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleFavoriteSource(ch.id);
                          }}
                          className={`shrink-0 p-0.5 rounded transition-colors ${
                            isFav
                              ? 'text-[#F59E0B] hover:text-[#D97706]'
                              : 'text-[#C7C7CC] hover:text-[#F59E0B]'
                          }`}
                          title={
                            isFav
                              ? isCn
                                ? '取消收藏置顶'
                                : 'Unpin favorite'
                              : isCn
                              ? '收藏并置顶'
                              : 'Pin to top'
                          }
                          aria-label={isFav ? 'Unfavorite' : 'Favorite'}
                        >
                          <svg
                            className="w-3.5 h-3.5"
                            viewBox="0 0 24 24"
                            fill={isFav ? 'currentColor' : 'none'}
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                          </svg>
                        </button>
                        <span className="text-[13px] font-semibold text-[#1D1D1F] truncate">
                          {ch.shortName}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                            ch.filterMode === 'MASTER_WHITELIST'
                              ? 'bg-[#FEF3C7] text-[#B45309]'
                              : 'bg-[#EBF3FE] text-[#0066CC]'
                          }`}
                        >
                          {ch.filterMode === 'MASTER_WHITELIST'
                            ? isCn
                              ? '白名单'
                              : 'Whitelist'
                            : ch.mediaType === 'PODCAST'
                            ? isCn
                              ? '播客'
                              : 'Podcast'
                            : isCn
                            ? '视频'
                            : 'Video'}
                        </span>
                        {count > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-[#F5F5F7] text-[#1D1D1F] tabular-nums">
                            {count}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRemoveSource(ch.id);
                          }}
                          className="p-0.5 rounded text-[#C7C7CC] hover:text-[#D93025] transition-colors"
                          title={isCn ? '从频道列表移除' : 'Remove channel'}
                          aria-label={isCn ? `删除 ${ch.shortName}` : `Remove ${ch.shortName}`}
                        >
                          <svg
                            className="w-3.5 h-3.5"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M18 6 6 18M6 6l12 12" />
                          </svg>
                        </button>
                      </div>
                    </div>
                    <p className="text-[11px] text-[#6E6E73] mt-1 line-clamp-2 leading-relaxed">
                      {ch.descriptionCn}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </aside>

        {/* Right: Structured Reading Insight Cards */}
        <div className="space-y-3">
          {(selectedSource || selectedMediaChannel) && (
            <div className="rounded-2xl bg-white border border-[#E5E5EA] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 shadow-[0_1px_4px_rgba(0,0,0,0.03)]">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[16px] font-semibold text-[#1D1D1F] truncate">
                    {selectedSource ? selectedSource.name : selectedMediaChannel?.name}
                  </h2>
                  {selectedSource?.linkedCik && (
                    <button
                      type="button"
                      onClick={() => onOpenInstitution(selectedSource.linkedCik!)}
                      className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#E8F5EE] text-[#0E9F6E] hover:bg-[#D1EFE0] transition-colors"
                    >
                      {isCn ? '13F 已绑定 ↗' : '13F Linked ↗'}
                    </button>
                  )}
                  {(selectedSource?.urls?.[0] || selectedMediaChannel?.channelUrl) && (
                    <a
                      href={selectedSource?.urls?.[0] || selectedMediaChannel?.channelUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[12px] text-[#6E6E73] hover:text-[#0066CC]"
                    >
                      {isCn ? '主页 ↗' : 'Site ↗'}
                    </a>
                  )}
                </div>
                <p className="text-[12px] text-[#6E6E73] mt-0.5 line-clamp-1">
                  {selectedSource
                    ? selectedSource.descriptionCn
                    : selectedMediaChannel?.descriptionCn}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {selectedSource && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSource(selectedSource);
                      setAddSourceModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-full bg-white hover:bg-[#F5F5F7] text-[#1D1D1F] border border-[#D2D2D7] px-3 py-1.5 text-[12px] font-medium transition-colors"
                  >
                    <svg
                      className="w-3.5 h-3.5 text-[#6E6E73]"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M12 20h9" />
                      <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                    </svg>
                    <span>{isCn ? '编辑' : 'Edit'}</span>
                  </button>
                )}

                {selectedSource && selectedSource.ingestionMode === 'AUTO_PATROL' && (
                  <button
                    type="button"
                    onClick={() => onPatrol([selectedSource.id], 5)}
                    disabled={patrolling}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white hover:bg-[#F5F5F7] text-[#1D1D1F] border border-[#D2D2D7] px-3 py-1.5 text-[12px] font-medium transition-colors disabled:opacity-50"
                  >
                    <svg
                      className={`w-3.5 h-3.5 ${patrolling ? 'animate-spin' : ''}`}
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
                      <path d="M21 3v5h-5" />
                    </svg>
                    <span>{isCn ? '刷新该机构' : 'Refresh'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onOpenIngestModal(selectedSource?.id)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#0066CC] hover:bg-[#0055B3] text-white px-3.5 py-1.5 text-[12px] font-medium shadow-sm transition-colors"
                >
                  <svg
                    className="w-3.5 h-3.5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                  >
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                  <span>{isCn ? '10 秒投喂 / YouTube' : 'Ingest / YouTube'}</span>
                </button>
              </div>
            </div>
          )}

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-44 rounded-2xl bg-white border border-[#E5E5EA] animate-pulse" />
              ))}
            </div>
          ) : filteredInsights.length === 0 ? (
            <div className="rounded-2xl ta-surface border border-[#E5E5EA] p-10 text-center">
              <p className="text-[14px] font-medium text-[#1D1D1F]">
                {isCn ? '该筛选下暂无结构化观点卡' : 'No insight cards for this filter yet'}
              </p>
              <p className="text-[12px] text-[#6E6E73] mt-1">
                {isCn
                  ? '点击下方「10 秒投喂 / YouTube」粘贴文章、URL、YouTube 链接或上传 PDF，即可自动提取并联动 13F 信号。'
                  : 'Use the 10-second Drop Box to ingest articles, URLs, YouTube links, or PDFs.'}
              </p>
              <div className="mt-4">
                <button
                  type="button"
                  onClick={() => onOpenIngestModal(selectedSource?.id)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#0066CC] hover:bg-[#0055B3] text-white px-4 py-2 text-[13px] font-medium shadow-sm transition-colors"
                >
                  <svg
                    className="w-3.5 h-3.5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                  >
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                  <span>
                    {selectedSource
                      ? isCn
                        ? `向 ${selectedSource.shortName} 投喂 / YouTube`
                        : `Ingest for ${selectedSource.shortName}`
                      : isCn
                      ? '10 秒投喂 / YouTube'
                      : 'Ingest / YouTube'}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            filteredInsights.map((card) => (
              <article
                key={card.id}
                className="rounded-2xl bg-white border border-[#E5E5EA] p-5 space-y-3 shadow-[0_1px_4px_rgba(0,0,0,0.03)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[12px]">
                      <span className="font-semibold text-[#0066CC]">{card.sourceName}</span>
                      <span className="text-[#D2D2D7]">·</span>
                      <span className="text-[#6E6E73] tabular-nums">{card.publishedAt}</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#F5F5F7] text-[#6E6E73]">
                        {groupLabel(card.sourceGroup, isCn)}
                      </span>
                      {(() => {
                        const ac = assetClassMeta(card.assetClass, isCn);
                        return ac ? (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${ac.badgeClass}`}
                          >
                            {ac.label}
                          </span>
                        ) : null;
                      })()}
                      {(card.mediaType === 'PODCAST' || card.mediaType === 'VIDEO') && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#EBF3FE] text-[#0066CC]">
                          {card.mediaType === 'PODCAST'
                            ? isCn
                              ? '播客访谈'
                              : 'Podcast'
                            : isCn
                            ? '视频访谈'
                            : 'Video'}
                        </span>
                      )}
                      {card.matchedMaster && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#E8F5EE] text-[#0E9F6E]">
                          {isCn ? `命中大师：${card.matchedMaster}` : `Master: ${card.matchedMaster}`}
                        </span>
                      )}
                      {card.isSeed && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#FEF3C7] text-[#B45309]">
                          {isCn ? '示例种子 · 可删除' : 'Seed Example'}
                        </span>
                      )}
                    </div>
                    <h3 className="text-[16px] font-semibold text-[#1D1D1F] mt-1 leading-snug">
                      {card.title}
                    </h3>
                    {card.authorDesk && (
                      <div className="text-[11.5px] text-[#6E6E73] mt-0.5">
                        {isCn ? '署名团队：' : 'Author / Desk: '}
                        <span className="font-medium text-[#48484A]">{card.authorDesk}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {card.url && (
                      <a
                        href={card.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[12px] text-[#6E6E73] hover:text-[#0066CC]"
                      >
                        {isCn ? '原文 ↗' : 'Source ↗'}
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => onDeleteInsight(card.id)}
                      className="text-[12px] text-[#86868B] hover:text-[#D93025]"
                      title={isCn ? '删除该观点卡' : 'Delete card'}
                    >
                      {isCn ? '删除' : 'Delete'}
                    </button>
                  </div>
                </div>

                {/* Themes */}
                {card.themes.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {card.themes.map((theme) => (
                      <span
                        key={theme}
                        className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#EBF3FE] text-[#0066CC]"
                      >
                        {theme}
                      </span>
                    ))}
                  </div>
                )}

                {/* Mentioned Tickers */}
                {card.mentionedTickers.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {card.mentionedTickers.map((m) => (
                      <button
                        key={m.ticker}
                        type="button"
                        onClick={() => onLookupTicker(m.ticker)}
                        className="text-left rounded-xl bg-[#F5F5F7] hover:bg-[#EBEBF0] p-2.5 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-semibold text-[#1D1D1F]">
                            {m.ticker}
                            {m.companyName ? (
                              <span className="font-normal text-[#6E6E73] ml-1.5 text-[12px]">
                                {m.companyName}
                              </span>
                            ) : null}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                              m.mentionRole === 'MODEL_EXAMPLE'
                                ? 'bg-[#EBF3FE] text-[#0066CC]'
                                : m.targetAsset === 'BOND_CREDIT'
                                ? 'bg-[#FEF3C7] text-[#92400E]'
                                : m.stance === 'BULLISH'
                                ? 'bg-[#E8F5EE] text-[#0E9F6E]'
                                : m.stance === 'CAUTIOUS'
                                ? 'bg-[#FEF3C7] text-[#B45309]'
                                : 'bg-white text-[#6E6E73]'
                            }`}
                          >
                            {m.mentionRole === 'MODEL_EXAMPLE'
                              ? isCn
                                ? '模型/图表示例'
                                : 'Model Example'
                              : m.targetAsset === 'BOND_CREDIT'
                              ? isCn
                                ? `信用债 · ${
                                    m.stance === 'BULLISH'
                                      ? '偏多'
                                      : m.stance === 'CAUTIOUS'
                                      ? '审慎'
                                      : '中性'
                                  }`
                                : `Credit · ${m.stance}`
                              : m.stance === 'BULLISH'
                              ? isCn
                                ? '股票看多'
                                : 'Bullish'
                              : m.stance === 'CAUTIOUS'
                              ? isCn
                                ? '股票谨慎'
                                : 'Cautious'
                              : isCn
                              ? '中性观察'
                              : 'Neutral'}
                          </span>
                        </div>
                        <p className="text-[12px] text-[#48484A] mt-1 leading-relaxed">
                          {m.thesisCn}
                        </p>
                      </button>
                    ))}
                  </div>
                )}

                {/* Key Arguments */}
                {card.keyArguments.length > 0 && (
                  <ul className="space-y-1 text-[12px] text-[#48484A] list-disc pl-4">
                    {card.keyArguments.map((arg, idx) => (
                      <li key={idx} className="leading-relaxed">
                        {arg}
                      </li>
                    ))}
                  </ul>
                )}

                {/* Closing Pivot / Nuance Callout */}
                {card.conclusionPivotCn && (
                  <div className="rounded-xl bg-[#F5F5F7] border border-[#E5E5EA] px-3.5 py-2.5 text-[12px] text-[#1D1D1F] leading-relaxed">
                    <span className="font-semibold text-[#0066CC] mr-1.5">
                      {isCn ? '策略落点与边际转向：' : 'Positioning Pivot: '}
                    </span>
                    <span>{card.conclusionPivotCn}</span>
                  </div>
                )}

                {/* Featured Bilingual Quotes (Original Excerpt + Chinese Translation) */}
                {card.featuredQuotes && card.featuredQuotes.length > 0 && (
                  <div className="pt-3 border-t border-[#F0F0F5] space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold text-[#1D1D1F] inline-flex items-center gap-1.5">
                        <svg
                          className="w-3.5 h-3.5 text-[#0066CC]"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1z" />
                          <path d="M15 21c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v3c0 1 0 1 1 1z" />
                        </svg>
                        <span>
                          {isCn
                            ? `核心观点原文与中文精译 (${card.featuredQuotes.length})`
                            : `Key Verbatim Excerpts (${card.featuredQuotes.length})`}
                        </span>
                      </span>
                      {card.featuredQuotes.length > 1 && (
                        <button
                          type="button"
                          onClick={() => toggleQuoteExpand(card.id)}
                          className="text-[11px] font-medium text-[#0066CC] hover:underline"
                        >
                          {expandedQuoteCards[card.id]
                            ? isCn
                              ? '收起其余摘录'
                              : 'Show less'
                            : isCn
                            ? `展开全部 ${card.featuredQuotes.length} 段`
                            : `Show all ${card.featuredQuotes.length}`}
                        </button>
                      )}
                    </div>

                    <div className="space-y-2.5">
                      {(expandedQuoteCards[card.id]
                        ? card.featuredQuotes
                        : card.featuredQuotes.slice(0, 1)
                      ).map((quote, qIdx) => (
                        <div
                          key={qIdx}
                          className="rounded-xl bg-[#F5F5F7]/75 border border-[#E5E5EA] p-3.5 space-y-2"
                        >
                          <div className="text-[11px] font-semibold text-[#0066CC]">
                            {quote.topicCn}
                          </div>
                          <blockquote className="pl-3 border-l-2 border-[#0066CC]/45 text-[12px] text-[#48484A] italic leading-relaxed font-serif">
                            “{quote.originalQuote}”
                          </blockquote>
                          <p className="text-[12.5px] text-[#1D1D1F] leading-relaxed">
                            {quote.translationCn}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </article>
            ))
          )}
        </div>
      </div>

      <AddReadingSourceModal
        open={addSourceModalOpen}
        language={language}
        editingSource={editingSource}
        onClose={() => {
          setAddSourceModalOpen(false);
          setEditingSource(null);
        }}
        onCreated={(source, options) => {
          if (groupFilter !== 'ALL' && groupFilter !== source.group) {
            setGroupFilter('ALL');
          }
          setMediaFilter('ALL');
          setSelectedSourceId(source.id);
          onSourceCreated?.(source, options);
        }}
        onUpdated={(source) => {
          onSourceUpdated?.(source);
        }}
      />
    </div>
  );
};
