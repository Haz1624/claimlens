import { ChevronDown, ChevronUp, FileSpreadsheet } from 'lucide-react';
import type { AnalysisEngineMode } from '../../shared/types';

interface ExecutiveSummaryBannerProps {
  summary: string;
  open: boolean;
  onToggle: () => void;
  lastRunMeta: {
    engine: AnalysisEngineMode;
    durationMs: number;
  } | null;
}

export function ExecutiveSummaryBanner({
  summary,
  open,
  onToggle,
  lastRunMeta,
}: ExecutiveSummaryBannerProps) {
  if (!summary.trim()) return null;

  return (
    <section className="border-b border-[#E5E2DC] bg-[#FFFFFF]">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="w-full px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#FAF9F6] transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          <FileSpreadsheet className="w-3.5 h-3.5 text-[#474D56] shrink-0" />
          <span className="font-mono-data text-[11px] font-medium uppercase tracking-[0.1em] text-[#141619]">
            Executive Summary
          </span>
          {!open && (
            <span className="text-xs text-[#6C737D] truncate hidden sm:inline">
              — {summary}
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {lastRunMeta && (
            <span className="font-mono-data text-[10px] text-[#6C737D] tabular-nums hidden sm:inline">
              {lastRunMeta.engine} · {lastRunMeta.durationMs}ms
            </span>
          )}
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#474D56]">
            <span>{open ? 'Hide' : 'Show'}</span>
            {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </span>
        </div>
      </button>

      {open && (
        <div className="px-4 sm:px-6 pb-3.5 pt-0.5">
          <div className="pl-3.5 border-l-2 border-[#141619] text-[13px] leading-relaxed text-[#2C3137] max-w-4xl">
            {summary}
          </div>
        </div>
      )}
    </section>
  );
}
