import { useMemo } from 'react';
import { AlertOctagon, ArrowUpRight, FileSearch, ShieldCheck } from 'lucide-react';
import type {
  Contradiction,
  ContradictionSeverity,
  ContradictionSide,
  SourceDocument,
} from '../../shared/types';

interface ContradictionsViewProps {
  contradictions: Contradiction[];
  sources: SourceDocument[];
  onInspectSide: (contradiction: Contradiction, side: ContradictionSide) => void;
  onFocusClaim: (claimId: string) => void;
}

const SEVERITY_META: Record<
  ContradictionSeverity,
  { label: string; className: string }
> = {
  high: {
    label: 'High Severity',
    className: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
  },
  medium: {
    label: 'Medium Severity',
    className: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
  },
  low: {
    label: 'Low Severity',
    className: 'bg-[#F4F2EC] text-[#474D56] border-[#E5E2DC]',
  },
};

export function ContradictionsView({
  contradictions,
  sources,
  onInspectSide,
  onFocusClaim,
}: ContradictionsViewProps) {
  const sourceMap = useMemo(() => {
    const map = new Map<string, SourceDocument>();
    for (const s of sources) map.set(s.id, s);
    return map;
  }, [sources]);

  if (contradictions.length === 0) {
    return (
      <div className="p-4 sm:p-5">
        <div className="border border-[#E5E2DC] rounded bg-[#FFFFFF] p-8 text-center">
          <div className="w-9 h-9 rounded-full bg-[#ECFDF5] text-[#0F766E] border border-[#A7F3D0] flex items-center justify-center mx-auto">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <p className="font-serif-editorial text-base text-[#141619] mt-3">
            No contradictions detected across current sources
          </p>
          <p className="text-xs text-[#6C737D] mt-1 max-w-sm mx-auto">
            When two sources disagree on figures, timelines, or factual assertions, side-by-side conflict cards will appear here.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
      {contradictions.map((item) => {
        const sev = SEVERITY_META[item.severity];
        const sourceA = sourceMap.get(item.sideA.sourceId);
        const sourceB = sourceMap.get(item.sideB.sourceId);

        return (
          <article
            key={item.id}
            className="rounded border border-[#E5E2DC] bg-[#FFFFFF] overflow-hidden"
          >
            {/* Conflict Header */}
            <div className="px-4 py-3 border-b border-[#E5E2DC] bg-[#FAF9F6] flex items-start justify-between gap-3 flex-wrap">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium ${sev.className}`}
                  >
                    <AlertOctagon className="w-3 h-3" />
                    <span>{sev.label}</span>
                  </span>
                  <span className="font-mono-data text-[10px] uppercase tracking-[0.1em] text-[#6C737D]">
                    {item.topic}
                  </span>
                </div>
                <h3 className="text-[14px] font-semibold text-[#141619] mt-1.5 leading-snug">
                  {item.summary}
                </h3>
              </div>

              {item.claimId && (
                <button
                  type="button"
                  onClick={() => onFocusClaim(item.claimId)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#474D56] hover:text-[#141619] underline underline-offset-2 shrink-0"
                >
                  <span>Linked claim</span>
                  <ArrowUpRight className="w-3 h-3" />
                </button>
              )}
            </div>

            {/* Side-by-Side Comparison */}
            <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#E5E2DC]">
              <SidePanel
                label="Side A"
                side={item.sideA}
                source={sourceA}
                onInspect={() => onInspectSide(item, item.sideA)}
              />
              <SidePanel
                label="Side B"
                side={item.sideB}
                source={sourceB}
                onInspect={() => onInspectSide(item, item.sideB)}
              />
            </div>
          </article>
        );
      })}
    </div>
  );
}

interface SidePanelProps {
  label: string;
  side: ContradictionSide;
  source?: SourceDocument;
  onInspect: () => void;
}

function SidePanel({ label, side, source, onInspect }: SidePanelProps) {
  const reliability = source?.reliabilityScore;

  return (
    <div className="p-4 flex flex-col justify-between gap-3">
      <div>
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono-data text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6C737D]">
            {label}
          </span>
          {typeof reliability === 'number' && (
            <span
              className="font-mono-data text-[10px] tabular-nums px-1.5 py-0.5 rounded bg-[#F4F2EC] text-[#474D56] border border-[#E5E2DC]"
              title="Source reliability score"
            >
              Rel {reliability}/100
            </span>
          )}
        </div>

        <div className="mt-1 text-xs font-semibold text-[#141619] truncate">
          {source?.title ?? 'Unknown Source'}
        </div>
        {source && (
          <div className="font-mono-data text-[10px] text-[#6C737D] truncate">
            {source.publisher || source.author}
            {source.publishedAt ? ` · ${source.publishedAt}` : ''}
          </div>
        )}

        <p className="mt-2.5 text-xs font-medium text-[#2C3137] leading-relaxed">
          {side.assertion}
        </p>

        <blockquote className="mt-2.5 pl-3 border-l-2 border-[#B91C1C]/60 bg-[#FEF2F2]/40 py-2 pr-2.5 rounded-r text-xs text-[#2C3137] italic leading-relaxed">
          “{side.quote}”
        </blockquote>
      </div>

      <div className="pt-1">
        <button
          type="button"
          onClick={onInspect}
          disabled={!source}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-[#D1CCC2] bg-[#FAF9F6] text-[11px] font-medium text-[#141619] hover:bg-[#EFECE4] disabled:opacity-40 btn-press"
        >
          <FileSearch className="w-3.5 h-3.5 text-[#B91C1C]" />
          <span>Inspect in Source</span>
        </button>
      </div>
    </div>
  );
}
