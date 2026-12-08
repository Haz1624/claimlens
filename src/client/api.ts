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

export interface AddSourceResponse {
  source: SourceDocument;
  dossier: ResearchDossier;
}

export interface AnalyzeEndpointResponse {
  analysis: AnalyzeResponse;
  dossier: ResearchDossier;
}

export const api = {
  getHealth(): Promise<HealthResponse> {
    return request<HealthResponse>('/api/health');
  },

  listDossiers(): Promise<DossierSummary[]> {
    return request<DossierSummary[]>('/api/dossiers');
  },

  getDossier(id: string): Promise<ResearchDossier> {
    return request<ResearchDossier>(`/api/dossiers/${encodeURIComponent(id)}`);
  },

  createDossier(payload: CreateDossierRequest): Promise<ResearchDossier> {
    return request<ResearchDossier>('/api/dossiers', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateDossier(id: string, payload: UpdateDossierRequest): Promise<ResearchDossier> {
    return request<ResearchDossier>(`/api/dossiers/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  deleteDossier(id: string): Promise<void> {
    return request<void>(`/api/dossiers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  addSource(dossierId: string, payload: AddSourceRequest): Promise<AddSourceResponse> {
    return request<AddSourceResponse>(
      `/api/dossiers/${encodeURIComponent(dossierId)}/sources`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  ingestUrl(dossierId: string, payload: IngestUrlRequest): Promise<AddSourceResponse> {
    return request<AddSourceResponse>(
      `/api/dossiers/${encodeURIComponent(dossierId)}/sources/url`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  deleteSource(dossierId: string, sourceId: string): Promise<ResearchDossier> {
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
};
