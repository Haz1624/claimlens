import { useState } from 'react';
import {
  FileText,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RotateCcw,
  Scale,
  Trash2,
  X,
} from 'lucide-react';
import type { DossierSummary } from '../../shared/types';
import type { HealthWithStorage } from '../api';

interface SidebarProps {
  dossiers: DossierSummary[];
  activeDossierId: string | null;
  collapsed: boolean;
  mobileOpen: boolean;
  health: HealthWithStorage | null;
  isSandbox: boolean;
  loading: boolean;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onSelectDossier: (id: string) => void;
  onOpenNewDossier: () => void;
  onDeleteDossier: (id: string) => Promise<void>;
  onResetSandbox: () => void;
}

export function Sidebar({
  dossiers,
  activeDossierId,
  collapsed,
  mobileOpen,
  health,
  isSandbox,
  loading,
  onToggleCollapse,
  onCloseMobile,
  onSelectDossier,
  onOpenNewDossier,
  onDeleteDossier,
  onResetSandbox,
}: SidebarProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const handleConfirmDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await onDeleteDossier(id);
    } finally {
      setDeletingId(null);
      setConfirmDeleteId(null);
    }
  };

  const sidebarContent = (isMobileDrawer: boolean) => {
    const isSlim = !isMobileDrawer && collapsed;

    return (
      <aside
        className={`flex h-full flex-col bg-[#F5F3EE] border-r border-[#E5E2DC] text-[#141619] transition-[width] duration-200 select-none ${
          isMobileDrawer ? 'w-72' : isSlim ? 'w-14' : 'w-72'
        }`}
      >
        {/* Masthead */}
        <div
          className={`flex items-center border-b border-[#E5E2DC] h-14 shrink-0 ${
            isSlim ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          {!isSlim && (
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-7 h-7 rounded bg-[#141619] text-[#FAF9F6] flex items-center justify-center shrink-0">
                <Scale className="w-4 h-4" strokeWidth={1.8} />
              </div>
              <div className="min-w-0">
                <div className="font-serif-editorial text-[17px] font-semibold tracking-tight leading-none text-[#141619]">
                  ClaimLens
                </div>
                <div className="font-mono-data text-[10px] uppercase tracking-[0.12em] text-[#6C737D] mt-0.5">
                  Verification Desk
                </div>
              </div>
            </div>
          )}

          {isMobileDrawer ? (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close dossier sidebar"
              className="p-1.5 rounded text-[#474D56] hover:bg-[#E9E5DC] hover:text-[#141619] btn-press"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={isSlim ? 'Expand dossier sidebar' : 'Collapse dossier sidebar'}
              title={isSlim ? 'Expand sidebar' : 'Collapse sidebar'}
              className="p-1.5 rounded text-[#474D56] hover:bg-[#E9E5DC] hover:text-[#141619] btn-press"
            >
              {isSlim ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
          )}
        </div>

        {/* New Dossier CTA */}
        <div className={`border-b border-[#E5E2DC] shrink-0 ${isSlim ? 'p-2' : 'p-3'}`}>
          <button
            type="button"
            onClick={() => {
              onOpenNewDossier();
              if (isMobileDrawer) onCloseMobile();
            }}
            title="New Research Dossier"
            className={`w-full flex items-center justify-center gap-2 rounded bg-[#141619] text-[#FAF9F6] hover:bg-[#272B30] font-medium text-xs btn-press ${
              isSlim ? 'h-9 px-0' : 'h-9 px-3'
            }`}
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            {!isSlim && <span>New Dossier</span>}
          </button>
        </div>

        {/* Dossier List */}
        <div className="flex-1 overflow-y-auto py-2">
          {!isSlim && (
            <div className="px-4 py-1.5 flex items-center justify-between">
              <span className="font-mono-data text-[10px] font-medium uppercase tracking-[0.12em] text-[#6C737D]">
                Research Dossiers
              </span>
              <span className="font-mono-data text-[10px] text-[#6C737D] tabular-nums">
                {dossiers.length}
              </span>
            </div>
          )}

          {loading && dossiers.length === 0 ? (
            <div className={`space-y-2 ${isSlim ? 'px-2' : 'px-3'} mt-1`}>
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className={`rounded bg-[#EAE7E0] animate-pulse ${isSlim ? 'h-9' : 'h-16'}`}
                />
              ))}
            </div>
          ) : dossiers.length === 0 ? (
            !isSlim && (
              <div className="px-4 py-6 text-center">
                <p className="text-xs text-[#6C737D]">No dossiers yet.</p>
                <p className="text-[11px] text-[#8B919A] mt-1">
                  Create one to begin verifying sources.
                </p>
              </div>
            )
          ) : (
            <ul className={`space-y-0.5 ${isSlim ? 'px-1.5' : 'px-2'}`}>
              {dossiers.map((item) => {
                const isActive = item.id === activeDossierId;
                const isConfirming = confirmDeleteId === item.id;

                if (isSlim) {
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => onSelectDossier(item.id)}
                        title={`${item.title} (${item.claimCount} claims, ${item.contradictionCount} contradictions)`}
                        className={`relative w-full h-9 rounded flex items-center justify-center btn-press ${
                          isActive
                            ? 'bg-[#FFFFFF] text-[#141619] border border-[#D1CCC2] shadow-[0_1px_2px_rgba(20,22,25,0.04)]'
                            : 'text-[#474D56] hover:bg-[#EAE7E0] hover:text-[#141619]'
                        }`}
                      >
                        <FileText className="w-4 h-4" />
                        {item.contradictionCount > 0 && (
                          <span
                            className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#B91C1C]"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    </li>
                  );
                }

                return (
                  <li key={item.id} className="group relative">
                    <div
                      className={`rounded transition-colors border ${
                        isActive
                          ? 'bg-[#FFFFFF] border-[#D1CCC2] shadow-[0_1px_2px_rgba(20,22,25,0.04)]'
                          : 'border-transparent hover:bg-[#ECE9E2]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectDossier(item.id);
                          if (isMobileDrawer) onCloseMobile();
                        }}
                        className="w-full text-left px-3 py-2.5 pr-8 focus:outline-none"
                      >
                        <div className="text-[13px] font-medium text-[#141619] leading-snug line-clamp-2">
                          {item.title}
                        </div>
                        <div className="mt-1.5 flex items-center flex-wrap gap-x-2.5 gap-y-1 font-mono-data text-[10px] tabular-nums text-[#6C737D]">
                          <span>{item.sourceCount} src</span>
                          <span>{item.claimCount} claims</span>
                          {item.contradictionCount > 0 ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] font-medium">
                              {item.contradictionCount} conflict
                              {item.contradictionCount === 1 ? '' : 's'}
                            </span>
                          ) : item.verifiedCount > 0 ? (
                            <span className="text-[#0F766E]">
                              {item.verifiedCount} verified
                            </span>
                          ) : null}
                        </div>
                      </button>

                      {!isConfirming ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDeleteId(item.id);
                          }}
                          aria-label={`Delete dossier ${item.title}`}
                          title="Delete dossier"
                          className="absolute top-2.5 right-2 p-1 rounded text-[#8B919A] opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-[#B91C1C] hover:bg-[#FEF2F2] transition-opacity"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <div className="px-3 pb-2.5 pt-1 flex items-center justify-between gap-2 border-t border-[#E5E2DC] bg-[#FAF9F6] rounded-b">
                          <span className="text-[11px] text-[#B91C1C] font-medium">
                            Delete dossier?
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              disabled={deletingId === item.id}
                              className="px-2 py-0.5 rounded text-[11px] text-[#474D56] hover:bg-[#E5E2DC]"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => handleConfirmDelete(item.id)}
                              disabled={deletingId === item.id}
                              className="px-2 py-0.5 rounded text-[11px] font-medium bg-[#B91C1C] text-white hover:bg-[#991B1B] disabled:opacity-50"
                            >
                              {deletingId === item.id ? 'Removing…' : 'Delete'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Footer engine telemetry */}
        <div
          className={`border-t border-[#E5E2DC] shrink-0 ${
            isSlim ? 'py-2.5 flex flex-col items-center gap-2' : 'px-4 py-2.5 space-y-2'
          }`}
        >
          {isSlim ? (
            <>
              <span
                title={
                  health
                    ? `API v${health.version} (${health.llmConfigured ? 'LLM + Deterministic' : 'Deterministic Engine'}${isSandbox ? ' · Sandbox' : ''})`
                    : 'Checking API status'
                }
                className={`w-2 h-2 rounded-full ${
                  health ? 'bg-[#0F766E]' : 'bg-[#B45309]'
                }`}
              />
              {isSandbox && (
                <button
                  type="button"
                  onClick={onResetSandbox}
                  title="Reset demo dossiers"
                  aria-label="Reset demo dossiers"
                  className="p-1 rounded text-[#6C737D] hover:bg-[#EAE7E0] hover:text-[#141619] btn-press"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
            </>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2 text-[11px] text-[#6C737D]">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      health ? 'bg-[#0F766E]' : 'bg-[#B45309]'
                    }`}
                  />
                  <span className="font-mono-data text-[10px] truncate">
                    {health
                      ? health.llmConfigured
                        ? 'LLM + Rules'
                        : 'Deterministic'
                      : 'Connecting…'}
                  </span>
                  {isSandbox && (
                    <span
                      title="Changes are stored privately in your browser"
                      className="font-mono-data text-[9px] uppercase tracking-[0.08em] px-1.5 py-0.5 rounded bg-[#FFFFFF] text-[#474D56] border border-[#D1CCC2] shrink-0"
                    >
                      Sandbox
                    </span>
                  )}
                </div>
                {health && (
                  <span className="font-mono-data text-[10px] text-[#8B919A] shrink-0">
                    v{health.version}
                  </span>
                )}
              </div>

              {isSandbox && (
                <button
                  type="button"
                  onClick={() => {
                    onResetSandbox();
                    if (isMobileDrawer) onCloseMobile();
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 h-7 px-2.5 rounded border border-[#D1CCC2] bg-[#FFFFFF] text-[11px] font-medium text-[#474D56] hover:bg-[#EFECE4] hover:text-[#141619] btn-press"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset demo</span>
                </button>
              )}
            </>
          )}
        </div>
      </aside>
    );
  };

  return (
    <>
      {/* Desktop sidebar */}
      <div className="hidden lg:block h-full shrink-0">{sidebarContent(false)}</div>

      {/* Mobile slide-over */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#141619]/35 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full shadow-xl">{sidebarContent(true)}</div>
        </div>
      )}
    </>
  );
}
