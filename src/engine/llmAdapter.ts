import type {
  AnalysisEngineMode,
  CitationSpan,
  CitationStance,
  Contradiction,
  ContradictionSeverity,
  ExtractedClaim,
  NumericValue,
  ResearchDossier,
  SourceDocument,
} from '../shared/types.js';
import { anchorCitationSpan } from './citationMatcher.js';

export interface LlmAnalysisOutput {
  claims: ExtractedClaim[];
  contradictions: Contradiction[];
  summary: string;
}

interface RawLlmClaim {
  text?: unknown;
  category?: unknown;
  numericValues?: unknown;
  citations?: unknown;
}

interface RawLlmCitation {
  sourceId?: unknown;
  quote?: unknown;
  stance?: unknown;
}

interface RawLlmContradiction {
  claimIndex?: unknown;
  topic?: unknown;
  summary?: unknown;
  severity?: unknown;
  sideA?: { sourceId?: unknown; quote?: unknown; assertion?: unknown };
  sideB?: { sourceId?: unknown; quote?: unknown; assertion?: unknown };
}

interface RawLlmPayload {
  claims?: unknown;
  contradictions?: unknown;
  summary?: unknown;
}

/**
 * Returns true if either GEMINI_API_KEY or OPENAI_API_KEY is configured in the environment.
 */
export function isLlmConfigured(): boolean {
  const gemini = process.env.GEMINI_API_KEY?.trim();
  const openai = process.env.OPENAI_API_KEY?.trim();
  return Boolean(gemini || openai);
}

/**
 * Returns the best available analysis engine mode based on environment configuration.
 */
export function getAvailableEngineMode(): AnalysisEngineMode {
  return isLlmConfigured() ? 'llm' : 'deterministic';
}

function buildSystemPrompt(): string {
  return [
    'You are ClaimLens, a strict multi-source fact-verification engine.',
    'Analyze the provided source documents and return ONLY valid JSON matching this exact schema:',
    '{',
    '  "summary": "2-3 sentence executive summary",',
    '  "claims": [',
    '    {',
    '      "text": "atomic factual claim",',
    '      "category": "Metrics & Projections | Timeline | Policy & Impact | Methodology | General",',
    '      "numericValues": [{ "raw": "4.4%", "value": 4.4, "unit": "%" }],',
    '      "citations": [{ "sourceId": "exact source id", "quote": "EXACT verbatim substring from source content", "stance": "supports | contradicts | neutral" }]',
    '    }',
    '  ],',
    '  "contradictions": [',
    '    {',
    '      "claimIndex": 0,',
    '      "topic": "short topic label",',
    '      "summary": "concise explanation of conflict",',
    '      "severity": "high | medium | low",',
    '      "sideA": { "sourceId": "exact source id", "quote": "EXACT verbatim substring", "assertion": "short assertion" },',
    '      "sideB": { "sourceId": "exact source id", "quote": "EXACT verbatim substring", "assertion": "short assertion" }',
    '    }',
    '  ]',
    '}',
    'Every quote MUST be copied verbatim from the corresponding source content.',
  ].join('\n');
}

function buildUserPrompt(
  dossier: Pick<ResearchDossier, 'id' | 'title' | 'topic' | 'sources'>
): string {
  const sourcesBlock = dossier.sources
    .map(
      (s) =>
        `[SOURCE id="${s.id}" publisher="${s.publisher}" reliability=${s.reliabilityScore}]\nTitle: ${s.title}\nContent: ${s.content}`
    )
    .join('\n\n');

  return `Dossier: ${dossier.title}\nTopic: ${dossier.topic}\n\nSources:\n${sourcesBlock}`;
}

function normalizeStance(val: unknown): CitationStance {
  if (val === 'supports' || val === 'contradicts' || val === 'neutral') return val;
  return 'supports';
}

function normalizeSeverity(val: unknown): ContradictionSeverity {
  if (val === 'high' || val === 'medium' || val === 'low') return val;
  return 'medium';
}

/**
 * Strictly validate LLM JSON output and re-anchor every quote to exact 0-based
 * offsets inside SourceDocument.content so offsets are never hallucinated.
 */
function parseAndAnchorLlmPayload(
  rawText: string,
  sources: SourceDocument[]
): LlmAnalysisOutput | null {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '');

  let parsed: RawLlmPayload;
  try {
    parsed = JSON.parse(cleaned) as RawLlmPayload;
  } catch {
    return null;
  }

  if (!parsed || !Array.isArray(parsed.claims) || parsed.claims.length === 0) {
    return null;
  }

  const sourceMap = new Map<string, SourceDocument>();
  for (const s of sources) {
    sourceMap.set(s.id, s);
  }

  const claims: ExtractedClaim[] = [];
  for (const rawClaim of parsed.claims as RawLlmClaim[]) {
    if (typeof rawClaim?.text !== 'string' || !rawClaim.text.trim()) continue;
    const rawCitations = Array.isArray(rawClaim.citations)
      ? (rawClaim.citations as RawLlmCitation[])
      : [];

    const anchoredCitations: CitationSpan[] = [];
    for (const rc of rawCitations) {
      if (typeof rc?.sourceId !== 'string' || typeof rc?.quote !== 'string') continue;
      const src = sourceMap.get(rc.sourceId);
      if (!src) continue;
      const span = anchorCitationSpan(src, rc.quote, normalizeStance(rc.stance));
      if (span) {
        anchoredCitations.push(span);
      }
    }

    if (anchoredCitations.length === 0) continue;

    const numericValues: NumericValue[] = [];
    if (Array.isArray(rawClaim.numericValues)) {
      for (const nv of rawClaim.numericValues as Array<Record<string, unknown>>) {
        if (
          typeof nv?.raw === 'string' &&
          typeof nv?.value === 'number' &&
          Number.isFinite(nv.value) &&
          typeof nv?.unit === 'string'
        ) {
          numericValues.push({ raw: nv.raw, value: nv.value, unit: nv.unit });
        }
      }
    }

    claims.push({
      id: `claim-${claims.length + 1}`,
      text: rawClaim.text.trim(),
      category:
        typeof rawClaim.category === 'string' && rawClaim.category.trim()
          ? rawClaim.category.trim()
          : 'General',
      confidence: 50,
      status: 'unverified',
      citations: anchoredCitations,
      ...(numericValues.length > 0 ? { numericValues } : {}),
    });
  }

  if (claims.length === 0) {
    return null;
  }

  const contradictions: Contradiction[] = [];
  if (Array.isArray(parsed.contradictions)) {
    for (const rc of parsed.contradictions as RawLlmContradiction[]) {
      if (
        typeof rc?.topic !== 'string' ||
        typeof rc?.summary !== 'string' ||
        !rc.sideA ||
        !rc.sideB ||
        typeof rc.sideA.sourceId !== 'string' ||
        typeof rc.sideA.quote !== 'string' ||
        typeof rc.sideB.sourceId !== 'string' ||
        typeof rc.sideB.quote !== 'string'
      ) {
        continue;
      }

      const srcA = sourceMap.get(rc.sideA.sourceId);
      const srcB = sourceMap.get(rc.sideB.sourceId);
      if (!srcA || !srcB || srcA.id === srcB.id) continue;

      const spanA = anchorCitationSpan(srcA, rc.sideA.quote, 'supports');
      const spanB = anchorCitationSpan(srcB, rc.sideB.quote, 'contradicts');
      if (!spanA || !spanB) continue;

      const claimIdx =
        typeof rc.claimIndex === 'number' && rc.claimIndex >= 0 && rc.claimIndex < claims.length
          ? rc.claimIndex
          : 0;

      contradictions.push({
        id: `contra-${contradictions.length + 1}`,
        claimId: claims[claimIdx].id,
        topic: rc.topic.trim(),
        summary: rc.summary.trim(),
        severity: normalizeSeverity(rc.severity),
        sideA: {
          sourceId: srcA.id,
          quote: spanA.quote,
          assertion:
            typeof rc.sideA.assertion === 'string' && rc.sideA.assertion.trim()
              ? rc.sideA.assertion.trim()
              : spanA.quote,
        },
        sideB: {
          sourceId: srcB.id,
          quote: spanB.quote,
          assertion:
            typeof rc.sideB.assertion === 'string' && rc.sideB.assertion.trim()
              ? rc.sideB.assertion.trim()
              : spanB.quote,
        },
      });
    }
  }

  return {
    claims,
    contradictions,
    summary: typeof parsed.summary === 'string' ? parsed.summary.trim() : '',
  };
}

async function callGemini(
  apiKey: string,
  systemPrompt: string,
  userPrompt: string,
  signal: AbortSignal
): Promise<string | null> {
  const model = process.env.GEMINI_MODEL?.trim() || 'gemini-2.0-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) return null;
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  return data.candidates?.[0]?.content?.parts?.[0]?.text ?? null;
}

async function callOpenAI(
  apiKey: string,
  systemPrompt: string,
  userPrompt: string,
  signal: AbortSignal
): Promise<string | null> {
  const model = process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini';
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    signal,
    body: JSON.stringify({
      model,
      temperature: 0.1,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });

  if (!res.ok) return null;
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return data.choices?.[0]?.message?.content ?? null;
}

/**
 * Attempt LLM-backed dossier analysis if an API key is configured.
 * Gracefully returns null on missing keys, network errors, timeouts, or invalid output
 * so the caller falls back cleanly to deterministic mode.
 */
export async function tryLlmAnalysis(
  dossier: Pick<ResearchDossier, 'id' | 'title' | 'topic' | 'sources'>
): Promise<LlmAnalysisOutput | null> {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openaiKey = process.env.OPENAI_API_KEY?.trim();

  if (!geminiKey && !openaiKey) {
    return null;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);

  try {
    const systemPrompt = buildSystemPrompt();
    const userPrompt = buildUserPrompt(dossier);

    const rawOutput = geminiKey
      ? await callGemini(geminiKey, systemPrompt, userPrompt, controller.signal)
      : await callOpenAI(openaiKey!, systemPrompt, userPrompt, controller.signal);

    if (!rawOutput) return null;
    return parseAndAnchorLlmPayload(rawOutput, dossier.sources);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
