import type {
  ClaimStatus,
  Contradiction,
  ExtractedClaim,
  SourceDocument,
  VerificationStats,
} from '../shared/types.js';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Compute 0–100 confidence score and verification status ('verified' | 'contested' | 'unverified')
 * for every extracted claim based on corroborating source count, source reliabilityScore,
 * and contradiction penalties.
 */
export function scoreClaims(
  claims: ExtractedClaim[],
  contradictions: Contradiction[],
  sources: SourceDocument[]
): ExtractedClaim[] {
  const sourceMap = new Map<string, SourceDocument>();
  for (const s of sources) {
    sourceMap.set(s.id, s);
  }

  const contradictionsByClaim = new Map<string, Contradiction[]>();
  for (const c of contradictions) {
    const list = contradictionsByClaim.get(c.claimId) ?? [];
    list.push(c);
    contradictionsByClaim.set(c.claimId, list);
  }

  return claims.map((claim) => {
    const supportingSources = new Set<string>();
    const contradictingSources = new Set<string>();
    const allSources = new Set<string>();

    let supportReliabilitySum = 0;
    let contradictReliabilitySum = 0;

    for (const cit of claim.citations) {
      allSources.add(cit.sourceId);
      const rel = clamp(sourceMap.get(cit.sourceId)?.reliabilityScore ?? 65, 0, 100);

      if (cit.stance === 'supports' && !supportingSources.has(cit.sourceId)) {
        supportingSources.add(cit.sourceId);
        supportReliabilitySum += rel;
      } else if (cit.stance === 'contradicts' && !contradictingSources.has(cit.sourceId)) {
        contradictingSources.add(cit.sourceId);
        contradictReliabilitySum += rel;
      }
    }

    const linkedContradictions = contradictionsByClaim.get(claim.id) ?? [];
    const hasContradiction = contradictingSources.size > 0 || linkedContradictions.length > 0;

    const avgSupportReliability =
      supportingSources.size > 0
        ? supportReliabilitySum / supportingSources.size
        : allSources.size > 0
          ? Array.from(allSources).reduce(
              (acc, id) => acc + clamp(sourceMap.get(id)?.reliabilityScore ?? 65, 0, 100),
              0
            ) / allSources.size
          : 50;

    // Base score derived from average supporting source reliability
    let score = avgSupportReliability * 0.72;

    // Corroboration bonus for independent supporting sources
    if (supportingSources.size >= 3) {
      score += 24;
    } else if (supportingSources.size === 2) {
      score += 18;
    } else if (supportingSources.size === 1) {
      // Single-source claims are capped below corroborated claims
      score += 4;
    }

    // Small precision bonus for quantified claims with concrete numeric values
    if (claim.numericValues && claim.numericValues.length > 0) {
      score += 3;
    }

    // Contradiction penalties
    if (hasContradiction) {
      let penalty = 0;
      for (const contra of linkedContradictions) {
        if (contra.severity === 'high') penalty += 22;
        else if (contra.severity === 'medium') penalty += 14;
        else penalty += 8;
      }
      // Also penalize contradicting citations even if not paired into a formal Contradiction object
      if (linkedContradictions.length === 0 && contradictingSources.size > 0) {
        const avgContraRel = contradictReliabilitySum / contradictingSources.size;
        penalty += Math.round(14 + (avgContraRel / 100) * 10);
      }
      score -= Math.min(penalty, 48);
    }

    // Enforce realistic bounds by verification state
    let status: ClaimStatus;
    if (hasContradiction) {
      status = 'contested';
      score = clamp(score, 25, 76);
    } else if (supportingSources.size >= 2 && score >= 70) {
      status = 'verified';
      score = clamp(score, 72, 98);
    } else {
      status = 'unverified';
      score = clamp(score, 30, 74);
    }

    return {
      ...claim,
      confidence: Math.round(score),
      status,
    };
  });
}

/**
 * Compute aggregate VerificationStats across claims, contradictions, and sources.
 */
export function computeVerificationStats(
  claims: ExtractedClaim[],
  contradictions: Contradiction[],
  sources: SourceDocument[]
): VerificationStats {
  const totalClaims = claims.length;
  let verifiedCount = 0;
  let contestedCount = 0;
  let unverifiedCount = 0;
  let confidenceSum = 0;

  for (const c of claims) {
    confidenceSum += c.confidence;
    if (c.status === 'verified') verifiedCount++;
    else if (c.status === 'contested') contestedCount++;
    else unverifiedCount++;
  }

  const reliabilitySum = sources.reduce((sum, s) => sum + clamp(s.reliabilityScore, 0, 100), 0);

  return {
    totalClaims,
    verifiedCount,
    contestedCount,
    unverifiedCount,
    contradictionCount: contradictions.length,
    averageConfidence: totalClaims > 0 ? Math.round(confidenceSum / totalClaims) : 0,
    averageReliability: sources.length > 0 ? Math.round(reliabilitySum / sources.length) : 0,
  };
}

/**
 * Generate a concise executive summary of the dossier verification results.
 */
export function generateExecutiveSummary(
  title: string,
  sources: SourceDocument[],
  claims: ExtractedClaim[],
  contradictions: Contradiction[],
  stats: VerificationStats
): string {
  if (sources.length === 0) {
    return `No source documents were provided for "${title}". Add at least two independent sources to cross-verify claims and detect contradictions.`;
  }

  if (claims.length === 0) {
    return `Analyzed ${sources.length} source${sources.length === 1 ? '' : 's'} for "${title}" (avg. reliability ${stats.averageReliability}/100), but no verifiable factual claims were extracted.`;
  }

  const parts: string[] = [
    `Analyzed ${sources.length} source${sources.length === 1 ? '' : 's'} (avg. reliability ${stats.averageReliability}/100) for "${title}", extracting ${stats.totalClaims} claim${stats.totalClaims === 1 ? '' : 's'}: ${stats.verifiedCount} verified, ${stats.contestedCount} contested, and ${stats.unverifiedCount} unverified (avg. confidence ${stats.averageConfidence}%).`,
  ];

  const topVerified = claims
    .filter((c) => c.status === 'verified')
    .sort((a, b) => b.confidence - a.confidence)[0];

  if (topVerified) {
    const snippet =
      topVerified.text.length > 120 ? `${topVerified.text.slice(0, 117)}...` : topVerified.text;
    parts.push(`Strongest corroborated finding (${topVerified.confidence}% confidence): "${snippet}"`);
  }

  if (contradictions.length > 0) {
    const highCount = contradictions.filter((c) => c.severity === 'high').length;
    const topContra = contradictions[0];
    parts.push(
      `Detected ${contradictions.length} cross-source contradiction${contradictions.length === 1 ? '' : 's'}${highCount > 0 ? ` (${highCount} high-severity)` : ''}, led by ${topContra.topic}: ${topContra.summary}`
    );
  } else if (sources.length >= 2) {
    parts.push('No major numerical or directional contradictions were detected across the provided sources.');
  }

  return parts.join(' ');
}
