import type { NumericValue, SourceDocument } from '../shared/types.js';

export interface CandidateSentence {
  id: string;
  sourceId: string;
  text: string;
  startOffset: number;
  endOffset: number;
  tokens: string[];
  bigrams: string[];
  numericValues: NumericValue[];
  category: string;
}

export interface ClaimCluster {
  id: string;
  canonicalText: string;
  category: string;
  numericValues: NumericValue[];
  members: CandidateSentence[];
}

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'then', 'else', 'when', 'at', 'by',
  'for', 'with', 'about', 'against', 'between', 'into', 'through', 'during',
  'before', 'after', 'above', 'below', 'to', 'from', 'up', 'down', 'in', 'out',
  'on', 'off', 'over', 'under', 'again', 'further', 'once', 'here', 'there',
  'where', 'why', 'how', 'all', 'any', 'both', 'each', 'few', 'more', 'most',
  'other', 'some', 'such', 'only', 'own', 'same', 'so', 'than', 'too', 'very',
  's', 't', 'can', 'will', 'just', 'should', 'now', 'is', 'are', 'was', 'were',
  'be', 'been', 'being', 'have', 'has', 'had', 'having', 'do', 'does', 'did',
  'doing', 'would', 'could', 'ought', 'of', 'as', 'it', 'its', 'itself', 'they',
  'them', 'their', 'theirs', 'we', 'us', 'our', 'ours', 'this', 'that', 'these',
  'those', 'which', 'who', 'whom', 'while', 'however', 'therefore', 'consequently',
  'furthermore', 'moreover', 'although', 'though', 'also', 'already', 'still',
  'currently', 'recently', 'roughly', 'approximately', 'nearly', 'around', 'per',
  'across', 'among', 'within', 'using', 'based', 'compared', 'toward', 'towards',
  'new', 'total', 'overall', 'major', 'current', 'state', 'show', 'shows', 'find',
  'argue', 'estimate', 'report', 'reports', 'indicate', 'confirm', 'confirms',
]);

const SPELLING_NORMALIZATIONS: Record<string, string> = {
  centres: 'center',
  centre: 'center',
  centers: 'center',
  analyse: 'analyze',
  analysing: 'analyzing',
  analysed: 'analyzed',
  optimise: 'optimize',
  optimising: 'optimizing',
  organisation: 'organization',
  organisational: 'organizational',
  programme: 'program',
  programmes: 'program',
  labour: 'labor',
  modelling: 'modeling',
  utilising: 'utilizing',
  utilisation: 'utilization',
  turnover: 'attrition',
  retention: 'attrition',
  power: 'electricity',
  energy: 'electricity',
  generation: 'electricity',
  usage: 'consumption',
  demand: 'consumption',
  velocity: 'productivity',
  output: 'productivity',
  performance: 'productivity',
  charging: 'charge',
  batteries: 'battery',
  vehicles: 'vehicle',
  evs: 'ev',
  queues: 'queue',
  campuses: 'campus',
  hyperscalers: 'hyperscale',
  racks: 'rack',
  cells: 'cell',
  packs: 'pack',
  workers: 'worker',
  employees: 'employee',
  engineers: 'engineer',
  schedules: 'schedule',
  mandates: 'mandate',
  forecasts: 'forecast',
  projections: 'projection',
  timelines: 'timeline',
  yields: 'yield',
  costs: 'cost',
  years: 'year',
  months: 'month',
  minutes: 'minute',
  days: 'day',
  cycles: 'cycle',
};

const FILLER_PREFIXES = [
  /^(however|therefore|moreover|furthermore|in conclusion|in summary|for example|for instance),?\s*$/i,
  /^(see also|note that|click here|read more|subscribe|copyright|all rights reserved)/i,
];

/**
 * Normalize a word token for cross-source similarity matching.
 */
export function normalizeToken(raw: string): string {
  let token = raw.toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
  if (!token) return '';

  // Normalize common abbreviations
  if (token === 'u.s' || token === 'u.s.' || token === 'usa') return 'us';
  if (token === 'wfh') return 'remote';

  if (SPELLING_NORMALIZATIONS[token]) {
    return SPELLING_NORMALIZATIONS[token];
  }

  // Light plural/suffix stemming for tokens > 4 chars
  if (token.length > 5 && token.endsWith('ies')) {
    token = token.slice(0, -3) + 'y';
  } else if (token.length > 4 && token.endsWith('ing')) {
    token = token.slice(0, -3);
  } else if (token.length > 4 && token.endsWith('ed')) {
    token = token.slice(0, -2);
  } else if (token.length > 4 && token.endsWith('s') && !token.endsWith('ss')) {
    token = token.slice(0, -1);
  }

  return SPELLING_NORMALIZATIONS[token] ?? token;
}

/**
 * Tokenize text into normalized content tokens and adjacent word bigrams.
 */
export function tokenizeText(text: string): { tokens: string[]; bigrams: string[] } {
  const rawWords = text
    .replace(/\bU\.S\.A?\./g, 'US')
    .replace(/['’]s\b/g, '')
    .split(/[^a-zA-Z0-9]+/);

  const tokens: string[] = [];
  for (const w of rawWords) {
    if (!w) continue;
    // Skip pure numbers (handled separately via numericValues) except 4-digit years
    if (/^\d+$/.test(w) && !/^(19|20)\d{2}$/.test(w)) continue;
    const norm = normalizeToken(w);
    if (norm.length < 2) continue;
    if (STOPWORDS.has(norm)) continue;
    tokens.push(norm);
  }

  const bigrams: string[] = [];
  for (let i = 0; i < tokens.length - 1; i++) {
    bigrams.push(`${tokens[i]}_${tokens[i + 1]}`);
  }

  return { tokens, bigrams };
}

function parseNumberString(s: string): number {
  return Number(s.replace(/,/g, ''));
}

interface MatchedSpan {
  start: number;
  end: number;
  nv: NumericValue;
}

function overlapsExisting(spans: MatchedSpan[], start: number, end: number): boolean {
  return spans.some((s) => start < s.end && end > s.start);
}

/**
 * Extract structured NumericValue entries (percentages, currency, energy/power,
 * scientific units, durations, years, ranges, multipliers) from a text snippet.
 */
export function extractNumericValues(text: string): NumericValue[] {
  const spans: MatchedSpan[] = [];

  const addMatch = (start: number, end: number, raw: string, value: number, unit: string) => {
    if (!Number.isFinite(value)) return;
    if (overlapsExisting(spans, start, end)) return;
    spans.push({ start, end, nv: { raw: raw.trim(), value, unit } });
  };

  // 1. Currency per unit range: "$180 to $220/kWh" or "$180-$220/kWh"
  const currencyPerUnitRangeRe =
    /([$€£])\s*(\d[\d,]*(?:\.\d+)?)\s*(?:to|[-–—])\s*[$€£]?\s*(\d[\d,]*(?:\.\d+)?)\s*\/\s*([a-zA-Z]+)/g;
  for (const m of text.matchAll(currencyPerUnitRangeRe)) {
    const start = m.index ?? 0;
    const cur = m[1] === '$' ? 'USD' : m[1] === '€' ? 'EUR' : 'GBP';
    const v1 = parseNumberString(m[2]);
    const v2 = parseNumberString(m[3]);
    addMatch(start, start + m[0].length, m[0], (v1 + v2) / 2, `${cur}/${m[4]}`);
  }

  // 2. Currency per unit single: "$95/kWh"
  const currencyPerUnitRe = /([$€£])\s*(\d[\d,]*(?:\.\d+)?)\s*\/\s*([a-zA-Z]+)/g;
  for (const m of text.matchAll(currencyPerUnitRe)) {
    const start = m.index ?? 0;
    const cur = m[1] === '$' ? 'USD' : m[1] === '€' ? 'EUR' : 'GBP';
    addMatch(start, start + m[0].length, m[0], parseNumberString(m[2]), `${cur}/${m[3]}`);
  }

  // 3. Currency magnitude: "$4.5 billion", "$120M", "$500"
  const currencyRe = /([$€£])\s*(\d[\d,]*(?:\.\d+)?)\s*(trillion|billion|million|thousand|[TBMK]\b)?/gi;
  for (const m of text.matchAll(currencyRe)) {
    const start = m.index ?? 0;
    const cur = m[1] === '$' ? 'USD' : m[1] === '€' ? 'EUR' : 'GBP';
    let val = parseNumberString(m[2]);
    const scale = (m[3] ?? '').toLowerCase();
    if (scale === 'trillion' || scale === 't') val *= 1e12;
    else if (scale === 'billion' || scale === 'b') val *= 1e9;
    else if (scale === 'million' || scale === 'm') val *= 1e6;
    else if (scale === 'thousand' || scale === 'k') val *= 1e3;
    addMatch(start, start + m[0].length, m[0], val, cur);
  }

  // 4. Percentage ranges: "6.7% to 12.0%", "25% to 30%", "4% to 7%", "60%–75%"
  const pctRangeRe = /(\d+(?:\.\d+)?)\s*%\s*(?:to|[-–—]|and)\s*(\d+(?:\.\d+)?)\s*%/gi;
  for (const m of text.matchAll(pctRangeRe)) {
    const start = m.index ?? 0;
    const v1 = parseNumberString(m[1]);
    const v2 = parseNumberString(m[2]);
    addMatch(start, start + m[0].length, m[0], (v1 + v2) / 2, '%');
  }

  // 5. Single percentages: "4.4%", "15.0%", "-18%"
  const pctRe = /(-?\d+(?:\.\d+)?)\s*%/g;
  for (const m of text.matchAll(pctRe)) {
    const start = m.index ?? 0;
    addMatch(start, start + m[0].length, m[0], parseNumberString(m[1]), '%');
  }

  // 6. Scientific / energy / domain unit ranges: "325 TWh and 580 TWh", "380 to 420 Wh/kg", "5 to 15 MPa"
  const unitList =
    'TWh|GWh|MWh|kWh|GW|MW|kW|Wh\\/kg|MPa|GPa|km|miles|kg|tons|tonnes|GB|TB|PB';
  const unitRangeRe = new RegExp(
    `(\\d[\\d,]*(?:\\.\\d+)?)\\s*(?:${unitList})?\\s*(?:to|[-–—]|and)\\s*(\\d[\\d,]*(?:\\.\\d+)?)\\s*(${unitList})\\b`,
    'g'
  );
  for (const m of text.matchAll(unitRangeRe)) {
    const start = m.index ?? 0;
    const v1 = parseNumberString(m[1]);
    const v2 = parseNumberString(m[2]);
    addMatch(start, start + m[0].length, m[0], (v1 + v2) / 2, m[3]);
  }

  // 7. Single scientific / energy units: "945 TWh", "1 GW", "400 Wh/kg", "1,000 km"
  const unitSingleRe = new RegExp(`(\\d[\\d,]*(?:\\.\\d+)?)\\s*(${unitList})\\b`, 'g');
  for (const m of text.matchAll(unitSingleRe)) {
    const start = m.index ?? 0;
    addMatch(start, start + m[0].length, m[0], parseNumberString(m[1]), m[2]);
  }

  // 8. Duration ranges: "4 to 5 years", "2 to 3 days", "10 to 12 minutes"
  const durRangeRe =
    /(\d+(?:\.\d+)?)\s*(?:to|[-–—])\s*(\d+(?:\.\d+)?)\s*[-]?\s*(years?|months?|weeks?|days?|hours?|minutes?)\b/gi;
  for (const m of text.matchAll(durRangeRe)) {
    const start = m.index ?? 0;
    const v1 = parseNumberString(m[1]);
    const v2 = parseNumberString(m[2]);
    const rawUnit = m[3].toLowerCase();
    const unit = rawUnit.endsWith('s') ? rawUnit : `${rawUnit}s`;
    addMatch(start, start + m[0].length, m[0], (v1 + v2) / 2, unit);
  }

  // 9. Single durations: "14 months", "18 months", "5 years", "10-minute", "12-minute"
  const durSingleRe = /(\d+(?:\.\d+)?)\s*[-]?\s*(years?|months?|weeks?|days?|hours?|minutes?)\b/gi;
  for (const m of text.matchAll(durSingleRe)) {
    const start = m.index ?? 0;
    const rawUnit = m[2].toLowerCase();
    const unit = rawUnit.endsWith('s') ? rawUnit : `${rawUnit}s`;
    addMatch(start, start + m[0].length, m[0], parseNumberString(m[1]), unit);
  }

  // 10. Year ranges: "2027 to 2028", "2030 to 2032", "2026–2028"
  const yearRangeRe = /\b((?:19|20)\d{2})\s*(?:to|[-–—])\s*((?:19|20)\d{2})\b/g;
  for (const m of text.matchAll(yearRangeRe)) {
    const start = m.index ?? 0;
    const y1 = parseNumberString(m[1]);
    const y2 = parseNumberString(m[2]);
    addMatch(start, start + m[0].length, m[0], (y1 + y2) / 2, 'year');
  }

  // 11. Single calendar years: "2024", "2028", "2030"
  const yearSingleRe = /\b((?:19|20)\d{2})\b/g;
  for (const m of text.matchAll(yearSingleRe)) {
    const start = m.index ?? 0;
    addMatch(start, start + m[0].length, m[0], parseNumberString(m[1]), 'year');
  }

  // 12. Multipliers: "2.3x", "3x"
  const multRe = /\b(\d+(?:\.\d+)?)\s*x\b/gi;
  for (const m of text.matchAll(multRe)) {
    const start = m.index ?? 0;
    addMatch(start, start + m[0].length, m[0], parseNumberString(m[1]), 'x');
  }

  // 13. PUE values (e.g. "PUE ... 1.28", "PUE from 1.55 down to 1.12")
  if (/\bPUE\b/i.test(text)) {
    const pueRe = /\b(1\.\d{2}|2\.\d{2})\b/g;
    for (const m of text.matchAll(pueRe)) {
      const start = m.index ?? 0;
      addMatch(start, start + m[0].length, m[0], parseNumberString(m[1]), 'PUE');
    }
  }

  spans.sort((a, b) => a.start - b.start);
  return spans.map((s) => s.nv);
}

/**
 * Categorize a factual claim into one of the standard ClaimLens categories.
 */
export function categorizeClaim(text: string, numericValues: NumericValue[]): string {
  const lower = text.toLowerCase();

  const hasMethodologyCue =
    /\b(randomized|controlled trial|rct|experiment|survey|benchmarking|telemetry|tracking|filings|b-sample|methodology|decomposition|meta-analysis|pouch cell formats)\b/.test(
      lower
    );
  const hasTimelineCue =
    /\b(schedule|timeline|launch|arrive|commercialization|interconnection queue|time-to-power|onboarding|within \d+|by 20\d{2}|until 20\d{2}|as early as|months?|years?)\b/.test(
      lower
    ) &&
    (numericValues.some((n) => n.unit === 'year' || n.unit === 'years' || n.unit === 'months') ||
      /\b(timeline|schedule|queue|launch|arrive|onboarding)\b/.test(lower));

  const hasPolicyImpactCue =
    /\b(policy|mandate|regulation|attrition|turnover|retention|bonuses|promotion|grid congestion|bottleneck|load-shedding|behind-the-meter|workplace|return-to-office|rto)\b/.test(
      lower
    );

  const hasMetricsCue =
    numericValues.some((n) =>
      ['%', 'TWh', 'GWh', 'GW', 'Wh/kg', 'USD/kWh', 'USD', 'PUE', 'MPa', 'minutes', 'km', 'x'].includes(
        n.unit
      )
    ) ||
    /\b(projected|forecast|estimated|consumption|density|yields|cost|productivity|efficiency|pue)\b/.test(
      lower
    );

  // Prioritize the most specific signal
  if (
    /\b(queue|timeline|schedule|commercial|mass-market|arrive until|launch|time-to-power)\b/.test(
      lower
    ) &&
    hasTimelineCue
  ) {
    return 'Timeline';
  }
  if (hasPolicyImpactCue && !hasMetricsCue) {
    return 'Policy & Impact';
  }
  if (hasMetricsCue) {
    return 'Metrics & Projections';
  }
  if (hasTimelineCue) {
    return 'Timeline';
  }
  if (hasPolicyImpactCue) {
    return 'Policy & Impact';
  }
  if (hasMethodologyCue) {
    return 'Methodology';
  }
  return 'General';
}

/**
 * Split a SourceDocument's content into atomic sentences while preserving exact
 * 0-based startOffset and endOffset indices into `source.content`.
 */
export function splitIntoSentences(
  source: SourceDocument
): Array<{ text: string; startOffset: number; endOffset: number }> {
  const content = source.content;
  if (!content || !content.trim()) return [];

  const results: Array<{ text: string; startOffset: number; endOffset: number }> = [];
  const abbreviations = new Set([
    'u.s', 'u.k', 'e.g', 'i.e', 'dr', 'prof', 'mr', 'mrs', 'ms', 'vs', 'et', 'al', 'fig', 'no', 'inc', 'corp', 'ltd',
  ]);

  let segStart = 0;
  const len = content.length;

  const pushSegment = (rawStart: number, rawEnd: number) => {
    let s = rawStart;
    let e = rawEnd;
    while (s < e && /\s/.test(content[s])) s++;
    while (e > s && /\s/.test(content[e - 1])) e--;
    if (e > s) {
      results.push({
        text: content.slice(s, e),
        startOffset: s,
        endOffset: e,
      });
    }
  };

  for (let i = 0; i < len; i++) {
    const ch = content[i];

    // Hard newline paragraph break
    if (ch === '\n' && i + 1 < len && content[i + 1] === '\n') {
      pushSegment(segStart, i);
      while (i + 1 < len && content[i + 1] === '\n') i++;
      segStart = i + 1;
      continue;
    }

    if (ch === '.' || ch === '!' || ch === '?') {
      const next = i + 1 < len ? content[i + 1] : '';
      // Avoid splitting decimal numbers (e.g., 4.4%, 1.28)
      if (ch === '.' && i > 0 && /\d/.test(content[i - 1]) && /\d/.test(next)) {
        continue;
      }
      // Avoid splitting URLs or abbreviations
      if (ch === '.' && next && !/\s/.test(next) && next !== '"' && next !== ')' && next !== ']') {
        continue;
      }
      if (ch === '.') {
        const before = content.slice(Math.max(segStart, i - 10), i).toLowerCase();
        const wordMatch = before.match(/([a-z.]+)$/);
        if (wordMatch && abbreviations.has(wordMatch[1])) {
          continue;
        }
      }

      // Include closing quote/paren if immediately following punctuation
      let endIdx = i + 1;
      if (endIdx < len && (content[endIdx] === '"' || content[endIdx] === ')' || content[endIdx] === '”')) {
        endIdx++;
      }

      // Confirm sentence boundary: end of string or whitespace followed by uppercase/digit/quote
      if (endIdx >= len || /\s/.test(content[endIdx])) {
        pushSegment(segStart, endIdx);
        segStart = endIdx;
        i = endIdx - 1;
      }
    }
  }

  if (segStart < len) {
    pushSegment(segStart, len);
  }

  return results;
}

/**
 * Filter out questions, filler transitions, and non-factual fragments.
 */
export function isFactualCandidate(sentence: string, numericValues: NumericValue[]): boolean {
  const trimmed = sentence.trim();
  if (trimmed.length < 25) return false;
  if (trimmed.endsWith('?')) return false;
  if (FILLER_PREFIXES.some((re) => re.test(trimmed))) return false;

  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length < 5) return false;

  // Accept if it contains structured numeric values or substantive factual verbs/entities
  if (numericValues.length > 0) return true;

  const hasFactualSignal =
    /\b(is|are|was|were|will|can|cannot|could|must|has|have|had|reaches?|reduces?|increases?|declines?|improves?|requires?|requiring|without|operates?|achieves?|delivers?|produces?|prevents?|causes?|avoids?|eliminates?|outperforms?|replaces?|imposes?|suffers?|maintains?|exceeds?|falls?|drops?|rises?|grows?|shows?|finds?|indicates?|confirms?|remains?|allows?|bypasses?|demonstrated|estimated|projected|compared|exceeding|below|above|under|over)\b/i.test(
      trimmed
    );
  return hasFactualSignal && words.length >= 7;
}

/**
 * Compute semantic overlap score (0..1) between two candidate sentences.
 * Combines normalized token Jaccard/Dice, bigram overlap, and shared numeric units/years.
 */
export function computeSentenceSimilarity(a: CandidateSentence, b: CandidateSentence): number {
  const setA = new Set(a.tokens);
  const setB = new Set(b.tokens);
  if (setA.size === 0 || setB.size === 0) return 0;

  let sharedTokens = 0;
  for (const t of setA) {
    if (setB.has(t)) sharedTokens++;
  }
  if (sharedTokens === 0) return 0;

  // Overlap coefficient + Dice blend (handles sentences of different lengths well)
  const dice = (2 * sharedTokens) / (setA.size + setB.size);
  const overlapCoeff = sharedTokens / Math.min(setA.size, setB.size);

  // Bigram overlap bonus
  let bigramScore = 0;
  if (a.bigrams.length > 0 && b.bigrams.length > 0) {
    const biA = new Set(a.bigrams);
    const biB = new Set(b.bigrams);
    let sharedBi = 0;
    for (const bg of biA) {
      if (biB.has(bg)) sharedBi++;
    }
    bigramScore = (2 * sharedBi) / (biA.size + biB.size);
  }

  // Unit overlap bonus (same metric unit like %, TWh, Wh/kg, PUE, years, MPa)
  let unitBonus = 0;
  if (a.numericValues.length > 0 && b.numericValues.length > 0) {
    const unitsA = new Set(a.numericValues.map((n) => n.unit));
    const unitsB = new Set(b.numericValues.map((n) => n.unit));
    for (const u of unitsA) {
      if (unitsB.has(u)) {
        // Stronger bonus for specific technical units than generic %
        unitBonus = Math.max(unitBonus, u === '%' || u === 'year' ? 0.08 : 0.16);
      }
    }
  }

  // Require at least 2 shared content tokens to consider them semantically related
  if (sharedTokens < 2) {
    return dice * 0.5;
  }

  return Math.min(1, dice * 0.45 + overlapCoeff * 0.35 + bigramScore * 0.25 + unitBonus);
}

/**
 * Extract all factual candidate sentences across all source documents.
 */
export function extractCandidateSentences(sources: SourceDocument[]): CandidateSentence[] {
  const candidates: CandidateSentence[] = [];
  let counter = 1;

  for (const source of sources) {
    const sentences = splitIntoSentences(source);
    for (const sent of sentences) {
      const numericValues = extractNumericValues(sent.text);
      if (!isFactualCandidate(sent.text, numericValues)) continue;

      const { tokens, bigrams } = tokenizeText(sent.text);
      if (tokens.length < 3) continue;

      const category = categorizeClaim(sent.text, numericValues);
      candidates.push({
        id: `cand-${counter++}`,
        sourceId: source.id,
        text: sent.text,
        startOffset: sent.startOffset,
        endOffset: sent.endOffset,
        tokens,
        bigrams,
        numericValues,
        category,
      });
    }
  }

  return candidates;
}

/**
 * Cluster semantically overlapping candidate sentences across sources into unified claims.
 */
export function clusterCandidates(
  candidates: CandidateSentence[],
  sources: SourceDocument[]
): ClaimCluster[] {
  const reliabilityMap = new Map<string, number>();
  for (const s of sources) {
    reliabilityMap.set(s.id, s.reliabilityScore);
  }

  // Sort candidates so higher-reliability sources with richer numeric facts seed clusters first
  const sorted = [...candidates].sort((a, b) => {
    const relDiff = (reliabilityMap.get(b.sourceId) ?? 50) - (reliabilityMap.get(a.sourceId) ?? 50);
    if (relDiff !== 0) return relDiff;
    return b.numericValues.length - a.numericValues.length;
  });

  const clusters: ClaimCluster[] = [];
  const SIMILARITY_THRESHOLD = 0.36;

  for (const cand of sorted) {
    let bestCluster: ClaimCluster | null = null;
    let bestScore = 0;

    for (const cluster of clusters) {
      // Avoid merging two sentences from the same source unless they have very high overlap
      const sameSourceAlready = cluster.members.some((m) => m.sourceId === cand.sourceId);
      const threshold = sameSourceAlready ? 0.58 : SIMILARITY_THRESHOLD;

      // Compare against all members in the cluster, taking the max similarity
      let maxSim = 0;
      for (const member of cluster.members) {
        const sim = computeSentenceSimilarity(cand, member);
        if (sim > maxSim) maxSim = sim;
      }

      if (maxSim >= threshold && maxSim > bestScore) {
        bestScore = maxSim;
        bestCluster = cluster;
      }
    }

    if (bestCluster) {
      bestCluster.members.push(cand);
    } else {
      clusters.push({
        id: `claim-${clusters.length + 1}`,
        canonicalText: cand.text,
        category: cand.category,
        numericValues: [...cand.numericValues],
        members: [cand],
      });
    }
  }

  // Finalize each cluster's canonical text, merged numeric values, and majority category
  for (const cluster of clusters) {
    // Pick the clearest representative sentence (highest reliability source, moderate length, has numbers)
    const ranked = [...cluster.members].sort((a, b) => {
      const scoreA =
        (reliabilityMap.get(a.sourceId) ?? 50) +
        Math.min(a.numericValues.length, 3) * 6 -
        (a.text.length > 220 ? 10 : 0);
      const scoreB =
        (reliabilityMap.get(b.sourceId) ?? 50) +
        Math.min(b.numericValues.length, 3) * 6 -
        (b.text.length > 220 ? 10 : 0);
      return scoreB - scoreA;
    });
    cluster.canonicalText = ranked[0].text;

    // Deduplicate numeric values across members by raw+unit
    const seenNum = new Set<string>();
    const mergedNums: NumericValue[] = [];
    for (const m of cluster.members) {
      for (const nv of m.numericValues) {
        const key = `${nv.raw}|${nv.unit}`;
        if (!seenNum.has(key)) {
          seenNum.add(key);
          mergedNums.push(nv);
        }
      }
    }
    cluster.numericValues = mergedNums;

    // Majority category (fallback to representative's category)
    const catCounts = new Map<string, number>();
    for (const m of cluster.members) {
      catCounts.set(m.category, (catCounts.get(m.category) ?? 0) + 1);
    }
    let topCat = ranked[0].category;
    let topCount = 0;
    for (const [cat, cnt] of catCounts.entries()) {
      if (cnt > topCount) {
        topCount = cnt;
        topCat = cat;
      }
    }
    cluster.category = topCat;
  }

  // Sort clusters: multi-source claims first, then by number of members
  clusters.sort((a, b) => {
    const srcA = new Set(a.members.map((m) => m.sourceId)).size;
    const srcB = new Set(b.members.map((m) => m.sourceId)).size;
    if (srcB !== srcA) return srcB - srcA;
    return b.members.length - a.members.length;
  });

  // Re-index deterministic IDs after sorting
  clusters.forEach((c, idx) => {
    c.id = `claim-${idx + 1}`;
  });

  return clusters;
}
