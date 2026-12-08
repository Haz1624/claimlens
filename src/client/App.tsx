import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckSquare,
  GitCompareArrows,
  Menu,
  Plus,
  X,
} from 'lucide-react';
import type {
  AddSourceRequest,
  AnalysisEngineMode,
  CitationSpan,
  Contradiction,
  ContradictionSide,
  CreateDossierRequest,
  DossierSummary,
  ExtractedClaim,
  IngestUrlRequest,
  ResearchDossier,
} from '../shared/types';
import {
  api,
  resetSandboxDossiers,
  type HealthWithStorage,
} from './api';
import { AddSourceModal } from './components/AddSourceModal';
import { ClaimsMatrix } from './components/ClaimsMatrix';
import { ContradictionsView } from './components/ContradictionsView';
import { ExecutiveSummaryBanner } from './components/ExecutiveSummaryBanner';
import { NewDossierModal } from './components/NewDossierModal';
import { Sidebar } from './components/Sidebar';
import { SourceReader } from './components/SourceReader';
import { WorkspaceHeader } from './components/WorkspaceHeader';
import {
  resolveQuoteOffsets,
  type ActiveJumpTarget,
} from './utils/highlightSegments';

type AnalysisTab = 'claims' | 'contradictions';
type MobilePane = 'analysis' | 'reader';

export function App() {
  const [health, setHealth] = useState<HealthWithStorage | null>(null);
  const [dossiers, setDossiers] = useState<DossierSummary[]>([]);
  const [activeDossierId, setActiveDossierId] = useState<string | null>(null);
  const [activeDossier, setActiveDossier] = useState<ResearchDossier | null>(null);

  const [loadingList, setLoadingList] = useState(true);
  const [loadingDossier, setLoadingDossier] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(true);
  const [activeTab, setActiveTab] = useState<AnalysisTab>('claims');
  const [mobilePane, setMobilePane] = useState<MobilePane>('analysis');

  const [activeSourceId, setActiveSourceId] = useState<string | null>(null);
  const [activeJumpTarget, setActiveJumpTarget] = useState<ActiveJumpTarget | null>(null);
  const [focusedClaimId, setFocusedClaimId] = useState<string | null>(null);

  const [lastRunMeta, setLastRunMeta] = useState<{
    engine: AnalysisEngineMode;
    durationMs: number;
  } | null>(null);

  const [newDossierOpen, setNewDossierOpen] = useState(false);
  const [addSourceOpen, setAddSourceOpen] = useState(false);

  const jumpNonceRef = useRef(0);

  const refreshDossierList = useCallback(async (selectFallback = false) => {
    const list = await api.listDossiers();
    setDossiers(list);
    if (selectFallback && list.length > 0) {
      setActiveDossierId((prev) =>
        prev && list.some((d) => d.id === prev) ? prev : list[0].id,
      );
    }
    return list;
  }, []);

  // Initial load: health first (detects server vs sandbox mode), then dossier list
  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      setLoadingList(true);
      setErrorBanner(null);
      try {
        const healthRes = await api.getHealth().catch(() => null);
        if (cancelled) return;
        setHealth(healthRes);

        const list = await api.listDossiers();
        if (cancelled) return;
        setDossiers(list);
        if (list.length > 0) {
          setActiveDossierId(list[0].id);
        }
      } catch (err) {
        if (cancelled) return;
        setErrorBanner(
          err instanceof Error
            ? err.message
            : 'Unable to reach ClaimLens API server.',
        );
      } finally {
        if (!cancelled) setLoadingList(false);
      }
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  // Load selected dossier details
  useEffect(() => {
    if (!activeDossierId) {
      setActiveDossier(null);
      return;
    }

    let cancelled = false;
    async function loadDossier(id: string) {
      setLoadingDossier(true);
      setErrorBanner(null);
      setActiveJumpTarget(null);
      setFocusedClaimId(null);
      setLastRunMeta(null);

      try {
        const data = await api.getDossier(id);
        if (cancelled) return;
        setActiveDossier(data);
        setActiveSourceId(data.sources[0]?.id ?? null);
      } catch (err) {
        if (cancelled) return;
        setErrorBanner(
          err instanceof Error ? err.message : 'Failed to load dossier.',
        );
      } finally {
        if (!cancelled) setLoadingDossier(false);
      }
    }

    void loadDossier(activeDossierId);
    return () => {
      cancelled = true;
    };
  }, [activeDossierId]);

  const handleRunAnalysis = useCallback(
    async (dossierIdOverride?: string) => {
      const targetId = dossierIdOverride ?? activeDossier?.id;
      if (!targetId) return;

      setAnalyzing(true);
      setErrorBanner(null);
      try {
        const res = await api.analyzeDossier(targetId);
        setActiveDossier(res.dossier);
        if (res.analysis) {
          setLastRunMeta({
            engine: res.analysis.engine,
            durationMs: res.analysis.durationMs,
          });
        }
        await refreshDossierList();
      } catch (err) {
        setErrorBanner(
          err instanceof Error ? err.message : 'Verification analysis failed.',
        );
      } finally {
        setAnalyzing(false);
      }
    },
    [activeDossier?.id, refreshDossierList],
  );

  const handleCreateDossier = async (payload: CreateDossierRequest) => {
    const created = await api.createDossier(payload);
    await refreshDossierList();
    setActiveDossierId(created.id);
    setActiveDossier(created);
    setActiveSourceId(created.sources[0]?.id ?? null);
    setActiveTab('claims');
  };

  const handleDeleteDossier = async (id: string) => {
    await api.deleteDossier(id);
    const updated = await refreshDossierList();
    if (activeDossierId === id) {
      const nextId = updated[0]?.id ?? null;
      setActiveDossierId(nextId);
      if (!nextId) setActiveDossier(null);
    }
  };

  const handleAddTextSource = async (
    payload: AddSourceRequest,
    autoAnalyze: boolean,
  ) => {
    if (!activeDossier) return;
    const res = await api.addSource(activeDossier.id, payload);
    setActiveDossier(res.dossier);
    setActiveSourceId(res.source.id);
    await refreshDossierList();
    if (autoAnalyze) {
      void handleRunAnalysis(res.dossier.id);
    }
  };

  const handleAddUrlSource = async (
    payload: IngestUrlRequest,
    autoAnalyze: boolean,
  ) => {
    if (!activeDossier) return;
    const res = await api.ingestUrl(activeDossier.id, payload);
    setActiveDossier(res.dossier);
    setActiveSourceId(res.source.id);
    await refreshDossierList();
    if (autoAnalyze) {
      void handleRunAnalysis(res.dossier.id);
    }
  };

  const handleDeleteSource = async (sourceId: string) => {
    if (!activeDossier) return;
    const updated = await api.deleteSource(activeDossier.id, sourceId);
    setActiveDossier(updated);
    if (activeSourceId === sourceId) {
      setActiveSourceId(updated.sources[0]?.id ?? null);
    }
    if (activeJumpTarget?.sourceId === sourceId) {
      setActiveJumpTarget(null);
    }
    await refreshDossierList();
  };

  const handleJumpToCitation = (claim: ExtractedClaim, span: CitationSpan) => {
    jumpNonceRef.current += 1;
    setActiveSourceId(span.sourceId);
    setFocusedClaimId(claim.id);
    setActiveJumpTarget({
      sourceId: span.sourceId,
      startOffset: span.startOffset,
      endOffset: span.endOffset,
      claimId: claim.id,
      stance: span.stance,
      nonce: jumpNonceRef.current,
    });
    setMobilePane('reader');
  };

  const handleInspectContradictionSide = (
    contradiction: Contradiction,
    side: ContradictionSide,
  ) => {
    if (!activeDossier) return;
    const source = activeDossier.sources.find((s) => s.id === side.sourceId);
    if (!source) return;

    const resolved = resolveQuoteOffsets(
      source,
      side.quote,
      activeDossier.claims,
      contradiction.claimId,
    );

    jumpNonceRef.current += 1;
    setActiveSourceId(source.id);
    if (contradiction.claimId) {
      setFocusedClaimId(contradiction.claimId);
    }
    if (resolved) {
      setActiveJumpTarget({
        sourceId: source.id,
        startOffset: resolved.startOffset,
        endOffset: resolved.endOffset,
        claimId: contradiction.claimId,
        stance: resolved.stance,
        nonce: jumpNonceRef.current,
      });
    } else {
      setActiveJumpTarget(null);
    }
    setMobilePane('reader');
  };

  const handleSelectClaimFromHighlight = (claimId: string) => {
    setActiveTab('claims');
    setFocusedClaimId(claimId);
    setMobilePane('analysis');
  };

  const handleFocusClaimFromContradiction = (claimId: string) => {
    setActiveTab('claims');
    setFocusedClaimId(claimId);
  };

  const handleResetSandbox = () => {
    const fresh = resetSandboxDossiers();
    setDossiers(fresh);
    setActiveJumpTarget(null);
    setFocusedClaimId(null);
    setLastRunMeta(null);
    setErrorBanner(null);
    const firstId = fresh[0]?.id ?? null;
    if (firstId) {
      setActiveDossierId(firstId);
      void api.getDossier(firstId).then((data) => {
        setActiveDossier(data);
        setActiveSourceId(data.sources[0]?.id ?? null);
      });
    } else {
      setActiveDossierId(null);
      setActiveDossier(null);
    }
  };

  const isSandbox = health?.storageMode === 'sandbox';

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[#FAF9F6] text-[#141619]">
      {/* Left Dossier Sidebar */}
      <Sidebar
        dossiers={dossiers}
        activeDossierId={activeDossierId}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileSidebarOpen}
        health={health}
        isSandbox={isSandbox}
        loading={loadingList}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onSelectDossier={(id) => setActiveDossierId(id)}
        onOpenNewDossier={() => setNewDossierOpen(true)}
        onDeleteDossier={handleDeleteDossier}
        onResetSandbox={handleResetSandbox}
      />

      {/* Main Workspace Area */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Global Inline Error Banner */}
        {errorBanner && (
          <div
            role="alert"
            className="px-4 sm:px-6 py-2.5 bg-[#FEF2F2] border-b border-[#FECACA] text-[#B91C1C] flex items-center justify-between gap-3 text-xs shrink-0"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="truncate">{errorBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              aria-label="Dismiss error"
              className="p-0.5 rounded hover:bg-[#FEE2E2] shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {loadingDossier && !activeDossier ? (
          <WorkspaceSkeleton />
        ) : !activeDossier ? (
          /* Empty state when no dossiers exist */
          <div className="flex-1 flex flex-col">
            <div className="h-14 px-4 border-b border-[#E5E2DC] bg-[#FFFFFF] flex items-center lg:hidden">
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(true)}
                aria-label="Open dossiers menu"
                className="p-1.5 rounded border border-[#E5E2DC] text-[#474D56]"
              >
                <Menu className="w-4 h-4" />
              </button>
              <span className="ml-3 font-serif-editorial text-lg font-semibold">
                ClaimLens
              </span>
            </div>
            <div className="flex-1 flex items-center justify-center p-8">
              <div className="max-w-md text-center">
                <h1 className="font-serif-editorial text-2xl font-semibold text-[#141619]">
                  Editorial Verification Workbench
                </h1>
                <p className="text-sm text-[#474D56] mt-2 leading-relaxed">
                  Create a research dossier, ingest primary reports or articles, and inspect cross-source claims and contradictions with exact character-level citations.
                </p>
                <button
                  type="button"
                  onClick={() => setNewDossierOpen(true)}
                  className="mt-5 inline-flex items-center gap-2 h-10 px-4 rounded bg-[#141619] text-[#FAF9F6] hover:bg-[#272B30] text-xs font-medium btn-press"
                >
                  <Plus className="w-4 h-4" />
                  <span>Create Research Dossier</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* Top Workspace Header + Stats Strip */}
            <WorkspaceHeader
              dossier={activeDossier}
              analyzing={analyzing}
              onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
              onRunAnalysis={() => void handleRunAnalysis()}
              onOpenAddSource={() => setAddSourceOpen(true)}
            />

            {/* Collapsible Executive Summary */}
            <ExecutiveSummaryBanner
              summary={activeDossier.summary}
              open={summaryOpen}
              onToggle={() => setSummaryOpen((prev) => !prev)}
              lastRunMeta={lastRunMeta}
            />

            {/* Mobile Split-Pane Switcher */}
            <div className="lg:hidden grid grid-cols-2 border-b border-[#E5E2DC] bg-[#F5F3EE] shrink-0">
              <button
                type="button"
                onClick={() => setMobilePane('analysis')}
                className={`py-2 text-xs font-medium flex items-center justify-center gap-1.5 border-b-2 ${
                  mobilePane === 'analysis'
                    ? 'border-[#141619] bg-[#FFFFFF] text-[#141619]'
                    : 'border-transparent text-[#6C737D]'
                }`}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span>Claims &amp; Conflicts</span>
              </button>
              <button
                type="button"
                onClick={() => setMobilePane('reader')}
                className={`py-2 text-xs font-medium flex items-center justify-center gap-1.5 border-b-2 ${
                  mobilePane === 'reader'
                    ? 'border-[#141619] bg-[#FFFFFF] text-[#141619]'
                    : 'border-transparent text-[#6C737D]'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Source Reader ({activeDossier.sources.length})</span>
              </button>
            </div>

            {/* Main Split-Pane Workspace */}
            <main className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
              {/* Left/Center Pane: Claims & Contradictions */}
              <section
                aria-label="Claims and contradictions analysis"
                className={`lg:col-span-6 xl:col-span-7 flex flex-col min-h-0 border-r border-[#E5E2DC] bg-[#FAF9F6] ${
                  mobilePane === 'analysis' ? 'flex' : 'hidden lg:flex'
                }`}
              >
                {/* Analysis Tabs Bar */}
                <div className="px-4 sm:px-5 pt-2.5 border-b border-[#E5E2DC] bg-[#FFFFFF] flex items-center justify-between gap-4 shrink-0">
                  <div className="flex items-center gap-5" role="tablist">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'claims'}
                      onClick={() => setActiveTab('claims')}
                      className={`pb-2.5 text-xs font-medium inline-flex items-center gap-2 border-b-2 transition-colors ${
                        activeTab === 'claims'
                          ? 'border-[#141619] text-[#141619]'
                          : 'border-transparent text-[#6C737D] hover:text-[#141619]'
                      }`}
                    >
                      <CheckSquare className="w-3.5 h-3.5" />
                      <span>Claims Matrix</span>
                      <span className="font-mono-data text-[10px] px-1.5 py-0.5 rounded bg-[#F4F2EC] text-[#474D56] tabular-nums">
                        {activeDossier.claims.length}
                      </span>
                    </button>

                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'contradictions'}
                      onClick={() => setActiveTab('contradictions')}
                      className={`pb-2.5 text-xs font-medium inline-flex items-center gap-2 border-b-2 transition-colors ${
                        activeTab === 'contradictions'
                          ? 'border-[#141619] text-[#141619]'
                          : 'border-transparent text-[#6C737D] hover:text-[#141619]'
                      }`}
                    >
                      <GitCompareArrows className="w-3.5 h-3.5" />
                      <span>Contradictions</span>
                      <span
                        className={`font-mono-data text-[10px] px-1.5 py-0.5 rounded tabular-nums ${
                          activeDossier.contradictions.length > 0
                            ? 'bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA]'
                            : 'bg-[#F4F2EC] text-[#474D56]'
                        }`}
                      >
                        {activeDossier.contradictions.length}
                      </span>
                    </button>
                  </div>

                  {analyzing && (
                    <span className="pb-2.5 font-mono-data text-[10px] uppercase tracking-[0.1em] text-[#0F766E]">
                      Updating…
                    </span>
                  )}
                </div>

                {/* Tab Panel Body */}
                {activeTab === 'claims' ? (
                  <ClaimsMatrix
                    claims={activeDossier.claims}
                    sources={activeDossier.sources}
                    focusedClaimId={focusedClaimId}
                    activeJumpTarget={activeJumpTarget}
                    onJumpToCitation={handleJumpToCitation}
                    onClearFocus={() => setFocusedClaimId(null)}
                  />
                ) : (
                  <ContradictionsView
                    contradictions={activeDossier.contradictions}
                    sources={activeDossier.sources}
                    onInspectSide={handleInspectContradictionSide}
                    onFocusClaim={handleFocusClaimFromContradiction}
                  />
                )}
              </section>

              {/* Right Pane: Interactive Source Reader */}
              <section
                aria-label="Interactive source reader"
                className={`lg:col-span-6 xl:col-span-5 flex flex-col min-h-0 bg-[#FFFFFF] ${
                  mobilePane === 'reader' ? 'flex' : 'hidden lg:flex'
                }`}
              >
                <SourceReader
                  sources={activeDossier.sources}
                  claims={activeDossier.claims}
                  activeSourceId={activeSourceId}
                  activeJumpTarget={activeJumpTarget}
                  focusedClaimId={focusedClaimId}
                  onSelectSource={(id) => setActiveSourceId(id)}
                  onSelectClaimFromHighlight={handleSelectClaimFromHighlight}
                  onDeleteSource={handleDeleteSource}
                  onOpenAddSource={() => setAddSourceOpen(true)}
                />
              </section>
            </main>
          </>
        )}
      </div>

      {/* Modals & Drawers */}
      <NewDossierModal
        open={newDossierOpen}
        onClose={() => setNewDossierOpen(false)}
        onCreate={handleCreateDossier}
      />

      <AddSourceModal
        open={addSourceOpen}
        onClose={() => setAddSourceOpen(false)}
        onAddTextSource={handleAddTextSource}
        onAddUrlSource={handleAddUrlSource}
      />
    </div>
  );
}

function WorkspaceSkeleton() {
  return (
    <div className="flex-1 flex flex-col bg-[#FAF9F6] animate-pulse">
      <div className="p-6 bg-[#FFFFFF] border-b border-[#E5E2DC] space-y-3">
        <div className="h-4 w-32 bg-[#EAE7E0] rounded" />
        <div className="h-7 w-96 max-w-full bg-[#EAE7E0] rounded" />
        <div className="h-4 w-2/3 bg-[#F0EDE6] rounded" />
      </div>
      <div className="grid grid-cols-5 gap-4 px-6 py-3 border-b border-[#E5E2DC] bg-[#FAF9F6]">
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="h-10 bg-[#EAE7E0] rounded" />
        ))}
      </div>
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12">
        <div className="lg:col-span-7 p-6 space-y-3 border-r border-[#E5E2DC]">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-28 bg-[#FFFFFF] border border-[#E5E2DC] rounded" />
          ))}
        </div>
        <div className="lg:col-span-5 p-6 space-y-3 bg-[#FFFFFF]">
          <div className="h-6 w-48 bg-[#EAE7E0] rounded" />
          <div className="h-4 w-full bg-[#F0EDE6] rounded" />
          <div className="h-4 w-5/6 bg-[#F0EDE6] rounded" />
          <div className="h-4 w-4/5 bg-[#F0EDE6] rounded" />
        </div>
      </div>
    </div>
  );
}

export default App;
