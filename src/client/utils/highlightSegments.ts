import type { CitationStance, ExtractedClaim, SourceDocument } from '../../shared/types';

export interface SourceHighlight {
  id: string;
  claimId: string;
  claimText: string;
  sourceId: string;
  startOffset: number;
  endOffset: number;
  stance: CitationStance;
  quote: string;
}

export interface TextSegment {
  key: string;
  start: number;
  end: number;
  text: string;
  highlight?: SourceHighlight;
  allHighlights: SourceHighlight[];
  isActive: boolean;
}

export interface ActiveJumpTarget {
  sourceId: string;
  startOffset: number;
  endOffset: number;
  claimId: string;
  stance: CitationStance;
  /** Monotonic counter to re-trigger scroll and pulse even on repeat clicks */
  nonce: number;
}

const STANCE_PRIORITY: Record<CitationStance, number> = {
  contradicts: 3,
  supports: 2,
  neutral: 1,
};

/**
 * Collects all valid citation spans for a given source document from the dossier's claims.
 */
export function collectSourceHighlights(
  source: SourceDocument,
  claims: ExtractedClaim[],
): SourceHighlight[] {
  const len = source.content.length;
  const results: SourceHighlight[] = [];

  for (const claim of claims) {
    for (let idx = 0; idx < claim.citations.length; idx++) {
      const span = claim.citations[idx];
      if (span.sourceId !== source.id) continue;

      let start = Math.max(0, Math.min(len, span.startOffset));
      let end = Math.max(0, Math.min(len, span.endOffset));

      // Fallback if offsets are invalid or zero-width but quote exists in content
      if (end <= start && span.quote) {
        const found = source.content.indexOf(span.quote);
        if (found >= 0) {
          start = found;
          end = found + span.quote.length;
        }
      }

      if (end <= start) continue;

      results.push({
        id: `${claim.id}:${span.sourceId}:${start}:${end}:${idx}`,
        claimId: claim.id,
        claimText: claim.text,
        sourceId: span.sourceId,
        startOffset: start,
        endOffset: end,
        stance: span.stance,
        quote: span.quote,
      });
    }
  }

  return results.sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset);
}

/**
 * Resolves exact character offsets for a verbatim quote inside a source document,
 * checking existing claim citations first and falling back to substring search.
 */
export function resolveQuoteOffsets(
  source: SourceDocument,
  quote: string,
  claims: ExtractedClaim[],
  preferredClaimId?: string,
): { startOffset: number; endOffset: number; stance: CitationStance } | null {
  if (preferredClaimId) {
    const claim = claims.find((c) => c.id === preferredClaimId);
    if (claim) {
      const exact = claim.citations.find(
        (c) => c.sourceId === source.id && c.quote === quote && c.endOffset > c.startOffset,
      );
      if (exact) {
        return {
          startOffset: exact.startOffset,
          endOffset: exact.endOffset,
          stance: exact.stance,
        };
      }
      const anyInSource = claim.citations.find(
        (c) => c.sourceId === source.id && c.endOffset > c.startOffset,
      );
      if (anyInSource && source.content.indexOf(quote) === -1) {
        return {
          startOffset: anyInSource.startOffset,
          endOffset: anyInSource.endOffset,
          stance: anyInSource.stance,
        };
      }
    }
  }

  const trimmed = quote.trim();
  if (!trimmed) return null;

  const exactIdx = source.content.indexOf(trimmed);
  if (exactIdx >= 0) {
    return {
      startOffset: exactIdx,
      endOffset: exactIdx + trimmed.length,
      stance: 'contradicts',
    };
  }

  const lowerIdx = source.content.toLowerCase().indexOf(trimmed.toLowerCase());
  if (lowerIdx >= 0) {
    return {
      startOffset: lowerIdx,
      endOffset: lowerIdx + trimmed.length,
      stance: 'contradicts',
    };
  }

  return null;
}

/**
 * Partitions `content` into contiguous, non-overlapping segments using boundary points
 * from all highlights (plus any ad-hoc active jump target). Never drops or duplicates characters.
 */
export function buildHighlightedSegments(
  content: string,
  highlights: SourceHighlight[],
  activeTarget: ActiveJumpTarget | null,
  focusedClaimId: string | null,
): TextSegment[] {
  const len = content.length;
  if (len === 0) return [];

  const effectiveHighlights = [...highlights];

  // If the user jumped to a contradiction quote that isn't in `highlights`, include it temporarily
  if (
    activeTarget &&
    activeTarget.endOffset > activeTarget.startOffset &&
    !effectiveHighlights.some(
      (h) =>
        h.startOffset === activeTarget.startOffset && h.endOffset === activeTarget.endOffset,
    )
  ) {
    const start = Math.max(0, Math.min(len, activeTarget.startOffset));
    const end = Math.max(0, Math.min(len, activeTarget.endOffset));
    if (end > start) {
      effectiveHighlights.push({
        id: `adhoc:${activeTarget.claimId}:${start}:${end}`,
        claimId: activeTarget.claimId,
        claimText: 'Contradiction citation',
        sourceId: activeTarget.sourceId,
        startOffset: start,
        endOffset: end,
        stance: activeTarget.stance,
        quote: content.slice(start, end),
      });
    }
  }

  const boundarySet = new Set<number>([0, len]);
  for (const h of effectiveHighlights) {
    boundarySet.add(Math.max(0, Math.min(len, h.startOffset)));
    boundarySet.add(Math.max(0, Math.min(len, h.endOffset)));
  }

  const boundaries = Array.from(boundarySet).sort((a, b) => a - b);
  const segments: TextSegment[] = [];

  for (let i = 0; i < boundaries.length - 1; i++) {
    const start = boundaries[i];
    const end = boundaries[i + 1];
    if (end <= start) continue;

    const covering = effectiveHighlights.filter(
      (h) => h.startOffset <= start && h.endOffset >= end,
    );

    if (covering.length === 0) {
      segments.push({
        key: `plain-${start}-${end}`,
        start,
        end,
        text: content.slice(start, end),
        allHighlights: [],
        isActive: false,
      });
      continue;
    }

    const activeMatch = activeTarget
      ? covering.find(
          (h) =>
            h.startOffset <= activeTarget.startOffset &&
            h.endOffset >= activeTarget.endOffset &&
            activeTarget.startOffset <= start &&
            activeTarget.endOffset >= end,
        ) ||
        covering.find(
          (h) =>
            activeTarget.startOffset <= start &&
            activeTarget.endOffset >= end &&
            h.claimId === activeTarget.claimId,
        )
      : undefined;

    const focusedMatch = focusedClaimId
      ? covering.find((h) => h.claimId === focusedClaimId)
      : undefined;

    const sorted = [...covering].sort(
      (a, b) => STANCE_PRIORITY[b.stance] - STANCE_PRIORITY[a.stance],
    );

    const primary = activeMatch ?? focusedMatch ?? sorted[0];
    const isActive = Boolean(
      activeTarget &&
        activeTarget.startOffset <= start &&
        activeTarget.endOffset >= end,
    );

    segments.push({
      key: `mark-${start}-${end}-${primary.id}`,
      start,
      end,
      text: content.slice(start, end),
      highlight: primary,
      allHighlights: covering,
      isActive,
    });
  }

  return segments;
}
