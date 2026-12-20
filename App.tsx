
import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { SearchComponent } from './components/SearchComponent.tsx';
import { AnalysisComponent } from './components/AnalysisComponent.tsx';
import { BatchQueuePage } from './components/BatchQueuePage.tsx';
import { BatchJobStatusPanel } from './components/BatchJobStatusPanel.tsx';
import { ModelSettingsPanel } from './components/ModelSettingsPanel.tsx';
import { FollowUpConfirmModal } from './components/FollowUpConfirmModal.tsx';
import { getFollowUpTargetsFromParent } from './utils/followUpHelpers.ts';
import { useStockAgent } from './hooks/useStockAgent.ts';
import { useBatchJobs } from './hooks/useBatchJobs.ts';
import { AnalysisState, Language } from './types.ts';
import { AppShellSidebar, type PrimarySection } from './components/AppShellSidebar.tsx';
import { CommandSpotlightModal } from './components/CommandSpotlightModal.tsx';
import { ComparePage } from './components/ComparePage.tsx';
import { HistorySidebar } from './components/HistorySidebar.tsx';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { GainerLeaderboardPage } from './components/GainerLeaderboardPage.tsx';
import {
  ThirteenFTrackerPage,
  type ThirteenFWorkspaceTab,
} from './components/thirteenF/ThirteenFTrackerPage.tsx';
import { useThirteenFWatchpool } from './hooks/useThirteenFWatchpool.ts';
import type {
  InstitutionalResearchContext,
  ThirteenFWatchlistItem,
} from './types/thirteenF.ts';
import { AnalysisCatalogPage } from './components/AnalysisCatalogPage.tsx';
import { invalidateAnalysisCatalogCache } from './hooks/useAnalysisCatalog.ts';
import { FeedbackModal } from './components/FeedbackModal.tsx';
import { useCompanyCompare } from './hooks/useCompanyCompare.ts';
import { AnalysisStepTimeline } from './components/AnalysisStepTimeline.tsx';
import { getUIText, BRAND, FEATURE_BATCH_QUEUE, FEATURE_GAINER_LEADERBOARD, FEATURE_13F_TRACKER } from './constants.ts';
import { useAuth } from './hooks/useAuth.ts';
import { LoginPage } from './components/LoginPage.tsx';
import { UsageBanner } from './components/UsageBanner.tsx';
import { SubscriptionModal } from './components/SubscriptionModal.tsx';
import { useSubscriptionStatus } from './hooks/useSubscriptionStatus.ts';
import { setUsageRefreshCallback } from './utils/usageEvents.ts';
import { useAnalytics } from './hooks/useAnalytics.ts';
import { useAdminAccess } from './hooks/useAdminAccess.ts';
import type { FeedbackCategory } from './types/auth.ts';
import { resolveRootReportForTicker } from './utils/analysisTimeline.ts';
import { persistUiLanguage, readStoredUiLanguage } from './utils/uiLanguage.ts';

const STEP_TIMELINE_STORAGE_KEY = 'stock-agent-show-step-timeline';

const readStoredStepTimelinePreference = (): boolean => {
  try {
    return localStorage.getItem(STEP_TIMELINE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
};

const persistStepTimelinePreference = (visible: boolean) => {
  try {
    localStorage.setItem(STEP_TIMELINE_STORAGE_KEY, visible ? '1' : '0');
  } catch {
    // Ignore storage failures in private browsing.
  }
};

type ViewMode = 'single' | 'batch' | 'compare' | 'gainers' | 'catalog' | '13f';

const App: React.FC = () => {
  const [language, setLanguage] = useState<Language>(() => readStoredUiLanguage() ?? 'en');
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [currentView, setCurrentView] = useState<ViewMode>(
    FEATURE_13F_TRACKER ? '13f' : 'single'
  );
  const [thirteenFTab, setThirteenFTab] = useState<ThirteenFWorkspaceTab>('signals');
  const [lookupTicker, setLookupTicker] = useState<string | null>(null);
  const [focusInstitutionCik, setFocusInstitutionCik] = useState<string | null>(null);
  const [isSpotlightOpen, setIsSpotlightOpen] = useState(false);
  const [spotlightWatchlist, setSpotlightWatchlist] = useState<ThirteenFWatchlistItem[]>([]);
  const [watchpoolAlertCount, setWatchpoolAlertCount] = useState(0);
  const [activeInstitutionalContext, setActiveInstitutionalContext] =
    useState<InstitutionalResearchContext | null>(null);
  const watchpool = useThirteenFWatchpool();
  const [followUpModal, setFollowUpModal] = useState<{
    parentState: AnalysisState;
    companyIds?: string[];
  } | null>(null);
  const [viewingBaselineReport, setViewingBaselineReport] = useState<AnalysisState | null>(null);
  const [showStepTimeline, setShowStepTimeline] = useState(() => readStoredStepTimelinePreference());
  const [isSubscriptionOpen, setIsSubscriptionOpen] = useState(false);
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(false);
  const [feedbackCategory, setFeedbackCategory] = useState<FeedbackCategory>('other');
  const [feedbackRating, setFeedbackRating] = useState<number | undefined>(undefined);
  const [feedbackContext, setFeedbackContext] = useState<Record<string, unknown> | undefined>(
    undefined
  );
  const [showAdmin, setShowAdmin] = useState(() =>
    typeof window !== 'undefined' ? window.location.pathname === '/admin' : false
  );
  const uiText = getUIText(language);
  const auth = useAuth();
  const authReady =
    auth.isAuthenticated && !auth.isLoading && Boolean(auth.session?.access_token);
  const { isAdmin: adminFromServer, resolved: adminAccessResolved } = useAdminAccess(
    authReady,
    auth.session?.access_token
  );
  const isPaidMember = Boolean(
    (auth.usage?.isPaid || auth.user?.isPaid || auth.subscription?.isPaid) &&
      !auth.usage?.isAdmin &&
      !auth.user?.isAdmin
  );
  const { subscription, isLoading: isSubscriptionLoading, refresh: refreshSubscription } =
    useSubscriptionStatus(isPaidMember, auth.subscription);
  const {
    analysisState,
    history,
    isLoadingHistory,
    isLoadingMoreHistory,
    loadingReportId,
    historyLoadedCount,
    historyTotalCount,
    historyHasMore,
    historyError,
    saveStatus,
    saveMessage,
    startAnalysis,
    startCandidateAnalysis,
    startFollowUpAnalysis,
    resetAnalysis,
    loadFromHistory,
    deleteFromHistory,
    clearHistory,
    dismissSaveNotice,
    retryLastAnalysis,
    refreshHistory,
    runtimeModelConfig,
    applyRuntimeModelConfig,
    reloadRuntimeModelConfig,
  } = useStockAgent({
    historyFetchEnabled:
      authReady && Boolean(auth.user?.id ?? auth.session?.user?.id),
    userId: auth.user?.id ?? auth.session?.user?.id ?? null,
  });
  const { trackEvent } = useAnalytics();
  const {
    activeBatchJobId,
    batchJobStatus,
    isPolling,
    clearBatchJob,
    queueStatus,
    queueFetchError,
    submitBatchJob,
    fetchQueueStatus,
    retryFailedJob,
    retryAllFailedJobs,
  } = useBatchJobs({
    queuePollingEnabled:
      authReady && FEATURE_BATCH_QUEUE && currentView === 'batch',
  });
  const companyCompare = useCompanyCompare();
  const [isLoadingCompareSessions, setIsLoadingCompareSessions] = useState(false);
  const [compareSessionsError, setCompareSessionsError] = useState<string | null>(null);
  const [openHistoryToComparisons, setOpenHistoryToComparisons] = useState(false);

  const refreshCompareSessions = useCallback(
    async (options?: { force?: boolean; silent?: boolean }) => {
      const force = options?.force ?? false;
      const silent = options?.silent ?? companyCompare.sessionsLoaded;

      if (companyCompare.sessionsLoaded && !force) {
        return;
      }

      if (!silent) {
        setIsLoadingCompareSessions(true);
      }
      setCompareSessionsError(null);

      let lastError: unknown;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          await companyCompare.loadSessions({ force });
          setIsLoadingCompareSessions(false);
          return;
        } catch (err) {
          lastError = err;
          if (attempt < 2) {
            await new Promise(resolve => setTimeout(resolve, 400 * (attempt + 1)));
          }
        }
      }
      setCompareSessionsError(
        lastError instanceof Error ? lastError.message : 'Failed to load comparisons'
      );
      setIsLoadingCompareSessions(false);
    },
    [companyCompare.loadSessions, companyCompare.sessionsLoaded]
  );

  const handleOpenCompareRun = useCallback(
    (runId: string) => {
      void companyCompare.loadRun(runId);
      setCurrentView('compare');
      setIsHistoryOpen(false);
    },
    [companyCompare.loadRun]
  );

  const handleOpenNewCompare = useCallback(() => {
    companyCompare.setActiveRun(null);
    setCurrentView('compare');
    setIsHistoryOpen(false);
  }, [companyCompare.setActiveRun]);

  const handleOpenCompareHistorySidebar = useCallback(() => {
    setOpenHistoryToComparisons(true);
    setIsHistoryOpen(true);
  }, []);

  const handleOpenToComparisonsHandled = useCallback(() => {
    setOpenHistoryToComparisons(false);
  }, []);

  const handleToggleHistory = useCallback(() => {
    setIsHistoryOpen(true);
    // Reopening the sidebar should show the in-memory / localStorage list immediately.
    // Only retry when we have no items and the last fetch failed.
    if (history.length === 0 && historyError) {
      void refreshHistory();
    }
  }, [history.length, historyError, refreshHistory]);

  const handleLanguageChange = useCallback((lang: Language) => {
    setLanguage(lang);
    persistUiLanguage(lang);
  }, []);

  useEffect(() => {
    setUsageRefreshCallback(() => {
      void auth.refreshUsage();
    });
    return () => setUsageRefreshCallback(null);
  }, [auth.refreshUsage]);

  useEffect(() => {
    if (authReady) {
      trackEvent('page_view', { view: currentView });
    }
  }, [authReady, currentView, trackEvent]);

  useEffect(() => {
    if (authReady) {
      void refreshCompareSessions();
    }
  }, [authReady, refreshCompareSessions]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setIsSpotlightOpen(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const primarySection: PrimarySection =
    currentView === '13f' ? thirteenFTab : 'ai';

  const scrollPositionsRef = useRef<Partial<Record<PrimarySection, number>>>({});

  const handleSelectPrimarySection = useCallback(
    (section: PrimarySection) => {
      if (typeof window !== 'undefined') {
        scrollPositionsRef.current[primarySection] = window.scrollY;
      }
      if (section === 'ai') {
        setCurrentView(prev => (prev === '13f' ? 'single' : prev));
      } else {
        setThirteenFTab(section);
        setCurrentView('13f');
      }
      if (typeof window !== 'undefined') {
        const targetY = scrollPositionsRef.current[section] ?? 0;
        window.requestAnimationFrame(() => {
          window.scrollTo({ top: targetY, behavior: 'auto' });
        });
      }
    },
    [primarySection]
  );

  const handleLookupTicker = useCallback((ticker: string) => {
    const norm = ticker.trim().toUpperCase();
    if (!norm) return;
    setLookupTicker(norm);
    setThirteenFTab('ticker');
    setCurrentView('13f');
  }, []);

  const handleOpenInstitution = useCallback((cik: string) => {
    setFocusInstitutionCik(cik);
    setThirteenFTab('institution');
    setCurrentView('13f');
  }, []);

  const handleLaunchAiResearch = useCallback(
    (context: InstitutionalResearchContext) => {
      setActiveInstitutionalContext(context);
      setCurrentView('single');
      const holdersSummary = context.holders
        .slice(0, 3)
        .map(h => `${h.institutionName}(${h.action} ${h.portfolioWeightPct}%)`)
        .join(', ');
      const costInfo =
        context.estimatedCostUsd != null
          ? ` [13F Context: ${holdersSummary}; est. cost $${context.estimatedCostUsd.toFixed(2)}, price vs cost ${context.priceVsCostPct != null ? `${context.priceVsCostPct > 0 ? '+' : ''}${context.priceVsCostPct}%` : 'N/A'}]`
          : '';
      const commentaryInfo =
        context.commentaryExcerpts && context.commentaryExcerpts.length > 0
          ? ` [Institutional Commentary: ${context.commentaryExcerpts
              .slice(0, 2)
              .map(c => `${c.sourceName} (${c.stance}): ${c.thesisCn}`)
              .join(' | ')}]`
          : '';
      const thesisNote = context.userNote ? ` [User Strike-Zone Thesis: ${context.userNote}]` : '';
      void startAnalysis(`${context.ticker}${costInfo}${commentaryInfo}${thesisNote}`, language);
    },
    [language, startAnalysis]
  );

  const handleSearch = useCallback(async (query: string) => {
    if (query.trim()) {
      setActiveInstitutionalContext(null);
      await startAnalysis(query, language);
    }
  }, [language, startAnalysis]);

  const handleReset = useCallback(() => {
    resetAnalysis();
    if (FEATURE_BATCH_QUEUE) {
      clearBatchJob();
    }
    setCurrentView('single');
    setViewingBaselineReport(null);
    setFollowUpModal(null);
  }, [resetAnalysis, clearBatchJob]);

  const handleToggleStepTimeline = useCallback(() => {
    setShowStepTimeline(prev => {
      const next = !prev;
      persistStepTimelinePreference(next);
      return next;
    });
  }, []);

  const handleViewChange = useCallback((view: ViewMode) => {
    setCurrentView(view);
  }, []);

  const handleLoadFromHistory = useCallback((id: string) => {
    setCurrentView('single');
    setViewingBaselineReport(null);
    void loadFromHistory(id).catch(error => {
      console.error('Failed to load history report:', error);
      alert(
        language === 'cn'
          ? `加载报告失败：${error instanceof Error ? error.message : '未知错误'}`
          : `Failed to load report: ${error instanceof Error ? error.message : 'Unknown error'}`
      );
    });
    setIsHistoryOpen(false);
  }, [loadFromHistory, language]);

  const openFollowUpModal = useCallback((parentState: AnalysisState, companyIds?: string[]) => {
    setFollowUpModal({ parentState, companyIds });
    setIsHistoryOpen(false);
  }, []);

  const handleFollowUpAllFromHistory = useCallback((id: string) => {
    const parentState = history.find(item => item.id === id);
    if (parentState) {
      openFollowUpModal(parentState);
    }
  }, [history, openFollowUpModal]);

  const handleFollowUpCompany = useCallback((companyId: string) => {
    openFollowUpModal(analysisState, [companyId]);
  }, [analysisState, openFollowUpModal]);

  const handleConfirmFollowUp = useCallback(() => {
    if (!followUpModal) return;
    const { parentState, companyIds } = followUpModal;
    setFollowUpModal(null);
    setViewingBaselineReport(null);
    void startFollowUpAnalysis(parentState, { companyIds });
  }, [followUpModal, startFollowUpAnalysis]);

  const followUpTargetCompanies = useMemo(() => {
    if (!followUpModal) return [];
    return getFollowUpTargetsFromParent(followUpModal.parentState, followUpModal.companyIds);
  }, [followUpModal]);

  const parentReportForView = useMemo(() => {
    if (!analysisState.followUpMeta?.parentAnalysisId) return null;
    return history.find(item => item.id === analysisState.followUpMeta?.parentAnalysisId) || null;
  }, [analysisState.followUpMeta?.parentAnalysisId, history]);

  const initialReportForView = useMemo(() => {
    if (analysisState.analysisType !== 'follow_up') return null;
    const ticker =
      analysisState.focusCompany?.profile.ticker ||
      analysisState.candidateCompanies[0]?.profile.ticker;
    if (!ticker) return null;
    const historyById = new Map(history.map(item => [item.id, item]));
    const root = resolveRootReportForTicker(analysisState, ticker, historyById);
    return root.id !== analysisState.id ? root : null;
  }, [analysisState, history]);

  const handleViewParentReport = useCallback(() => {
    if (parentReportForView) {
      setViewingBaselineReport(parentReportForView);
    }
  }, [parentReportForView]);

  const handleViewInitialReport = useCallback(() => {
    if (initialReportForView) {
      setViewingBaselineReport(initialReportForView);
    }
  }, [initialReportForView]);

  const displayedAnalysisState = viewingBaselineReport || analysisState;
  const activeReportId = viewingBaselineReport?.id || analysisState.id;
  const isOpeningReport = Boolean(loadingReportId);
  const isLoadingReportDetails =
    Boolean(loadingReportId) && loadingReportId === analysisState.id;

  const catalogUserId = auth.user?.id ?? auth.session?.user?.id ?? null;

  useEffect(() => {
    if (saveStatus === 'success') {
      invalidateAnalysisCatalogCache(catalogUserId);
    }
  }, [saveStatus, catalogUserId]);

  const isBatchJobInProgress =
    batchJobStatus?.overallStatus === 'PENDING' || batchJobStatus?.overallStatus === 'PROCESSING';
  const showBatchStatus =
    FEATURE_BATCH_QUEUE &&
    Boolean(activeBatchJobId && batchJobStatus) &&
    isBatchJobInProgress &&
    analysisState.status === 'idle' &&
    !isOpeningReport;

  const isViewingCompanyReport =
    currentView === 'single' && analysisState.status !== 'idle';
  const showModelSettingsPanel =
    currentView !== 'batch' &&
    currentView !== 'compare' &&
    currentView !== 'gainers' &&
    currentView !== 'catalog' &&
    currentView !== '13f' &&
    !showBatchStatus &&
    !isViewingCompanyReport;

  /** Main search entry (single view, idle) — input form is the only start action. */
  const isSearchHome =
    currentView === 'single' && analysisState.status === 'idle' && !showBatchStatus;
  const isAdmin = Boolean(
    adminFromServer ||
      auth.usage?.tier === 'admin' ||
      auth.user?.isAdmin ||
      auth.usage?.isAdmin
  );
  const isAdminGatePending =
    auth.isAuthenticated &&
    !isAdmin &&
    (auth.isProfileSyncing || !adminAccessResolved || !auth.usage);
  const showNewAnalysisButton = !isSearchHome;

  const showStepTimelinePanel =
    isAdmin &&
    showStepTimeline &&
    currentView === 'single' &&
    !isSearchHome &&
    (analysisState.stepLogs?.length ?? 0) > 0;

  useEffect(() => {
    document.title = BRAND.documentTitle;
  }, []);

  useEffect(() => {
    const syncAdminRoute = () => {
      setShowAdmin(window.location.pathname === '/admin');
    };
    window.addEventListener('popstate', syncAdminRoute);
    return () => window.removeEventListener('popstate', syncAdminRoute);
  }, []);

  useEffect(() => {
    if (isSubscriptionOpen) {
      trackEvent('paywall_shown', { source: 'subscription_modal' });
    }
  }, [isSubscriptionOpen, trackEvent]);

  useEffect(() => {
    if (!auth.isAuthenticated || !auth.session) return;
    void auth.refreshProfile(auth.session).catch(error => {
      console.warn('[auth] admin profile refresh failed:', error);
    });
  }, [auth.isAuthenticated, auth.session?.access_token, auth.refreshProfile]);

  const openFeedback = useCallback(
    (options?: {
      category?: FeedbackCategory;
      rating?: number;
      context?: Record<string, unknown>;
    }) => {
      setFeedbackCategory(options?.category ?? 'other');
      setFeedbackRating(options?.rating);
      setFeedbackContext(options?.context);
      setIsFeedbackOpen(true);
    },
    []
  );

  const openSubscription = useCallback(() => {
    setIsSubscriptionOpen(true);
  }, []);

  const closeSubscription = useCallback(() => {
    if (!isPaidMember) {
      trackEvent('paywall_dismissed', { source: 'subscription_modal' });
    }
    setIsSubscriptionOpen(false);
  }, [isPaidMember, trackEvent]);

  const openAdmin = useCallback(() => {
    window.history.pushState({}, '', '/admin');
    setShowAdmin(true);
  }, []);

  const closeAdmin = useCallback(() => {
    window.history.pushState({}, '', '/');
    setShowAdmin(false);
  }, []);

  const handleReportFeedback = useCallback(
    (helpful: boolean) => {
      trackEvent('report_feedback', {
        helpful,
        reportId: analysisState.id,
        ticker: analysisState.focusCompany?.profile.ticker,
      });
      openFeedback({
        category: 'quality',
        rating: helpful ? 5 : 2,
        context: {
          helpful,
          reportId: analysisState.id,
          ticker: analysisState.focusCompany?.profile.ticker,
          companyName: analysisState.focusCompany?.profile.name,
        },
      });
    },
    [analysisState.focusCompany?.profile.name, analysisState.focusCompany?.profile.ticker, analysisState.id, openFeedback, trackEvent]
  );

  if (auth.isLoading) {
    return (
      <div className="min-h-screen bg-[#F5F5F7] text-[#1D1D1F] flex items-center justify-center">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-10 w-10 border-b-2 border-[#0066CC] mb-3" />
          <p className="text-[#6E6E73] text-sm">{language === 'cn' ? '加载中...' : 'Loading...'}</p>
        </div>
      </div>
    );
  }

  if (!auth.isAuthenticated) {
    return (
      <LoginPage
        language={language}
        onSignInWithGoogle={auth.signInWithGoogle}
        onSignInWithEmail={(email, password) => auth.signInWithEmail(email, password, language)}
        onSendSignUpCode={email => auth.sendSignUpCode(email, language)}
        onCompleteSignUp={(email, code, password, confirmPassword) =>
          auth.completeSignUp(email, code, password, confirmPassword, language)
        }
        error={auth.error}
        isConfigured={auth.isConfigured}
      />
    );
  }

  if (showAdmin) {
    if (isAdminGatePending) {
      return (
        <div className="min-h-screen bg-[#F5F5F7] text-[#1D1D1F] flex items-center justify-center">
          <div className="text-center">
            <div className="inline-block animate-spin rounded-full h-10 w-10 border-b-2 border-[#0066CC] mb-3" />
            <p className="text-[#6E6E73] text-sm">
              {language === 'cn' ? '正在验证管理员权限...' : 'Verifying admin access...'}
            </p>
          </div>
        </div>
      );
    }

    if (!isAdmin) {
      return (
        <div className="min-h-screen bg-[#F5F5F7] text-[#1D1D1F] flex items-center justify-center px-4">
          <div className="max-w-md rounded-2xl ta-surface p-6 text-center">
            <p className="text-[#1D1D1F]">
              {language === 'cn' ? '需要管理员权限' : 'Admin access required'}
            </p>
            <button
              type="button"
              onClick={closeAdmin}
              className="mt-4 rounded-xl bg-[#1D1D1F] text-white px-4 py-2 text-sm hover:bg-[#0066CC]"
            >
              {language === 'cn' ? '返回应用' : 'Back to app'}
            </button>
          </div>
        </div>
      );
    }

    return <AdminDashboard language={language} onBack={closeAdmin} />;
  }

  return (
    <div className="min-h-screen bg-[#F5F5F7] text-[#1D1D1F] font-sans flex flex-col md:pl-[84px] pb-20 md:pb-0">
      <AppShellSidebar
        activeSection={primarySection}
        onSelectSection={handleSelectPrimarySection}
        language={language}
        onLanguageChange={handleLanguageChange}
        watchpoolCount={watchpool.items.length}
        watchpoolAlertCount={watchpoolAlertCount}
        hasActiveBatchJob={Boolean(activeBatchJobId && isPolling)}
        onToggleHistory={() => {
          handleToggleHistory();
          trackEvent('history_open');
        }}
        userEmail={auth.user?.email ?? auth.session?.user?.email ?? null}
        isPaidMember={isPaidMember}
        showUpgradeButton={!isPaidMember}
        onUpgrade={openSubscription}
        onFeedback={() => openFeedback()}
        isAdmin={isAdmin}
        onOpenAdmin={openAdmin}
        onSignOut={() => void auth.signOut()}
        subscription={subscription}
      />
      <CommandSpotlightModal
        isOpen={isSpotlightOpen}
        onClose={() => setIsSpotlightOpen(false)}
        language={language}
        watchlist={spotlightWatchlist}
        onSelectInstitution={handleOpenInstitution}
        onLookupTicker={handleLookupTicker}
        onRunAiResearch={q => {
          setCurrentView('single');
          void handleSearch(q);
        }}
      />
      <HistorySidebar
        isOpen={isHistoryOpen}
        onClose={() => setIsHistoryOpen(false)}
        history={history}
        isLoading={isLoadingHistory}
        isLoadingMore={isLoadingMoreHistory}
        historyLoadedCount={historyLoadedCount}
        historyTotalCount={historyTotalCount}
        historyHasMore={historyHasMore}
        historyError={historyError}
        onRefreshHistory={() => void refreshHistory()}
        onLoad={handleLoadFromHistory}
        onFollowUpAll={handleFollowUpAllFromHistory}
        onDelete={deleteFromHistory}
        onClearAll={clearHistory}
        currentLanguage={language}
        activeReportId={activeReportId}
        loadingReportId={loadingReportId}
        compareSessions={companyCompare.sessions}
        isLoadingCompareSessions={isLoadingCompareSessions}
        compareSessionsError={compareSessionsError}
        activeCompareRunId={
          currentView === 'compare' ? companyCompare.activeRun?.runId : undefined
        }
        onRefreshCompareSessions={() => void refreshCompareSessions({ force: true })}
        onOpenCompareRun={handleOpenCompareRun}
        onOpenNewCompare={handleOpenNewCompare}
        openToComparisons={openHistoryToComparisons}
        onOpenToComparisonsHandled={handleOpenToComparisonsHandled}
      />
      <FollowUpConfirmModal
        isOpen={Boolean(followUpModal)}
        parentState={followUpModal?.parentState || null}
        targetCompanies={followUpTargetCompanies}
        language={language}
        onClose={() => setFollowUpModal(null)}
        onConfirm={handleConfirmFollowUp}
      />
      <SubscriptionModal
        isOpen={isSubscriptionOpen}
        language={language}
        user={
          auth.user ||
          (auth.session?.user
            ? {
                id: auth.session.user.id,
                email: auth.session.user.email || '',
                displayName: null,
                avatarUrl: null,
                isPaid: false,
                isAdmin: false,
                paidUntil: null,
                createdAt: new Date().toISOString(),
              }
            : null)
        }
        onClose={closeSubscription}
        onActivated={async () => {
          if (auth.session) {
            await auth.refreshProfile(auth.session);
            await refreshSubscription();
          }
        }}
      />
      <FeedbackModal
        isOpen={isFeedbackOpen}
        language={language}
        onClose={() => setIsFeedbackOpen(false)}
        initialCategory={feedbackCategory}
        initialRating={feedbackRating}
        context={feedbackContext}
      />
      <header className="sticky top-0 z-20 px-4 pt-3 pb-2 bg-[#F5F5F7]/85 backdrop-blur-md">
        <div className="max-w-screen-2xl mx-auto rounded-2xl ta-glass px-4 py-2.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-semibold tracking-tight text-[#1D1D1F] truncate">
              {primarySection === 'signals'
                ? language === 'cn'
                  ? '三阶信念漏斗'
                  : 'Conviction Funnel'
                : primarySection === 'insights'
                  ? language === 'cn'
                    ? '洞见 · 大师思想库'
                    : 'Institutional Insights'
                  : primarySection === 'institution'
                    ? language === 'cn'
                      ? '机构深度透视'
                      : 'Institution Explorer'
                    : primarySection === 'ticker'
                      ? language === 'cn'
                        ? '个股机构反查'
                        : 'Ticker Institutional Lookup'
                      : primarySection === 'watchpool'
                        ? language === 'cn'
                          ? '我的跟投观察池'
                          : 'Opportunity Watchpool'
                        : language === 'cn'
                          ? 'AI 投研工作台'
                          : 'AI Research Suite'}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsSpotlightOpen(true)}
              className="flex items-center gap-2 rounded-xl bg-[#F5F5F7] border border-slate-900/[0.08] px-3 py-1.5 text-xs text-[#6E6E73] hover:text-[#1D1D1F] hover:border-slate-900/15 transition-colors"
            >
              <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="11" cy="11" r="7" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <span className="hidden sm:inline">
                {language === 'cn' ? '搜索机构或股票代码…' : 'Search funds or tickers…'}
              </span>
              <kbd className="px-1.5 py-0.5 rounded bg-white border border-slate-900/10 font-mono text-[10px] text-[#6E6E73]">
                ⌘K
              </kbd>
            </button>

            {primarySection === 'ai' && showNewAnalysisButton && (
              <button
                type="button"
                onClick={handleReset}
                className="px-3 py-1.5 rounded-xl bg-[#1D1D1F] text-white text-xs font-medium hover:bg-[#0066CC] transition-colors"
              >
                {uiText.reset}
              </button>
            )}
          </div>
        </div>
      </header>
      <main
        className={
          isSearchHome
            ? 'flex-1 flex flex-col max-w-screen-2xl mx-auto px-4 py-4 w-full min-w-0 overflow-x-hidden'
            : 'flex-1 flex flex-col max-w-screen-2xl mx-auto px-4 py-4 w-full min-w-0 overflow-x-hidden'
        }
      >
        {primarySection === 'ai' && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex flex-wrap gap-1 rounded-xl bg-white border border-slate-900/[0.08] p-1 text-xs">
              <button
                type="button"
                onClick={() => setCurrentView('single')}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                  currentView === 'single'
                    ? 'bg-[#EBF3FF] text-[#0066CC] font-semibold'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                {language === 'cn' ? '单次深研' : uiText.viewSingle}
              </button>
              {FEATURE_BATCH_QUEUE && (
                <>
                  <button
                    type="button"
                    onClick={() => setCurrentView('batch')}
                    className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                      currentView === 'batch'
                        ? 'bg-[#EBF3FF] text-[#0066CC] font-semibold'
                        : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                    }`}
                  >
                    {uiText.viewBatch}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrentView('catalog')}
                    className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                      currentView === 'catalog'
                        ? 'bg-[#EBF3FF] text-[#0066CC] font-semibold'
                        : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                    }`}
                  >
                    {uiText.catalogNav}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setCurrentView('compare')}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                  currentView === 'compare'
                    ? 'bg-[#EBF3FF] text-[#0066CC] font-semibold'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                {uiText.viewCompare}
              </button>
              {FEATURE_GAINER_LEADERBOARD && isAdmin && (
                <button
                  type="button"
                  onClick={() => setCurrentView('gainers')}
                  className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                    currentView === 'gainers'
                      ? 'bg-[#EBF3FF] text-[#0066CC] font-semibold'
                      : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                  }`}
                >
                  {uiText.gainerNav}
                </button>
              )}
            </div>

            {isAdmin && currentView === 'single' && (
              <button
                type="button"
                onClick={handleToggleStepTimeline}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                  showStepTimeline
                    ? 'bg-[#EBF3FF] border-[#0066CC]/30 text-[#0066CC]'
                    : 'bg-white border-slate-900/[0.08] text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                {uiText.stepTimelineToggle}
              </button>
            )}
          </div>
        )}

        {primarySection === 'ai' && activeInstitutionalContext && currentView === 'single' && (
          <div className="mb-4 rounded-2xl bg-[#EBF3FF] border border-[#0066CC]/20 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="space-y-0.5">
              <div className="font-semibold text-[#0066CC]">
                {language === 'cn'
                  ? `已注入 13F 聪明钱机构背景：${activeInstitutionalContext.ticker} (${activeInstitutionalContext.companyName})`
                  : `13F Institutional Context Loaded: ${activeInstitutionalContext.ticker} (${activeInstitutionalContext.companyName})`}
              </div>
              <div className="text-[#1D1D1F]">
                {activeInstitutionalContext.holders
                  .slice(0, 3)
                  .map(h => `${h.institutionName} (${h.action} ${h.portfolioWeightPct}%)`)
                  .join(' · ')}
                {activeInstitutionalContext.estimatedCostUsd != null
                  ? ` · ${language === 'cn' ? '估算成本' : 'Est. Cost'} $${activeInstitutionalContext.estimatedCostUsd.toFixed(2)}`
                  : ''}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveInstitutionalContext(null)}
              className="text-[#6E6E73] hover:text-[#1D1D1F]"
            >
              {language === 'cn' ? '关闭提示' : 'Dismiss'}
            </button>
          </div>
        )}
        <UsageBanner
          language={language}
          usage={auth.usage}
          onUpgrade={openSubscription}
        />
        {saveStatus !== 'idle' && saveMessage && (
          <div className={`max-w-4xl mx-auto mb-4 rounded-lg border px-4 py-3 flex items-center justify-between ${
            saveStatus === 'success'
              ? 'bg-green-900/20 border-green-500/40 text-green-300'
              : saveStatus === 'error'
                ? 'bg-red-900/20 border-red-500/40 text-red-300'
                : 'bg-blue-900/20 border-blue-500/40 text-blue-300'
          }`}>
            <span className="text-sm font-medium">{saveMessage}</span>
            <button
              onClick={dismissSaveNotice}
              className="ml-3 rounded px-2 py-1 text-xs text-gray-200 hover:bg-white/10"
            >
              {language === 'cn' ? '关闭' : 'Dismiss'}
            </button>
          </div>
        )}
        {isSearchHome ? (
          <>
            <div className="flex-1 flex items-center justify-center py-10 sm:py-14 -mt-8 sm:-mt-12 w-full">
              <SearchComponent
                onSearch={handleSearch}
                language={language}
                runtimeModelConfig={runtimeModelConfig}
                onConfigApplied={applyRuntimeModelConfig}
                isAdmin={isAdmin}
              />
            </div>
          </>
        ) : (
          <>
            {showModelSettingsPanel && (
              <ModelSettingsPanel
                language={language}
                runtimeModelConfig={runtimeModelConfig}
                onConfigApplied={applyRuntimeModelConfig}
                isAdmin={isAdmin}
              />
            )}
            {FEATURE_13F_TRACKER && (
              <div className={currentView === '13f' ? 'block' : 'hidden'}>
                <ThirteenFTrackerPage
                  language={language}
                  enabled={authReady}
                  activeTab={thirteenFTab}
                  onChangeTab={setThirteenFTab}
                  lookupTicker={lookupTicker}
                  onLookupTicker={handleLookupTicker}
                  focusInstitutionCik={focusInstitutionCik}
                  onWatchlistReady={setSpotlightWatchlist}
                  watchpoolItems={watchpool.items}
                  isInWatchpool={watchpool.isInWatchpool}
                  onToggleWatchpool={watchpool.toggleWatchpool}
                  onRemoveWatchpoolItem={watchpool.removeFromWatchpool}
                  onUpdateWatchpoolItem={watchpool.updateWatchpoolItem}
                  onWatchpoolAlertCountChange={setWatchpoolAlertCount}
                  onLaunchAiResearch={handleLaunchAiResearch}
                />
              </div>
            )}
            {currentView === '13f' ? null : FEATURE_BATCH_QUEUE && currentView === 'catalog' ? (
              <AnalysisCatalogPage
                language={language}
                userId={catalogUserId}
                onLoadReport={({ id, result }) => {
                  void loadFromHistory(id, result)
                    .then(() => {
                      clearBatchJob();
                      setCurrentView('single');
                      window.setTimeout(() => void refreshHistory(), 500);
                    })
                    .catch(error => {
                      console.error('Failed to load catalog report:', error);
                      alert(
                        language === 'cn'
                          ? `加载报告失败：${error instanceof Error ? error.message : '未知错误'}`
                          : `Failed to load report: ${error instanceof Error ? error.message : 'Unknown error'}`
                      );
                    });
                }}
              />
            ) : FEATURE_GAINER_LEADERBOARD && isAdmin && currentView === 'gainers' ? (
              <GainerLeaderboardPage
                language={language}
                onAnalyzeStarted={() => {
                  setCurrentView('batch');
                  void fetchQueueStatus();
                }}
              />
            ) : FEATURE_BATCH_QUEUE && currentView === 'batch' ? (
              <BatchQueuePage
                language={language}
                queueStatus={queueStatus}
                queueFetchError={queueFetchError}
                onRefreshQueue={() => void fetchQueueStatus()}
                submitBatchJob={submitBatchJob}
                retryFailedJob={retryFailedJob}
                retryAllFailedJobs={retryAllFailedJobs}
                runtimeModelConfig={runtimeModelConfig}
                onConfigApplied={applyRuntimeModelConfig}
                isAdmin={isAdmin}
                onLoadReport={({ id, result }) => {
                  void loadFromHistory(id, result)
                    .then(() => {
                      clearBatchJob();
                      setCurrentView('single');
                      window.setTimeout(() => void refreshHistory(), 500);
                    })
                    .catch(error => {
                      console.error('Failed to load batch report:', error);
                      alert(
                        language === 'cn'
                          ? `加载报告失败：${error instanceof Error ? error.message : '未知错误'}`
                          : `Failed to load report: ${error instanceof Error ? error.message : 'Unknown error'}`
                      );
                    });
                }}
                onRefreshHistory={() => {
                  invalidateAnalysisCatalogCache(catalogUserId);
                  void refreshHistory();
                }}
              />
            ) : currentView === 'compare' ? (
          <ComparePage
            language={language}
            history={history}
            onLoadReport={handleLoadFromHistory}
            compare={companyCompare}
            onCompareSaved={() => void refreshCompareSessions({ force: true, silent: true })}
            onOpenHistorySidebar={handleOpenCompareHistorySidebar}
          />
        ) : (
          <>
            {showBatchStatus && batchJobStatus ? (
              <BatchJobStatusPanel
                language={language}
                status={batchJobStatus}
                isPolling={isPolling}
                onViewQueue={() => setCurrentView('batch')}
                onDismiss={clearBatchJob}
              />
            ) : null}
            {analysisState.status === 'idle' && !showBatchStatus && !isOpeningReport ? (
              <SearchComponent
                onSearch={handleSearch}
                language={language}
                runtimeModelConfig={runtimeModelConfig}
                onConfigApplied={applyRuntimeModelConfig}
                isAdmin={isAdmin}
              />
            ) : !showBatchStatus ? (
              <>
                {isLoadingReportDetails && (
                  <div className="max-w-4xl mx-auto mb-4 rounded-lg border border-blue-500/40 bg-blue-950/30 px-4 py-3 flex items-center gap-3">
                    <div className="inline-block animate-spin rounded-full h-5 w-5 border-b-2 border-blue-400 shrink-0" />
                    <p className="text-sm text-blue-200">
                      {language === 'cn' ? '正在加载完整报告（含问答详情）…' : 'Loading full report details (including Q&A)…'}
                    </p>
                  </div>
                )}
                {viewingBaselineReport && (
                  <div className="max-w-4xl mx-auto mb-4 rounded-2xl ta-surface px-4 py-3 flex items-center justify-between">
                    <p className="text-sm text-[#1D1D1F]">
                      {viewingBaselineReport.id === initialReportForView?.id
                        ? (language === 'cn' ? '正在查看首次分析（只读）' : 'Viewing initial report (read-only)')
                        : (language === 'cn' ? '正在查看上一份报告（只读）' : 'Viewing previous report (read-only)')}
                    </p>
                    <button
                      onClick={() => setViewingBaselineReport(null)}
                      className="text-xs font-medium px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white"
                    >
                      {language === 'cn' ? '返回当前报告' : 'Back to current report'}
                    </button>
                  </div>
                )}
                <AnalysisComponent
                  analysisState={displayedAnalysisState}
                  language={language}
                  history={history}
                  isLoadingReportDetails={isLoadingReportDetails}
                  onRetry={viewingBaselineReport ? undefined : retryLastAnalysis}
                  onFollowUpCompany={viewingBaselineReport ? undefined : handleFollowUpCompany}
                  onStartCandidateAnalysis={
                    viewingBaselineReport ? undefined : startCandidateAnalysis
                  }
                  onViewParentReport={handleViewParentReport}
                  onViewInitialReport={handleViewInitialReport}
                  onLoadReport={handleLoadFromHistory}
                  parentReportAvailable={Boolean(parentReportForView)}
                  initialReportAvailable={Boolean(initialReportForView)}
                  onReportFeedback={viewingBaselineReport ? undefined : handleReportFeedback}
                />
              </>
            ) : null}
          </>
        )}
          </>
        )}
      </main>
      {showStepTimelinePanel && (
        <section className="border-t border-slate-900/10 bg-white">
          <div className="container mx-auto px-4 py-6 max-w-4xl">
            <h3 className="text-sm font-semibold text-[#1D1D1F] mb-4">{uiText.stepTimelineTitle}</h3>
            <AnalysisStepTimeline
              stepLogs={analysisState.stepLogs ?? []}
              language={language}
            />
          </div>
        </section>
      )}
      <footer className="text-center py-4 text-[#86868B] text-xs">
        <p>
          {BRAND.name} · {language === 'cn' ? BRAND.productNameCn : BRAND.productNameEn}.{' '}
          {language === 'cn' ? '仅供参考，不构成投资建议。' : 'For informational purposes only. Not financial advice.'}
        </p>
      </footer>
    </div>
  );
};

export default App;
