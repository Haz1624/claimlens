import type {
  AnalysisEngineMode,
  AnalyzeRequest,
  AnalyzeResponse,
  Contradiction,
  ExtractedClaim,
  ResearchDossier,
} from '../shared/types.js';
import { clusterCandidates, extractCandidateSentences } from './claimExtractor.js';
import { matchCitationsForCluster } from './citationMatcher.js';
import { detectContradictions } from './contradictionDetector.js';
import {
  computeVerificationStats,
  generateExecutiveSummary,
  scoreClaims,
} from './scorer.js';
import {
  getAvailableEngineMode as getLlmOrDeterministicMode,
  isLlmConfigured,
  tryLlmAnalysis,
} from './llmAdapter.js';
import { exportDossierMarkdown as formatDossierMarkdown } from './exporter.js';

export type DossierInput = Pick<ResearchDossier, 'id' | 'title' | 'topic' | 'sources'> &
  Partial<Pick<ResearchDossier, 'description' | 'createdAt' | 'updatedAt'>>;

/**
 * Returns the active default engine mode based on configured API keys.
 */
export function getAvailableEngineMode(): AnalysisEngineMode {
  return getLlmOrDeterministicMode();
}

/**
 * Export a ResearchDossier as a structured Markdown verification report.
 */
export function exportDossierMarkdown(dossier: ResearchDossier): string {
  return formatDossierMarkdown(dossier);
}

/**
 * Run deterministic local-first verification over a dossier's sources.
 */
function runDeterministicPipeline(dossier: DossierInput): {
  claims: ExtractedClaim[];
  contradictions: Contradiction[];
  summary: string;
} {
  const candidates = extractCandidateSentences(dossier.sources);
  const clusters = clusterCandidates(candidates, dossier.sources);

  const initialClaims: ExtractedClaim[] = clusters.map((cluster) => ({
    id: cluster.id,
    text: cluster.canonicalText,
    category: cluster.category,
    confidence: 50,
    status: 'unverified',
    citations: matchCitationsForCluster(cluster, dossier.sources),
    ...(cluster.numericValues.length > 0 ? { numericValues: cluster.numericValues } : {}),
  }));

  const contradictions = detectContradictions(clusters, initialClaims, dossier.sources);
  const scoredClaims = scoreClaims(initialClaims, contradictions, dossier.sources);
  const stats = computeVerificationStats(scoredClaims, contradictions, dossier.sources);
  const summary = generateExecutiveSummary(
    dossier.title,
    dossier.sources,
    scoredClaims,
    contradictions,
    stats
  );

  return {
    claims: scoredClaims,
    contradictions,
    summary,
  };
}

/**
 * Analyze a ResearchDossier across all attached SourceDocuments:
 * extracts atomic claims, matches exact verbatim citation spans, detects
 * cross-source contradictions, computes 0–100 confidence scores, and generates
 * verification statistics and an executive summary.
 */
export async function analyzeDossier(
  dossier: Pick<ResearchDossier, 'id' | 'title' | 'topic' | 'sources'>,
  options?: AnalyzeRequest
): Promise<AnalyzeResponse> {
  const startMs = performance.now();
  const requestedMode = options?.mode as (AnalysisEngineMode | 'hybrid') | undefined;
  const shouldTryLlm =
    (requestedMode === 'llm' || requestedMode === 'hybrid') && isLlmConfigured();

  let engineUsed: AnalysisEngineMode = 'deterministic';
  let claims: ExtractedClaim[] = [];
  let contradictions: Contradiction[] = [];
  let summary = '';

  if (shouldTryLlm && dossier.sources.length > 0) {
    const llmResult = await tryLlmAnalysis(dossier);
    if (llmResult && llmResult.claims.length > 0) {
      engineUsed = 'llm';
      contradictions = llmResult.contradictions;
      claims = scoreClaims(llmResult.claims, contradictions, dossier.sources);
      const interimStats = computeVerificationStats(claims, contradictions, dossier.sources);
      summary =
        llmResult.summary ||
        generateExecutiveSummary(
          dossier.title,
          dossier.sources,
          claims,
          contradictions,
          interimStats
        );
    }
  }

  if (engineUsed !== 'llm') {
    const det = runDeterministicPipeline(dossier);
    claims = det.claims;
    contradictions = det.contradictions;
    summary = det.summary;
  }

  // Apply optional minConfidence filter
  if (typeof options?.minConfidence === 'number' && options.minConfidence > 0) {
    const threshold = options.minConfidence;
    claims = claims.filter((c) => c.confidence >= threshold);
    const keptIds = new Set(claims.map((c) => c.id));
    contradictions = contradictions.filter((contra) => keptIds.has(contra.claimId));
  }

  const stats = computeVerificationStats(claims, contradictions, dossier.sources);
  const nowIso = new Date().toISOString();
  const extended = dossier as DossierInput;

  const fullDossier: ResearchDossier = {
    id: dossier.id,
    title: dossier.title,
    topic: dossier.topic,
    description: extended.description ?? '',
    createdAt: extended.createdAt ?? nowIso,
    updatedAt: nowIso,
    sources: dossier.sources,
    claims,
    contradictions,
    summary,
  };

  const durationMs = Math.max(0, Math.round(performance.now() - startMs));

  return {
    dossier: fullDossier,
    engine: engineUsed,
    durationMs,
    stats,
  };
}

// Re-export core submodules for targeted testing and extensibility
export {
  extractCandidateSentences,
  extractNumericValues,
  clusterCandidates,
  categorizeClaim,
  splitIntoSentences,
} from './claimExtractor.js';
export {
  anchorCitationSpan,
  analyzePolarity,
  classifyCitationStance,
  detectNumericConflict,
  detectPolarityConflict,
  matchCitationsForCluster,
} from './citationMatcher.js';
export { detectContradictions } from './contradictionDetector.js';
export {
  scoreClaims,
  computeVerificationStats,
  generateExecutiveSummary,
} from './scorer.js';
export { isLlmConfigured } from './llmAdapter.js';
