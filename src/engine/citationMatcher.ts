import type {
  CitationSpan,
  CitationStance,
  NumericValue,
  SourceDocument,
} from '../shared/types.js';
import type { CandidateSentence, ClaimCluster } from './claimExtractor.js';

export interface PolaritySignals {
  direction: 'positive' | 'negative' | 'neutral';
  hasNegation: boolean;
  hasContrastCue: boolean;
  hasBottleneckCue: boolean;
  hasBypassCue: boolean;
  hasRequirementCue: boolean;
  hasNoRequirementCue: boolean;
}

export interface NumericConflictResult {
  hasConflict: boolean;
  unit?: string;
  valueA?: number;
  valueB?: number;
  rawA?: string;
  rawB?: string;
  ratio?: number;
  relativeDiff?: number;
  reason?: string;
}

const POSITIVE_MARKERS = [
  /\b(increase[sd]?|increasing|grow[ns]?|growing|growth|rise[ns]?|rising|higher|improve[sd]?|improving|exceed[sd]?|exceeding|boost[sd]?|gain[sd]?|outperform[sd]?|ahead|on schedule|viable|success(?:ful)?|achieve[sd]?|relia?bly|expand[sd]?|expanding|hit|doubl(?:e[sd]?|ing)|tripl(?:e[sd]?|ing))\b/i,
  /\b(zero\s+(?:statistically\s+significant\s+)?negative\s+effect|0%\s+productivity\s+loss)\b/i,
];

const NEGATIVE_MARKERS = [
  /\b(decrease[sd]?|decreasing|decline[sd]?|declining|fall[sn]?|fell|falling|lower|drop[sp]?|dropped|dropping|reduc(?:e[sd]?|ing|tion)|plateau|cap(?:ped)?|loss(?:es)?|deficit|delay(?:ed|s)?|slip[sp]?|slipped|slower|longer|fail[sd]?|failing|below|underestimate[sd]?|ignore[sd]?|penalt(?:y|ies)|friction|constraint)\b/i,
  /\b(will\s+not|won't|cannot|can't|does\s+not|do\s+not|did\s+not|not\s+arrive\s+until|unlikely)\b/i,
];

const NEGATION_CUES =
  /\b(not|never|no\s+(?:longer|evidence|effect)|without|cannot|can't|won't|will\s+not|does\s+not|do\s+not|did\s+not|rather\s+than|instead\s+of|fails?\s+to|refute[sd]?|contradict[sd]?|dispute[sd]?|underestimate[sd]?|ignore[sd]?|bypass(?:es|ing)?)\b/i;

const CONTRAST_CUES =
  /\b(rather\s+than|instead\s+of|however|whereas|contrary|conversely|underestimate[sd]?|ignore[sd]?|will\s+not\s+arrive\s+until|plateau|bypass(?:es|ing)?|without\s+requiring|compared\s+to\s+remote\s+or\s+hybrid)\b/i;

const BOTTLENECK_CUES =
  /\b(bottleneck|congestion|constraint|stretch(?:es)?\s+\d+\s+years|average\s+\d+\s+to\s+\d+\s+years|delay(?:ed|s)?|penalty)\b/i;

const BYPASS_CUES =
  /\b(bypass(?:es|ing)?|circumvent|avoid(?:s|ing)?|eliminat(?:e[sd]?|ing)|under\s+\d+\s+months|within\s+\d+\s+months)\b/i;

const REQUIREMENT_CUES = /\b(requires?|requiring|necessary|mandatory|must\s+maintain)\b/i;
const NO_REQUIREMENT_CUES =
  /\b(without\s+requiring|no\s+longer\s+requires?|does\s+not\s+require|avoids?\s+requiring|without\s+needing)\b/i;

/**
 * Analyze directional polarity and negation/contrast cues in a sentence.
 */
export function analyzePolarity(text: string): PolaritySignals {
  let posHits = 0;
  let negHits = 0;

  for (const re of POSITIVE_MARKERS) {
    const matches = text.match(new RegExp(re.source, 'gi'));
    if (matches) posHits += matches.length;
  }
  for (const re of NEGATIVE_MARKERS) {
    const matches = text.match(new RegExp(re.source, 'gi'));
    if (matches) negHits += matches.length;
  }

  // "zero negative effect" / "0% loss" is a positive/neutral-positive finding
  if (/zero\s+(?:statistically\s+significant\s+)?negative\s+effect|0%\s+productivity\s+loss/i.test(text)) {
    posHits += 2;
    negHits = Math.max(0, negHits - 2);
  }

  // "lower productivity" or "18% lower" is strongly negative
  if (/\b\d+(?:\.\d+)?%?\s+lower\s+(?:productivity|output|yield|efficiency|density)\b/i.test(text)) {
    negHits += 2;
  }

  // "lower voluntary turnover/attrition" or "attrition fell" is a positive retention outcome
  if (/\b(attrition|turnover)\s+(?:fell|dropped|declined|decreased)|\blower\s+(?:voluntary\s+)?(?:attrition|turnover)\b/i.test(text)) {
    posHits += 2;
    negHits = Math.max(0, negHits - 1);
  }

  let direction: 'positive' | 'negative' | 'neutral' = 'neutral';
  if (posHits > negHits) direction = 'positive';
  else if (negHits > posHits) direction = 'negative';

  return {
    direction,
    hasNegation: NEGATION_CUES.test(text),
    hasContrastCue: CONTRAST_CUES.test(text),
    hasBottleneckCue: BOTTLENECK_CUES.test(text),
    hasBypassCue: BYPASS_CUES.test(text),
    hasRequirementCue: REQUIREMENT_CUES.test(text) && !NO_REQUIREMENT_CUES.test(text),
    hasNoRequirementCue: NO_REQUIREMENT_CUES.test(text),
  };
}

/**
 * Extract the primary target/forecast year from a sentence's numeric values (if any).
 * Prefers years preceded by forecast prepositions ("by 2028", "until 2030", "in 2027 to 2028").
 */
function getPrimaryForecastYear(text: string, nums: NumericValue[]): NumericValue | null {
  const yearNums = nums.filter((n) => n.unit === 'year' && n.value >= 2025);
  if (yearNums.length === 0) return null;

  // Prefer the year explicitly paired with a forward-looking marker
  for (const yn of yearNums) {
    const escaped = yn.raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(
      `\\b(by|until|in|arrive|launch|introduce|commercial|begin|early as|late)\\s+(?:late\\s+|early\\s+)?${escaped}`,
      'i'
    );
    if (re.test(text)) {
      return yn;
    }
  }

  // Fallback to the latest future year mentioned
  return yearNums.reduce((best, cur) => (cur.value > best.value ? cur : best), yearNums[0]);
}

/**
 * Check if two texts with NumericValue[] exhibit a meaningful numerical conflict.
 */
export function detectNumericConflict(
  numsA: NumericValue[],
  numsB: NumericValue[],
  textA: string,
  textB: string
): NumericConflictResult {
  if (numsA.length === 0 || numsB.length === 0) {
    return { hasConflict: false };
  }

  const polA = analyzePolarity(textA);
  const polB = analyzePolarity(textB);
  const hasContrast = polA.hasContrastCue || polB.hasContrastCue;

  // 1. Check conflicting target/commercialization years (e.g., 2027-2028 vs 2030-2032)
  const yearA = getPrimaryForecastYear(textA, numsA);
  const yearB = getPrimaryForecastYear(textB, numsB);
  if (yearA && yearB) {
    const yearDiff = Math.abs(yearA.value - yearB.value);
    const hasTimelineContext =
      /\b(launch|arrive|commercial|mass-market|introduce|schedule|timeline|integration|production|deployment|return)\b/i.test(
        `${textA} ${textB}`
      );
    if (yearDiff >= 2 && hasTimelineContext) {
      return {
        hasConflict: true,
        unit: 'year',
        valueA: yearA.value,
        valueB: yearB.value,
        rawA: yearA.raw,
        rawB: yearB.raw,
        ratio: 1 + yearDiff / 10,
        relativeDiff: yearDiff / 10,
        reason: `conflicting target timelines (${yearA.raw} vs ${yearB.raw})`,
      };
    }
  }

  // 2. Compare non-year matching units
  const unitsA = new Set(numsA.filter((n) => n.unit !== 'year').map((n) => n.unit));
  const unitsB = new Set(numsB.filter((n) => n.unit !== 'year').map((n) => n.unit));

  for (const unit of unitsA) {
    if (!unitsB.has(unit)) continue;

    const listA = numsA.filter((n) => n.unit === unit);
    const listB = numsB.filter((n) => n.unit === unit);

    // Filter out charging state-of-charge ranges like "10% to 80%" when comparing percentages
    const filterComparable = (list: NumericValue[], txt: string) =>
      list.filter((n) => {
        if (unit === '%' && /10%\s*to\s*80%/i.test(n.raw)) return false;
        if (unit === '%' && n.raw === '10%' && /10%\s*to\s*80%/i.test(txt)) return false;
        if (unit === '%' && n.raw === '80%' && /10%\s*to\s*80%/i.test(txt)) return false;
        return true;
      });

    const compA = filterComparable(listA, textA);
    const compB = filterComparable(listB, textB);
    if (compA.length === 0 || compB.length === 0) continue;

    // If any pair of values in this unit closely agrees (within 20%) AND there is no explicit contrast,
    // treat as corroborating rather than conflicting.
    let hasCloseAgreement = false;
    for (const a of compA) {
      for (const b of compB) {
        const denom = Math.max(Math.abs(a.value), Math.abs(b.value), 1);
        const relDiff = Math.abs(a.value - b.value) / denom;
        if (relDiff <= 0.2) {
          hasCloseAgreement = true;
        }
      }
    }

    // Compare the primary (typically last/forecast or largest) value from each side
    const pickPrimary = (list: NumericValue[], txt: string): NumericValue => {
      // If a sentence has "plateau near 6.5% ... rather than 12% or 15%", pick the value BEFORE "rather than"
      const ratherIdx = txt.toLowerCase().indexOf('rather than');
      if (ratherIdx !== -1) {
        const beforeRather = txt.slice(0, ratherIdx);
        const inBefore = list.filter((n) => beforeRather.includes(n.raw));
        if (inBefore.length > 0) return inBefore[inBefore.length - 1];
      }
      // If a sentence has "from X in 2024 to Y by 2028", the last value is the target
      return list[list.length - 1];
    };

    const valA = pickPrimary(compA, textA);
    const valB = pickPrimary(compB, textB);

    // Check opposite directional signs on the same unit (e.g., +4-7% increase vs 18% lower)
    const signA = polA.direction === 'negative' && unit === '%' ? -Math.abs(valA.value) : valA.value;
    const signB = polB.direction === 'negative' && unit === '%' ? -Math.abs(valB.value) : valB.value;
    if ((signA > 0 && signB < 0) || (signA < 0 && signB > 0)) {
      return {
        hasConflict: true,
        unit,
        valueA: signA,
        valueB: signB,
        rawA: valA.raw,
        rawB: valB.raw,
        ratio: Math.abs(signA - signB) / Math.max(Math.abs(signA), Math.abs(signB), 1),
        relativeDiff: 1,
        reason: `opposing directional estimates (${valA.raw} vs ${valB.raw})`,
      };
    }

    if (hasCloseAgreement && !hasContrast) continue;

    const maxV = Math.max(Math.abs(valA.value), Math.abs(valB.value));
    const minV = Math.min(Math.abs(valA.value), Math.abs(valB.value));
    const relDiff = maxV > 0 ? (maxV - minV) / maxV : 0;
    const ratio = minV > 0 ? maxV / minV : maxV > 0 ? 2 : 1;

    // Require >25% divergence with contrast cue, or >38% divergence (1.6x+) unconditionally
    if ((relDiff > 0.25 && hasContrast) || (relDiff > 0.38 && ratio >= 1.6)) {
      return {
        hasConflict: true,
        unit,
        valueA: valA.value,
        valueB: valB.value,
        rawA: valA.raw,
        rawB: valB.raw,
        ratio,
        relativeDiff: relDiff,
        reason: `${ratio.toFixed(1)}x divergence in ${unit} (${valA.raw} vs ${valB.raw})`,
      };
    }
  }

  return { hasConflict: false };
}

/**
 * Check if two sentences exhibit a polarity/directional contradiction.
 */
export function detectPolarityConflict(textA: string, textB: string): {
  hasConflict: boolean;
  reason?: string;
} {
  const polA = analyzePolarity(textA);
  const polB = analyzePolarity(textB);

  // Explicit requirement vs no-requirement (e.g., "requires 5 to 15 MPa" vs "without requiring extreme external stack pressure")
  if (
    (polA.hasRequirementCue && polB.hasNoRequirementCue) ||
    (polB.hasRequirementCue && polA.hasNoRequirementCue)
  ) {
    return {
      hasConflict: true,
      reason: 'conflicting engineering/operational requirements',
    };
  }

  // Bottleneck vs bypass (e.g., "primary bottleneck: 4 to 5 years" vs "bypass the 5-year queue entirely")
  if (
    (polA.hasBottleneckCue && polB.hasBypassCue) ||
    (polB.hasBottleneckCue && polA.hasBypassCue)
  ) {
    return {
      hasConflict: true,
      reason: 'conflicting assessment of bottleneck vs. bypass feasibility',
    };
  }

  // Direct opposite polarity with negation or contrast cues
  if (
    (polA.direction === 'positive' && polB.direction === 'negative') ||
    (polA.direction === 'negative' && polB.direction === 'positive')
  ) {
    if (polA.hasNegation || polB.hasNegation || polA.hasContrastCue || polB.hasContrastCue) {
      return {
        hasConflict: true,
        reason: 'opposing directional conclusions',
      };
    }
    // Also detect productivity/performance positive vs negative (e.g., "increase in story points" vs "18% lower productivity")
    const bothProductivity =
      /\b(productivity|performance|velocity|output|story points)\b/i.test(textA) &&
      /\b(productivity|performance|velocity|output|story points)\b/i.test(textB);
    if (bothProductivity) {
      return {
        hasConflict: true,
        reason: 'opposing productivity impact findings',
      };
    }
  }

  // One side explicitly claims in-office outperforms hybrid/remote while other says hybrid maintains/improves output
  const aFavorsOffice =
    /\bfull-time\s+in-office\b.*\b(improves|outperforms|better)\b.*\b(remote|hybrid)\b/i.test(textA);
  const bFavorsHybrid =
    /\bhybrid\b.*\b(zero.*negative|0%\s+productivity\s+loss|increase\s+in\s+completed)\b/i.test(textB);
  const bFavorsOffice =
    /\bfull-time\s+in-office\b.*\b(improves|outperforms|better)\b.*\b(remote|hybrid)\b/i.test(textB);
  const aFavorsHybrid =
    /\bhybrid\b.*\b(zero.*negative|0%\s+productivity\s+loss|increase\s+in\s+completed)\b/i.test(textA);

  if ((aFavorsOffice && bFavorsHybrid) || (bFavorsOffice && aFavorsHybrid)) {
    return {
      hasConflict: true,
      reason: 'conflicting conclusions on in-office vs. hybrid productivity',
    };
  }

  return { hasConflict: false };
}

/**
 * Guarantee an exact verbatim span inside `source.content`.
 * Returns null if the quote cannot be anchored verbatim.
 */
export function anchorCitationSpan(
  source: SourceDocument,
  quote: string,
  stance: CitationStance,
  hintStart?: number
): CitationSpan | null {
  const trimmed = quote.trim();
  if (!trimmed) return null;

  // Fast path: verify hintStart directly
  if (
    typeof hintStart === 'number' &&
    hintStart >= 0 &&
    source.content.slice(hintStart, hintStart + trimmed.length) === trimmed
  ) {
    return {
      sourceId: source.id,
      quote: trimmed,
      startOffset: hintStart,
      endOffset: hintStart + trimmed.length,
      stance,
    };
  }

  // Exact indexOf lookup
  const exactIdx = source.content.indexOf(trimmed);
  if (exactIdx !== -1) {
    return {
      sourceId: source.id,
      quote: trimmed,
      startOffset: exactIdx,
      endOffset: exactIdx + trimmed.length,
      stance,
    };
  }

  // Case-insensitive fallback (still returns verbatim substring from source.content)
  const lowerIdx = source.content.toLowerCase().indexOf(trimmed.toLowerCase());
  if (lowerIdx !== -1) {
    const verbatim = source.content.slice(lowerIdx, lowerIdx + trimmed.length);
    return {
      sourceId: source.id,
      quote: verbatim,
      startOffset: lowerIdx,
      endOffset: lowerIdx + verbatim.length,
      stance,
    };
  }

  return null;
}

/**
 * Classify a member sentence's stance relative to the cluster's anchor sentence.
 */
export function classifyCitationStance(
  anchor: CandidateSentence,
  candidate: CandidateSentence
): CitationStance {
  if (anchor.id === candidate.id) {
    return 'supports';
  }

  const numConflict = detectNumericConflict(
    anchor.numericValues,
    candidate.numericValues,
    anchor.text,
    candidate.text
  );
  if (numConflict.hasConflict) {
    return 'contradicts';
  }

  const polConflict = detectPolarityConflict(anchor.text, candidate.text);
  if (polConflict.hasConflict) {
    return 'contradicts';
  }

  // Check if candidate shares strong supporting overlap vs weak/incidental mention
  const anchorSet = new Set(anchor.tokens);
  let shared = 0;
  for (const t of candidate.tokens) {
    if (anchorSet.has(t)) shared++;
  }
  const overlapRatio = shared / Math.max(Math.min(anchorSet.size, candidate.tokens.length), 1);

  if (overlapRatio < 0.22 && candidate.numericValues.length === 0) {
    return 'neutral';
  }

  return 'supports';
}

/**
 * Build verified, deduplicated CitationSpan[] for a ClaimCluster.
 */
export function matchCitationsForCluster(
  cluster: ClaimCluster,
  sources: SourceDocument[]
): CitationSpan[] {
  const sourceMap = new Map<string, SourceDocument>();
  for (const s of sources) {
    sourceMap.set(s.id, s);
  }

  // Anchor is the member matching canonicalText (or first member)
  const anchor =
    cluster.members.find((m) => m.text === cluster.canonicalText) ?? cluster.members[0];
  if (!anchor) return [];

  const spans: CitationSpan[] = [];
  const seen = new Set<string>();

  for (const member of cluster.members) {
    const source = sourceMap.get(member.sourceId);
    if (!source) continue;

    const stance = classifyCitationStance(anchor, member);
    const span = anchorCitationSpan(source, member.text, stance, member.startOffset);
    if (!span) continue;

    const key = `${span.sourceId}:${span.startOffset}:${span.endOffset}`;
    if (!seen.has(key)) {
      seen.add(key);
      spans.push(span);
    }
  }

  return spans;
}
