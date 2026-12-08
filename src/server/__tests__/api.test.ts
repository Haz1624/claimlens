import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  AnalyzeResponse,
  ApiErrorResponse,
  DossierSummary,
  HealthResponse,
  ResearchDossier,
  SourceDocument,
} from '../../shared/types.js';
import { createApp } from '../app.js';
import { DossierStore } from '../store.js';
import {
  assertSafePublicUrl,
  extractHtmlMetadataAndText,
  ingestUrl,
  isPrivateIp,
  UrlIngestError,
} from '../urlIngestor.js';

interface TestServerContext {
  baseUrl: string;
  server: http.Server;
  tmpDir: string;
  storePath: string;
}

async function startTestServer(
  options: Parameters<typeof createApp>[0] = {}
): Promise<TestServerContext> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'claimlens-api-test-'));
  const storePath = path.join(tmpDir, 'dossiers.json');

  const app = createApp({
    storePath,
    ...options,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;

  return { baseUrl, server, tmpDir, storePath };
}

async function stopTestServer(ctx: TestServerContext): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    ctx.server.close((err) => (err ? reject(err) : resolve()));
  });
  fs.rmSync(ctx.tmpDir, { recursive: true, force: true });
}

describe('URL Ingestor & SSRF Guard', () => {
  it('blocks private IPv4 and IPv6 addresses', () => {
    expect(isPrivateIp('127.0.0.1')).toBe(true);
    expect(isPrivateIp('10.0.0.5')).toBe(true);
    expect(isPrivateIp('172.16.12.1')).toBe(true);
    expect(isPrivateIp('192.168.1.10')).toBe(true);
    expect(isPrivateIp('169.254.169.254')).toBe(true);
    expect(isPrivateIp('::1')).toBe(true);
    expect(isPrivateIp('fc00::1')).toBe(true);
    expect(isPrivateIp('fe80::1')).toBe(true);
    expect(isPrivateIp('::ffff:127.0.0.1')).toBe(true);

    expect(isPrivateIp('93.184.216.34')).toBe(false);
    expect(isPrivateIp('1.1.1.1')).toBe(false);
    expect(isPrivateIp('2606:2800:220:1:248:1893:25c8:1946')).toBe(false);
  });

  it('rejects localhost, private IPs, and non-http protocols', async () => {
    await expect(assertSafePublicUrl('http://localhost:3001/secret')).rejects.toThrow(UrlIngestError);
    await expect(assertSafePublicUrl('http://127.0.0.1/admin')).rejects.toThrow(UrlIngestError);
    await expect(assertSafePublicUrl('http://169.254.169.254/latest/meta-data')).rejects.toThrow(
      UrlIngestError
    );
    await expect(assertSafePublicUrl('file:///etc/passwd')).rejects.toThrow(UrlIngestError);
    await expect(
      assertSafePublicUrl('https://rebind.example.com', async () => [
        { address: '10.0.0.42', family: 4 },
      ])
    ).rejects.toThrow(UrlIngestError);
  });

  it('extracts title, metadata, and clean readable text from HTML', () => {
    const html = `
      <!doctype html>
      <html>
        <head>
          <title>Grid Storage Report 2026 &amp; Outlook</title>
          <meta name="author" content="Dr. Maya Lin" />
          <meta property="og:site_name" content="CleanGrid Institute" />
          <meta property="article:published_time" content="2026-02-14T10:00:00Z" />
          <meta name="description" content="Analysis of utility-scale battery deployments." />
          <style>.hidden { display: none; }</style>
          <script>console.log("should not appear");</script>
        </head>
        <body>
          <nav>Home | About | Contact</nav>
          <article>
            <h1>Utility-Scale Battery Costs Fell 28%</h1>
            <p>Battery storage installations reached 120 GWh globally in 2025, driven by LFP pack declines.</p>
            <p>Grid operators report interconnection times of 24 to 36 months across major regional markets, with hybrid solar-plus-storage projects leading new capacity additions.</p>
          </article>
          <footer>Copyright 2026</footer>
        </body>
      </html>
    `;

    const doc = extractHtmlMetadataAndText(html, 'https://cleangrid.example.org/report-2026');
    expect(doc.title).toBe('Grid Storage Report 2026 & Outlook');
    expect(doc.author).toBe('Dr. Maya Lin');
    expect(doc.publisher).toBe('CleanGrid Institute');
    expect(doc.publishedAt).toBe('2026-02-14');
    expect(doc.content).toContain('Utility-Scale Battery Costs Fell 28%');
    expect(doc.content).toContain('120 GWh globally in 2025');
    expect(doc.content).not.toContain('should not appear');
    expect(doc.content).not.toContain('display: none');
    expect(doc.content).not.toContain('Copyright 2026');
  });

  it('fetches public URLs and blocks redirects to private hosts', async () => {
    const mockLookup = async (host: string) => {
      if (host === 'public.example.org') {
        return [{ address: '93.184.216.34', family: 4 }];
      }
      return [{ address: '127.0.0.1', family: 4 }];
    };

    const mockFetch: typeof fetch = async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'http://127.0.0.1:8080/internal' },
      });

    await expect(
      ingestUrl('https://public.example.org/redirect', {
        fetchImpl: mockFetch,
        lookupImpl: mockLookup,
      })
    ).rejects.toThrow(UrlIngestError);
  });
});

describe('ClaimLens REST API', () => {
  let ctx: TestServerContext;

  beforeEach(async () => {
    ctx = await startTestServer({
      urlIngestor: async (rawUrl) => {
        if (rawUrl.includes('localhost') || rawUrl.includes('127.0.0.1')) {
          throw new UrlIngestError('Blocked private or local host.', 400);
        }
        return {
          url: rawUrl,
          title: 'Ingested Energy Brief',
          author: 'Jane Doe',
          publisher: 'Energy Journal',
          publishedAt: '2026-03-01',
          content:
            'Solar capacity grew by 32% in 2025, reaching 600 GW of new global installations according to grid filings.',
        };
      },
    });
  });

  afterEach(async () => {
    await stopTestServer(ctx);
  });

  it('GET /api/health returns ok status and engine capability', async () => {
    const res = await fetch(`${ctx.baseUrl}/api/health`);
    expect(res.status).toBe(200);
    const data = (await res.json()) as HealthResponse;
    expect(data.status).toBe('ok');
    expect(data.version).toBe('1.0.0');
    expect(data.storageMode).toBe('server');
    expect(typeof data.llmConfigured).toBe('boolean');
    expect(typeof data.timestamp).toBe('string');
  });

  it('auto-seeds sample dossiers on first boot and serves GET /api/dossiers and GET /api/dossiers/:id', async () => {
    expect(fs.existsSync(ctx.storePath)).toBe(true);

    const listRes = await fetch(`${ctx.baseUrl}/api/dossiers`);
    expect(listRes.status).toBe(200);
    const list = (await listRes.json()) as DossierSummary[];
    expect(list.length).toBe(3);

    const aiSummary = list.find((d) => d.id === 'dossier-ai-energy');
    expect(aiSummary).toBeDefined();
    expect(aiSummary?.sourceCount).toBe(4);
    expect(aiSummary?.claimCount).toBe(5);
    expect(aiSummary?.contradictionCount).toBe(2);

    const detailRes = await fetch(`${ctx.baseUrl}/api/dossiers/dossier-ai-energy`);
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as ResearchDossier;
    expect(detail.id).toBe('dossier-ai-energy');
    expect(detail.sources.length).toBe(4);

    const missingRes = await fetch(`${ctx.baseUrl}/api/dossiers/nonexistent-id`);
    expect(missingRes.status).toBe(404);
    const errBody = (await missingRes.json()) as ApiErrorResponse;
    expect(errBody.error).toContain('not found');
  });

  it('supports full dossier CRUD lifecycle (POST, PATCH, DELETE) with validation', async () => {
    // Validation error on missing topic
    const badRes = await fetch(`${ctx.baseUrl}/api/dossiers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Incomplete Dossier' }),
    });
    expect(badRes.status).toBe(400);

    // Create dossier
    const createRes = await fetch(`${ctx.baseUrl}/api/dossiers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Nuclear SMR Cost Trajectories',
        topic: 'Nuclear Energy',
        description: 'Comparing LCOE estimates for small modular reactors.',
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as ResearchDossier;
    expect(created.id).toMatch(/^dossier-/);
    expect(created.title).toBe('Nuclear SMR Cost Trajectories');
    expect(created.sources).toEqual([]);

    // Verify persistence across store reload
    const reloadedStore = new DossierStore({ filePath: ctx.storePath });
    expect(reloadedStore.getDossier(created.id)?.title).toBe('Nuclear SMR Cost Trajectories');

    // Patch dossier
    const patchRes = await fetch(`${ctx.baseUrl}/api/dossiers/${created.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Nuclear SMR Cost Trajectories (Updated)',
        description: 'Updated description.',
      }),
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as ResearchDossier;
    expect(patched.title).toBe('Nuclear SMR Cost Trajectories (Updated)');
    expect(patched.description).toBe('Updated description.');

    // Delete dossier
    const delRes = await fetch(`${ctx.baseUrl}/api/dossiers/${created.id}`, {
      method: 'DELETE',
    });
    expect(delRes.status).toBe(204);

    // Confirm deleted
    const getDeletedRes = await fetch(`${ctx.baseUrl}/api/dossiers/${created.id}`);
    expect(getDeletedRes.status).toBe(404);
  });

  it('supports adding manual sources, ingesting URL sources, and deleting sources', async () => {
    const createRes = await fetch(`${ctx.baseUrl}/api/dossiers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Solar Manufacturing Supply Chain',
        topic: 'Renewables',
      }),
    });
    const dossier = (await createRes.json()) as ResearchDossier;

    // Add manual source
    const addRes = await fetch(`${ctx.baseUrl}/api/dossiers/${dossier.id}/sources`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Polysilicon Pricing Report',
        author: 'Clean Energy Lab',
        publisher: 'Solar Insights',
        type: 'report',
        reliabilityScore: 88,
        content:
          'Global solar module prices declined by 40% in 2024 to $0.11/W as polysilicon supply expanded.',
      }),
    });
    expect(addRes.status).toBe(201);
    const addBody = (await addRes.json()) as {
      source: SourceDocument;
      dossier: ResearchDossier;
    };
    expect(addBody.source.id).toMatch(/^src-/);
    expect(addBody.source.reliabilityScore).toBe(88);
    expect(addBody.dossier.sources.length).toBe(1);

    // Ingest URL source
    const urlRes = await fetch(`${ctx.baseUrl}/api/dossiers/${dossier.id}/sources/url`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: 'https://energy.example.org/solar-2026',
        reliabilityScore: 81,
      }),
    });
    expect(urlRes.status).toBe(201);
    const urlBody = (await urlRes.json()) as {
      source: SourceDocument;
      dossier: ResearchDossier;
    };
    expect(urlBody.source.title).toBe('Ingested Energy Brief');
    expect(urlBody.source.type).toBe('url');
    expect(urlBody.dossier.sources.length).toBe(2);

    // Blocked localhost URL returns 400
    const ssrfRes = await fetch(`${ctx.baseUrl}/api/dossiers/${dossier.id}/sources/url`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'http://127.0.0.1:3001/api/health' }),
    });
    expect(ssrfRes.status).toBe(400);

    // Delete first source
    const delSourceRes = await fetch(
      `${ctx.baseUrl}/api/dossiers/${dossier.id}/sources/${addBody.source.id}`,
      { method: 'DELETE' }
    );
    expect(delSourceRes.status).toBe(200);
    const afterDelete = (await delSourceRes.json()) as ResearchDossier;
    expect(afterDelete.sources.length).toBe(1);
    expect(afterDelete.sources[0].id).toBe(urlBody.source.id);
  });

  it('POST /api/dossiers/:id/analyze runs the engine, persists results, and returns stats', async () => {
    const analyzeRes = await fetch(`${ctx.baseUrl}/api/dossiers/dossier-ai-energy/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'deterministic' }),
    });
    expect(analyzeRes.status).toBe(200);

    const payload = (await analyzeRes.json()) as {
      analysis: AnalyzeResponse;
      dossier: ResearchDossier;
    };
    expect(payload.analysis.engine).toBe('deterministic');
    expect(payload.analysis.durationMs).toBeGreaterThanOrEqual(0);
    expect(payload.dossier.claims.length).toBeGreaterThan(0);
    expect(payload.analysis.stats.totalClaims).toBe(payload.dossier.claims.length);

    // Verify citation offsets match source content verbatim
    for (const claim of payload.dossier.claims) {
      for (const citation of claim.citations) {
        const src = payload.dossier.sources.find((s) => s.id === citation.sourceId);
        expect(src).toBeDefined();
        if (src) {
          expect(src.content.slice(citation.startOffset, citation.endOffset)).toBe(citation.quote);
        }
      }
    }

    // Verify persisted to disk
    const getRes = await fetch(`${ctx.baseUrl}/api/dossiers/dossier-ai-energy`);
    const persisted = (await getRes.json()) as ResearchDossier;
    expect(persisted.claims.length).toBe(payload.dossier.claims.length);
  });

  it('GET /api/dossiers/:id/export returns markdown and json attachments', async () => {
    const mdRes = await fetch(`${ctx.baseUrl}/api/dossiers/dossier-ai-energy/export?format=markdown`);
    expect(mdRes.status).toBe(200);
    expect(mdRes.headers.get('content-type')).toContain('text/markdown');
    expect(mdRes.headers.get('content-disposition')).toContain('attachment');
    expect(mdRes.headers.get('content-disposition')).toContain('.md"');
    const mdText = await mdRes.text();
    expect(mdText).toContain('AI Data Center Energy & Grid Impact');

    const jsonRes = await fetch(`${ctx.baseUrl}/api/dossiers/dossier-ai-energy/export?format=json`);
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.headers.get('content-type')).toContain('application/json');
    expect(jsonRes.headers.get('content-disposition')).toContain('.json"');
    const exported = (await jsonRes.json()) as ResearchDossier;
    expect(exported.id).toBe('dossier-ai-energy');

    const invalidRes = await fetch(`${ctx.baseUrl}/api/dossiers/dossier-ai-energy/export?format=xml`);
    expect(invalidRes.status).toBe(400);
  });

  it('returns 400 ApiErrorResponse on malformed JSON body', async () => {
    const res = await fetch(`${ctx.baseUrl}/api/dossiers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"title": "Broken JSON"',
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as ApiErrorResponse;
    expect(body.error).toContain('Invalid JSON');
  });
});
