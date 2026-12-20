import type {
  ConvictionDossier,
  ConvictionFunnelResponse,
  DossierCommentaryRef,
  DossierResearchReportRef,
  ReadingInsightCard,
  ThemeCluster,
  WordActionAlignment,
} from '../../types/convictionFunnel.js';
import type {
  ThirteenFQuarterId,
  ThirteenFSmartSignal,
} from '../../types/thirteenF.js';
import { prisma, withPrismaRetry } from '../db.js';
import { getSmartMoneySignals } from './thirteenFSignalService.js';
import { getStoredInsights } from './readingInsightsService.js';
import { assessTickersQuantAsymmetryBatch } from './quantAsymmetryService.js';

const TOP_FUNNEL_LIMIT = 20;

const normalizeTicker = (value: string): string =>
  value.trim().toUpperCase().replace(/[^A-Z0-9.-]/g, '');

const SECTOR_THEME_KEYWORDS: Array<{
  themePattern: RegExp;
  sectorOrNamePattern: RegExp;
}> = [
  {
    themePattern: /(ai|算力|电力|基础设施)/i,
    sectorOrNamePattern: /(tech|semi|software|cloud|power|utilit|nvidia|microsoft|meta|amazon|alphabet|tsm|broadcom|oracle|arista|vertiv|eaton)/i,
  },
  {
    themePattern: /(电商|新兴市场|履约|消费)/i,
    sectorOrNamePattern: /(consumer|retail|commerce|mercado|coupang|sea|alibaba|pdd|amazon|uber|netflix)/i,
  },
  {
    themePattern: /(大宗|资源|硬资产|铜|铀|能源)/i,
    sectorOrNamePattern: /(energy|material|mining|metal|oil|gas|copper|uranium|land|texas pacific|freeport|cameco|exxon|chevron)/i,
  },
];

const parseResearchSummary = (
  rawSummary: string | null
): {
  conclusion: string | null;
  rating: string | null;
  summarySnippet: string | null;
  isBullish: boolean;
} => {
  if (!rawSummary) {
    return { conclusion: null, rating: null, summarySnippet: null, isBullish: true };
  }
  try {
    const obj = JSON.parse(rawSummary) as Record<string, unknown>;
    const rating =
      String(
        obj.rating ||
          obj.recommendation ||
          obj.verdict ||
          obj.conclusionLabel ||
          ''
      ).trim() || null;
    const conclusion =
      String(
        obj.oneLineConclusion ||
          obj.headline ||
          obj.conclusion ||
          obj.summary ||
          ''
      ).trim() || null;
    const combined = `${rating || ''} ${conclusion || ''}`.toLowerCase();
    const isBearish = /(sell|avoid|underperform|bearish|short|卖出|回避|减持|看空)/.test(
      combined
    );
    return {
      conclusion: conclusion ? conclusion.slice(0, 140) : null,
      rating,
      summarySnippet: conclusion ? conclusion.slice(0, 110) : null,
      isBullish: !isBearish,
    };
  } catch {
    return { conclusion: null, rating: null, summarySnippet: null, isBullish: true };
  }
};

const loadUserResearchMap = async (
  userId?: string
): Promise<Map<string, DossierResearchReportRef>> => {
  const map = new Map<string, DossierResearchReportRef>();
  try {
    const rows = await withPrismaRetry(() =>
      prisma.analysisJob.findMany({
        where: {
          status: 'COMPLETED',
          ...(userId ? { OR: [{ userId }, { userId: null }] } : {}),
        },
        orderBy: { completedAt: 'desc' },
        take: 150,
        select: {
          id: true,
          ticker: true,
          completedAt: true,
          listSummary: true,
        },
      })
    );

    for (const row of rows) {
      const sym = normalizeTicker(row.ticker || '');
      if (!sym || map.has(sym)) continue;
      const parsed = parseResearchSummary(row.listSummary);
      map.set(sym, {
        jobId: row.id,
        completedAt: (row.completedAt || new Date()).toISOString(),
        conclusion: parsed.conclusion,
        rating: parsed.rating,
        summarySnippet: parsed.summarySnippet,
        isBullish: parsed.isBullish,
      });
    }
  } catch (error) {
    console.warn('[conviction-funnel] Failed to load completed AnalysisJobs:', error);
  }
  return map;
};

const matchCommentariesForSignal = (
  signal: ThirteenFSmartSignal,
  insights: ReadingInsightCard[]
): {
  commentaries: DossierCommentaryRef[];
  themes: string[];
  hasDirectBullish: boolean;
  hasThemeResonance: boolean;
} => {
  const ticker = normalizeTicker(signal.ticker);
  const sectorAndName = `${signal.sector || ''} ${signal.companyName || ''} ${ticker}`;
  const commentaries: DossierCommentaryRef[] = [];
  const themeSet = new Set<string>();
  let hasDirectBullish = false;
  let hasThemeResonance = false;

  for (const insight of insights) {
    const direct = insight.mentionedTickers.find(
      (m) => normalizeTicker(m.ticker) === ticker && m.mentionRole !== 'FOOTNOTE_UNIVERSE'
    );
    if (direct) {
      const isCreditOnly =
        direct.targetAsset === 'BOND_CREDIT' || insight.assetClass === 'CREDIT';
      const isModelExample = direct.mentionRole === 'MODEL_EXAMPLE';

      // Only genuine equity thesis targets trigger direct equity bullish/alignment scoring
      if (!isCreditOnly && !isModelExample && direct.stance === 'BULLISH') {
        hasDirectBullish = true;
      } else {
        hasThemeResonance = true;
      }
      insight.themes.forEach((t) => themeSet.add(t));
      const deskPrefix = insight.authorDesk ? `[${insight.authorDesk}] ` : '';
      commentaries.push({
        insightId: insight.id,
        sourceId: insight.sourceId,
        sourceName: insight.sourceName,
        linkedCik: isCreditOnly || isModelExample ? null : insight.linkedCik,
        title: insight.title,
        publishedAt: insight.publishedAt,
        stance: isModelExample ? 'NEUTRAL' : direct.stance,
        thesisCn: `${deskPrefix}${direct.thesisCn}`,
        matchType: isCreditOnly || isModelExample ? 'THEME_RESONANCE' : 'DIRECT_TICKER',
        matchedTheme: isCreditOnly
          ? '固收信用债视角'
          : isModelExample
          ? '定量模型示例'
          : undefined,
        isSeed: insight.isSeed,
      });
      continue;
    }

    // Check theme resonance if no direct mention
    for (const theme of insight.themes) {
      const matchedRule = SECTOR_THEME_KEYWORDS.find(
        (rule) =>
          rule.themePattern.test(theme) && rule.sectorOrNamePattern.test(sectorAndName)
      );
      if (matchedRule) {
        hasThemeResonance = true;
        themeSet.add(theme);
        if (commentaries.length < 3) {
          commentaries.push({
            insightId: insight.id,
            sourceId: insight.sourceId,
            sourceName: insight.sourceName,
            linkedCik: insight.linkedCik,
            title: insight.title,
            publishedAt: insight.publishedAt,
            stance: 'BULLISH',
            thesisCn: insight.keyArguments[0] || `机构在母题「${theme}」中重点探讨该方向。`,
            matchType: 'THEME_RESONANCE',
            matchedTheme: theme,
            isSeed: insight.isSeed,
          });
        }
        break;
      }
    }
  }

  // Sort direct mentions ahead of theme resonance
  commentaries.sort((a, b) => {
    if (a.matchType === b.matchType) return 0;
    return a.matchType === 'DIRECT_TICKER' ? -1 : 1;
  });

  return {
    commentaries: commentaries.slice(0, 4),
    themes: Array.from(themeSet).slice(0, 3),
    hasDirectBullish,
    hasThemeResonance,
  };
};

const evaluateWordActionAlignment = (
  signal: ThirteenFSmartSignal,
  commentaries: DossierCommentaryRef[],
  actionLit: boolean
): { alignment: WordActionAlignment; noteCn: string | null; scoreDelta: number } => {
  const directRefs = commentaries.filter((c) => c.matchType === 'DIRECT_TICKER');

  for (const ref of directRefs) {
    if (!ref.linkedCik) continue;
    const holder =
      signal.institutions.find((inst) => inst.cik === ref.linkedCik) ||
      signal.coHolders.find((inst) => inst.cik === ref.linkedCik);

    if (!holder) continue;

    if (ref.stance === 'BULLISH' && (holder.action === 'NEW' || holder.action === 'ADD')) {
      return {
        alignment: 'ALIGNED',
        noteCn: `知行合一：${ref.sourceName} 评论看多且当季 13F 同步${
          holder.action === 'NEW' ? '新建' : '加仓'
        }（占组合 ${holder.portfolioWeightPct.toFixed(1)}%）`,
        scoreDelta: 10,
      };
    }

    if (
      ref.stance === 'BULLISH' &&
      (holder.action === 'REDUCE' || holder.action === 'CLEAR')
    ) {
      return {
        alignment: 'DIVERGENT',
        noteCn: `言行背离排雷：${ref.sourceName} 公开评论偏多，但 13F 实际已${
          holder.action === 'CLEAR' ? '清仓' : '减持'
        }`,
        scoreDelta: -15,
      };
    }
  }

  if (directRefs.some((r) => r.stance === 'BULLISH') && actionLit) {
    const names = Array.from(new Set(directRefs.map((r) => r.sourceName)))
      .slice(0, 2)
      .join('、');
    return {
      alignment: 'CROSS_MATCH',
      noteCn: `多源共振：${names} 思想看多 × ${signal.primaryInstitutionName} 真金白银 13F 建/加仓`,
      scoreDelta: 5,
    };
  }

  return { alignment: 'NONE', noteCn: null, scoreDelta: 0 };
};

const buildDossierFromSignal = (
  signal: ThirteenFSmartSignal,
  insights: ReadingInsightCard[],
  researchMap: Map<string, DossierResearchReportRef>
): ConvictionDossier => {
  const ticker = normalizeTicker(signal.ticker);
  const { commentaries, themes, hasDirectBullish, hasThemeResonance } =
    matchCommentariesForSignal(signal, insights);

  // Pillar 1: Words (言)
  const directCount = commentaries.filter((c) => c.matchType === 'DIRECT_TICKER').length;
  const wordsLit = hasDirectBullish || hasThemeResonance;
  const wordsScore = hasDirectBullish ? 25 : hasThemeResonance ? 15 : 0;
  const wordsSummaryCn = hasDirectBullish
    ? `${directCount} 篇机构评论直接点名看多（${commentaries[0]?.sourceName}）`
    : hasThemeResonance
    ? `命中跨机构共振母题「${themes[0] || '重点主题'}」`
    : '评论库暂无直接提及，可投喂最新股东信验证';

  // Pillar 2: Action (行)
  const actionLit =
    signal.type !== 'EXIT_ALERT' &&
    (signal.portfolioWeightPct >= 2.0 ||
      signal.consecutiveAddQuarters >= 2 ||
      signal.institutions.length >= 2 ||
      signal.type === 'STAKE_13D' ||
      signal.convictionScore >= 58);
  const baseActionScore =
    signal.type === 'EXIT_ALERT'
      ? 5
      : Math.round(Math.min(30, (signal.convictionScore / 100) * 30));

  const { alignment, noteCn, scoreDelta } = evaluateWordActionAlignment(
    signal,
    commentaries,
    actionLit
  );
  const actionSummaryCn =
    signal.type === 'EXIT_ALERT'
      ? `${signal.primaryInstitutionName} 触发减持/退出警示`
      : signal.institutions.length >= 2
      ? `${signal.institutions.length} 家关注机构共振买入，主仓 ${signal.portfolioWeightPct.toFixed(1)}%`
      : `${signal.primaryInstitutionName} 持仓 ${signal.portfolioWeightPct.toFixed(1)}%（信念 ${signal.convictionScore}）`;

  // Pillar 3: Research (实)
  const report = researchMap.get(ticker) || null;
  const researchLit = Boolean(report && report.isBullish);
  const researchScore = report ? (report.isBullish ? 20 : 5) : 0;
  const researchSummaryCn = report
    ? report.isBullish
      ? `已完成 AI 财报深研：${report.rating || '基本面通过'}`
      : `AI 深研提示谨慎：${report.rating || '存在风险点'}`
    : '尚未跑过 AI 财报深研，点击右侧一键带双背景验真';

  // Pillar 4: Price / Replicability (价)
  const rep = signal.replicability;
  const priceLit =
    (rep.tier === 'IN_COST_ZONE' || rep.score >= 70) && !rep.deepDrawdownWarning;
  const priceScore = Math.round((Math.max(0, Math.min(100, rep.score)) / 100) * 25);
  const priceSummaryCn = rep.deepDrawdownWarning
    ? `较估算成本回撤超 25%，需警惕基本面陷阱`
    : rep.priceVsCostPct !== null
    ? `现价较机构估算成本 ${rep.priceVsCostPct >= 0 ? '+' : ''}${rep.priceVsCostPct.toFixed(1)}%（可复制 ${rep.score}）`
    : `可复制性评分 ${rep.score} 分`;

  const litPillarsCount =
    (wordsLit ? 1 : 0) +
    (actionLit ? 1 : 0) +
    (researchLit ? 1 : 0) +
    (priceLit ? 1 : 0);

  const convergenceScore = Math.max(
    0,
    Math.min(100, wordsScore + baseActionScore + researchScore + priceScore + scoreDelta)
  );

  return {
    id: `dossier-${ticker}`,
    ticker,
    companyName: signal.companyName,
    sector: signal.sector,
    quarter: signal.quarter,
    filingDate: signal.filingDate,
    signalType: signal.type,
    primaryCik: signal.primaryCik,
    primaryInstitutionName: signal.primaryInstitutionName,
    institutions: signal.institutions,
    coHolders: signal.coHolders,
    portfolioWeightPct: signal.portfolioWeightPct,
    marketValueUsd: signal.marketValueUsd,
    marketValueDeltaUsd: signal.marketValueDeltaUsd,
    consecutiveAddQuarters: signal.consecutiveAddQuarters,
    convictionScore: signal.convictionScore,
    replicability: signal.replicability,
    weightTrend: signal.weightTrend,
    litPillarsCount,
    convergenceScore,
    wordActionAlignment: alignment,
    wordActionNoteCn: noteCn,
    pillars: {
      words: {
        lit: wordsLit,
        score: wordsScore,
        maxScore: 25,
        labelCn: '言 · 机构评论',
        labelEn: 'Words',
        summaryCn: wordsSummaryCn,
        summaryEn: hasDirectBullish
          ? `${directCount} bullish commentary mention(s)`
          : hasThemeResonance
          ? `Theme resonance`
          : 'No commentary yet',
      },
      action: {
        lit: actionLit,
        score: Math.max(0, Math.min(30, baseActionScore + (scoreDelta > 0 ? 5 : 0))),
        maxScore: 30,
        labelCn: '行 · 13F 资金',
        labelEn: 'Action',
        summaryCn: actionSummaryCn,
        summaryEn: `${signal.primaryInstitutionName} (${signal.portfolioWeightPct.toFixed(1)}%)`,
      },
      research: {
        lit: researchLit,
        score: researchScore,
        maxScore: 20,
        labelCn: '实 · 财报深研',
        labelEn: 'Research',
        summaryCn: researchSummaryCn,
        summaryEn: report ? report.rating || 'Researched' : 'Not researched yet',
      },
      price: {
        lit: priceLit,
        score: priceScore,
        maxScore: 25,
        labelCn: '价 · 成本安全垫',
        labelEn: 'Price',
        summaryCn: priceSummaryCn,
        summaryEn: `Replicability ${rep.score}/100`,
      },
    },
    themes,
    commentaries,
    researchReport: report,
    summaryLineCn: signal.summaryLineCn,
    summaryLineEn: signal.summaryLineEn,
  };
};

const buildThemeClusters = (
  insights: ReadingInsightCard[],
  dossiers: ConvictionDossier[]
): ThemeCluster[] => {
  const map = new Map<
    string,
    { sources: Set<string>; tickers: Set<string>; dossierCount: number }
  >();

  for (const ins of insights) {
    for (const rawTheme of ins.themes) {
      const theme = rawTheme.trim();
      if (!theme) continue;
      if (!map.has(theme)) {
        map.set(theme, { sources: new Set(), tickers: new Set(), dossierCount: 0 });
      }
      const entry = map.get(theme)!;
      entry.sources.add(ins.sourceName);
      ins.mentionedTickers.forEach((m) => entry.tickers.add(normalizeTicker(m.ticker)));
    }
  }

  for (const dossier of dossiers) {
    for (const theme of dossier.themes) {
      if (!map.has(theme)) {
        map.set(theme, { sources: new Set(), tickers: new Set(), dossierCount: 0 });
      }
      const entry = map.get(theme)!;
      entry.dossierCount += 1;
      entry.tickers.add(dossier.ticker);
    }
  }

  return Array.from(map.entries())
    .map(([name, info], idx) => ({
      id: `theme-${idx + 1}`,
      name,
      sourceCount: info.sources.size,
      dossierCount: info.dossierCount,
      tickers: Array.from(info.tickers).slice(0, 8),
      sources: Array.from(info.sources).slice(0, 5),
    }))
    .sort((a, b) => {
      if (b.dossierCount !== a.dossierCount) return b.dossierCount - a.dossierCount;
      return b.sourceCount - a.sourceCount;
    })
    .slice(0, 5);
};

export const getConvictionFunnel = async (params: {
  ciks: string[];
  quarter?: ThirteenFQuarterId;
  forceRefresh?: boolean;
  userId?: string;
}): Promise<ConvictionFunnelResponse> => {
  const [signalsRes, researchMap] = await Promise.all([
    getSmartMoneySignals({
      ciks: params.ciks,
      quarter: params.quarter,
      forceRefresh: params.forceRefresh,
    }),
    loadUserResearchMap(params.userId),
  ]);

  const insights = getStoredInsights();

  // Deduplicate signals by ticker (keep highest conviction signal per ticker)
  const bestSignalByTicker = new Map<string, ThirteenFSmartSignal>();
  for (const sig of signalsRes.signals) {
    const sym = normalizeTicker(sig.ticker);
    if (!sym) continue;
    const prev = bestSignalByTicker.get(sym);
    if (!prev || sig.convictionScore > prev.convictionScore) {
      bestSignalByTicker.set(sym, sig);
    }
  }

  const allDossiers = Array.from(bestSignalByTicker.values()).map((sig) =>
    buildDossierFromSignal(sig, insights, researchMap)
  );

  // Separate clear noise vs. worthy candidates
  const worthy: ConvictionDossier[] = [];
  const noise: ConvictionDossier[] = [];

  for (const dossier of allDossiers) {
    const isLowWeightSingleNoise =
      dossier.litPillarsCount <= 1 &&
      dossier.portfolioWeightPct < 1.5 &&
      dossier.commentaries.length === 0 &&
      !dossier.researchReport &&
      dossier.wordActionAlignment !== 'DIVERGENT';

    if (isLowWeightSingleNoise) {
      noise.push(dossier);
    } else {
      worthy.push(dossier);
    }
  }

  const sortDossiers = (a: ConvictionDossier, b: ConvictionDossier): number => {
    // 4-pillar > 3-pillar > 2-pillar > 1-pillar
    if (b.litPillarsCount !== a.litPillarsCount) {
      return b.litPillarsCount - a.litPillarsCount;
    }
    // Aligned gets priority within same pillar count
    const alignRank = (x: WordActionAlignment) =>
      x === 'ALIGNED' ? 3 : x === 'CROSS_MATCH' ? 2 : x === 'NONE' ? 1 : 0;
    if (alignRank(b.wordActionAlignment) !== alignRank(a.wordActionAlignment)) {
      return alignRank(b.wordActionAlignment) - alignRank(a.wordActionAlignment);
    }
    if (b.convergenceScore !== a.convergenceScore) {
      return b.convergenceScore - a.convergenceScore;
    }
    return b.convictionScore - a.convictionScore;
  };

  worthy.sort(sortDossiers);
  noise.sort(sortDossiers);

  const topDossiersRaw = worthy.slice(0, TOP_FUNNEL_LIMIT);
  const overflowDossiers = [...worthy.slice(TOP_FUNNEL_LIMIT), ...noise];

  // Enrich Top-20 dossiers with 5:1 Quant Asymmetry (SEC XBRL + Tencent qfq, cached on disk)
  const asymmetryMap = await assessTickersQuantAsymmetryBatch(
    topDossiersRaw.map((d) => d.ticker),
    { concurrency: 6 }
  );

  const topDossiers = topDossiersRaw.map((dossier) => {
    const asym = asymmetryMap.get(dossier.ticker) ?? null;
    if (!asym || asym.status !== 'READY' || asym.riskRewardRatio === null) {
      return { ...dossier, asymmetry: asym };
    }

    const rr = asym.riskRewardRatio;
    const quantLit = rr >= 5.0;
    const quantScore =
      rr >= 5.0
        ? 25
        : rr >= 3.0
        ? Math.round(16 + ((rr - 3.0) / 2.0) * 8)
        : Math.round(Math.max(2, Math.min(15, rr * 5)));

    const fragileSuffix = asym.fragility.isFragile ? ' · ⚠财务脆弱' : '';
    const quantSummaryCn = `盈亏比 ${rr.toFixed(1)}:1（上行 +${asym.baseUpsidePct?.toFixed(0)}% / 下行 -${asym.effectiveDownsidePct?.toFixed(0)}%，5:1击球价 $${asym.strikePrice5xUsd?.toFixed(2)}）${fragileSuffix}`;
    const quantSummaryEn = `R/R ${rr.toFixed(1)}:1 (+${asym.baseUpsidePct?.toFixed(0)}% / -${asym.effectiveDownsidePct?.toFixed(0)}%, 5:1 strike $${asym.strikePrice5xUsd?.toFixed(2)})`;

    const nextPillars = {
      ...dossier.pillars,
      price: {
        lit: quantLit,
        score: quantScore,
        maxScore: 25,
        labelCn: '量 · 5:1 盈亏比',
        labelEn: 'Quant 5:1 R/R',
        summaryCn: quantSummaryCn,
        summaryEn: quantSummaryEn,
      },
    };
    const nextLitCount =
      (nextPillars.words.lit ? 1 : 0) +
      (nextPillars.action.lit ? 1 : 0) +
      (nextPillars.research.lit ? 1 : 0) +
      (nextPillars.price.lit ? 1 : 0);
    const nextConvScore = Math.max(
      0,
      Math.min(
        100,
        dossier.convergenceScore - dossier.pillars.price.score + quantScore
      )
    );

    return {
      ...dossier,
      asymmetry: asym,
      pillars: nextPillars,
      litPillarsCount: nextLitCount,
      convergenceScore: nextConvScore,
    };
  });

  topDossiers.sort((a, b) => {
    const base = sortDossiers(a, b);
    if (base !== 0) return base;
    return (b.asymmetry?.riskRewardRatio ?? -1) - (a.asymmetry?.riskRewardRatio ?? -1);
  });

  const themes = buildThemeClusters(insights, topDossiers);

  return {
    quarter: signalsRes.quarter,
    generatedAt: new Date().toISOString(),
    totalRawCandidates: allDossiers.length,
    filteredNoiseCount: overflowDossiers.length,
    topDossiers,
    overflowDossiers,
    themes,
    stats: {
      fourPillarCount: topDossiers.filter((d) => d.litPillarsCount === 4).length,
      threePlusPillarCount: topDossiers.filter((d) => d.litPillarsCount >= 3).length,
      alignedCount: topDossiers.filter((d) => d.wordActionAlignment === 'ALIGNED').length,
      divergentCount: topDossiers.filter((d) => d.wordActionAlignment === 'DIVERGENT').length,
      inCostZoneCount: topDossiers.filter((d) => d.pillars.price.lit).length,
      strike5xCount: topDossiers.filter((d) => (d.asymmetry?.riskRewardRatio ?? 0) >= 5).length,
      watch3xCount: topDossiers.filter(
        (d) =>
          (d.asymmetry?.riskRewardRatio ?? 0) >= 3 &&
          (d.asymmetry?.riskRewardRatio ?? 0) < 5
      ).length,
      insightsCount: insights.length,
    },
  };
};
