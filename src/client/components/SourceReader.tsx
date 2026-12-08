import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ExternalLink,
  FileText,
  Globe,
  Newspaper,
  Plus,
  StickyNote,
  Trash2,
} from 'lucide-react';
import type {
  ExtractedClaim,
  SourceDocument,
  SourceType,
} from '../../shared/types';
import {
  buildHighlightedSegments,
  collectSourceHighlights,
  type ActiveJumpTarget,
  type SourceHighlight,
} from '../utils/highlightSegments';

interface SourceReaderProps {
  sources: SourceDocument[];
  claims: ExtractedClaim[];
  activeSourceId: string | null;
  activeJumpTarget: ActiveJumpTarget | null;
  focusedClaimId: string | null;
  onSelectSource: (sourceId: string) => void;
  onSelectClaimFromHighlight: (claimId: string) => void;
  onDeleteSource: (sourceId: string) => Promise<void>;
  onOpenAddSource: () => void;
}

const SOURCE_TYPE_ICON: Record<SourceType, typeof FileText> = {
  article: Newspaper,
  paper: BookOpen,
  report: FileText,
  note: StickyNote,
  url: Globe,
};

function reliabilityTone(score: number): string {
  if (score >= 80) return 'text-[#0F766E] bg-[#ECFDF5] border-[#A7F3D0]';
  if (score >= 60) return 'text-[#474D56] bg-[#F4F2EC] border-[#E5E2DC]';
  return 'text-[#B45309] bg-[#FFFBEB] border-[#FDE68A]';
}

export function SourceReader({
  sources,
  claims,
  activeSourceId,
  activeJumpTarget,
  focusedClaimId,
  onSelectSource,
  onSelectClaimFromHighlight,
  onDeleteSource,
  onOpenAddSource,
}: SourceReaderProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [inspectedHighlight, setInspectedHighlight] = useState<SourceHighlight | null>(null);

  const activeMarkRef = useRef<HTMLElement | null>(null);

  const activeSource = useMemo(() => {
    if (sources.length === 0) return null;
    return sources.find((s) => s.id === activeSourceId) ?? sources[0];
  }, [sources, activeSourceId]);

  const highlightsBySource = useMemo(() => {
    const map = new Map<string, SourceHighlight[]>();
    for (const s of sources) {
      map.set(s.id, collectSourceHighlights(s, claims));
    }
    return map;
  }, [sources, claims]);

  const currentHighlights = useMemo(() => {
    if (!activeSource) return [];
    return highlightsBySource.get(activeSource.id) ?? [];
  }, [activeSource, highlightsBySource]);

  const currentTarget =
    activeSource && activeJumpTarget && activeJumpTarget.sourceId === activeSource.id
      ? activeJumpTarget
      : null;

  const segments = useMemo(() => {
    if (!activeSource) return [];
    return buildHighlightedSegments(
      activeSource.content,
      currentHighlights,
      currentTarget,
      focusedClaimId,
    );
  }, [activeSource, currentHighlights, currentTarget, focusedClaimId]);

  // Smooth scroll to active jump target whenever nonce changes
  useEffect(() => {
    if (!currentTarget) return;
    const timer = window.setTimeout(() => {
      if (activeMarkRef.current) {
        activeMarkRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 50);
    return () => window.clearTimeout(timer);
  }, [currentTarget?.nonce, activeSource?.id]);

  // Reset inspected highlight when switching sources
  useEffect(() => {
    setInspectedHighlight(null);
    setConfirmDeleteId(null);
  }, [activeSource?.id]);

  const handleConfirmDelete = async (sourceId: string) => {
    setDeletingId(sourceId);
    try {
      await onDeleteSource(sourceId);
    } finally {
      setDeletingId(null);
      setConfirmDeleteId(null);
    }
  };

  if (sources.length === 0 || !activeSource) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-8 text-center bg-[#FFFFFF]">
        <div className="w-10 h-10 rounded border border-[#E5E2DC] bg-[#FAF9F6] flex items-center justify-center text-[#474D56]">
          <BookOpen className="w-5 h-5" />
        </div>
        <h3 className="font-serif-editorial text-lg font-medium text-[#141619] mt-3">
          Source Reader is empty
        </h3>
        <p className="text-xs text-[#6C737D] mt-1 max-w-xs leading-relaxed">
          Add primary documents, papers, or article URLs to inspect exact character-offset citations side by side.
        </p>
        <button
          type="button"
          onClick={onOpenAddSource}
          className="mt-4 inline-flex items-center gap-1.5 h-9 px-3.5 rounded bg-[#141619] text-[#FAF9F6] hover:bg-[#272B30] text-xs font-medium btn-press"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add First Source</span>
        </button>
      </div>
    );
  }

  let attachedActiveRef = false;
  const TypeIcon = SOURCE_TYPE_ICON[activeSource.type] ?? FileText;

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#FFFFFF]">
      {/* Source Selector Tabs Strip */}
      <div className="px-3 sm:px-4 py-2 border-b border-[#E5E2DC] bg-[#FAF9F6] flex items-center gap-1.5 overflow-x-auto shrink-0">
        {sources.map((src) => {
          const isSelected = src.id === activeSource.id;
          const Icon = SOURCE_TYPE_ICON[src.type] ?? FileText;
          const spanCount = highlightsBySource.get(src.id)?.length ?? 0;

          return (
            <button
              key={src.id}
              type="button"
              onClick={() => onSelectSource(src.id)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border text-xs shrink-0 transition-colors ${
                isSelected
                  ? 'bg-[#FFFFFF] text-[#141619] border-[#141619] font-medium shadow-[0_1px_2px_rgba(20,22,25,0.05)]'
                  : 'bg-transparent text-[#474D56] border-transparent hover:bg-[#EFECE4] hover:text-[#141619]'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0 opacity-75" />
              <span className="max-w-[160px] truncate">{src.title}</span>
              <span
                className={`font-mono-data text-[10px] tabular-nums px-1 py-0.2 rounded border ${reliabilityTone(
                  src.reliabilityScore,
                )}`}
                title={`Reliability ${src.reliabilityScore}/100`}
              >
                {src.reliabilityScore}
              </span>
              {spanCount > 0 && (
                <span className="font-mono-data text-[10px] text-[#8B919A] tabular-nums">
                  ({spanCount})
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Active Source Metadata Bar */}
      <div className="px-5 py-3.5 border-b border-[#E5E2DC] bg-[#FFFFFF] shrink-0">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center flex-wrap gap-2">
              <span className="inline-flex items-center gap-1 font-mono-data text-[10px] uppercase tracking-[0.1em] text-[#6C737D]">
                <TypeIcon className="w-3 h-3" />
                <span>{activeSource.type}</span>
              </span>
              <span
                className={`font-mono-data text-[10px] tabular-nums px-1.5 py-0.5 rounded border font-medium ${reliabilityTone(
                  activeSource.reliabilityScore,
                )}`}
              >
                Reliability {activeSource.reliabilityScore}/100
              </span>
              {activeSource.publishedAt && (
                <span className="font-mono-data text-[10px] text-[#6C737D]">
                  {activeSource.publishedAt}
                </span>
              )}
            </div>

            <h2 className="font-serif-editorial text-lg font-semibold text-[#141619] leading-snug mt-1">
              {activeSource.title}
            </h2>

            <div className="mt-1 flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs text-[#474D56]">
              {activeSource.author && <span>{activeSource.author}</span>}
              {activeSource.author && activeSource.publisher && (
                <span className="text-[#C7C2B8]">·</span>
              )}
              {activeSource.publisher && (
                <span className="font-medium text-[#2C3137]">{activeSource.publisher}</span>
              )}
              {activeSource.url && (
                <a
                  href={activeSource.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[#0F766E] hover:underline ml-1"
                >
                  <span>Original</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>

          {/* Delete Source Control */}
          <div className="shrink-0">
            {confirmDeleteId === activeSource.id ? (
              <div className="flex items-center gap-1.5 bg-[#FEF2F2] border border-[#FECACA] rounded px-2 py-1">
                <span className="text-[11px] text-[#B91C1C] font-medium">Remove?</span>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  disabled={deletingId === activeSource.id}
                  className="px-1.5 py-0.5 text-[11px] text-[#474D56] hover:text-[#141619]"
                >
                  No
                </button>
                <button
                  type="button"
                  onClick={() => handleConfirmDelete(activeSource.id)}
                  disabled={deletingId === activeSource.id}
                  className="px-2 py-0.5 rounded text-[11px] font-medium bg-[#B91C1C] text-white hover:bg-[#991B1B] disabled:opacity-50"
                >
                  {deletingId === activeSource.id ? '…' : 'Yes'}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteId(activeSource.id)}
                title="Remove source from dossier"
                aria-label={`Remove source ${activeSource.title}`}
                className="p-1.5 rounded text-[#8B919A] hover:text-[#B91C1C] hover:bg-[#FEF2F2] transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Highlight Legend */}
        <div className="mt-2.5 pt-2 border-t border-[#F0EDE6] flex items-center justify-between flex-wrap gap-2 text-[11px] text-[#6C737D]">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2 rounded-xs bg-[#0F766E]/20 border-b-2 border-[#0F766E]" />
              <span>Supports</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2 rounded-xs bg-[#B91C1C]/20 border-b-2 border-[#B91C1C]" />
              <span>Contradicts</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2 rounded-xs bg-[#B45309]/20 border-b-2 border-[#B45309]" />
              <span>Neutral</span>
            </span>
          </div>
          <span className="font-mono-data text-[10px] tabular-nums">
            {currentHighlights.length} citation span{currentHighlights.length === 1 ? '' : 's'} ·{' '}
            {activeSource.content.length.toLocaleString()} chars
          </span>
        </div>
      </div>

      {/* Document Content with Exact Character-Offset Highlights */}
      <div className="flex-1 overflow-y-auto px-5 sm:px-7 py-5 bg-[#FFFEFC]">
        <div className="max-w-[68ch] text-[14.5px] leading-[1.82] text-[#1D2024] whitespace-pre-wrap break-words font-normal">
          {segments.map((seg) => {
            if (!seg.highlight) {
              return <span key={seg.key}>{seg.text}</span>;
            }

            const stance = seg.highlight.stance;
            const markClass =
              stance === 'supports'
                ? 'citation-mark citation-mark-supports'
                : stance === 'contradicts'
                  ? 'citation-mark citation-mark-contradicts'
                  : 'citation-mark citation-mark-neutral';

            const activeClass = seg.isActive
              ? stance === 'supports'
                ? 'citation-active-supports'
                : stance === 'contradicts'
                  ? 'citation-active-contradicts'
                  : 'citation-active-neutral'
              : '';

            const shouldAttachRef = seg.isActive && !attachedActiveRef;
            if (shouldAttachRef) attachedActiveRef = true;

            const pulseKey = seg.isActive && currentTarget ? `${seg.key}-${currentTarget.nonce}` : seg.key;

            return (
              <mark
                key={pulseKey}
                ref={shouldAttachRef ? activeMarkRef : undefined}
                role="button"
                tabIndex={0}
                onMouseEnter={() => setInspectedHighlight(seg.highlight ?? null)}
                onClick={() => {
                  if (seg.highlight) {
                    setInspectedHighlight(seg.highlight);
                    onSelectClaimFromHighlight(seg.highlight.claimId);
                  }
                }}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && seg.highlight) {
                    e.preventDefault();
                    setInspectedHighlight(seg.highlight);
                    onSelectClaimFromHighlight(seg.highlight.claimId);
                  }
                }}
                title={`[${stance}] Offset ${seg.highlight.startOffset}–${seg.highlight.endOffset} · Click to focus linked claim`}
                className={`${markClass} ${activeClass}`}
              >
                {seg.text}
              </mark>
            );
          })}
        </div>
      </div>

      {/* Footer Span Inspector Bar */}
      <div className="px-5 py-2 border-t border-[#E5E2DC] bg-[#FAF9F6] flex items-center justify-between gap-3 shrink-0 min-h-[34px]">
        {inspectedHighlight ? (
          <>
            <div className="flex items-center gap-2 min-w-0 text-xs">
              <span className="font-mono-data text-[10px] px-1.5 py-0.5 rounded bg-[#FFFFFF] border border-[#E5E2DC] text-[#474D56] tabular-nums shrink-0">
                [{inspectedHighlight.startOffset}..{inspectedHighlight.endOffset}]
              </span>
              <span className="truncate text-[#2C3137]">
                {inspectedHighlight.claimText}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onSelectClaimFromHighlight(inspectedHighlight.claimId)}
              className="font-mono-data text-[10px] uppercase tracking-[0.08em] text-[#0F766E] hover:underline shrink-0"
            >
              Focus claim
            </button>
          </>
        ) : (
          <span className="text-[11px] text-[#6C737D]">
            Click any highlighted passage to focus its linked claim in the verification matrix.
          </span>
        )}
      </div>
    </div>
  );
}
