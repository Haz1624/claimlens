/**
 * ClaimLens — Shared Domain Model & API Contracts
 *
 * All numeric confidence and reliability scores use a 0–100 scale.
 * All CitationSpan offsets are zero-based character indices into
 * the corresponding SourceDocument.content string (`content.slice(startOffset, endOffset)`).
 */

export type SourceType = 'article' | 'paper' | 'report' | 'note' | 'url';

export type CitationStance = 'supports' | 'contradicts' | 'neutral';

export type ClaimStatus = 'verified' | 'contested' | 'unverified';

export type ContradictionSeverity = 'high' | 'medium' | 'low';

export type AnalysisEngineMode = 'deterministic' | 'llm';

export type ExportFormat = 'markdown' | 'json';

export interface SourceDocument {
  id: string;
  title: string;
  author: string;
  publisher: string;
  /** ISO date (YYYY-MM-DD) or publication date string */
  publishedAt: string;
  url?: string;
  /** Source reliability score on a 0–100 scale */
  reliabilityScore: number;
  type: SourceType;
  /** Full plain-text body of the source document */
  content: string;
  /** ISO-8601 timestamp when the source was added to the dossier */
  addedAt: string;
}

export interface CitationSpan {
  sourceId: string;
  /** Exact substring extracted from SourceDocument.content */
  quote: string;
  /** Inclusive zero-based start character offset in SourceDocument.content */
  startOffset: number;
  /** Exclusive zero-based end character offset in SourceDocument.content */
  endOffset: number;
  stance: CitationStance;
}

export interface NumericValue {
  /** Original surface form as written in text (e.g. "4.4%", "945 TWh") */
  raw: string;
  /** Parsed numeric magnitude */
  value: number;
  /** Normalized unit string (e.g. "%", "TWh", "Wh/kg", "USD/kWh", "years") */
  unit: string;
}

export interface ExtractedClaim {
  id: string;
  text: string;
  category: string;
  /** Verification confidence score on a 0–100 scale */
  confidence: number;
  status: ClaimStatus;
  citations: CitationSpan[];
  numericValues?: NumericValue[];
}

export interface ContradictionSide {
  sourceId: string;
  quote: string;
  assertion: string;
}

export interface Contradiction {
  id: string;
  claimId: string;
  topic: string;
  summary: string;
  severity: ContradictionSeverity;
  sideA: ContradictionSide;
  sideB: ContradictionSide;
}

export interface ResearchDossier {
  id: string;
  title: string;
  topic: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  sources: SourceDocument[];
  claims: ExtractedClaim[];
  contradictions: Contradiction[];
  summary: string;
}

// ============================================================================
// API Request & Response DTOs
// ============================================================================

export interface DossierSummary {
  id: string;
  title: string;
  topic: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  sourceCount: number;
  claimCount: number;
  contradictionCount: number;
  verifiedCount: number;
  contestedCount: number;
  unverifiedCount: number;
}

export interface AddSourceRequest {
  title: string;
  author?: string;
  publisher?: string;
  publishedAt?: string;
  url?: string;
  reliabilityScore?: number;
  type: SourceType;
  content: string;
}

export interface IngestUrlRequest {
  url: string;
  title?: string;
  author?: string;
  publisher?: string;
  type?: SourceType;
  reliabilityScore?: number;
}

export interface CreateDossierRequest {
  title: string;
  topic: string;
  description?: string;
  sources?: AddSourceRequest[];
}

export interface UpdateDossierRequest {
  title?: string;
  topic?: string;
  description?: string;
}

export interface AnalyzeRequest {
  mode?: AnalysisEngineMode;
  minConfidence?: number;
}

export interface VerificationStats {
  totalClaims: number;
  verifiedCount: number;
  contestedCount: number;
  unverifiedCount: number;
  contradictionCount: number;
  averageConfidence: number;
  averageReliability: number;
}

export interface AnalyzeResponse {
  dossier: ResearchDossier;
  engine: AnalysisEngineMode;
  durationMs: number;
  stats: VerificationStats;
}

export interface HealthResponse {
  status: 'ok';
  version: string;
  llmConfigured: boolean;
  storageMode?: 'server' | 'sandbox';
  timestamp: string;
}

export interface ApiErrorResponse {
  error: string;
  details?: string;
}
