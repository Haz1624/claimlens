import { afterEach, describe, expect, it, vi } from 'vitest';
import { SAMPLE_DOSSIERS } from '../../shared/sampleDossiers.js';
import type { SourceDocument } from '../../shared/types.js';
import {
  analyzeDossier,
  categorizeClaim,
  exportDossierMarkdown,
  extractCandidateSentences,
  extractNumericValues,
  getAvailableEngineMode,
} from '../index.js';

function makeSource(
  id: string,
  publisher: string,
  content: string,
  reliabilityScore = 88
): SourceDocument {
  return {
    id,
    title: `${publisher} Report`,
    author: 'Research Team',
    publisher,
    publishedAt: '2025-10-01',
    reliabilityScore,
    type: 'report',
    content,
    addedAt: '2026-01-20T00:00:00Z',
  };
}

describe('ClaimLens Verification Engine', () => {
  const originalGeminiKey = process.env.GEMINI_API_KEY;
  const originalOpenAiKey = process.env.OPENAI_API_KEY;

  afterEach(() => {
    if (originalGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalGeminiKey;

    if (originalOpenAiKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalOpenAiKey;

    vi.unstubAllGlobals();
  });

  describe('Claim extraction & numeric parsing', () => {
    it('extracts structured percentages, currency, energy units, durations, years, ranges, and multipliers', () => {
      const sampleText =
        'Global data center load will reach 945 TWh by 2030 (a 2.3x jump), with U.S. share rising from 4.4% in 2024 to between 6.7% and 12.0%, pack costs at $180 to $220/kWh vs $95/kWh, queues of 4 to 5 years or 14 months, and PUE falling to 1.28.';

      const nums = extractNumericValues(sampleText);

      expect(nums).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ raw: '945 TWh', value: 945, unit: 'TWh' }),
          expect.objectContaining({ raw: '2030', value: 2030, unit: 'year' }),
          expect.objectContaining({ raw: '2.3x', value: 2.3, unit: 'x' }),
          expect.objectContaining({ raw: '4.4%', value: 4.4, unit: '%' }),
          expect.objectContaining({ unit: '%', value: expect.closeTo(9.35, 2) }),
          expect.objectContaining({ unit: 'USD/kWh', value: 200 }),
          expect.objectContaining({ raw: '$95/kWh', value: 95, unit: 'USD/kWh' }),
          expect.objectContaining({ raw: '4 to 5 years', value: 4.5, unit: 'years' }),
          expect.objectContaining({ raw: '14 months', value: 14, unit: 'months' }),
          expect.objectContaining({ raw: '1.28', value: 1.28, unit: 'PUE' }),
        ])
      );
    });

    it('filters out questions and filler sentences while preserving exact sentence offsets', () => {
      const source = makeSource(
        'src-filter',
        'Test Lab',
        'What will happen to grid demand? However. U.S. data centers consumed 176 TWh in 2023, representing 4.4% of total national electricity demand. Read more here.'
      );

      const candidates = extractCandidateSentences([source]);
      expect(candidates).toHaveLength(1);
      expect(candidates[0].text).toBe(
        'U.S. data centers consumed 176 TWh in 2023, representing 4.4% of total national electricity demand.'
      );
      expect(source.content.slice(candidates[0].startOffset, candidates[0].endOffset)).toBe(
        candidates[0].text
      );
    });

    it('categorizes claims into meaningful verification categories', () => {
      const timelineText =
        'Commercial solid-state EV launches are scheduled to arrive in 2027 to 2028.';
      expect(categorizeClaim(timelineText, extractNumericValues(timelineText))).toBe('Timeline');

      const metricsText =
        'Sulfide cells reliably achieve 400 Wh/kg gravimetric energy density at the bare cell level.';
      expect(categorizeClaim(metricsText, extractNumericValues(metricsText))).toBe(
        'Metrics & Projections'
      );

      const policyText =
        'Strict five-day return-to-office mandates are linked to annual bonuses and promotion eligibility.';
      expect(categorizeClaim(policyText, extractNumericValues(policyText))).toBe('Policy & Impact');
    });
  });

  describe('Cross-source corroboration & contradiction detection (synthetic)', () => {
    it('marks multi-source corroborated claims as verified with exact citation spans', async () => {
      const sources: SourceDocument[] = [
        makeSource(
          'src-a',
          'Agency A',
          'In 2024, U.S. grid battery storage capacity reached 26 GW nationwide, expanding rapidly across Texas and California.',
          92
        ),
        makeSource(
          'src-b',
          'Institute B',
          'Independent telemetry confirms U.S. grid battery storage capacity reached 25.8 GW in 2024 across major U.S. markets.',
          90
        ),
      ];

      const res = await analyzeDossier({
        id: 'synth-verified',
        title: 'U.S. Grid Battery Storage',
        topic: 'Energy',
        sources,
      });

      expect(res.engine).toBe('deterministic');
      expect(res.dossier.claims.length).toBeGreaterThanOrEqual(1);
      expect(res.dossier.contradictions).toHaveLength(0);

      const verified = res.dossier.claims.find((c) => c.status === 'verified');
      expect(verified).toBeDefined();
      expect(verified!.confidence).toBeGreaterThanOrEqual(75);
      expect(verified!.citations.length).toBe(2);

      for (const cit of verified!.citations) {
        const src = sources.find((s) => s.id === cit.sourceId)!;
        expect(src.content.slice(cit.startOffset, cit.endOffset)).toBe(cit.quote);
        expect(cit.stance).toBe('supports');
      }
    });

    it('detects numerical divergence contradictions across sources', async () => {
      const sources: SourceDocument[] = [
        makeSource(
          'src-bull',
          'Bullish Research',
          'U.S. AI data center electricity consumption will hit 15.0% of total national power by 2028 as gigawatt training campuses come online.',
          80
        ),
        makeSource(
          'src-bear',
          'Efficiency Institute',
          'U.S. AI data center electricity consumption will plateau near 6.5% of total national power by 2028 rather than reaching 15.0%.',
          84
        ),
      ];

      const res = await analyzeDossier({
        id: 'synth-num-conflict',
        title: 'AI Power Forecast Conflict',
        topic: 'Energy',
        sources,
      });

      expect(res.dossier.contradictions.length).toBeGreaterThanOrEqual(1);
      const contra = res.dossier.contradictions[0];
      expect(['high', 'medium']).toContain(contra.severity);
      expect(contra.sideA.sourceId).not.toBe(contra.sideB.sourceId);

      // Verify exact quotes in sideA and sideB
      const srcA = sources.find((s) => s.id === contra.sideA.sourceId)!;
      const srcB = sources.find((s) => s.id === contra.sideB.sourceId)!;
      expect(srcA.content).toContain(contra.sideA.quote);
      expect(srcB.content).toContain(contra.sideB.quote);

      const contested = res.dossier.claims.find((c) => c.status === 'contested');
      expect(contested).toBeDefined();
      expect(contested!.citations.some((c) => c.stance === 'contradicts')).toBe(true);
    });

    it('detects timeline year conflicts and polarity/requirement contradictions', async () => {
      const sources: SourceDocument[] = [
        makeSource(
          'src-oem',
          'OEM Roadmap',
          'Commercial all-solid-state EV battery production remains on schedule to launch in 2027 to 2028. Sulfide solid-state cells require continuous external stack pressure of 10 MPa to prevent dendrites.',
          82
        ),
        makeSource(
          'src-analyst',
          'Supply Chain Lab',
          'Mass-market commercial all-solid-state EV battery production will not arrive until 2031 to 2032. Ceramic solid-state cells operate reliably without requiring external stack pressure.',
          90
        ),
      ];

      const res = await analyzeDossier({
        id: 'synth-polarity-conflict',
        title: 'Solid-State Battery Timeline & Stack Pressure',
        topic: 'Automotive',
        sources,
      });

      expect(res.dossier.contradictions.length).toBeGreaterThanOrEqual(2);
      expect(res.stats.contestedCount).toBeGreaterThanOrEqual(2);
    });

    it('marks single-source claims as unverified', async () => {
      const sources: SourceDocument[] = [
        makeSource(
          'src-only',
          'Single Blog',
          'Global orbital data center capacity is projected to reach 12 GW by 2035 using laser downlinks.',
          70
        ),
      ];

      const res = await analyzeDossier({
        id: 'synth-single',
        title: 'Orbital Data Centers',
        topic: 'Space',
        sources,
      });

      expect(res.dossier.claims).toHaveLength(1);
      expect(res.dossier.claims[0].status).toBe('unverified');
      expect(res.dossier.claims[0].confidence).toBeLessThanOrEqual(74);
    });

    it('respects minConfidence filter when provided', async () => {
      const res = await analyzeDossier(SAMPLE_DOSSIERS[0], { minConfidence: 75 });
      for (const claim of res.dossier.claims) {
        expect(claim.confidence).toBeGreaterThanOrEqual(75);
      }
    });
  });

  describe('Verification against all SAMPLE_DOSSIERS', () => {
    for (const sample of SAMPLE_DOSSIERS) {
      it(`analyzes "${sample.title}" with 100% verbatim offsets and detects contradictions`, async () => {
        const res = await analyzeDossier({
          id: sample.id,
          title: sample.title,
          topic: sample.topic,
          sources: sample.sources,
        });

        expect(res.engine).toBe('deterministic');
        expect(res.durationMs).toBeGreaterThanOrEqual(0);
        expect(res.dossier.claims.length).toBeGreaterThanOrEqual(3);
        expect(res.dossier.contradictions.length).toBeGreaterThanOrEqual(1);
        expect(res.dossier.summary.length).toBeGreaterThan(40);

        // Validate stats consistency
        expect(res.stats.totalClaims).toBe(res.dossier.claims.length);
        expect(
          res.stats.verifiedCount + res.stats.contestedCount + res.stats.unverifiedCount
        ).toBe(res.stats.totalClaims);
        expect(res.stats.contradictionCount).toBe(res.dossier.contradictions.length);
        expect(res.stats.averageConfidence).toBeGreaterThan(0);
        expect(res.stats.averageConfidence).toBeLessThanOrEqual(100);
        expect(res.stats.averageReliability).toBeGreaterThan(0);
        expect(res.stats.averageReliability).toBeLessThanOrEqual(100);

        // Validate every citation span is 100% exact verbatim
        const sourceMap = new Map(sample.sources.map((s) => [s.id, s]));
        for (const claim of res.dossier.claims) {
          expect(claim.confidence).toBeGreaterThanOrEqual(0);
          expect(claim.confidence).toBeLessThanOrEqual(100);
          expect(claim.citations.length).toBeGreaterThanOrEqual(1);

          for (const cit of claim.citations) {
            const src = sourceMap.get(cit.sourceId);
            expect(src).toBeDefined();
            expect(cit.startOffset).toBeGreaterThanOrEqual(0);
            expect(cit.endOffset).toBeGreaterThan(cit.startOffset);
            expect(src!.content.slice(cit.startOffset, cit.endOffset)).toBe(cit.quote);
          }
        }

        // Validate every contradiction links to a valid claim and has verbatim quotes
        const claimIds = new Set(res.dossier.claims.map((c) => c.id));
        for (const contra of res.dossier.contradictions) {
          expect(claimIds.has(contra.claimId)).toBe(true);
          expect(contra.sideA.sourceId).not.toBe(contra.sideB.sourceId);
          expect(sourceMap.get(contra.sideA.sourceId)!.content).toContain(contra.sideA.quote);
          expect(sourceMap.get(contra.sideB.sourceId)!.content).toContain(contra.sideB.quote);
        }
      });
    }
  });

  describe('LLM adapter fallback behavior', () => {
    it('reports deterministic mode and falls back gracefully when no API keys are set', async () => {
      delete process.env.GEMINI_API_KEY;
      delete process.env.OPENAI_API_KEY;

      expect(getAvailableEngineMode()).toBe('deterministic');

      const res = await analyzeDossier(SAMPLE_DOSSIERS[0], { mode: 'llm' });
      expect(res.engine).toBe('deterministic');
      expect(res.dossier.claims.length).toBeGreaterThan(0);
    });

    it('falls back gracefully to deterministic mode if LLM fetch fails', async () => {
      process.env.OPENAI_API_KEY = 'test-fake-key';
      expect(getAvailableEngineMode()).toBe('llm');

      vi.stubGlobal(
        'fetch',
        vi.fn().mockRejectedValue(new Error('Simulated network failure'))
      );

      const res = await analyzeDossier(SAMPLE_DOSSIERS[1], { mode: 'llm' });
      expect(res.engine).toBe('deterministic');
      expect(res.dossier.claims.length).toBeGreaterThan(0);
    });
  });

  describe('Markdown exporter', () => {
    it('renders summary stats, sources, claims table, inline quotes, and contradictions', () => {
      const md = exportDossierMarkdown(SAMPLE_DOSSIERS[0]);

      expect(md).toContain(`# ${SAMPLE_DOSSIERS[0].title}`);
      expect(md).toContain('## Executive Summary');
      expect(md).toContain('## Verification Summary');
      expect(md).toContain('## Sources');
      expect(md).toContain('## Claims Overview');
      expect(md).toContain('## Detailed Claims & Inline Citations');
      expect(md).toContain('## Contradictions Breakdown');
      expect(md).toContain('VERIFIED');
      expect(md).toContain('CONTESTED');
      expect(md).toContain('HIGH SEVERITY');
      expect(md).toContain(SAMPLE_DOSSIERS[0].claims[0].citations[0].quote);
      expect(md).toContain(SAMPLE_DOSSIERS[0].contradictions[0].sideA.quote);
    });
  });
});
