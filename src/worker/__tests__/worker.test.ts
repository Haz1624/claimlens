import { describe, expect, it, vi } from 'vitest';
import { SAMPLE_DOSSIERS } from '../../shared/sampleDossiers.js';
import type {
  AnalyzeResponse,
  ApiErrorResponse,
  HealthResponse,
  ResearchDossier,
  SourceDocument,
} from '../../shared/types.js';
import worker, {
  assertSafePublicWorkerUrl,
  createWorkerHandler,
  type WorkerEnv,
  type WorkerExecutionContext,
} from '../index.js';

function createMockCtx(): WorkerExecutionContext {
  return {
    waitUntil: vi.fn(),
    passThroughOnException: vi.fn(),
  };
}

function createMockEnv(overrides: Partial<WorkerEnv> = {}): WorkerEnv {
  return {
    ASSETS: {
      fetch: vi.fn(async () => new Response('<html>SPA Shell</html>', { status: 200 })),
    },
    ...overrides,
  };
}

describe('Cloudflare Worker Handler', () => {
  it('GET /api/health reports sandbox storageMode and reflects bound API keys', async () => {
    const envNoKey = createMockEnv();
    const res1 = await worker.fetch(
      new Request('https://claimlens.workers.dev/api/health'),
      envNoKey,
      createMockCtx()
    );
    expect(res1.status).toBe(200);
    const body1 = (await res1.json()) as HealthResponse;
    expect(body1.status).toBe('ok');
    expect(body1.storageMode).toBe('sandbox');
    expect(body1.llmConfigured).toBe(false);

    const envWithKey = createMockEnv({ GEMINI_API_KEY: 'test-key' });
    const res2 = await worker.fetch(
      new Request('https://claimlens.workers.dev/api/health'),
      envWithKey,
      createMockCtx()
    );
    expect(res2.status).toBe(200);
    const body2 = (await res2.json()) as HealthResponse;
    expect(body2.llmConfigured).toBe(true);
    expect(body2.storageMode).toBe('sandbox');
  });

  it('delegates non-API requests to env.ASSETS.fetch', async () => {
    const env = createMockEnv();
    const req = new Request('https://claimlens.workers.dev/dossiers/dossier-ai-energy');
    const res = await worker.fetch(req, env, createMockCtx());
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('SPA Shell');
    expect(env.ASSETS.fetch).toHaveBeenCalledTimes(1);
  });

  it('returns 404 ApiErrorResponse for unknown /api/* routes', async () => {
    const res = await worker.fetch(
      new Request('https://claimlens.workers.dev/api/unknown-route'),
      createMockEnv(),
      createMockCtx()
    );
    expect(res.status).toBe(404);
    const body = (await res.json()) as ApiErrorResponse;
    expect(body.error).toContain('API endpoint not found');
  });

  it('POST /api/analyze runs deterministic analysis and returns exact citation spans', async () => {
    const sample = SAMPLE_DOSSIERS[0];
    const req = new Request('https://claimlens.workers.dev/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dossier: {
          id: sample.id,
          title: sample.title,
          topic: sample.topic,
          sources: sample.sources,
        },
        mode: 'deterministic',
      }),
    });

    const res = await worker.fetch(req, createMockEnv(), createMockCtx());
    expect(res.status).toBe(200);

    const analysis = (await res.json()) as AnalyzeResponse;
    expect(analysis.engine).toBe('deterministic');
    expect(analysis.dossier.claims.length).toBeGreaterThan(0);
    expect(analysis.stats.totalClaims).toBe(analysis.dossier.claims.length);

    for (const claim of analysis.dossier.claims) {
      for (const span of claim.citations) {
        const source = sample.sources.find((s) => s.id === span.sourceId);
        expect(source).toBeDefined();
        if (source) {
          expect(source.content.slice(span.startOffset, span.endOffset)).toBe(span.quote);
        }
      }
    }
  });

  it('POST /api/analyze returns 400 on invalid payload', async () => {
    const req = new Request('https://claimlens.workers.dev/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'deterministic' }),
    });
    const res = await worker.fetch(req, createMockEnv(), createMockCtx());
    expect(res.status).toBe(400);
    const err = (await res.json()) as ApiErrorResponse;
    expect(err.error).toContain('dossier');
  });

  it('POST /api/ingest-url strips HTML, extracts metadata, and returns 201 { source }', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        `<!doctype html>
        <html>
          <head>
            <title>Grid Storage Economics 2026</title>
            <meta name="author" content="Dr. Elena Lin" />
            <meta property="og:site_name" content="Energy Policy Review" />
            <meta property="article:published_time" content="2026-02-20T08:00:00Z" />
            <script>window.__SECRET__ = 1;</script>
            <style>body { color: red; }</style>
          </head>
          <body>
            <article>
              <h1>Utility Battery Costs</h1>
              <p>Utility-scale LFP battery pack costs fell by 24% in 2025 to $105/kWh across North American procurement tenders.</p>
              <p>Grid interconnection timelines still average 36 months across major transmission regions despite FERC reforms.</p>
            </article>
          </body>
        </html>`,
        {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        }
      );

    const handler = createWorkerHandler({ fetchImpl: mockFetch });
    const req = new Request('https://claimlens.workers.dev/api/ingest-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: 'https://energypolicy.example.org/storage-2026',
        reliabilityScore: 84,
      }),
    });

    const res = await handler.fetch(req, createMockEnv(), createMockCtx());
    expect(res.status).toBe(201);
    const body = (await res.json()) as { source: SourceDocument };
    expect(body.source.id).toMatch(/^src-/);
    expect(body.source.title).toBe('Grid Storage Economics 2026');
    expect(body.source.author).toBe('Dr. Elena Lin');
    expect(body.source.publisher).toBe('Energy Policy Review');
    expect(body.source.publishedAt).toBe('2026-02-20');
    expect(body.source.reliabilityScore).toBe(84);
    expect(body.source.type).toBe('url');
    expect(body.source.content).toContain('$105/kWh');
    expect(body.source.content).not.toContain('__SECRET__');
    expect(body.source.content).not.toContain('color: red');
  });

  it('POST /api/ingest-url enforces SSRF guards and blocks private hosts/redirects', async () => {
    expect(() => assertSafePublicWorkerUrl('http://localhost:3001/api/health')).toThrow();
    expect(() => assertSafePublicWorkerUrl('http://127.0.0.1/admin')).toThrow();
    expect(() => assertSafePublicWorkerUrl('http://169.254.169.254/latest/meta-data')).toThrow();
    expect(() => assertSafePublicWorkerUrl('http://10.0.0.1/internal')).toThrow();
    expect(() => assertSafePublicWorkerUrl('http://[::1]/secret')).toThrow();
    expect(() => assertSafePublicWorkerUrl('file:///etc/passwd')).toThrow();

    const redirectFetch: typeof fetch = async () =>
      new Response(null, {
        status: 302,
        headers: { Location: 'http://127.0.0.1:8080/internal' },
      });

    const handler = createWorkerHandler({ fetchImpl: redirectFetch });
    const res = await handler.fetch(
      new Request('https://claimlens.workers.dev/api/ingest-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: 'https://public.example.org/bounce' }),
      }),
      createMockEnv(),
      createMockCtx()
    );
    expect(res.status).toBe(400);
    const err = (await res.json()) as ApiErrorResponse;
    expect(err.error).toContain('Blocked');
  });

  it('POST /api/export returns Markdown and JSON attachments', async () => {
    const sample = SAMPLE_DOSSIERS[0];

    const mdRes = await worker.fetch(
      new Request('https://claimlens.workers.dev/api/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dossier: sample, format: 'markdown' }),
      }),
      createMockEnv(),
      createMockCtx()
    );
    expect(mdRes.status).toBe(200);
    expect(mdRes.headers.get('content-type')).toContain('text/markdown');
    expect(mdRes.headers.get('content-disposition')).toContain('attachment');
    expect(mdRes.headers.get('content-disposition')).toContain('.md"');
    const mdText = await mdRes.text();
    expect(mdText).toContain('AI Data Center Energy & Grid Impact');

    const jsonRes = await worker.fetch(
      new Request('https://claimlens.workers.dev/api/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dossier: sample, format: 'json' }),
      }),
      createMockEnv(),
      createMockCtx()
    );
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.headers.get('content-type')).toContain('application/json');
    expect(jsonRes.headers.get('content-disposition')).toContain('.json"');
    const exported = (await jsonRes.json()) as ResearchDossier;
    expect(exported.id).toBe(sample.id);

    const badRes = await worker.fetch(
      new Request('https://claimlens.workers.dev/api/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dossier: sample, format: 'pdf' }),
      }),
      createMockEnv(),
      createMockCtx()
    );
    expect(badRes.status).toBe(400);
  });
});
