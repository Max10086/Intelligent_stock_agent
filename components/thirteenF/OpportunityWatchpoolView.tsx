import React, { useEffect, useMemo, useState } from 'react';
import type { Language } from '../../types.ts';
import type {
  InstitutionalResearchContext,
  ThirteenFSmartSignal,
  ThirteenFWatchpoolItem,
  ThirteenFWatchpoolStatus,
} from '../../types/thirteenF.ts';
import type { QuantAsymmetryAssessment } from '../../types/quantAsymmetry.ts';
import { apiFetch } from '../../utils/authenticatedFetch.ts';
import {
  formatSignedPct,
  formatUsdPrice,
  replicabilityTierMeta,
} from './replicabilityUi.tsx';

interface OpportunityWatchpoolViewProps {
  language: Language;
  items: ThirteenFWatchpoolItem[];
  signals: ThirteenFSmartSignal[];
  onRemoveItem: (ticker: string) => void;
  onUpdateItem: (
    ticker: string,
    patch: Partial<
      Pick<
        ThirteenFWatchpoolItem,
        'targetBuyPriceUsd' | 'statusTag' | 'note' | 'linkedReportId' | 'linkedReportConclusion'
      >
    >
  ) => void;
  onLookupTicker: (ticker: string) => void;
  onGoToSignals: () => void;
  onLaunchAiResearch: (context: InstitutionalResearchContext) => void;
}

type WatchpoolFilter = 'ALL' | 'STRIKE' | 'WAIT' | 'ALERT';

export const OpportunityWatchpoolView: React.FC<OpportunityWatchpoolViewProps> = ({
  language,
  items,
  signals,
  onRemoveItem,
  onUpdateItem,
  onLookupTicker,
  onGoToSignals,
  onLaunchAiResearch,
}) => {
  const [filter, setFilter] = useState<WatchpoolFilter>('ALL');
  const [selectedTicker, setSelectedTicker] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState('');
  const [draftTarget, setDraftTarget] = useState('');
  const [editingTicker, setEditingTicker] = useState<string | null>(null);
  const [asymmetryByTicker, setAsymmetryByTicker] = useState<
    Record<string, QuantAsymmetryAssessment>
  >({});

  const watchTickerKey = useMemo(
    () =>
      items
        .map((i) => i.ticker.toUpperCase())
        .sort()
        .join(','),
    [items]
  );

  useEffect(() => {
    if (!watchTickerKey) {
      setAsymmetryByTicker({});
      return;
    }
    let cancelled = false;
    apiFetch('/api/13f/asymmetry/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tickers: watchTickerKey.split(',') }),
    })
      .then(async (res) => {
        if (!res.ok) return;
        const json = (await res.json()) as {
          ok: boolean;
          data?: { items?: Record<string, QuantAsymmetryAssessment> };
        };
        if (!cancelled && json.data?.items) {
          setAsymmetryByTicker(json.data.items);
        }
      })
      .catch(() => {
        // silent fallback
      });
    return () => {
      cancelled = true;
    };
  }, [watchTickerKey]);

  const signalByTicker = useMemo(() => {
    const map = new Map<string, ThirteenFSmartSignal>();
    for (const s of signals) {
      const key = s.ticker.toUpperCase();
      if (!map.has(key) || s.type === 'EXIT_ALERT') {
        map.set(key, s);
      }
    }
    return map;
  }, [signals]);

  const enriched = useMemo(() => {
    return items.map(item => {
      const liveSignal = signalByTicker.get(item.ticker.toUpperCase()) ?? null;
      const asymmetry = asymmetryByTicker[item.ticker.toUpperCase()] ?? null;
      const currentPriceUsd =
        asymmetry?.currentPriceUsd ??
        liveSignal?.replicability.currentPriceUsd ??
        item.addedPriceUsd;
      const estCostUsd = liveSignal?.replicability.estimatedCostUsd ?? item.addedEstCostUsd;
      const repScore = liveSignal?.replicability.score ?? null;
      const repTier = liveSignal?.replicability.tier ?? 'MODERATE_PREMIUM';
      const isExitAlert = liveSignal?.type === 'EXIT_ALERT';
      const in5xStrikeZone =
        asymmetry?.status === 'READY' && (asymmetry.riskRewardRatio ?? 0) >= 5.0;

      const sinceAddedPct =
        item.addedPriceUsd && currentPriceUsd && item.addedPriceUsd > 0
          ? ((currentPriceUsd - item.addedPriceUsd) / item.addedPriceUsd) * 100
          : null;
      const priceVsCostPct =
        estCostUsd && currentPriceUsd && estCostUsd > 0
          ? ((currentPriceUsd - estCostUsd) / estCostUsd) * 100
          : null;

      const bucket: Exclude<WatchpoolFilter, 'ALL'> = isExitAlert
        ? 'ALERT'
        : in5xStrikeZone ||
            (repScore != null && repScore >= 75) ||
            (priceVsCostPct != null && priceVsCostPct <= 8 && priceVsCostPct >= -20)
          ? 'STRIKE'
          : 'WAIT';

      return {
        item,
        liveSignal,
        asymmetry,
        in5xStrikeZone,
        currentPriceUsd,
        estCostUsd,
        repScore,
        repTier,
        isExitAlert,
        sinceAddedPct,
        priceVsCostPct,
        bucket,
      };
    });
  }, [items, signalByTicker, asymmetryByTicker]);

  const filtered = useMemo(
    () => (filter === 'ALL' ? enriched : enriched.filter(e => e.bucket === filter)),
    [enriched, filter]
  );

  const active = useMemo(() => {
    if (filtered.length === 0) return null;
    if (selectedTicker) {
      const found = filtered.find(e => e.item.ticker === selectedTicker);
      if (found) return found;
    }
    return filtered[0] ?? null;
  }, [filtered, selectedTicker]);

  const syncEditor = (entry: (typeof enriched)[number]) => {
    setSelectedTicker(entry.item.ticker);
    setEditingTicker(entry.item.ticker);
    setDraftNote(entry.item.note ?? '');
    setDraftTarget(
      entry.item.targetBuyPriceUsd != null ? String(entry.item.targetBuyPriceUsd) : ''
    );
  };

  // Keep editor synced when active selection changes automatically
  if (active && editingTicker !== active.item.ticker) {
    setEditingTicker(active.item.ticker);
    setDraftNote(active.item.note ?? '');
    setDraftTarget(
      active.item.targetBuyPriceUsd != null ? String(active.item.targetBuyPriceUsd) : ''
    );
  }

  const strikeCount = enriched.filter(e => e.bucket === 'STRIKE').length;
  const waitCount = enriched.filter(e => e.bucket === 'WAIT').length;
  const alertCount = enriched.filter(e => e.bucket === 'ALERT').length;

  const statusLabel = (status: ThirteenFWatchpoolStatus): string => {
    if (language === 'cn') {
      if (status === 'TO_RESEARCH') return '待深研';
      if (status === 'WAITING_DIP') return '等回踩';
      return '持续跟踪';
    }
    if (status === 'TO_RESEARCH') return 'To Research';
    if (status === 'WAITING_DIP') return 'Waiting Dip';
    return 'Tracking';
  };

  if (items.length === 0) {
    return (
      <div className="rounded-2xl ta-surface p-12 text-center space-y-3">
        <h2 className="text-base font-semibold text-[#1D1D1F]">
          {language === 'cn' ? '你的跟投观察池还是空的' : 'Your Watchpool is Empty'}
        </h2>
        <p className="text-sm text-[#6E6E73] max-w-md mx-auto leading-relaxed">
          {language === 'cn'
            ? '在「聪明钱信号」或「个股反查」中点击「+ 观察池」，即可留存加入时的股价与机构成本快照，持续跟踪回调买点与机构撤退预警。'
            : 'Add tickers from Smart Money Signals or Ticker Lookup to track price pullbacks toward institutional cost and monitor exit alerts.'}
        </p>
        <button
          type="button"
          onClick={onGoToSignals}
          className="px-5 py-2.5 rounded-xl bg-[#0066CC] text-white text-xs font-semibold hover:bg-[#0052A3] transition-colors"
        >
          {language === 'cn' ? '去「聪明钱信号」挑选标的 →' : 'Browse Smart Money Signals →'}
        </button>
      </div>
    );
  }

  const renderCostRuler = (entry: (typeof enriched)[number]) => {
    const vals = [
      entry.estCostUsd,
      entry.currentPriceUsd,
      entry.item.addedPriceUsd,
      entry.item.targetBuyPriceUsd ?? null,
    ].filter((v): v is number => v != null && v > 0);
    if (vals.length < 2) return null;

    const minP = Math.min(...vals) * 0.93;
    const maxP = Math.max(...vals) * 1.07;
    const span = maxP - minP || 1;
    const pct = (v: number) => Math.max(4, Math.min(96, ((v - minP) / span) * 100));

    return (
      <div className="rounded-xl bg-[#F5F5F7] p-3.5 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-[#1D1D1F]">
            {language === 'cn' ? '现价 vs 机构成本位置尺' : 'Price vs Institutional Cost'}
          </span>
          <span className="font-mono font-semibold text-[#0066CC] tabular-nums">
            {language === 'cn' ? '现价' : 'Now'} {formatUsdPrice(entry.currentPriceUsd)}
          </span>
        </div>
        <div className="relative h-10 pt-5">
          <div className="h-2 rounded-full bg-slate-900/10 w-full" />
          {entry.estCostUsd != null && (
            <div
              style={{ left: `${pct(entry.estCostUsd)}%` }}
              className="absolute top-0 -translate-x-1/2 flex flex-col items-center"
            >
              <span className="text-[11px] font-mono font-semibold text-[#0E9F6E] whitespace-nowrap">
                {language === 'cn' ? '成本' : 'Cost'} {formatUsdPrice(entry.estCostUsd)}
              </span>
              <span className="w-2.5 h-2.5 rounded-full bg-[#0E9F6E] border-2 border-white mt-0.5" />
            </div>
          )}
          {entry.currentPriceUsd != null && (
            <div
              style={{ left: `${pct(entry.currentPriceUsd)}%` }}
              className="absolute top-4 -translate-x-1/2"
            >
              <span className="block w-3.5 h-3.5 rounded-full bg-[#0066CC] border-2 border-white shadow" />
            </div>
          )}
        </div>
        <div className="flex justify-between text-[11px] text-[#6E6E73] tabular-nums">
          <span>
            {language === 'cn' ? '加入时' : 'Added'} {formatUsdPrice(entry.item.addedPriceUsd)}
          </span>
          <span>
            {language === 'cn' ? '目标关注价' : 'Target'}{' '}
            {formatUsdPrice(entry.item.targetBuyPriceUsd)}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* 4-metric Watchpool Summary Strip */}
      <div className="rounded-2xl ta-surface px-5 py-4 grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div>
          <div className="text-xs text-[#6E6E73]">
            {language === 'cn' ? '观察中标的' : 'Watching Tickers'}
          </div>
          <div className="mt-1 text-2xl font-semibold text-[#1D1D1F] tabular-nums">
            {items.length}
          </div>
        </div>
        <div className="lg:border-l lg:border-slate-900/[0.07] lg:pl-4">
          <div className="text-xs text-[#6E6E73]">
            {language === 'cn' ? '已进入击球区（成本区内）' : 'In Cost Strike Zone'}
          </div>
          <div className="mt-1 text-2xl font-semibold text-[#0E9F6E] tabular-nums">
            {strikeCount}
          </div>
        </div>
        <div className="lg:border-l lg:border-slate-900/[0.07] lg:pl-4">
          <div className="text-xs text-[#6E6E73]">
            {language === 'cn' ? '等回踩观察中' : 'Waiting for Pullback'}
          </div>
          <div className="mt-1 text-2xl font-semibold text-[#1D1D1F] tabular-nums">
            {waitCount}
          </div>
        </div>
        <div className="lg:border-l lg:border-slate-900/[0.07] lg:pl-4">
          <div className="text-xs text-[#6E6E73]">
            {language === 'cn' ? '机构减仓/撤退预警' : 'Institution Exit Alerts'}
          </div>
          <div className="mt-1 text-2xl font-semibold text-[#D93025] tabular-nums">
            {alertCount}
          </div>
        </div>
      </div>

      {/* Filter pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {(
          [
            ['ALL', `${language === 'cn' ? '全部' : 'All'} ${items.length}`],
            ['STRIKE', `${language === 'cn' ? '击球区（成本区内）' : 'Strike Zone'} ${strikeCount}`],
            ['WAIT', `${language === 'cn' ? '等回踩观察' : 'Waiting Dip'} ${waitCount}`],
            ['ALERT', `${language === 'cn' ? '机构撤退预警' : 'Exit Alerts'} ${alertCount}`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors ${
              filter === key
                ? 'bg-[#1D1D1F] text-white'
                : 'bg-white text-[#6E6E73] border border-slate-900/[0.08] hover:text-[#1D1D1F]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Master-detail Watchpool */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_380px] gap-4 items-start">
        <div className="space-y-2.5 min-w-0">
          {filtered.map(entry => {
            const isSel = active?.item.ticker === entry.item.ticker;
            const repMeta = replicabilityTierMeta(entry.repTier, language);
            return (
              <div
                key={entry.item.ticker}
                onClick={() => syncEditor(entry)}
                role="button"
                tabIndex={0}
                onKeyDown={e => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    syncEditor(entry);
                  }
                }}
                className={`rounded-2xl p-4 cursor-pointer transition-all ${
                  isSel
                    ? 'bg-white border border-[#0066CC] shadow-md ring-1 ring-[#0066CC]/20'
                    : 'ta-surface hover:border-slate-900/20'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-bold font-mono text-[#1D1D1F]">
                      {entry.item.ticker}
                    </span>
                    <span className="text-sm text-[#6E6E73]">{entry.item.companyName}</span>
                    <span className="px-2 py-0.5 rounded-full text-[11px] bg-[#F5F5F7] text-[#6E6E73]">
                      {statusLabel(entry.item.statusTag)}
                    </span>
                    {entry.asymmetry?.status === 'READY' &&
                      entry.asymmetry.riskRewardRatio !== null && (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums ${
                            entry.asymmetry.riskRewardRatio >= 5
                              ? 'bg-[#E8F5EE] text-[#0E9F6E]'
                              : entry.asymmetry.riskRewardRatio >= 3
                                ? 'bg-[#FEF3C7] text-[#B45309]'
                                : 'bg-[#F5F5F7] text-[#6E6E73]'
                          }`}
                        >
                          {language === 'cn' ? '盈亏比 ' : 'R/R '}
                          {entry.asymmetry.riskRewardRatio.toFixed(1)}:1
                        </span>
                      )}
                    {entry.asymmetry?.fragility.isFragile && (
                      <span
                        title={entry.asymmetry.fragility.summaryCn}
                        className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#FDECEC] text-[#D93025]"
                      >
                        {language === 'cn' ? '⚠ 财务脆弱' : '⚠ Fragile'}
                      </span>
                    )}
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-medium tabular-nums ${
                      entry.isExitAlert ? 'bg-[#FDECEB] text-[#D93025]' : repMeta.badgeClass
                    }`}
                  >
                    {entry.isExitAlert
                      ? language === 'cn'
                        ? '机构清仓预警'
                        : 'Exit Alert'
                      : entry.repScore != null
                        ? `${language === 'cn' ? '可复制' : 'Rep'} ${entry.repScore} · ${repMeta.label}`
                        : repMeta.label}
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-[#F5F5F7] px-3 py-2 text-xs tabular-nums">
                  <div>
                    <div className="text-[11px] text-[#6E6E73]">
                      {language === 'cn' ? '加入价 → 现价' : 'Added → Now'}
                    </div>
                    <div className="font-semibold text-[#1D1D1F] mt-0.5">
                      {formatUsdPrice(entry.item.addedPriceUsd)} →{' '}
                      {formatUsdPrice(entry.currentPriceUsd)}
                      {entry.sinceAddedPct != null && (
                        <span
                          className={`ml-1 ${
                            entry.sinceAddedPct <= 0 ? 'text-[#0E9F6E]' : 'text-[#6E6E73]'
                          }`}
                        >
                          ({formatSignedPct(entry.sinceAddedPct)})
                        </span>
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#6E6E73]">
                      {language === 'cn' ? '机构估算成本' : 'Est. Cost'}
                    </div>
                    <div className="font-semibold text-[#1D1D1F] mt-0.5">
                      {formatUsdPrice(entry.estCostUsd)}{' '}
                      {entry.priceVsCostPct != null && (
                        <span className="text-[#0066CC]">
                          ({formatSignedPct(entry.priceVsCostPct)})
                        </span>
                      )}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#6E6E73]">
                      {entry.asymmetry?.strikePrice5xUsd
                        ? language === 'cn'
                          ? '5:1 击球价 / 目标价'
                          : '5:1 Strike / Target'
                        : language === 'cn'
                          ? '目标关注价'
                          : 'Target Price'}
                    </div>
                    <div className="font-semibold text-[#1D1D1F] mt-0.5">
                      {entry.asymmetry?.strikePrice5xUsd ? (
                        <>
                          <span className="text-[#0066CC]">
                            {formatUsdPrice(entry.asymmetry.strikePrice5xUsd)}
                          </span>
                          {entry.in5xStrikeZone ? (
                            <span className="ml-1 text-[#0E9F6E] text-[10.5px]">
                              {language === 'cn' ? '已达标' : 'Hit'}
                            </span>
                          ) : entry.asymmetry.distanceToStrike5xPct !== null ? (
                            <span className="ml-1 text-[#6E6E73] font-normal text-[10.5px]">
                              (差 -{entry.asymmetry.distanceToStrike5xPct.toFixed(0)}%)
                            </span>
                          ) : null}
                        </>
                      ) : (
                        formatUsdPrice(entry.item.targetBuyPriceUsd)
                      )}
                    </div>
                  </div>
                </div>

                {entry.item.trackedInstitutionNames.length > 0 && (
                  <div className="mt-2 text-xs text-[#6E6E73]">
                    {language === 'cn' ? '跟随机构：' : 'Following: '}
                    {entry.item.trackedInstitutionNames.join(' · ')}
                  </div>
                )}

                {entry.item.note && (
                  <p className="mt-1 text-xs text-[#1D1D1F] truncate">
                    {language === 'cn' ? '备忘：' : 'Note: '}
                    {entry.item.note}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {/* Right Watchpool Inspector */}
        <aside className="rounded-2xl ta-glass p-5 xl:sticky xl:top-20 space-y-4">
          {!active ? (
            <div className="py-10 text-center text-xs text-[#6E6E73]">
              {language === 'cn' ? '选择一条观察标的查看复盘面板' : 'Select an item to review'}
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-900/[0.07]">
                <div>
                  <button
                    type="button"
                    onClick={() => onLookupTicker(active.item.ticker)}
                    className="text-lg font-bold font-mono text-[#1D1D1F] hover:text-[#0066CC]"
                  >
                    {active.item.ticker}
                  </button>
                  <div className="text-xs text-[#6E6E73]">{active.item.companyName}</div>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveItem(active.item.ticker)}
                  className="text-xs text-[#6E6E73] hover:text-[#D93025] transition-colors"
                >
                  {language === 'cn' ? '移出观察池' : 'Remove'}
                </button>
              </div>

              {renderCostRuler(active)}

              {/* Status selector */}
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-[#6E6E73]">
                  {language === 'cn' ? '跟投状态' : 'Tracking Status'}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['TO_RESEARCH', 'WAITING_DIP', 'TRACKING'] as const).map(st => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => onUpdateItem(active.item.ticker, { statusTag: st })}
                      className={`py-1.5 rounded-lg text-xs font-medium transition-colors ${
                        active.item.statusTag === st
                          ? 'bg-[#EBF3FF] text-[#0066CC]'
                          : 'bg-[#F5F5F7] text-[#6E6E73] hover:text-[#1D1D1F]'
                      }`}
                    >
                      {statusLabel(st)}
                    </button>
                  ))}
                </div>
              </div>

              {/* Target price + Personal note */}
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[#6E6E73]" htmlFor="wp-target-price">
                    {language === 'cn' ? '目标关注价 (USD)' : 'Target Price (USD)'}
                  </label>
                  <input
                    id="wp-target-price"
                    type="number"
                    step="0.5"
                    value={draftTarget}
                    onChange={e => setDraftTarget(e.target.value)}
                    className="w-28 rounded-lg bg-[#F5F5F7] px-2.5 py-1.5 text-right font-mono tabular-nums text-[#1D1D1F] focus:outline-none focus:ring-2 focus:ring-[#0066CC]"
                  />
                </div>
                <div>
                  <label className="text-[#6E6E73] block mb-1" htmlFor="wp-note">
                    {language === 'cn' ? '我的跟投逻辑备忘' : 'Personal Thesis Note'}
                  </label>
                  <textarea
                    id="wp-note"
                    rows={3}
                    value={draftNote}
                    onChange={e => setDraftNote(e.target.value)}
                    placeholder={
                      language === 'cn'
                        ? '记录你的理想买点、关注催化剂或风控条件…'
                        : 'Record your entry price target, catalysts, or risk notes…'
                    }
                    className="w-full rounded-xl bg-[#F5F5F7] px-3 py-2 text-xs text-[#1D1D1F] placeholder:text-[#86868B] focus:outline-none focus:ring-2 focus:ring-[#0066CC]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const parsed = Number.parseFloat(draftTarget);
                    onUpdateItem(active.item.ticker, {
                      note: draftNote.trim(),
                      targetBuyPriceUsd: Number.isFinite(parsed) && parsed > 0 ? parsed : null,
                    });
                  }}
                  className="w-full py-2 rounded-xl bg-[#F5F5F7] text-[#1D1D1F] font-medium hover:bg-slate-200/70 transition-colors"
                >
                  {language === 'cn' ? '保存目标价与备忘' : 'Save Target & Note'}
                </button>
              </div>

              <button
                type="button"
                onClick={() =>
                  onLaunchAiResearch({
                    ticker: active.item.ticker,
                    companyName: active.item.companyName,
                    quarter: active.liveSignal?.quarter ?? '2025-Q4',
                    replicabilityScore: active.repScore,
                    estimatedCostUsd: active.estCostUsd,
                    currentPriceUsd: active.currentPriceUsd,
                    priceVsCostPct: active.priceVsCostPct,
                    holders:
                      active.liveSignal?.institutions.map(i => ({
                        institutionName: i.name,
                        action: i.action,
                        portfolioWeightPct: i.portfolioWeightPct,
                        holdingQuarters: i.holdingQuarters,
                        convictionScore: active.liveSignal?.convictionScore ?? 75,
                      })) ??
                      active.item.trackedInstitutionNames.map(name => ({
                        institutionName: name,
                        action: 'HOLD' as const,
                        portfolioWeightPct: 0,
                        holdingQuarters: 1,
                        convictionScore: 70,
                      })),
                    userNote: active.item.note || null,
                  })
                }
                className="w-full py-2.5 px-4 rounded-xl bg-[#0066CC] text-white text-xs font-semibold hover:bg-[#0052A3] transition-colors"
              >
                {language === 'cn'
                  ? '结合最新机构动向发起 AI 深研 →'
                  : 'Run AI Research w/ Latest Context →'}
              </button>
            </>
          )}
        </aside>
      </div>
    </div>
  );
};
