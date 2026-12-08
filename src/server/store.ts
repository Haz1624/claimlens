import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { SAMPLE_DOSSIERS } from '../shared/sampleDossiers.js';
import type {
  AddSourceRequest,
  CreateDossierRequest,
  DossierSummary,
  ResearchDossier,
  SourceDocument,
  SourceType,
  UpdateDossierRequest,
} from '../shared/types.js';

export interface DossierStoreOptions {
  filePath?: string;
  seedSamples?: boolean;
}

const DEFAULT_RELIABILITY_BY_TYPE: Record<SourceType, number> = {
  paper: 85,
  report: 80,
  article: 72,
  url: 68,
  note: 65,
};

function deepClone<T>(value: T): T {
  return structuredClone(value);
}

function clampScore(score: number): number {
  return Math.max(0, Math.min(100, Math.round(score)));
}

function toDossierSummary(dossier: ResearchDossier): DossierSummary {
  let verifiedCount = 0;
  let contestedCount = 0;
  let unverifiedCount = 0;

  for (const claim of dossier.claims) {
    if (claim.status === 'verified') {
      verifiedCount += 1;
    } else if (claim.status === 'contested') {
      contestedCount += 1;
    } else {
      unverifiedCount += 1;
    }
  }

  return {
    id: dossier.id,
    title: dossier.title,
    topic: dossier.topic,
    description: dossier.description,
    createdAt: dossier.createdAt,
    updatedAt: dossier.updatedAt,
    sourceCount: dossier.sources.length,
    claimCount: dossier.claims.length,
    contradictionCount: dossier.contradictions.length,
    verifiedCount,
    contestedCount,
    unverifiedCount,
  };
}

function buildSourceDocument(input: AddSourceRequest, nowIso: string): SourceDocument {
  const type = input.type;
  const defaultReliability = DEFAULT_RELIABILITY_BY_TYPE[type] ?? 70;
  const reliabilityScore =
    typeof input.reliabilityScore === 'number' && Number.isFinite(input.reliabilityScore)
      ? clampScore(input.reliabilityScore)
      : defaultReliability;

  const source: SourceDocument = {
    id: `src-${crypto.randomUUID().slice(0, 8)}`,
    title: input.title.trim(),
    author: input.author?.trim() || 'Unknown Author',
    publisher: input.publisher?.trim() || 'Direct Submission',
    publishedAt: input.publishedAt?.trim() || nowIso.slice(0, 10),
    reliabilityScore,
    type,
    content: input.content,
    addedAt: nowIso,
  };

  if (input.url?.trim()) {
    source.url = input.url.trim();
  }

  return source;
}

export class DossierStore {
  public readonly filePath: string;
  private readonly seedSamples: boolean;
  private dossiers: ResearchDossier[] = [];

  constructor(options: DossierStoreOptions = {}) {
    this.filePath = path.resolve(
      options.filePath ?? process.env.CLAIMLENS_STORE_PATH ?? path.join(process.cwd(), 'data', 'dossiers.json')
    );
    this.seedSamples = options.seedSamples ?? true;
    this.loadOrSeed();
  }

  private loadOrSeed(): void {
    if (fs.existsSync(this.filePath)) {
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) {
        throw new Error(`Invalid dossier store format at ${this.filePath}: expected JSON array`);
      }
      this.dossiers = parsed as ResearchDossier[];
      return;
    }

    this.dossiers = this.seedSamples ? deepClone(SAMPLE_DOSSIERS) : [];
    this.persist();
  }

  private persist(): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const serialized = JSON.stringify(this.dossiers, null, 2);
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;

    try {
      fs.writeFileSync(tmpPath, serialized, 'utf-8');
      fs.renameSync(tmpPath, this.filePath);
    } catch {
      // Fallback for Windows transient rename locks
      if (fs.existsSync(tmpPath)) {
        try {
          fs.unlinkSync(tmpPath);
        } catch {
          // ignore cleanup failure
        }
      }
      fs.writeFileSync(this.filePath, serialized, 'utf-8');
    }
  }

  public listDossiers(): DossierSummary[] {
    return [...this.dossiers]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(toDossierSummary);
  }

  public getDossier(id: string): ResearchDossier | undefined {
    const found = this.dossiers.find((d) => d.id === id);
    return found ? deepClone(found) : undefined;
  }

  public createDossier(input: CreateDossierRequest): ResearchDossier {
    const now = new Date().toISOString();
    const sources: SourceDocument[] = (input.sources ?? []).map((src) =>
      buildSourceDocument(src, now)
    );

    const dossier: ResearchDossier = {
      id: `dossier-${crypto.randomUUID().slice(0, 8)}`,
      title: input.title.trim(),
      topic: input.topic.trim(),
      description: input.description?.trim() ?? '',
      createdAt: now,
      updatedAt: now,
      sources,
      claims: [],
      contradictions: [],
      summary: '',
    };

    this.dossiers.unshift(dossier);
    this.persist();
    return deepClone(dossier);
  }

  public updateDossier(id: string, input: UpdateDossierRequest): ResearchDossier | undefined {
    const dossier = this.dossiers.find((d) => d.id === id);
    if (!dossier) {
      return undefined;
    }

    if (input.title !== undefined) {
      dossier.title = input.title.trim();
    }
    if (input.topic !== undefined) {
      dossier.topic = input.topic.trim();
    }
    if (input.description !== undefined) {
      dossier.description = input.description.trim();
    }

    dossier.updatedAt = new Date().toISOString();
    this.persist();
    return deepClone(dossier);
  }

  public deleteDossier(id: string): boolean {
    const index = this.dossiers.findIndex((d) => d.id === id);
    if (index === -1) {
      return false;
    }

    this.dossiers.splice(index, 1);
    this.persist();
    return true;
  }

  public addSource(
    dossierId: string,
    input: AddSourceRequest
  ): { source: SourceDocument; dossier: ResearchDossier } | undefined {
    const dossier = this.dossiers.find((d) => d.id === dossierId);
    if (!dossier) {
      return undefined;
    }

    const now = new Date().toISOString();
    const source = buildSourceDocument(input, now);
    dossier.sources.push(source);
    dossier.updatedAt = now;
    this.persist();

    return {
      source: deepClone(source),
      dossier: deepClone(dossier),
    };
  }

  public removeSource(
    dossierId: string,
    sourceId: string
  ):
    | { status: 'ok'; dossier: ResearchDossier }
    | { status: 'dossier_not_found' }
    | { status: 'source_not_found' } {
    const dossier = this.dossiers.find((d) => d.id === dossierId);
    if (!dossier) {
      return { status: 'dossier_not_found' };
    }

    const sourceIndex = dossier.sources.findIndex((s) => s.id === sourceId);
    if (sourceIndex === -1) {
      return { status: 'source_not_found' };
    }

    dossier.sources.splice(sourceIndex, 1);

    // Prune citations and contradictions referencing the deleted source
    dossier.claims = dossier.claims
      .map((claim) => ({
        ...claim,
        citations: claim.citations.filter((c) => c.sourceId !== sourceId),
      }))
      .filter((claim) => claim.citations.length > 0);

    const remainingClaimIds = new Set(dossier.claims.map((c) => c.id));
    dossier.contradictions = dossier.contradictions.filter(
      (contra) =>
        contra.sideA.sourceId !== sourceId &&
        contra.sideB.sourceId !== sourceId &&
        remainingClaimIds.has(contra.claimId)
    );

    dossier.updatedAt = new Date().toISOString();
    this.persist();

    return {
      status: 'ok',
      dossier: deepClone(dossier),
    };
  }

  public saveAnalysis(
    dossierId: string,
    analysis: Pick<ResearchDossier, 'claims' | 'contradictions' | 'summary'>
  ): ResearchDossier | undefined {
    const dossier = this.dossiers.find((d) => d.id === dossierId);
    if (!dossier) {
      return undefined;
    }

    dossier.claims = deepClone(analysis.claims);
    dossier.contradictions = deepClone(analysis.contradictions);
    dossier.summary = analysis.summary;
    dossier.updatedAt = new Date().toISOString();
    this.persist();

    return deepClone(dossier);
  }
}
