import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import {
  analyzeDossier as defaultAnalyzeDossier,
  exportDossierMarkdown as defaultExportDossierMarkdown,
  getAvailableEngineMode as defaultGetAvailableEngineMode,
} from '../engine/index.js';
import type {
  AddSourceRequest,
  AnalysisEngineMode,
  AnalyzeRequest,
  AnalyzeResponse,
  ApiErrorResponse,
  CreateDossierRequest,
  HealthResponse,
  IngestUrlRequest,
  ResearchDossier,
  SourceType,
  UpdateDossierRequest,
} from '../shared/types.js';
import { DossierStore } from './store.js';
import { ingestUrl as defaultIngestUrl, UrlIngestError } from './urlIngestor.js';

export interface EngineAdapter {
  analyzeDossier: (
    dossier: Pick<ResearchDossier, 'id' | 'title' | 'topic' | 'sources'>,
    options?: AnalyzeRequest
  ) => Promise<AnalyzeResponse>;
  exportDossierMarkdown: (dossier: ResearchDossier) => string;
  getAvailableEngineMode: () => AnalysisEngineMode;
}

export interface CreateAppOptions {
  store?: DossierStore;
  storePath?: string;
  seedSamples?: boolean;
  urlIngestor?: typeof defaultIngestUrl;
  engine?: Partial<EngineAdapter>;
  staticDir?: string;
  version?: string;
}

const VALID_SOURCE_TYPES = new Set<SourceType>(['article', 'paper', 'report', 'note', 'url']);
const VALID_ENGINE_MODES = new Set<AnalysisEngineMode>(['deterministic', 'llm']);

function getParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) {
    return value[0] ?? '';
  }
  return value ?? '';
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function sendError(res: Response, status: number, error: string, details?: string): void {
  const payload: ApiErrorResponse = details ? { error, details } : { error };
  res.status(status).json(payload);
}

function validateAddSourceInput(body: unknown, prefix = ''): { value?: AddSourceRequest; error?: string } {
  if (!body || typeof body !== 'object') {
    return { error: `${prefix}Source payload must be a JSON object.` };
  }
  const obj = body as Record<string, unknown>;

  if (!isNonEmptyString(obj.title)) {
    return { error: `${prefix}Field "title" is required and must be a non-empty string.` };
  }
  if (!isNonEmptyString(obj.content)) {
    return { error: `${prefix}Field "content" is required and must be a non-empty string.` };
  }
  if (typeof obj.type !== 'string' || !VALID_SOURCE_TYPES.has(obj.type as SourceType)) {
    return {
      error: `${prefix}Field "type" must be one of: article, paper, report, note, url.`,
    };
  }
  if (obj.author !== undefined && typeof obj.author !== 'string') {
    return { error: `${prefix}Field "author" must be a string.` };
  }
  if (obj.publisher !== undefined && typeof obj.publisher !== 'string') {
    return { error: `${prefix}Field "publisher" must be a string.` };
  }
  if (obj.publishedAt !== undefined && typeof obj.publishedAt !== 'string') {
    return { error: `${prefix}Field "publishedAt" must be a string.` };
  }
  if (obj.url !== undefined && typeof obj.url !== 'string') {
    return { error: `${prefix}Field "url" must be a string.` };
  }
  if (
    obj.reliabilityScore !== undefined &&
    (typeof obj.reliabilityScore !== 'number' ||
      !Number.isFinite(obj.reliabilityScore) ||
      obj.reliabilityScore < 0 ||
      obj.reliabilityScore > 100)
  ) {
    return { error: `${prefix}Field "reliabilityScore" must be a number between 0 and 100.` };
  }

  return {
    value: {
      title: obj.title,
      author: obj.author as string | undefined,
      publisher: obj.publisher as string | undefined,
      publishedAt: obj.publishedAt as string | undefined,
      url: obj.url as string | undefined,
      reliabilityScore: obj.reliabilityScore as number | undefined,
      type: obj.type as SourceType,
      content: obj.content,
    },
  };
}

function slugifyFilename(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return slug || 'dossier';
}

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  const store =
    options.store ??
    new DossierStore({
      filePath: options.storePath,
      seedSamples: options.seedSamples,
    });

  const urlIngestor = options.urlIngestor ?? defaultIngestUrl;
  const engine: EngineAdapter = {
    analyzeDossier: options.engine?.analyzeDossier ?? defaultAnalyzeDossier,
    exportDossierMarkdown: options.engine?.exportDossierMarkdown ?? defaultExportDossierMarkdown,
    getAvailableEngineMode: options.engine?.getAvailableEngineMode ?? defaultGetAvailableEngineMode,
  };
  const version = options.version ?? '1.0.0';

  app.use(cors());
  app.use(express.json({ limit: '2mb' }));

  // GET /api/health
  app.get('/api/health', (_req: Request, res: Response) => {
    const mode = engine.getAvailableEngineMode();
    const payload: HealthResponse = {
      status: 'ok',
      version,
      llmConfigured: mode === 'llm',
      storageMode: 'server',
      timestamp: new Date().toISOString(),
    };
    res.json(payload);
  });

  // GET /api/dossiers
  app.get('/api/dossiers', (_req: Request, res: Response) => {
    res.json(store.listDossiers());
  });

  // POST /api/dossiers
  app.post('/api/dossiers', (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      sendError(res, 400, 'Request body must be a JSON object.');
      return;
    }

    if (!isNonEmptyString(body.title)) {
      sendError(res, 400, 'Field "title" is required and must be a non-empty string.');
      return;
    }
    if (!isNonEmptyString(body.topic)) {
      sendError(res, 400, 'Field "topic" is required and must be a non-empty string.');
      return;
    }
    if (body.description !== undefined && typeof body.description !== 'string') {
      sendError(res, 400, 'Field "description" must be a string.');
      return;
    }

    let validatedSources: AddSourceRequest[] | undefined;
    if (body.sources !== undefined) {
      if (!Array.isArray(body.sources)) {
        sendError(res, 400, 'Field "sources" must be an array.');
        return;
      }
      validatedSources = [];
      for (let i = 0; i < body.sources.length; i += 1) {
        const result = validateAddSourceInput(body.sources[i], `sources[${i}]: `);
        if (result.error || !result.value) {
          sendError(res, 400, result.error ?? `Invalid source at index ${i}.`);
          return;
        }
        validatedSources.push(result.value);
      }
    }

    const createPayload: CreateDossierRequest = {
      title: body.title,
      topic: body.topic,
      description: body.description as string | undefined,
      sources: validatedSources,
    };

    const created = store.createDossier(createPayload);
    res.status(201).json(created);
  });

  // GET /api/dossiers/:id
  app.get('/api/dossiers/:id', (req: Request, res: Response) => {
    const id = getParam(req.params.id);
    const dossier = store.getDossier(id);
    if (!dossier) {
      sendError(res, 404, `Dossier "${id}" not found.`);
      return;
    }
    res.json(dossier);
  });

  // PATCH /api/dossiers/:id
  app.patch('/api/dossiers/:id', (req: Request, res: Response) => {
    const id = getParam(req.params.id);
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      sendError(res, 400, 'Request body must be a JSON object.');
      return;
    }

    const update: UpdateDossierRequest = {};
    if (body.title !== undefined) {
      if (!isNonEmptyString(body.title)) {
        sendError(res, 400, 'Field "title" must be a non-empty string.');
        return;
      }
      update.title = body.title;
    }
    if (body.topic !== undefined) {
      if (!isNonEmptyString(body.topic)) {
        sendError(res, 400, 'Field "topic" must be a non-empty string.');
        return;
      }
      update.topic = body.topic;
    }
    if (body.description !== undefined) {
      if (typeof body.description !== 'string') {
        sendError(res, 400, 'Field "description" must be a string.');
        return;
      }
      update.description = body.description;
    }

    if (
      update.title === undefined &&
      update.topic === undefined &&
      update.description === undefined
    ) {
      sendError(res, 400, 'At least one of "title", "topic", or "description" must be provided.');
      return;
    }

    const updated = store.updateDossier(id, update);
    if (!updated) {
      sendError(res, 404, `Dossier "${id}" not found.`);
      return;
    }
    res.json(updated);
  });

  // DELETE /api/dossiers/:id
  app.delete('/api/dossiers/:id', (req: Request, res: Response) => {
    const id = getParam(req.params.id);
    const deleted = store.deleteDossier(id);
    if (!deleted) {
      sendError(res, 404, `Dossier "${id}" not found.`);
      return;
    }
    res.status(204).send();
  });

  // POST /api/dossiers/:id/sources
  app.post('/api/dossiers/:id/sources', (req: Request, res: Response) => {
    const id = getParam(req.params.id);
    const validation = validateAddSourceInput(req.body);
    if (validation.error || !validation.value) {
      sendError(res, 400, validation.error ?? 'Invalid source payload.');
      return;
    }

    const result = store.addSource(id, validation.value);
    if (!result) {
      sendError(res, 404, `Dossier "${id}" not found.`);
      return;
    }
    res.status(201).json(result);
  });

  // POST /api/dossiers/:id/sources/url
  app.post('/api/dossiers/:id/sources/url', async (req: Request, res: Response) => {
    const id = getParam(req.params.id);
    const body = req.body as Record<string, unknown> | undefined;

    if (!body || typeof body !== 'object') {
      sendError(res, 400, 'Request body must be a JSON object.');
      return;
    }
    if (!isNonEmptyString(body.url)) {
      sendError(res, 400, 'Field "url" is required and must be a non-empty string.');
      return;
    }
    if (body.title !== undefined && typeof body.title !== 'string') {
      sendError(res, 400, 'Field "title" must be a string.');
      return;
    }
    if (body.author !== undefined && typeof body.author !== 'string') {
      sendError(res, 400, 'Field "author" must be a string.');
      return;
    }
    if (body.publisher !== undefined && typeof body.publisher !== 'string') {
      sendError(res, 400, 'Field "publisher" must be a string.');
      return;
    }
    if (
      body.type !== undefined &&
      (typeof body.type !== 'string' || !VALID_SOURCE_TYPES.has(body.type as SourceType))
    ) {
      sendError(res, 400, 'Field "type" must be one of: article, paper, report, note, url.');
      return;
    }
    if (
      body.reliabilityScore !== undefined &&
      (typeof body.reliabilityScore !== 'number' ||
        !Number.isFinite(body.reliabilityScore) ||
        body.reliabilityScore < 0 ||
        body.reliabilityScore > 100)
    ) {
      sendError(res, 400, 'Field "reliabilityScore" must be a number between 0 and 100.');
      return;
    }

    const existing = store.getDossier(id);
    if (!existing) {
      sendError(res, 404, `Dossier "${id}" not found.`);
      return;
    }

    const ingestReq: IngestUrlRequest = {
      url: body.url.trim(),
      title: body.title as string | undefined,
      author: body.author as string | undefined,
      publisher: body.publisher as string | undefined,
      type: (body.type as SourceType | undefined) ?? 'url',
      reliabilityScore: body.reliabilityScore as number | undefined,
    };

    try {
      const ingested = await urlIngestor(ingestReq.url);
      const sourceInput: AddSourceRequest = {
        title: ingestReq.title?.trim() || ingested.title,
        author: ingestReq.author?.trim() || ingested.author,
        publisher: ingestReq.publisher?.trim() || ingested.publisher,
        publishedAt: ingested.publishedAt,
        url: ingested.url,
        reliabilityScore: ingestReq.reliabilityScore,
        type: ingestReq.type ?? 'url',
        content: ingested.content,
      };

      const added = store.addSource(id, sourceInput);
      if (!added) {
        sendError(res, 404, `Dossier "${id}" not found.`);
        return;
      }
      res.status(201).json(added);
    } catch (err) {
      if (err instanceof UrlIngestError) {
        sendError(res, err.statusCode, err.message);
        return;
      }
      sendError(
        res,
        502,
        'Failed to ingest URL.',
        err instanceof Error ? err.message : String(err)
      );
    }
  });

  // DELETE /api/dossiers/:id/sources/:sourceId
  app.delete('/api/dossiers/:id/sources/:sourceId', (req: Request, res: Response) => {
    const id = getParam(req.params.id);
    const sourceId = getParam(req.params.sourceId);
    const result = store.removeSource(id, sourceId);

    if (result.status === 'dossier_not_found') {
      sendError(res, 404, `Dossier "${id}" not found.`);
      return;
    }
    if (result.status === 'source_not_found') {
      sendError(res, 404, `Source "${sourceId}" not found in dossier "${id}".`);
      return;
    }

    res.json(result.dossier);
  });

  // POST /api/dossiers/:id/analyze
  app.post('/api/dossiers/:id/analyze', async (req: Request, res: Response) => {
    const id = getParam(req.params.id);
    const dossier = store.getDossier(id);
    if (!dossier) {
      sendError(res, 404, `Dossier "${id}" not found.`);
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    if (typeof body !== 'object' || Array.isArray(body)) {
      sendError(res, 400, 'Request body must be a JSON object.');
      return;
    }

    const analyzeOptions: AnalyzeRequest = {};
    if (body.mode !== undefined) {
      if (typeof body.mode !== 'string' || !VALID_ENGINE_MODES.has(body.mode as AnalysisEngineMode)) {
        sendError(res, 400, 'Field "mode" must be "deterministic" or "llm".');
        return;
      }
      analyzeOptions.mode = body.mode as AnalysisEngineMode;
    }
    if (body.minConfidence !== undefined) {
      if (
        typeof body.minConfidence !== 'number' ||
        !Number.isFinite(body.minConfidence) ||
        body.minConfidence < 0 ||
        body.minConfidence > 100
      ) {
        sendError(res, 400, 'Field "minConfidence" must be a number between 0 and 100.');
        return;
      }
      analyzeOptions.minConfidence = body.minConfidence;
    }

    const analysisResult = await engine.analyzeDossier(
      {
        id: dossier.id,
        title: dossier.title,
        topic: dossier.topic,
        sources: dossier.sources,
      },
      analyzeOptions
    );

    const saved = store.saveAnalysis(id, {
      claims: analysisResult.dossier.claims,
      contradictions: analysisResult.dossier.contradictions,
      summary: analysisResult.dossier.summary,
    });

    const finalDossier = saved ?? analysisResult.dossier;
    const responseAnalysis: AnalyzeResponse = {
      ...analysisResult,
      dossier: finalDossier,
    };

    res.json({
      analysis: responseAnalysis,
      dossier: finalDossier,
    });
  });

  // GET /api/dossiers/:id/export?format=markdown|json
  app.get('/api/dossiers/:id/export', (req: Request, res: Response) => {
    const id = getParam(req.params.id);
    const dossier = store.getDossier(id);
    if (!dossier) {
      sendError(res, 404, `Dossier "${id}" not found.`);
      return;
    }

    const rawFormat = req.query.format;
    const format = typeof rawFormat === 'string' && rawFormat.trim() ? rawFormat.trim().toLowerCase() : 'markdown';

    if (format !== 'markdown' && format !== 'json') {
      sendError(res, 400, 'Query parameter "format" must be "markdown" or "json".');
      return;
    }

    const filenameBase = slugifyFilename(dossier.title || dossier.id);

    if (format === 'json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filenameBase}.json"`);
      res.send(JSON.stringify(dossier, null, 2));
      return;
    }

    const markdown = engine.exportDossierMarkdown(dossier);
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filenameBase}.md"`);
    res.send(markdown);
  });

  // Unknown API route handler
  app.use('/api', (req: Request, res: Response) => {
    sendError(res, 404, `API endpoint not found: ${req.method} ${req.originalUrl}`);
  });

  // Optional static file serving for production builds
  if (options.staticDir && fs.existsSync(options.staticDir)) {
    const resolvedStaticDir = path.resolve(options.staticDir);
    const indexHtmlPath = path.join(resolvedStaticDir, 'index.html');
    app.use(express.static(resolvedStaticDir));
    if (fs.existsSync(indexHtmlPath)) {
      app.get(/^\/(?!api(?:\/|$)).*/, (_req: Request, res: Response) => {
        res.sendFile(indexHtmlPath);
      });
    }
  }

  // Centralized error handler (including malformed JSON body errors)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (
      err instanceof SyntaxError &&
      'status' in err &&
      (err as { status?: number }).status === 400
    ) {
      sendError(res, 400, 'Invalid JSON payload.', err.message);
      return;
    }

    if (err instanceof UrlIngestError) {
      sendError(res, err.statusCode, err.message);
      return;
    }

    const message = err instanceof Error ? err.message : 'Unexpected server error.';
    sendError(res, 500, 'Internal server error.', message);
  });

  return app;
}
