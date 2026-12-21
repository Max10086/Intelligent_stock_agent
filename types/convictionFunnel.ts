import type {
  ThirteenFPositionChangeCategory,
  ThirteenFQuarterId,
  ThirteenFReplicabilityBreakdown,
  ThirteenFSignalInstitutionRef,
  ThirteenFSignalType,
} from './thirteenF.js';
import type { QuantAsymmetryAssessment } from './quantAsymmetry.js';

export type ReadingSourceGroup =
  | 'GROWTH'
  | 'VALUE'
  | 'MACRO'
  | 'PHASE2_RESERVED';

export type ReadingSourceIngestionMode =
  | 'AUTO_PATROL'
  | 'MANUAL_CLIP'
  | 'PHASE2_DATA';

export interface ReadingSource {
  id: string;
  name: string;
  shortName: string;
  group: ReadingSourceGroup;
  urls: string[];
  feedUrl?: string | null;
  sitemapUrl?: string | null;
  sitemapPathPrefix?: string | null;
  preferPdf?: boolean;
  linkedCik: string | null;
  linkedInstitutionName: string | null;
  ingestionMode: ReadingSourceIngestionMode;
  descriptionCn: string;
  descriptionEn: string;
  focusStyleCn: string;
  isCustom?: boolean;
}

export interface CreateReadingSourceRequest {
  name: string;
  shortName?: string;
  group: ReadingSourceGroup;
  url?: string;
  feedUrl?: string;
  linkedCik?: string | null;
  linkedInstitutionName?: string | null;
  ingestionMode?: ReadingSourceIngestionMode;
  descriptionCn?: string;
  focusStyleCn?: string;
}

export interface UpdateReadingSourceRequest {
  name?: string;
  shortName?: string;
  group?: ReadingSourceGroup;
  url?: string;
  feedUrl?: string;
  linkedCik?: string | null;
  linkedInstitutionName?: string | null;
  ingestionMode?: ReadingSourceIngestionMode;
  focusStyleCn?: string;
}

export type CommentaryStance = 'BULLISH' | 'CAUTIOUS' | 'NEUTRAL';

export type InsightAssetClass =
  | 'EQUITY'
  | 'CREDIT'
  | 'MACRO'
  | 'COMMODITY'
  | 'MULTI_ASSET';

export type TickerMentionRole =
  | 'THESIS_TARGET'
  | 'MODEL_EXAMPLE'
  | 'FOOTNOTE_UNIVERSE';

export interface CommentaryTickerMention {
  ticker: string;
  companyName?: string;
  stance: CommentaryStance;
  mentionRole?: TickerMentionRole;
  targetAsset?: 'EQUITY' | 'BOND_CREDIT';
  thesisCn: string;
}

export interface CommentaryExcerptQuote {
  topicCn: string;
  originalQuote: string;
  translationCn: string;
  timestampSec?: number | null;
  timestampLabel?: string | null;
}

export type InsightMediaType = 'ARTICLE' | 'PDF' | 'VIDEO' | 'PODCAST';

export interface ReadingInsightCard {
  id: string;
  sourceId: string;
  sourceName: string;
  sourceGroup: ReadingSourceGroup;
  linkedCik: string | null;
  title: string;
  authorDesk?: string | null;
  assetClass?: InsightAssetClass;
  conclusionPivotCn?: string | null;
  url?: string | null;
  publishedAt: string;
  ingestedAt: string;
  inputMethod: 'SEED' | 'PATROL' | 'PASTE' | 'URL' | 'PDF' | 'MEDIA_PATROL';
  mediaType?: InsightMediaType;
  matchedMaster?: string | null;
  isSeed?: boolean;
  themes: string[];
  mentionedTickers: CommentaryTickerMention[];
  keyArguments: string[];
  keyRisks: string[];
  featuredQuotes?: CommentaryExcerptQuote[];
  rawExcerpt?: string;
}

export interface MediaChannelSource {
  id: string;
  name: string;
  shortName: string;
  channelId: string;
  channelUrl: string;
  mediaType: 'VIDEO' | 'PODCAST';
  sourceGroup: ReadingSourceGroup;
  filterMode: 'ALL' | 'MASTER_WHITELIST';
  linkedCik: string | null;
  descriptionCn: string;
}

export interface MediaPatrolResponse {
  checkedChannels: number;
  scannedEntries: number;
  addedCount: number;
  skippedNoiseCount: number;
  results: Array<{
    channelId: string;
    channelName: string;
    status: 'ADDED' | 'UNCHANGED' | 'NO_MATCH' | 'ERROR';
    detail: string;
  }>;
  lastMediaPatrolledAt: string;
}

export type WordActionAlignment =
  | 'ALIGNED'      // Words bullish & same institution 13F NEW/ADD
  | 'DIVERGENT'    // Words bullish but same institution 13F REDUCE (>=25%) or CLEAR
  | 'CROSS_MATCH'  // Words from boutique/macro & other tracked institutions 13F NEW/ADD
  | 'NONE';

export interface PillarEvidence {
  lit: boolean;
  score: number;
  maxScore: number;
  labelCn: string;
  labelEn: string;
  summaryCn: string;
  summaryEn: string;
}

export interface DossierCommentaryRef {
  insightId: string;
  sourceId: string;
  sourceName: string;
  linkedCik: string | null;
  title: string;
  publishedAt: string;
  stance: CommentaryStance;
  thesisCn: string;
  matchType: 'DIRECT_TICKER' | 'THEME_RESONANCE';
  matchedTheme?: string;
  isSeed?: boolean;
}

export interface DossierResearchReportRef {
  jobId: string;
  completedAt: string;
  conclusion: string | null;
  rating: string | null;
  summarySnippet: string | null;
  isBullish: boolean;
}

export interface ConvictionDossier {
  id: string;
  ticker: string;
  companyName: string;
  sector: string;
  quarter: ThirteenFQuarterId;
  filingDate: string;
  signalType: ThirteenFSignalType;
  primaryCik: string;
  primaryInstitutionName: string;
  institutions: ThirteenFSignalInstitutionRef[];
  coHolders: Array<{
    cik: string;
    name: string;
    portfolioWeightPct: number;
    action: ThirteenFPositionChangeCategory | 'HOLD';
  }>;
  portfolioWeightPct: number;
  marketValueUsd: number;
  marketValueDeltaUsd: number;
  consecutiveAddQuarters: number;
  convictionScore: number;
  replicability: ThirteenFReplicabilityBreakdown;
  weightTrend: Array<{
    quarter: ThirteenFQuarterId;
    weightPct: number;
    shares: number;
  }>;
  // 4-Pillar Convergence
  litPillarsCount: number; // 0..4
  convergenceScore: number; // 0..100
  wordActionAlignment: WordActionAlignment;
  wordActionNoteCn: string | null;
  pillars: {
    words: PillarEvidence;
    action: PillarEvidence;
    research: PillarEvidence;
    price: PillarEvidence;
  };
  themes: string[];
  commentaries: DossierCommentaryRef[];
  researchReport: DossierResearchReportRef | null;
  asymmetry?: QuantAsymmetryAssessment | null;
  summaryLineCn: string;
  summaryLineEn: string;
}

export interface ThemeCluster {
  id: string;
  name: string;
  sourceCount: number;
  dossierCount: number;
  tickers: string[];
  sources: string[];
}

export interface ConvictionFunnelResponse {
  quarter: ThirteenFQuarterId;
  generatedAt: string;
  totalRawCandidates: number;
  filteredNoiseCount: number;
  topDossiers: ConvictionDossier[];
  overflowDossiers: ConvictionDossier[];
  themes: ThemeCluster[];
  stats: {
    fourPillarCount: number;
    threePlusPillarCount: number;
    alignedCount: number;
    divergentCount: number;
    inCostZoneCount: number;
    strike5xCount?: number;
    watch3xCount?: number;
    insightsCount: number;
  };
}

export interface StrikeZoneSlot {
  slotIndex: 0 | 1 | 2;
  ticker: string;
  companyName: string;
  sector?: string;
  promotedAt: string;
  userThesisNote: string;
  litPillarsCount: number;
  convergenceScore: number;
  estimatedCostUsd: number | null;
  currentPriceUsd: number | null;
  priceVsCostPct: number | null;
  primaryInstitutionName?: string;
  wordActionAlignment?: WordActionAlignment;
}

export interface ReadingInsightsListResponse {
  sources: ReadingSource[];
  mediaChannels?: MediaChannelSource[];
  masterWhitelist?: string[];
  insights: ReadingInsightCard[];
  lastPatrolledAt: string | null;
}

export interface IngestCommentaryRequest {
  sourceId?: string;
  sourceName?: string;
  title?: string;
  url?: string;
  rawText?: string;
  pdfBase64?: string;
  fileName?: string;
  publishedAt?: string;
  watchlistCiks?: string[];
}

export interface IngestCrossMatchItem {
  ticker: string;
  stance: CommentaryStance;
  holderCount: number;
  holdersSummaryCn: string;
  wordActionAlignment: WordActionAlignment;
  priceVsCostPct: number | null;
}

export interface IngestCommentaryResponse {
  insight: ReadingInsightCard;
  crossMatches: IngestCrossMatchItem[];
  extractionMode: 'LLM' | 'HEURISTIC';
  extractionWarning?: string;
}

export interface PatrolSourcesResponse {
  checkedCount: number;
  addedCount: number;
  skippedGatedCount: number;
  results: Array<{
    sourceId: string;
    sourceName: string;
    status: 'ADDED' | 'UNCHANGED' | 'GATED_OR_MANUAL' | 'ERROR';
    detail: string;
  }>;
  lastPatrolledAt: string;
}
