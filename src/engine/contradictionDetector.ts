import type {
  Contradiction,
  ContradictionSeverity,
  ExtractedClaim,
  SourceDocument,
} from '../shared/types.js';
import type { CandidateSentence, ClaimCluster } from './claimExtractor.js';
import { computeSentenceSimilarity } from './claimExtractor.js';
import { detectNumericConflict, detectPolarityConflict } from './citationMatcher.js';

interface ContradictionCandidate {
  claimId: string;
  memberA: CandidateSentence;
  memberB: CandidateSentence;
  severity: ContradictionSeverity;
  topic: string;
  summary: string;
  reason: string;
}

const SEVERITY_RANK: Record<ContradictionSeverity, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

/**
 * Produce a concise 1-sentence assertion from a source quote (max ~130 chars).
 */
function buildConciseAssertion(quote: string, publisher: string): string {
  const cleaned = quote.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= 130) {
    return `${publisher}: ${cleaned}`;
  }
  const truncated = cleaned.slice(0, 125).replace(/[,;:\s]+\S*$/, '');
  return `${publisher}: ${truncated}…`;
}

/**
 * Derive a short, readable topic label from shared tokens between two conflicting sentences.
 */
function buildContradictionTopic(
  memberA: CandidateSentence,
  memberB: CandidateSentence,
  fallbackCategory: string,
  conflictUnit?: string
): string {
  const setB = new Set(memberB.tokens);
  const shared = memberA.tokens.filter((t) => setB.has(t));
  const uniqueShared = Array.from(new Set(shared)).slice(0, 4);

  if (uniqueShared.length >= 2) {
    const label = uniqueShared
      .map((w) => (w.length <= 3 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
      .join(' ');
    return conflictUnit && conflictUnit !== '%' && conflictUnit !== 'year'
      ? `${label} (${conflictUnit})`
      : label;
  }

  return fallbackCategory;
}

/**
 * Evaluate a pair of sentences from different sources for numerical or polarity contradictions.
 */
function evaluatePairForContradiction(
  claimId: string,
  fallbackCategory: string,
  a: CandidateSentence,
  b: CandidateSentence,
  sourceMap: Map<string, SourceDocument>
): ContradictionCandidate | null {
  if (a.sourceId === b.sourceId) return null;

  const srcA = sourceMap.get(a.sourceId);
  const srcB = sourceMap.get(b.sourceId);
  if (!srcA || !srcB) return null;

  const numConflict = detectNumericConflict(a.numericValues, b.numericValues, a.text, b.text);
  const polConflict = detectPolarityConflict(a.text, b.text);

  if (!numConflict.hasConflict && !polConflict.hasConflict) {
    return null;
  }

  let severity: ContradictionSeverity = 'low';
  let reason = '';

  if (numConflict.hasConflict) {
    const rel = numConflict.relativeDiff ?? 0;
    const ratio = numConflict.ratio ?? 1;
    if (
      numConflict.unit === 'year' &&
      Math.abs((numConflict.valueA ?? 0) - (numConflict.valueB ?? 0)) >= 3
    ) {
      severity = 'high';
    } else if (rel >= 0.45 || ratio >= 1.8 || polConflict.hasConflict) {
      severity = 'high';
    } else if (rel > 0.25 || numConflict.unit === 'year') {
      severity = 'medium';
    } else {
      severity = 'low';
    }
    reason = numConflict.reason ?? 'numerical divergence';
  } else if (polConflict.hasConflict) {
    severity =
      polConflict.reason?.includes('productivity') || polConflict.reason?.includes('in-office')
        ? 'high'
        : 'medium';
    reason = polConflict.reason ?? 'directional disagreement';
  }

  const pubA = srcA.publisher || srcA.title;
  const pubB = srcB.publisher || srcB.title;
  const topic = buildContradictionTopic(a, b, fallbackCategory, numConflict.unit);

  const summary = numConflict.hasConflict
    ? `${pubA} (${numConflict.rawA}) and ${pubB} (${numConflict.rawB}) diverge on ${topic.toLowerCase()} — ${reason}.`
    : `${pubA} and ${pubB} reach opposing conclusions on ${topic.toLowerCase()} (${reason}).`;

  return {
    claimId,
    memberA: a,
    memberB: b,
    severity,
    topic,
    summary,
    reason,
  };
}

/**
 * Detect cross-source contradictions both within clustered claims and across
 * closely related cross-source claims. Also ensures any contradicting citation
 * found across clusters is reflected on the associated claim.
 */
export function detectContradictions(
  clusters: ClaimCluster[],
  claims: ExtractedClaim[],
  sources: SourceDocument[]
): Contradiction[] {
  const sourceMap = new Map<string, SourceDocument>();
  for (const s of sources) {
    sourceMap.set(s.id, s);
  }

  const claimById = new Map<string, ExtractedClaim>();
  for (const c of claims) {
    claimById.set(c.id, c);
  }

  const found: ContradictionCandidate[] = [];

  // 1. Intra-cluster cross-source contradiction check
  for (const cluster of clusters) {
    const members = cluster.members;
    for (let i = 0; i < members.length; i++) {
      for (let j = i + 1; j < members.length; j++) {
        const cand = evaluatePairForContradiction(
          cluster.id,
          cluster.category,
          members[i],
          members[j],
          sourceMap
        );
        if (cand) {
          found.push(cand);
        }
      }
    }
  }

  // 2. Cross-cluster high-overlap check (catches opposing claims that fell into separate clusters)
  for (let i = 0; i < clusters.length; i++) {
    for (let j = i + 1; j < clusters.length; j++) {
      const cA = clusters[i];
      const cB = clusters[j];
      for (const mA of cA.members) {
        for (const mB of cB.members) {
          if (mA.sourceId === mB.sourceId) continue;
          const sim = computeSentenceSimilarity(mA, mB);
          if (sim < 0.24) continue;

          const cand = evaluatePairForContradiction(
            cA.id,
            cA.category,
            mA,
            mB,
            sourceMap
          );
          if (cand) {
            found.push(cand);
          }
        }
      }
    }
  }

  // Sort by severity (high first), then deduplicate per (sourcePair, claimId) and per (sourcePair, topic)
  found.sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]);

  const contradictions: Contradiction[] = [];
  const seenPairTopic = new Set<string>();
  const seenQuotePair = new Set<string>();

  for (const item of found) {
    const pairKey = [item.memberA.sourceId, item.memberB.sourceId].sort().join('::');
    const claimPairKey = `${pairKey}|${item.claimId}`;
    const quotePairKey = [item.memberA.text, item.memberB.text].sort().join('||');

    if (seenPairTopic.has(claimPairKey) || seenQuotePair.has(quotePairKey)) {
      continue;
    }
    seenPairTopic.add(claimPairKey);
    seenQuotePair.add(quotePairKey);

    const srcA = sourceMap.get(item.memberA.sourceId)!;
    const srcB = sourceMap.get(item.memberB.sourceId)!;

    // Ensure the linked claim has the opposing citation marked as 'contradicts'
    const linkedClaim = claimById.get(item.claimId);
    if (linkedClaim) {
      const hasB = linkedClaim.citations.some(
        (c) => c.sourceId === item.memberB.sourceId && c.quote === item.memberB.text
      );
      if (!hasB) {
        const startOffset = srcB.content.indexOf(item.memberB.text);
        if (startOffset !== -1) {
          linkedClaim.citations.push({
            sourceId: srcB.id,
            quote: item.memberB.text,
            startOffset,
            endOffset: startOffset + item.memberB.text.length,
            stance: 'contradicts',
          });
        }
      } else {
        // Ensure at least one of the two citations is marked 'contradicts'
        const hasAnyContradict = linkedClaim.citations.some((c) => c.stance === 'contradicts');
        if (!hasAnyContradict) {
          const target = linkedClaim.citations.find(
            (c) => c.sourceId === item.memberB.sourceId && c.quote === item.memberB.text
          );
          if (target) target.stance = 'contradicts';
        }
      }
    }

    contradictions.push({
      id: `contra-${contradictions.length + 1}`,
      claimId: item.claimId,
      topic: item.topic,
      summary: item.summary,
      severity: item.severity,
      sideA: {
        sourceId: srcA.id,
        quote: item.memberA.text,
        assertion: buildConciseAssertion(item.memberA.text, srcA.publisher || srcA.title),
      },
      sideB: {
        sourceId: srcB.id,
        quote: item.memberB.text,
        assertion: buildConciseAssertion(item.memberB.text, srcB.publisher || srcB.title),
      },
    });
  }

  return contradictions;
}
