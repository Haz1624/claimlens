import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Download,
  FileCode2,
  FileText,
  Loader2,
  Menu,
  Plus,
  RefreshCw,
} from 'lucide-react';
import type { ExportFormat, ResearchDossier } from '../../shared/types';
import { api } from '../api';

interface WorkspaceHeaderProps {
  dossier: ResearchDossier;
  analyzing: boolean;
  onOpenMobileSidebar: () => void;
  onRunAnalysis: () => void;
  onOpenAddSource: () => void;
}

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function WorkspaceHeader({
  dossier,
  analyzing,
  onOpenMobileSidebar,
  onRunAnalysis,
  onOpenAddSource,
}: WorkspaceHeaderProps) {
  const [exportOpen, setExportOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!exportOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [exportOpen]);

  const verifiedCount = dossier.claims.filter((c) => c.status === 'verified').length;
  const contestedCount = dossier.claims.filter((c) => c.status === 'contested').length;
  const unverifiedCount = dossier.claims.filter((c) => c.status === 'unverified').length;
  const contradictionCount = dossier.contradictions.length;
  const avgConfidence =
    dossier.claims.length > 0
      ? Math.round(
          dossier.claims.reduce((acc, c) => acc + c.confidence, 0) / dossier.claims.length,
        )
      : 0;

  const triggerExport = (format: ExportFormat) => {
    setExportOpen(false);
    const url = api.getExportUrl(dossier.id, format);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${dossier.id}.${format === 'markdown' ? 'md' : 'json'}`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  };

  return (
    <header className="bg-[#FFFFFF] border-b border-[#E5E2DC] shrink-0">
      {/* Upper title & actions row */}
      <div className="px-4 sm:px-6 py-4 flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileSidebar}
            aria-label="Open dossiers menu"
            className="lg:hidden mt-1 p-1.5 rounded border border-[#E5E2DC] text-[#474D56] hover:bg-[#F4F2EC] btn-press shrink-0"
          >
            <Menu className="w-4 h-4" />
          </button>

          <div className="min-w-0">
            <div className="flex items-center flex-wrap gap-2">
              <span className="font-mono-data text-[10px] font-medium uppercase tracking-[0.12em] px-2 py-0.5 rounded bg-[#F4F2EC] text-[#474D56] border border-[#E5E2DC]">
                {dossier.topic}
              </span>
              <span className="font-mono-data text-[11px] text-[#6C737D]">
                Updated {formatShortDate(dossier.updatedAt)}
              </span>
              <span className="font-mono-data text-[11px] text-[#8B919A]">
                · {dossier.sources.length} source{dossier.sources.length === 1 ? '' : 's'}
              </span>
            </div>

            <h1 className="font-serif-editorial text-2xl sm:text-[26px] font-semibold text-[#141619] tracking-[-0.015em] leading-tight mt-1.5">
              {dossier.title}
            </h1>

            {dossier.description && (
              <p className="text-[13px] text-[#474D56] mt-1 max-w-3xl leading-relaxed line-clamp-2">
                {dossier.description}
              </p>
            )}
          </div>
        </div>

        {/* Action controls */}
        <div className="flex items-center flex-wrap gap-2 shrink-0 xl:pt-1">
          <button
            type="button"
            onClick={onOpenAddSource}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded border border-[#D1CCC2] bg-[#FFFFFF] text-[#141619] hover:bg-[#F4F2EC] text-xs font-medium btn-press"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Source</span>
          </button>

          <button
            type="button"
            onClick={onRunAnalysis}
            disabled={analyzing || dossier.sources.length === 0}
            title={
              dossier.sources.length === 0
                ? 'Add at least one source before running verification'
                : 'Re-run claim extraction and contradiction detection'
            }
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded bg-[#141619] text-[#FAF9F6] hover:bg-[#272B30] disabled:opacity-45 disabled:cursor-not-allowed text-xs font-medium btn-press"
          >
            {analyzing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>{analyzing ? 'Verifying…' : 'Re-run Verification'}</span>
          </button>

          <div className="relative" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => setExportOpen((prev) => !prev)}
              aria-expanded={exportOpen}
              aria-haspopup="menu"
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded border border-[#D1CCC2] bg-[#FFFFFF] text-[#141619] hover:bg-[#F4F2EC] text-xs font-medium btn-press"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export</span>
              <ChevronDown className="w-3.5 h-3.5 text-[#6C737D]" />
            </button>

            {exportOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-1.5 w-48 rounded border border-[#D1CCC2] bg-[#FFFFFF] shadow-lg py-1 z-30"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => triggerExport('markdown')}
                  className="w-full px-3 py-2 text-left text-xs text-[#141619] hover:bg-[#F4F2EC] flex items-center gap-2.5"
                >
                  <FileText className="w-3.5 h-3.5 text-[#474D56]" />
                  <div>
                    <div className="font-medium">Markdown Brief</div>
                    <div className="text-[10px] text-[#6C737D]">Editorial report (.md)</div>
                  </div>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => triggerExport('json')}
                  className="w-full px-3 py-2 text-left text-xs text-[#141619] hover:bg-[#F4F2EC] flex items-center gap-2.5"
                >
                  <FileCode2 className="w-3.5 h-3.5 text-[#474D56]" />
                  <div>
                    <div className="font-medium">Structured JSON</div>
                    <div className="text-[10px] text-[#6C737D]">Full dossier data (.json)</div>
                  </div>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Verification Stats Strip */}
      <div className="border-t border-[#E5E2DC] bg-[#FAF9F6] px-4 sm:px-6">
        <div className="grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[#E5E2DC]">
          <StatCell
            label="Verified"
            value={verifiedCount}
            tone="verified"
            sub={
              dossier.claims.length > 0
                ? `${Math.round((verifiedCount / dossier.claims.length) * 100)}% of claims`
                : 'No claims'
            }
          />
          <StatCell
            label="Contested"
            value={contestedCount}
            tone={contestedCount > 0 ? 'contested' : 'neutral'}
            sub={contestedCount > 0 ? 'Conflicting evidence' : 'None flagged'}
          />
          <StatCell
            label="Unverified"
            value={unverifiedCount}
            tone={unverifiedCount > 0 ? 'unverified' : 'neutral'}
            sub="Single-source or weak"
          />
          <StatCell
            label="Contradictions"
            value={contradictionCount}
            tone={contradictionCount > 0 ? 'contested' : 'neutral'}
            sub={contradictionCount > 0 ? 'Side-by-side pairs' : 'No conflicts'}
          />
          <StatCell
            label="Avg Confidence"
            value={`${avgConfidence}%`}
            tone="ink"
            sub={`${dossier.claims.length} total claim${dossier.claims.length === 1 ? '' : 's'}`}
            className="col-span-2 sm:col-span-1"
          />
        </div>
      </div>
    </header>
  );
}

interface StatCellProps {
  label: string;
  value: number | string;
  sub: string;
  tone: 'verified' | 'contested' | 'unverified' | 'neutral' | 'ink';
  className?: string;
}

function StatCell({ label, value, sub, tone, className = '' }: StatCellProps) {
  const valueColor =
    tone === 'verified'
      ? 'text-[#0F766E]'
      : tone === 'contested'
        ? 'text-[#B91C1C]'
        : tone === 'unverified'
          ? 'text-[#B45309]'
          : 'text-[#141619]';

  const dotColor =
    tone === 'verified'
      ? 'bg-[#0F766E]'
      : tone === 'contested'
        ? 'bg-[#B91C1C]'
        : tone === 'unverified'
          ? 'bg-[#B45309]'
          : 'bg-[#8B919A]';

  return (
    <div className={`py-2.5 sm:px-4 first:sm:pl-0 last:sm:pr-0 ${className}`}>
      <div className="flex items-center gap-1.5">
        <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} aria-hidden="true" />
        <span className="font-mono-data text-[10px] uppercase tracking-[0.1em] text-[#6C737D]">
          {label}
        </span>
      </div>
      <div className="mt-0.5 flex items-baseline gap-2">
        <span className={`font-mono-data text-lg font-semibold tabular-nums ${valueColor}`}>
          {value}
        </span>
        <span className="text-[11px] text-[#6C737D] truncate">{sub}</span>
      </div>
    </div>
  );
}
