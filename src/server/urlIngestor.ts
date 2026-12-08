import dns from 'node:dns/promises';
import net from 'node:net';

export interface IngestedUrlDocument {
  url: string;
  title: string;
  author?: string;
  publisher?: string;
  publishedAt?: string;
  description?: string;
  content: string;
}

export interface IngestUrlOptions {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  fetchImpl?: typeof fetch;
  lookupImpl?: (hostname: string) => Promise<Array<{ address: string; family: number }>>;
}

export class UrlIngestError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'UrlIngestError';
    this.statusCode = statusCode;
  }
}

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
const DEFAULT_MAX_REDIRECTS = 5;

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

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) {
    return null;
  }
  let value = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) {
      return null;
    }
    const octet = Number(part);
    if (octet < 0 || octet > 255) {
      return null;
    }
    value = (value << 8) | octet;
  }
  return value >>> 0;
}

function isPrivateIpv4(ip: string): boolean {
  const int = ipv4ToInt(ip);
  if (int === null) {
    return true;
  }

  const first = (int >>> 24) & 0xff;
  const second = (int >>> 16) & 0xff;
  const third = (int >>> 8) & 0xff;

  if (first === 0) return true; // 0.0.0.0/8 ("this" network)
  if (first === 10) return true; // 10.0.0.0/8 (RFC 1918)
  if (first === 100 && second >= 64 && second <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (first === 127) return true; // 127.0.0.0/8 (loopback)
  if (first === 169 && second === 254) return true; // 169.254.0.0/16 (link-local & cloud metadata)
  if (first === 172 && second >= 16 && second <= 31) return true; // 172.16.0.0/12 (RFC 1918)
  if (first === 192 && second === 0 && third === 0) return true; // 192.0.0.0/24 (IETF protocol)
  if (first === 192 && second === 0 && third === 2) return true; // 192.0.2.0/24 (TEST-NET-1)
  if (first === 192 && second === 168) return true; // 192.168.0.0/16 (RFC 1918)
  if (first === 198 && (second === 18 || second === 19)) return true; // 198.18.0.0/15 (benchmark)
  if (first === 198 && second === 51 && third === 100) return true; // 198.51.100.0/24 (TEST-NET-2)
  if (first === 203 && second === 0 && third === 113) return true; // 203.0.113.0/24 (TEST-NET-3)
  if (first >= 224) return true; // 224.0.0.0/4 multicast & 240.0.0.0/4 reserved

  return false;
}

function isPrivateIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];

  if (normalized === '::1' || normalized === '::' || normalized === '0:0:0:0:0:0:0:1' || normalized === '0:0:0:0:0:0:0:0') {
    return true;
  }

  // IPv4-mapped IPv6 dotted form: ::ffff:127.0.0.1
  if (normalized.startsWith('::ffff:')) {
    const tail = normalized.slice('::ffff:'.length);
    if (net.isIPv4(tail)) {
      return isPrivateIpv4(tail);
    }
    // Hex form: ::ffff:7f00:0001
    const hexParts = tail.split(':');
    if (hexParts.length === 2) {
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
        const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isPrivateIpv4(ipv4);
      }
    }
  }

  // Unique local addresses fc00::/7 (fc.. or fd..)
  if (/^f[cd][0-9a-f]{2}:/.test(normalized)) {
    return true;
  }

  // Link-local fe80::/10 (fe80..febf)
  if (/^fe[89ab][0-9a-f]:/.test(normalized)) {
    return true;
  }

  // Multicast ff00::/8
  if (/^ff[0-9a-f]{2}:/.test(normalized)) {
    return true;
  }

  return false;
}

export function isPrivateIp(ip: string): boolean {
  const cleaned = ip.trim().replace(/^\[|\]$/g, '');
  const version = net.isIP(cleaned);
  if (version === 4) {
    return isPrivateIpv4(cleaned);
  }
  if (version === 6) {
    return isPrivateIpv6(cleaned);
  }
  return true;
}

export async function assertSafePublicUrl(
  rawUrl: string,
  lookupImpl?: IngestUrlOptions['lookupImpl']
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new UrlIngestError('Invalid URL format.', 400);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new UrlIngestError('Only http:// and https:// URLs are supported.', 400);
  }

  if (parsed.username || parsed.password) {
    throw new UrlIngestError('URLs with embedded credentials are not allowed.', 400);
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) {
    throw new UrlIngestError('URL must include a valid hostname.', 400);
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new UrlIngestError(`Blocked private or local host: ${hostname}`, 400);
  }

  if (net.isIP(hostname) !== 0) {
    if (isPrivateIp(hostname)) {
      throw new UrlIngestError(`Blocked private IP address: ${hostname}`, 400);
    }
    return parsed;
  }

  const lookup =
    lookupImpl ??
    (async (host: string) => {
      return dns.lookup(host, { all: true });
    });

  let records: Array<{ address: string; family: number }>;
  try {
    records = await lookup(hostname);
  } catch {
    throw new UrlIngestError(`Could not resolve hostname: ${hostname}`, 502);
  }

  if (!records || records.length === 0) {
    throw new UrlIngestError(`No DNS records found for hostname: ${hostname}`, 502);
  }

  for (const record of records) {
    if (isPrivateIp(record.address)) {
      throw new UrlIngestError(
        `Blocked URL resolving to private IP address (${record.address}).`,
        400
      );
    }
  }

  return parsed;
}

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

export function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower.startsWith('#x')) {
      const codePoint = parseInt(lower.slice(2), 16);
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : match;
    }
    if (lower.startsWith('#')) {
      const codePoint = parseInt(lower.slice(1), 10);
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : match;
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
    const attrName =
      tag.match(/\b(?:name|property)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const attrContent =
      tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);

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

  // Normalize whitespace line by line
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

export function extractHtmlMetadataAndText(
  html: string,
  sourceUrl: string
): IngestedUrlDocument {
  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  const rawTitleTag = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/\s+/g, ' ').trim()) : '';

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
    const isoDateMatch = publishedRaw.match(/\d{4}-\d{2}-\d{2}/);
    publishedAt = isoDateMatch ? isoDateMatch[0] : publishedRaw.slice(0, 32);
  }

  // Prefer <article> or <main> when substantial, otherwise fall back to <body> or full HTML
  const articleMatch = html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
  const mainMatch = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  const bodyMatch = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);

  let content = '';
  if (articleMatch) {
    const candidate = stripTagsToReadableText(articleMatch[1]);
    if (candidate.length >= 200) {
      content = candidate;
    }
  }
  if (!content && mainMatch) {
    const candidate = stripTagsToReadableText(mainMatch[1]);
    if (candidate.length >= 200) {
      content = candidate;
    }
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

  const title = rawTitleTag || ogTitle || hostnameFallback;

  return {
    url: sourceUrl,
    title,
    author,
    publisher: publisher || hostnameFallback,
    publishedAt,
    description,
    content,
  };
}

async function readResponseTextWithLimit(response: Response, maxBytes: number): Promise<string> {
  const contentLength = response.headers.get('content-length');
  if (contentLength) {
    const parsedLength = Number(contentLength);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      throw new UrlIngestError(
        `Remote document exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`,
        400
      );
    }
  }

  if (!response.body) {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf-8') > maxBytes) {
      throw new UrlIngestError(
        `Remote document exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`,
        400
      );
    }
    return text;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    if (value) {
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new UrlIngestError(
          `Remote document exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`,
          400
        );
      }
      chunks.push(value);
    }
  }

  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf-8');
}

export async function ingestUrl(
  rawUrl: string,
  options: IngestUrlOptions = {}
): Promise<IngestedUrlDocument> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const fetchImpl = options.fetchImpl ?? fetch;

  let currentUrl = await assertSafePublicUrl(rawUrl, options.lookupImpl);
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
          'User-Agent': 'ClaimLens/1.0 (+https://claimlens.local)',
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.1',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          throw new UrlIngestError(`Redirect response (${response.status}) missing Location header.`, 502);
        }
        if (redirectCount === maxRedirects) {
          throw new UrlIngestError('Too many redirects while fetching URL.', 502);
        }
        const nextUrl = new URL(location, currentUrl).toString();
        currentUrl = await assertSafePublicUrl(nextUrl, options.lookupImpl);
        continue;
      }

      break;
    }

    if (!response) {
      throw new UrlIngestError('Failed to receive a response from remote server.', 502);
    }

    if (!response.ok) {
      throw new UrlIngestError(
        `Remote URL returned HTTP ${response.status} ${response.statusText}.`,
        502
      );
    }

    const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
    const rawText = await readResponseTextWithLimit(response, maxBytes);

    if (contentType.includes('text/plain') || contentType.includes('text/markdown')) {
      const cleaned = rawText.replace(/\r\n?/g, '\n').trim();
      if (!cleaned) {
        throw new UrlIngestError('Fetched URL returned empty text content.', 400);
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
      throw new UrlIngestError('Could not extract readable text content from the provided URL.', 400);
    }

    return extracted;
  } catch (err) {
    if (err instanceof UrlIngestError) {
      throw err;
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new UrlIngestError(`Timed out after ${timeoutMs}ms while fetching URL.`, 504);
    }
    throw new UrlIngestError(
      `Failed to fetch URL: ${err instanceof Error ? err.message : String(err)}`,
      502
    );
  } finally {
    clearTimeout(timer);
  }
}
