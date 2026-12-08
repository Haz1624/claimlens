import { SAMPLE_DOSSIERS } from '../shared/sampleDossiers';
import type {
  AddSourceRequest,
  AnalyzeRequest,
  AnalyzeResponse,
  ApiErrorResponse,
  CreateDossierRequest,
  DossierSummary,
  ExportFormat,
  HealthResponse,
  IngestUrlRequest,
  ResearchDossier,
  SourceDocument,
  UpdateDossierRequest,
} from '../shared/types';

export type StorageMode = 'server' | 'sandbox';
export type HealthWithStorage = HealthResponse & { storageMode?: StorageMode };

const SANDBOX_STORAGE_KEY = 'claimlens:sandbox:dossiers:v1';

let currentStorageMode: StorageMode = 'server';
let healthInitialized = false;
let healthPromise: Promise<HealthWithStorage> | null = null;

export class ApiError extends Error {
  readonly status: number;
  readonly details?: string;

  constructor(message: string, status: number, details?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    let details: string | undefined;
    try {
      const body = (await response.json()) as Partial<ApiErrorResponse>;
      if (body.error) message = body.error;
      if (body.details) details = body.details;
    } catch {
      // Ignore non-JSON error bodies
    }
    throw new ApiError(message, response.status, details);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

function cloneDossiers(dossiers: ResearchDossier[]): ResearchDossier[] {
  return JSON.parse(JSON.stringify(dossiers)) as ResearchDossier[];
}

function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

function readSandboxDossiers(): ResearchDossier[] {
  try {
    const raw = window.localStorage.getItem(SANDBOX_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed as ResearchDossier[];
      }
    }
  } catch {
    // Fall through to seed defaults
  }

  const seeded = cloneDossiers(SAMPLE_DOSSIERS);
  writeSandboxDossiers(seeded);
  return seeded;
}

function writeSandboxDossiers(dossiers: ResearchDossier[]): void {
  try {
    window.localStorage.setItem(SANDBOX_STORAGE_KEY, JSON.stringify(dossiers));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

function toDossierSummary(d: ResearchDossier): DossierSummary {
  return {
    id: d.id,
    title: d.title,
    topic: d.topic,
    description: d.description,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    sourceCount: d.sources.length,
    claimCount: d.claims.length,
    contradictionCount: d.contradictions.length,
    verifiedCount: d.claims.filter((c) => c.status === 'verified').length,
    contestedCount: d.claims.filter((c) => c.status === 'contested').length,
    unverifiedCount: d.claims.filter((c) => c.status === 'unverified').length,
  };
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export function getStorageMode(): StorageMode {
  return currentStorageMode;
}

export function resetSandboxDossiers(): DossierSummary[] {
  const seeded = cloneDossiers(SAMPLE_DOSSIERS);
  writeSandboxDossiers(seeded);
  return seeded.map(toDossierSummary);
}

export async function fetchHealth(): Promise<HealthWithStorage> {
  if (!healthPromise) {
    healthPromise = request<HealthWithStorage>('/api/health')
      .then((res) => {
        currentStorageMode = res.storageMode === 'sandbox' ? 'sandbox' : 'server';
        healthInitialized = true;
        return res;
      })
      .catch((err) => {
        healthPromise = null;
        throw err;
      });
  }
  return healthPromise;
}

async function ensureStorageMode(): Promise<StorageMode> {
  if (!healthInitialized) {
    try {
      await fetchHealth();
    } catch {
      // Leave default 'server' mode if health check fails
    }
  }
  return currentStorageMode;
}

export interface AddSourceResponse {
  source: SourceDocument;
  dossier: ResearchDossier;
}

export interface AnalyzeEndpointResponse {
  analysis: AnalyzeResponse;
  dossier: ResearchDossier;
}

export const api = {
  getHealth(): Promise<HealthWithStorage> {
    return fetchHealth();
  },

  async listDossiers(): Promise<DossierSummary[]> {
    if ((await ensureStorageMode()) === 'sandbox') {
      return readSandboxDossiers()
        .map(toDossierSummary)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }
    return request<DossierSummary[]>('/api/dossiers');
  },

  async getDossier(id: string): Promise<ResearchDossier> {
    if ((await ensureStorageMode()) === 'sandbox') {
      const found = readSandboxDossiers().find((d) => d.id === id);
      if (!found) {
        throw new ApiError(`Dossier "${id}" not found`, 404);
      }
      return found;
    }
    return request<ResearchDossier>(`/api/dossiers/${encodeURIComponent(id)}`);
  },

  async createDossier(payload: CreateDossierRequest): Promise<ResearchDossier> {
    if ((await ensureStorageMode()) === 'sandbox') {
      const now = new Date().toISOString();
      const sources: SourceDocument[] = (payload.sources ?? []).map((s) => ({
        id: generateId('src'),
        title: s.title.trim(),
        author: s.author?.trim() || 'Unknown Author',
        publisher: s.publisher?.trim() || 'Independent',
        publishedAt: s.publishedAt?.trim() || now.slice(0, 10),
        url: s.url?.trim() || undefined,
        reliabilityScore: Math.max(0, Math.min(100, s.reliabilityScore ?? 75)),
        type: s.type,
        content: s.content,
        addedAt: now,
      }));

      const created: ResearchDossier = {
        id: generateId('dossier'),
        title: payload.title.trim(),
        topic: payload.topic.trim(),
        description: payload.description?.trim() ?? '',
        createdAt: now,
        updatedAt: now,
        sources,
        claims: [],
        contradictions: [],
        summary: '',
      };

      const all = readSandboxDossiers();
      all.unshift(created);
      writeSandboxDossiers(all);
      return created;
    }

    return request<ResearchDossier>('/api/dossiers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async updateDossier(
    id: string,
    payload: UpdateDossierRequest,
  ): Promise<ResearchDossier> {
    if ((await ensureStorageMode()) === 'sandbox') {
      const all = readSandboxDossiers();
      const idx = all.findIndex((d) => d.id === id);
      if (idx === -1) {
        throw new ApiError(`Dossier "${id}" not found`, 404);
      }
      const existing = all[idx];
      const updated: ResearchDossier = {
        ...existing,
        ...(payload.title !== undefined ? { title: payload.title.trim() } : {}),
        ...(payload.topic !== undefined ? { topic: payload.topic.trim() } : {}),
        ...(payload.description !== undefined
          ? { description: payload.description.trim() }
          : {}),
        updatedAt: new Date().toISOString(),
      };
      all[idx] = updated;
      writeSandboxDossiers(all);
      return updated;
    }

    return request<ResearchDossier>(`/api/dossiers/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  async deleteDossier(id: string): Promise<void> {
    if ((await ensureStorageMode()) === 'sandbox') {
      const all = readSandboxDossiers();
      const filtered = all.filter((d) => d.id !== id);
      writeSandboxDossiers(filtered);
      return;
    }

    return request<void>(`/api/dossiers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  async addSource(
    dossierId: string,
    payload: AddSourceRequest,
  ): Promise<AddSourceResponse> {
    if ((await ensureStorageMode()) === 'sandbox') {
      const all = readSandboxDossiers();
      const idx = all.findIndex((d) => d.id === dossierId);
      if (idx === -1) {
        throw new ApiError(`Dossier "${dossierId}" not found`, 404);
      }

      const now = new Date().toISOString();
      const source: SourceDocument = {
        id: generateId('src'),
        title: payload.title.trim(),
        author: payload.author?.trim() || 'Unknown Author',
        publisher: payload.publisher?.trim() || 'Independent',
        publishedAt: payload.publishedAt?.trim() || now.slice(0, 10),
        url: payload.url?.trim() || undefined,
        reliabilityScore: Math.max(0, Math.min(100, payload.reliabilityScore ?? 75)),
        type: payload.type,
        content: payload.content,
        addedAt: now,
      };

      const updated: ResearchDossier = {
        ...all[idx],
        sources: [...all[idx].sources, source],
        updatedAt: now,
      };
      all[idx] = updated;
      writeSandboxDossiers(all);
      return { source, dossier: updated };
    }

    return request<AddSourceResponse>(
      `/api/dossiers/${encodeURIComponent(dossierId)}/sources`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  async ingestUrl(
    dossierId: string,
    payload: IngestUrlRequest,
  ): Promise<AddSourceResponse> {
    if ((await ensureStorageMode()) === 'sandbox') {
      const all = readSandboxDossiers();
      const idx = all.findIndex((d) => d.id === dossierId);
      if (idx === -1) {
        throw new ApiError(`Dossier "${dossierId}" not found`, 404);
      }

      const res = await request<{ source: SourceDocument }>('/api/ingest-url', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      const now = new Date().toISOString();
      const updated: ResearchDossier = {
        ...all[idx],
        sources: [...all[idx].sources, res.source],
        updatedAt: now,
      };
      all[idx] = updated;
      writeSandboxDossiers(all);
      return { source: res.source, dossier: updated };
    }

    return request<AddSourceResponse>(
      `/api/dossiers/${encodeURIComponent(dossierId)}/sources/url`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  async deleteSource(dossierId: string, sourceId: string): Promise<ResearchDossier> {
    if ((await ensureStorageMode()) === 'sandbox') {
      const all = readSandboxDossiers();
      const idx = all.findIndex((d) => d.id === dossierId);
      if (idx === -1) {
        throw new ApiError(`Dossier "${dossierId}" not found`, 404);
      }

      const existing = all[idx];
      const nextSources = existing.sources.filter((s) => s.id !== sourceId);
      const nextClaims = existing.claims
        .map((c) => ({
          ...c,
          citations: c.citations.filter((span) => span.sourceId !== sourceId),
        }))
        .filter((c) => c.citations.length > 0);
      const nextContradictions = existing.contradictions.filter(
        (c) => c.sideA.sourceId !== sourceId && c.sideB.sourceId !== sourceId,
      );

      const updated: ResearchDossier = {
        ...existing,
        sources: nextSources,
        claims: nextClaims,
        contradictions: nextContradictions,
        updatedAt: new Date().toISOString(),
      };
      all[idx] = updated;
      writeSandboxDossiers(all);
      return updated;
    }

    return request<ResearchDossier>(
      `/api/dossiers/${encodeURIComponent(dossierId)}/sources/${encodeURIComponent(sourceId)}`,
      {
        method: 'DELETE',
      },
    );
  },

  async analyzeDossier(
    dossierId: string,
    payload: AnalyzeRequest = {},
  ): Promise<AnalyzeEndpointResponse> {
    if ((await ensureStorageMode()) === 'sandbox') {
      const all = readSandboxDossiers();
      const idx = all.findIndex((d) => d.id === dossierId);
      if (idx === -1) {
        throw new ApiError(`Dossier "${dossierId}" not found`, 404);
      }

      const existing = all[idx];
      const analysis = await request<AnalyzeResponse>('/api/analyze', {
        method: 'POST',
        body: JSON.stringify({
          dossier: {
            id: existing.id,
            title: existing.title,
            topic: existing.topic,
            sources: existing.sources,
          },
          mode: payload.mode,
          minConfidence: payload.minConfidence,
        }),
      });

      const merged: ResearchDossier = {
        ...existing,
        claims: analysis.dossier.claims,
        contradictions: analysis.dossier.contradictions,
        summary: analysis.dossier.summary,
        updatedAt: new Date().toISOString(),
      };
      all[idx] = merged;
      writeSandboxDossiers(all);
      return {
        analysis: { ...analysis, dossier: merged },
        dossier: merged,
      };
    }

    const raw = await request<AnalyzeEndpointResponse | AnalyzeResponse>(
      `/api/dossiers/${encodeURIComponent(dossierId)}/analyze`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );

    if ('analysis' in raw && raw.analysis) {
      return raw;
    }
    const asAnalyze = raw as AnalyzeResponse;
    return {
      analysis: asAnalyze,
      dossier: asAnalyze.dossier,
    };
  },

  getExportUrl(dossierId: string, format: ExportFormat): string {
    return `/api/dossiers/${encodeURIComponent(dossierId)}/export?format=${encodeURIComponent(format)}`;
  },

  async exportDossier(dossier: ResearchDossier, format: ExportFormat): Promise<void> {
    const ext = format === 'markdown' ? 'md' : 'json';
    const filename = `${dossier.id}.${ext}`;

    if ((await ensureStorageMode()) === 'sandbox') {
      if (format === 'json') {
        const blob = new Blob([JSON.stringify(dossier, null, 2)], {
          type: 'application/json;charset=utf-8',
        });
        triggerBlobDownload(blob, filename);
        return;
      }

      const response = await fetch('/api/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dossier, format }),
      });

      if (!response.ok) {
        throw new ApiError(`Export failed (${response.status})`, response.status);
      }

      const blob = await response.blob();
      triggerBlobDownload(blob, filename);
      return;
    }

    const url = this.getExportUrl(dossier.id, format);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  },
};
