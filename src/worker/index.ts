import { analyzeDossier, exportDossierMarkdown } from '../engine/index.js';
import type {
  AnalysisEngineMode,
  AnalyzeRequest,
  ApiErrorResponse,
  HealthResponse,
  IngestUrlRequest,
  ResearchDossier,
  SourceDocument,
  SourceType,
} from '../shared/types.js';

export interface AssetsBinding {
  fetch(input: Request | URL | string, init?: RequestInit): Promise<Response>;
}

export interface WorkerEnv {
  ASSETS: AssetsBinding;
  GEMINI_API_KEY?: string;
  OPENAI_API_KEY?: string;
  GEMINI_MODEL?: string;
  OPENAI_MODEL?: string;
}

export interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

export interface WorkerHandlerOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  version?: string;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
const DEFAULT_MAX_REDIRECTS = 5;
const DEFAULT_VERSION = '1.0.0';

const VALID_SOURCE_TYPES = new Set<SourceType>(['article', 'paper', 'report', 'note', 'url']);
const VALID_ENGINE_MODES = new Set<AnalysisEngineMode>(['deterministic', 'llm']);

const DEFAULT_RELIABILITY_BY_TYPE: Record<SourceType, number> = {
  paper: 85,
  report: 80,
  article: 72,
  url: 68,
  note: 65,
};

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  '0.0.0.0',
  '::1',
  '[::1]',
  '::',
  'metadata.google.internal',
  'metadata.goog',
]);

class WorkerHttpError extends Error {
  public readonly status: number;
  public readonly details?: string;

  constructor(status: number, message: string, details?: string) {
    super(message);
    this.name = 'WorkerHttpError';
    this.status = status;
    this.details = details;
  }
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

function errorResponse(status: number, error: string, details?: string): Response {
  const body: ApiErrorResponse = details ? { error, details } : { error };
  return jsonResponse(body, status);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function clampScore(score: number): number {
  return Math.max(0, Math.min(100, Math.round(score)));
}

function slugifyFilename(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return slug || 'dossier';
}

// ============================================================================
// Pure-JS SSRF IP & URL Guards (Workers-compatible, zero Node net/dns imports)
// ============================================================================

function parseIpv4(ip: string): number[] | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    octets.push(n);
  }
  return octets;
}

function isPrivateIpv4Octets(octets: number[]): boolean {
  const [first, second, third] = octets;
  if (first === 0) return true; // 0.0.0.0/8
  if (first === 10) return true; // 10.0.0.0/8
  if (first === 100 && second >= 64 && second <= 127) return true; // 100.64.0.0/10 CGNAT
  if (first === 127) return true; // 127.0.0.0/8 loopback
  if (first === 169 && second === 254) return true; // 169.254.0.0/16 link-local/metadata
  if (first === 172 && second >= 16 && second <= 31) return true; // 172.16.0.0/12
  if (first === 192 && second === 0 && third === 0) return true; // 192.0.0.0/24
  if (first === 192 && second === 0 && third === 2) return true; // 192.0.2.0/24
  if (first === 192 && second === 168) return true; // 192.168.0.0/16
  if (first === 198 && (second === 18 || second === 19)) return true; // 198.18.0.0/15
  if (first === 198 && second === 51 && third === 100) return true; // 198.51.100.0/24
  if (first === 203 && second === 0 && third === 113) return true; // 203.0.113.0/24
  if (first >= 224) return true; // multicast & reserved
  return false;
}

function isIpv6Literal(host: string): boolean {
  return host.includes(':');
}

function isPrivateIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (
    normalized === '::1' ||
    normalized === '::' ||
    normalized === '0:0:0:0:0:0:0:1' ||
    normalized === '0:0:0:0:0:0:0:0'
  ) {
    return true;
  }

  if (normalized.startsWith('::ffff:')) {
    const tail = normalized.slice('::ffff:'.length);
    const dotted = parseIpv4(tail);
    if (dotted) {
      return isPrivateIpv4Octets(dotted);
    }
    const hexParts = tail.split(':');
    if (hexParts.length === 2) {
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
        return isPrivateIpv4Octets([
          (hi >> 8) & 0xff,
          hi & 0xff,
          (lo >> 8) & 0xff,
          lo & 0xff,
        ]);
      }
    }
  }

  // Unique local fc00::/7
  if (/^f[cd][0-9a-f]{2}:/.test(normalized)) return true;
  // Link-local fe80::/10
  if (/^fe[89ab][0-9a-f]:/.test(normalized)) return true;
  // Multicast ff00::/8
  if (/^ff[0-9a-f]{2}:/.test(normalized)) return true;

  return false;
}

export function assertSafePublicWorkerUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new WorkerHttpError(400, 'Invalid URL format.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new WorkerHttpError(400, 'Only http:// and https:// URLs are supported.');
  }

  if (parsed.username || parsed.password) {
    throw new WorkerHttpError(400, 'URLs with embedded credentials are not allowed.');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) {
    throw new WorkerHttpError(400, 'URL must include a valid hostname.');
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new WorkerHttpError(400, `Blocked private or local host: ${hostname}`);
  }

  const ipv4Octets = parseIpv4(hostname);
  if (ipv4Octets) {
    if (isPrivateIpv4Octets(ipv4Octets)) {
      throw new WorkerHttpError(400, `Blocked private IP address: ${hostname}`);
    }
    return parsed;
  }

  if (isIpv6Literal(hostname)) {
    if (isPrivateIpv6(hostname)) {
      throw new WorkerHttpError(400, `Blocked private IPv6 address: ${hostname}`);
    }
    return parsed;
  }

  return parsed;
}

// ============================================================================
// Workers-safe HTML extraction & bounded streaming fetch
// ============================================================================

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
  copy: '©',
};

function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower.startsWith('#x')) {
      const cp = parseInt(lower.slice(2), 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : match;
    }
    if (lower.startsWith('#')) {
      const cp = parseInt(lower.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : match;
    }
    return NAMED_ENTITIES[lower] ?? match;
  });
}

function extractMetaContent(html: string, keys: string[]): string | undefined {
  const keySet = new Set(keys.map((k) => k.toLowerCase()));
  const metaTagRegex = /<meta\b[^>]*>/gi;
  let match: RegExpExecArray | null;

  while ((match = metaTagRegex.exec(html)) !== null) {
    const tag = match[0];
    const attrName = tag.match(/\b(?:name|property)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const attrContent = tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);

    const key = (attrName?.[1] ?? attrName?.[2] ?? attrName?.[3] ?? '').trim().toLowerCase();
    const content = (attrContent?.[1] ?? attrContent?.[2] ?? attrContent?.[3] ?? '').trim();

    if (key && content && keySet.has(key)) {
      return decodeHtmlEntities(content);
    }
  }
  return undefined;
}

function stripTagsToReadableText(htmlFragment: string): string {
  let text = htmlFragment
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|iframe|template|canvas)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(nav|footer|aside)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|main|h[1-6]|li|tr|blockquote|pre|figcaption)>/gi, '\n\n')
    .replace(/<(td|th)\b[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');

  text = decodeHtmlEntities(text);

  const lines = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t\f\v]+/g, ' ').trim());

  const collapsed: string[] = [];
  let blankStreak = 0;
  for (const line of lines) {
    if (line.length === 0) {
      blankStreak += 1;
      if (blankStreak <= 1 && collapsed.length > 0) {
        collapsed.push('');
      }
    } else {
      blankStreak = 0;
      collapsed.push(line);
    }
  }
  return collapsed.join('\n').trim();
}

function extractHtmlMetadataAndText(html: string, sourceUrl: string) {
  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const rawTitleTag = titleMatch
    ? decodeHtmlEntities(titleMatch[1].replace(/\s+/g, ' ').trim())
    : '';

  const ogTitle = extractMetaContent(html, ['og:title', 'twitter:title']);
  const author = extractMetaContent(html, ['author', 'article:author', 'dc.creator', 'byl']);
  const publisher = extractMetaContent(html, ['og:site_name', 'application-name', 'publisher']);
  const description = extractMetaContent(html, ['description', 'og:description', 'twitter:description']);
  const publishedRaw = extractMetaContent(html, [
    'article:published_time',
    'pubdate',
    'publishdate',
    'date',
    'dc.date',
  ]);

  let publishedAt: string | undefined;
  if (publishedRaw) {
    const isoMatch = publishedRaw.match(/\d{4}-\d{2}-\d{2}/);
    publishedAt = isoMatch ? isoMatch[0] : publishedRaw.slice(0, 32);
  }

  const articleMatch = html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
  const mainMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);

  let content = '';
  if (articleMatch) {
    const candidate = stripTagsToReadableText(articleMatch[1]);
    if (candidate.length >= 200) content = candidate;
  }
  if (!content && mainMatch) {
    const candidate = stripTagsToReadableText(mainMatch[1]);
    if (candidate.length >= 200) content = candidate;
  }
  if (!content) {
    content = stripTagsToReadableText(bodyMatch ? bodyMatch[1] : html);
  }
  if (!content && description) {
    content = description;
  }

  let hostnameFallback = sourceUrl;
  try {
    hostnameFallback = new URL(sourceUrl).hostname.replace(/^www\./, '');
  } catch {
    // keep raw sourceUrl
  }

  return {
    url: sourceUrl,
    title: rawTitleTag || ogTitle || hostnameFallback,
    author,
    publisher: publisher || hostnameFallback,
    publishedAt,
    content,
  };
}

async function readStreamWithByteLimit(response: Response, maxBytes: number): Promise<string> {
  const contentLength = response.headers.get('content-length');
  if (contentLength) {
    const parsedLength = Number(contentLength);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      throw new WorkerHttpError(
        400,
        `Remote document exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`
      );
    }
  }

  if (!response.body) {
    const text = await response.text();
    const byteLen = new TextEncoder().encode(text).byteLength;
    if (byteLen > maxBytes) {
      throw new WorkerHttpError(
        400,
        `Remote document exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`
      );
    }
    return text;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let totalBytes = 0;
  let result = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new WorkerHttpError(
          400,
          `Remote document exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`
        );
      }
      result += decoder.decode(value, { stream: true });
    }
  }
  result += decoder.decode();
  return result;
}

async function ingestUrlInWorker(
  rawUrl: string,
  options: WorkerHandlerOptions
): Promise<{
  url: string;
  title: string;
  author?: string;
  publisher?: string;
  publishedAt?: string;
  content: string;
}> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const fetchImpl = options.fetchImpl ?? fetch;

  let currentUrl = assertSafePublicWorkerUrl(rawUrl);
  let response: Response | undefined;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount += 1) {
      response = await fetchImpl(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'ClaimLens/1.0 (+https://claimlens.workers.dev)',
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          throw new WorkerHttpError(
            502,
            `Redirect response (${response.status}) missing Location header.`
          );
        }
        if (redirectCount === maxRedirects) {
          throw new WorkerHttpError(502, 'Too many redirects while fetching URL.');
        }
        const nextUrl = new URL(location, currentUrl).toString();
        currentUrl = assertSafePublicWorkerUrl(nextUrl);
        continue;
      }
      break;
    }

    if (!response) {
      throw new WorkerHttpError(502, 'Failed to receive a response from remote server.');
    }
    if (!response.ok) {
      throw new WorkerHttpError(
        502,
        `Remote URL returned HTTP ${response.status} ${response.statusText}.`
      );
    }

    const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
    const rawText = await readStreamWithByteLimit(response, maxBytes);

    if (contentType.includes('text/plain') || contentType.includes('text/markdown')) {
      const cleaned = rawText.replace(/\r\n?/g, '\n').trim();
      if (!cleaned) {
        throw new WorkerHttpError(400, 'Fetched URL returned empty text content.');
      }
      const hostname = currentUrl.hostname.replace(/^www\./, '');
      return {
        url: currentUrl.toString(),
        title: currentUrl.pathname.split('/').filter(Boolean).pop() || hostname,
        publisher: hostname,
        content: cleaned,
      };
    }

    const extracted = extractHtmlMetadataAndText(rawText, currentUrl.toString());
    if (!extracted.content || extracted.content.length < 20) {
      throw new WorkerHttpError(
        400,
        'Could not extract readable text content from the provided URL.'
      );
    }
    return extracted;
  } catch (err) {
    if (err instanceof WorkerHttpError) {
      throw err;
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new WorkerHttpError(504, `Timed out after ${timeoutMs}ms while fetching URL.`);
    }
    throw new WorkerHttpError(
      502,
      `Failed to fetch URL: ${err instanceof Error ? err.message : String(err)}`
    );
  } finally {
    clearTimeout(timer);
  }
}

async function parseJsonBody(request: Request): Promise<Record<string, unknown>> {
  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch (err) {
    throw new WorkerHttpError(
      400,
      'Invalid JSON payload.',
      err instanceof Error ? err.message : undefined
    );
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new WorkerHttpError(400, 'Request body must be a JSON object.');
  }
  return parsed as Record<string, unknown>;
}

/**
 * Temporarily mirrors Worker secret bindings onto `process.env` during an
 * analysis call so `src/engine/llmAdapter.ts` picks up Cloudflare secrets
 * without leaking across invocations.
 */
async function withEnvKeys<T>(env: WorkerEnv, fn: () => Promise<T>): Promise<T> {
  if (typeof process === 'undefined' || !process.env) {
    return fn();
  }

  const keys = ['GEMINI_API_KEY', 'OPENAI_API_KEY', 'GEMINI_MODEL', 'OPENAI_MODEL'] as const;
  const previous = new Map<string, string | undefined>();

  for (const key of keys) {
    if (env[key] !== undefined) {
      previous.set(key, process.env[key]);
      process.env[key] = env[key];
    }
  }

  try {
    return await fn();
  } finally {
    for (const [key, prev] of previous.entries()) {
      if (prev === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = prev;
      }
    }
  }
}

// ============================================================================
// Worker Handler Factory & Default Export
// ============================================================================

export function createWorkerHandler(options: WorkerHandlerOptions = {}) {
  const version = options.version ?? DEFAULT_VERSION;

  return {
    async fetch(
      request: Request,
      env: WorkerEnv,
      _ctx: WorkerExecutionContext
    ): Promise<Response> {
      const url = new URL(request.url);
      const pathname = url.pathname;

      if (!pathname.startsWith('/api/') && pathname !== '/api') {
        return env.ASSETS.fetch(request);
      }

      try {
        // GET /api/health
        if (pathname === '/api/health' && request.method === 'GET') {
          const llmConfigured = Boolean(
            env.GEMINI_API_KEY?.trim() || env.OPENAI_API_KEY?.trim()
          );
          const payload: HealthResponse = {
            status: 'ok',
            version,
            llmConfigured,
            storageMode: 'sandbox',
            timestamp: new Date().toISOString(),
          };
          return jsonResponse(payload, 200);
        }

        // POST /api/analyze
        if (pathname === '/api/analyze' && request.method === 'POST') {
          const body = await parseJsonBody(request);
          const rawDossier = body.dossier as Record<string, unknown> | undefined;

          if (!rawDossier || typeof rawDossier !== 'object' || Array.isArray(rawDossier)) {
            return errorResponse(400, 'Field "dossier" is required and must be an object.');
          }
          if (!isNonEmptyString(rawDossier.id)) {
            return errorResponse(400, 'Field "dossier.id" is required.');
          }
          if (!isNonEmptyString(rawDossier.title)) {
            return errorResponse(400, 'Field "dossier.title" is required.');
          }
          if (!isNonEmptyString(rawDossier.topic)) {
            return errorResponse(400, 'Field "dossier.topic" is required.');
          }
          if (!Array.isArray(rawDossier.sources)) {
            return errorResponse(400, 'Field "dossier.sources" must be an array.');
          }

          const analyzeOptions: AnalyzeRequest = {};
          if (body.mode !== undefined) {
            if (
              typeof body.mode !== 'string' ||
              !VALID_ENGINE_MODES.has(body.mode as AnalysisEngineMode)
            ) {
              return errorResponse(400, 'Field "mode" must be "deterministic" or "llm".');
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
              return errorResponse(
                400,
                'Field "minConfidence" must be a number between 0 and 100.'
              );
            }
            analyzeOptions.minConfidence = body.minConfidence;
          }

          const dossierInput: Pick<ResearchDossier, 'id' | 'title' | 'topic' | 'sources'> = {
            id: rawDossier.id,
            title: rawDossier.title,
            topic: rawDossier.topic,
            sources: rawDossier.sources as SourceDocument[],
          };

          const result = await withEnvKeys(env, () =>
            analyzeDossier(dossierInput, analyzeOptions)
          );
          return jsonResponse(result, 200);
        }

        // POST /api/ingest-url
        if (pathname === '/api/ingest-url' && request.method === 'POST') {
          const body = await parseJsonBody(request);
          if (!isNonEmptyString(body.url)) {
            return errorResponse(400, 'Field "url" is required and must be a non-empty string.');
          }
          if (body.title !== undefined && typeof body.title !== 'string') {
            return errorResponse(400, 'Field "title" must be a string.');
          }
          if (body.author !== undefined && typeof body.author !== 'string') {
            return errorResponse(400, 'Field "author" must be a string.');
          }
          if (body.publisher !== undefined && typeof body.publisher !== 'string') {
            return errorResponse(400, 'Field "publisher" must be a string.');
          }
          if (
            body.type !== undefined &&
            (typeof body.type !== 'string' || !VALID_SOURCE_TYPES.has(body.type as SourceType))
          ) {
            return errorResponse(
              400,
              'Field "type" must be one of: article, paper, report, note, url.'
            );
          }
          if (
            body.reliabilityScore !== undefined &&
            (typeof body.reliabilityScore !== 'number' ||
              !Number.isFinite(body.reliabilityScore) ||
              body.reliabilityScore < 0 ||
              body.reliabilityScore > 100)
          ) {
            return errorResponse(
              400,
              'Field "reliabilityScore" must be a number between 0 and 100.'
            );
          }

          const reqPayload: IngestUrlRequest = {
            url: body.url.trim(),
            title: body.title as string | undefined,
            author: body.author as string | undefined,
            publisher: body.publisher as string | undefined,
            type: (body.type as SourceType | undefined) ?? 'url',
            reliabilityScore: body.reliabilityScore as number | undefined,
          };

          const ingested = await ingestUrlInWorker(reqPayload.url, options);
          const nowIso = new Date().toISOString();
          const sourceType = reqPayload.type ?? 'url';
          const reliabilityScore =
            typeof reqPayload.reliabilityScore === 'number'
              ? clampScore(reqPayload.reliabilityScore)
              : DEFAULT_RELIABILITY_BY_TYPE[sourceType] ?? 68;

          const source: SourceDocument = {
            id: `src-${crypto.randomUUID().slice(0, 8)}`,
            title: reqPayload.title?.trim() || ingested.title,
            author: reqPayload.author?.trim() || ingested.author || 'Unknown Author',
            publisher: reqPayload.publisher?.trim() || ingested.publisher || 'Web Source',
            publishedAt: ingested.publishedAt || nowIso.slice(0, 10),
            url: ingested.url,
            reliabilityScore,
            type: sourceType,
            content: ingested.content,
            addedAt: nowIso,
          };

          return jsonResponse({ source }, 201);
        }

        // POST /api/export
        if (pathname === '/api/export' && request.method === 'POST') {
          const body = await parseJsonBody(request);
          const dossier = body.dossier as ResearchDossier | undefined;
          if (!dossier || typeof dossier !== 'object' || !isNonEmptyString(dossier.id)) {
            return errorResponse(400, 'Field "dossier" must be a valid ResearchDossier object.');
          }

          const rawFormat = body.format;
          const format =
            typeof rawFormat === 'string' && rawFormat.trim()
              ? rawFormat.trim().toLowerCase()
              : 'markdown';

          if (format !== 'markdown' && format !== 'json') {
            return errorResponse(400, 'Field "format" must be "markdown" or "json".');
          }

          const filenameBase = slugifyFilename(dossier.title || dossier.id);

          if (format === 'json') {
            return new Response(JSON.stringify(dossier, null, 2), {
              status: 200,
              headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Content-Disposition': `attachment; filename="${filenameBase}.json"`,
              },
            });
          }

          const markdown = exportDossierMarkdown(dossier);
          return new Response(markdown, {
            status: 200,
            headers: {
              'Content-Type': 'text/markdown; charset=utf-8',
              'Content-Disposition': `attachment; filename="${filenameBase}.md"`,
            },
          });
        }

        return errorResponse(404, `API endpoint not found: ${request.method} ${pathname}`);
      } catch (err) {
        if (err instanceof WorkerHttpError) {
          return errorResponse(err.status, err.message, err.details);
        }
        const message = err instanceof Error ? err.message : 'Unexpected worker error.';
        return errorResponse(500, 'Internal server error.', message);
      }
    },
  };
}

export default createWorkerHandler();
