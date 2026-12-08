import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  HelpCircle,
  Search,
  X,
} from 'lucide-react';
import type {
  CitationSpan,
  CitationStance,
  ClaimStatus,
  ExtractedClaim,
  SourceDocument,
} from '../../shared/types';
import type { ActiveJumpTarget } from '../utils/highlightSegments';

interface ClaimsMatrixProps {
  claims: ExtractedClaim[];
  sources: SourceDocument[];
  focusedClaimId: string | null;
  activeJumpTarget: ActiveJumpTarget | null;
  onJumpToCitation: (claim: ExtractedClaim, span: CitationSpan) => void;
  onClearFocus: () => void;
}

type StatusFilter = 'all' | ClaimStatus;

const STATUS_META: Record<
  ClaimStatus,
  {
    label: string;
    badgeClass: string;
    barClass: string;
    icon: typeof CheckCircle2;
  }
> = {
  verified: {
    label: 'Verified',
    badgeClass: 'bg-[#ECFDF5] text-[#0F766E] border-[#A7F3D0]',
    barClass: 'bg-[#0F766E]',
    icon: CheckCircle2,
  },
  contested: {
    label: 'Contested',
    badgeClass: 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]',
    barClass: 'bg-[#B91C1C]',
    icon: AlertTriangle,
  },
  unverified: {
    label: 'Unverified',
    badgeClass: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
    barClass: 'bg-[#B45309]',
    icon: HelpCircle,
  },
};

const STANCE_PILL_STYLES: Record<
  CitationStance,
  { dot: string; label: string; idle: string; active: string }
> = {
  supports: {
    dot: 'bg-[#0F766E]',
    label: 'supports',
    idle: 'bg-[#FAF9F6] text-[#141619] border-[#E5E2DC] hover:border-[#0F766E] hover:bg-[#ECFDF5]',
    active: 'bg-[#ECFDF5] text-[#0F766E] border-[#0F766E] ring-1 ring-[#0F766E]/30',
  },
  contradicts: {
    dot: 'bg-[#B91C1C]',
    label: 'contradicts',
    idle: 'bg-[#FAF9F6] text-[#141619] border-[#E5E2DC] hover:border-[#B91C1C] hover:bg-[#FEF2F2]',
    active: 'bg-[#FEF2F2] text-[#B91C1C] border-[#B91C1C] ring-1 ring-[#B91C1C]/30',
  },
  neutral: {
    dot: 'bg-[#B45309]',
    label: 'neutral',
    idle: 'bg-[#FAF9F6] text-[#141619] border-[#E5E2DC] hover:border-[#B45309] hover:bg-[#FFFBEB]',
    active: 'bg-[#FFFBEB] text-[#B45309] border-[#B45309] ring-1 ring-[#B45309]/30',
  },
};

export function ClaimsMatrix({
  claims,
  sources,
  focusedClaimId,
  activeJumpTarget,
  onJumpToCitation,
  onClearFocus,
}: ClaimsMatrixProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const cardRefs = useRef<Map<string, HTMLElement>>(new Map());

  const sourceMap = useMemo(() => {
    const map = new Map<string, SourceDocument>();
    for (const s of sources) map.set(s.id, s);
    return map;
  }, [sources]);

  // Ensure focused claim is visible and scrolled into view when triggered from Source Reader
  useEffect(() => {
    if (!focusedClaimId) return;
    const targetClaim = claims.find((c) => c.id === focusedClaimId);
    if (!targetClaim) return;

    if (statusFilter !== 'all' && targetClaim.status !== statusFilter) {
      setStatusFilter('all');
    }
    if (searchQuery.trim()) {
      setSearchQuery('');
    }

    const timer = window.setTimeout(() => {
      const node = cardRefs.current.get(focusedClaimId);
      if (node) {
        node.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 60);

    return () => window.clearTimeout(timer);
  }, [focusedClaimId, claims]);

  const counts = useMemo(() => {
    return {
      all: claims.length,
      verified: claims.filter((c) => c.status === 'verified').length,
      contested: claims.filter((c) => c.status === 'contested').length,
      unverified: claims.filter((c) => c.status === 'unverified').length,
    };
  }, [claims]);

  const filteredClaims = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return claims.filter((claim) => {
      if (statusFilter !== 'all' && claim.status !== statusFilter) return false;
      if (!q) return true;
      if (claim.text.toLowerCase().includes(q)) return true;
      if (claim.category.toLowerCase().includes(q)) return true;
      if (claim.numericValues?.some((nv) => nv.raw.toLowerCase().includes(q))) return true;
      if (
        claim.citations.some((c) => {
          const srcTitle = sourceMap.get(c.sourceId)?.title.toLowerCase() ?? '';
          return srcTitle.includes(q) || c.quote.toLowerCase().includes(q);
        })
      ) {
        return true;
      }
      return false;
    });
  }, [claims, statusFilter, searchQuery, sourceMap]);

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Filter & Search Toolbar */}
      <div className="px-4 sm:px-5 py-3 border-b border-[#E5E2DC] bg-[#FAF9F6] space-y-2.5 shrink-0">
        <div className="flex items-center flex-wrap gap-1.5">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'verified', label: 'Verified' },
              { id: 'contested', label: 'Contested' },
              { id: 'unverified', label: 'Unverified' },
            ] as const
          ).map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium border transition-colors ${
                  active
                    ? 'bg-[#141619] text-[#FAF9F6] border-[#141619]'
                    : 'bg-[#FFFFFF] text-[#474D56] border-[#E5E2DC] hover:border-[#C7C2B8] hover:text-[#141619]'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`font-mono-data text-[10px] tabular-nums ${
                    active ? 'text-[#D1CCC2]' : 'text-[#8B919A]'
                  }`}
                >
                  {counts[tab.id]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[#6C737D] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter claims, figures, categories, or sources…"
            aria-label="Search claims"
            className="w-full h-8 pl-8 pr-8 rounded border border-[#E5E2DC] bg-[#FFFFFF] text-xs text-[#141619] placeholder:text-[#8B919A] focus:outline-none focus:border-[#141619]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-[#6C737D] hover:text-[#141619]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Claims List */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
        {claims.length === 0 ? (
          <div className="border border-dashed border-[#D1CCC2] rounded bg-[#FFFFFF] p-8 text-center">
            <p className="font-serif-editorial text-base text-[#141619]">
              No extracted claims yet
            </p>
            <p className="text-xs text-[#6C737D] mt-1 max-w-sm mx-auto">
              Add source documents and click <strong className="text-[#141619]">Re-run Verification</strong> to extract factual claims and map citation spans.
            </p>
          </div>
        ) : filteredClaims.length === 0 ? (
          <div className="border border-[#E5E2DC] rounded bg-[#FFFFFF] p-6 text-center">
            <p className="text-xs text-[#474D56]">
              No claims match the current filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setStatusFilter('all');
                setSearchQuery('');
              }}
              className="mt-2 text-xs font-medium text-[#141619] underline underline-offset-2 hover:text-[#474D56]"
            >
              Reset filters
            </button>
          </div>
        ) : (
          filteredClaims.map((claim) => {
            const meta = STATUS_META[claim.status];
            const StatusIcon = meta.icon;
            const isFocused = focusedClaimId === claim.id;

            return (
              <article
                key={claim.id}
                ref={(el) => {
                  if (el) cardRefs.current.set(claim.id, el);
                  else cardRefs.current.delete(claim.id);
                }}
                onClick={() => {
                  if (isFocused) onClearFocus();
                }}
                className={`rounded border bg-[#FFFFFF] p-4 transition-all ${
                  isFocused
                    ? 'border-[#141619] ring-2 ring-[#141619]/12 shadow-sm'
                    : 'border-[#E5E2DC] hover:border-[#C9C4BA]'
                }`}
              >
                {/* Card Top Meta Row */}
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium ${meta.badgeClass}`}
                    >
                      <StatusIcon className="w-3 h-3" />
                      <span>{meta.label}</span>
                    </span>

                    <span className="font-mono-data text-[10px] uppercase tracking-[0.08em] px-1.5 py-0.5 rounded bg-[#F4F2EC] text-[#474D56] border border-[#E5E2DC]">
                      {claim.category}
                    </span>

                    {isFocused && (
                      <span className="font-mono-data text-[10px] uppercase tracking-[0.08em] text-[#141619] font-semibold">
                        · Linked from Source
                      </span>
                    )}
                  </div>

                  {/* Confidence Score Bar */}
                  <div className="flex items-center gap-2 shrink-0" title={`Confidence: ${claim.confidence}%`}>
                    <div className="w-20 h-1.5 rounded-full bg-[#ECE9E2] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${meta.barClass}`}
                        style={{ width: `${Math.max(0, Math.min(100, claim.confidence))}%` }}
                      />
                    </div>
                    <span className="font-mono-data text-xs font-semibold tabular-nums text-[#141619] w-9 text-right">
                      {claim.confidence}%
                    </span>
                  </div>
                </div>

                {/* Claim Statement */}
                <p className="mt-2.5 text-[14px] leading-relaxed text-[#141619] font-medium">
                  {claim.text}
                </p>

                {/* Extracted Numeric Chips */}
                {claim.numericValues && claim.numericValues.length > 0 && (
                  <div className="mt-2.5 flex items-center flex-wrap gap-1.5">
                    {claim.numericValues.map((nv, i) => (
                      <span
                        key={`${claim.id}-nv-${i}`}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#FAF9F6] border border-[#E5E2DC] font-mono-data text-[11px] tabular-nums text-[#2C3137]"
                      >
                        <span className="font-medium text-[#141619]">{nv.raw}</span>
                        {nv.unit && !nv.raw.toLowerCase().includes(nv.unit.toLowerCase()) && (
                          <span className="text-[#6C737D]">{nv.unit}</span>
                        )}
                      </span>
                    ))}
                  </div>
                )}

                {/* Clickable Inline Citation Pills */}
                {claim.citations.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-[#EFECE6] flex items-center flex-wrap gap-1.5">
                    {claim.citations.map((span, idx) => {
                      const src = sourceMap.get(span.sourceId);
                      const pillStyle = STANCE_PILL_STYLES[span.stance];
                      const isActiveSpan = Boolean(
                        activeJumpTarget &&
                          activeJumpTarget.claimId === claim.id &&
                          activeJumpTarget.sourceId === span.sourceId &&
                          activeJumpTarget.startOffset === span.startOffset &&
                          activeJumpTarget.endOffset === span.endOffset,
                      );

                      return (
                        <button
                          key={`${claim.id}-cit-${idx}`}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onJumpToCitation(claim, span);
                          }}
                          title={`Jump to "${span.quote.slice(0, 120)}${span.quote.length > 120 ? '…' : ''}"`}
                          className={`inline-flex items-center gap-1.5 max-w-full px-2.5 py-1 rounded border text-[11px] transition-colors btn-press ${
                            isActiveSpan ? pillStyle.active : pillStyle.idle
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${pillStyle.dot}`}
                            aria-hidden="true"
                          />
                          <span className="font-medium truncate max-w-[180px]">
                            {src?.title ?? 'Unknown Source'}
                          </span>
                          <span className="text-[#8B919A]">•</span>
                          <span className="font-mono-data text-[10px] shrink-0">
                            {pillStyle.label}
                          </span>
                          <ArrowUpRight className="w-3 h-3 shrink-0 opacity-60" />
                        </button>
                      );
                    })}
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}
