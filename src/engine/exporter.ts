import type { ResearchDossier, SourceDocument } from '../shared/types.js';
import { computeVerificationStats } from './scorer.js';

function escapeCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

function formatStatusBadge(status: string): string {
  if (status === 'verified') return 'VERIFIED';
  if (status === 'contested') return 'CONTESTED';
  return 'UNVERIFIED';
}

function formatSeverityBadge(severity: string): string {
  return severity.toUpperCase();
}

/**
 * Export a ResearchDossier as a clean, readable Markdown verification report
 * containing summary stats, sources, claims table, inline quotes, and contradictions breakdown.
 */
export function exportDossierMarkdown(dossier: ResearchDossier): string {
  const stats = computeVerificationStats(dossier.claims, dossier.contradictions, dossier.sources);
  const sourceMap = new Map<string, SourceDocument>();
  for (const s of dossier.sources) {
    sourceMap.set(s.id, s);
  }

  const lines: string[] = [];

  // Header
  lines.push(`# ${dossier.title}`);
  lines.push('');
  lines.push(`**Topic:** ${dossier.topic}  `);
  lines.push(`**Dossier ID:** \`${dossier.id}\`  `);
  lines.push(`**Updated:** ${dossier.updatedAt}`);
  if (dossier.description) {
    lines.push('');
    lines.push(`> ${dossier.description}`);
  }
  lines.push('');

  // Executive Summary
  lines.push('## Executive Summary');
  lines.push('');
  lines.push(dossier.summary || 'No executive summary generated yet.');
  lines.push('');

  // Verification Stats
  lines.push('## Verification Summary');
  lines.push('');
  lines.push('| Metric | Value |');
  lines.push('| --- | --- |');
  lines.push(`| Sources Analyzed | ${dossier.sources.length} |`);
  lines.push(`| Average Source Reliability | ${stats.averageReliability}/100 |`);
  lines.push(`| Total Claims Extracted | ${stats.totalClaims} |`);
  lines.push(`| Verified Claims | ${stats.verifiedCount} |`);
  lines.push(`| Contested Claims | ${stats.contestedCount} |`);
  lines.push(`| Unverified Claims | ${stats.unverifiedCount} |`);
  lines.push(`| Contradictions Detected | ${stats.contradictionCount} |`);
  lines.push(`| Average Claim Confidence | ${stats.averageConfidence}% |`);
  lines.push('');

  // Sources
  lines.push('## Sources');
  lines.push('');
  if (dossier.sources.length === 0) {
    lines.push('_No sources attached._');
  } else {
    lines.push('| Source | Publisher | Author | Date | Type | Reliability |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    for (const s of dossier.sources) {
      const titleCell = s.url ? `[${escapeCell(s.title)}](${s.url})` : escapeCell(s.title);
      lines.push(
        `| ${titleCell} | ${escapeCell(s.publisher)} | ${escapeCell(s.author)} | ${escapeCell(s.publishedAt)} | ${s.type} | ${s.reliabilityScore}/100 |`
      );
    }
  }
  lines.push('');

  // Claims Table
  lines.push('## Claims Overview');
  lines.push('');
  if (dossier.claims.length === 0) {
    lines.push('_No claims extracted._');
  } else {
    lines.push('| ID | Status | Confidence | Category | Claim | Citations |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    for (const claim of dossier.claims) {
      const uniqueSources = new Set(claim.citations.map((c) => c.sourceId)).size;
      lines.push(
        `| \`${claim.id}\` | **${formatStatusBadge(claim.status)}** | ${claim.confidence}% | ${escapeCell(claim.category)} | ${escapeCell(claim.text)} | ${claim.citations.length} (${uniqueSources} src) |`
      );
    }
    lines.push('');

    // Inline Quotes per Claim
    lines.push('## Detailed Claims & Inline Citations');
    lines.push('');
    for (const claim of dossier.claims) {
      lines.push(
        `### ${claim.id}: ${claim.category} — ${formatStatusBadge(claim.status)} (${claim.confidence}%)`
      );
      lines.push('');
      lines.push(claim.text);
      lines.push('');
      if (claim.numericValues && claim.numericValues.length > 0) {
        const nums = claim.numericValues.map((n) => `\`${n.raw}\` (${n.unit})`).join(', ');
        lines.push(`**Extracted Figures:** ${nums}`);
        lines.push('');
      }
      for (const cit of claim.citations) {
        const src = sourceMap.get(cit.sourceId);
        const label = src ? `${src.publisher} — ${src.title}` : cit.sourceId;
        lines.push(
          `- **[${cit.stance.toUpperCase()}]** *${label}* (offsets ${cit.startOffset}–${cit.endOffset}):`
        );
        lines.push(`  > "${cit.quote}"`);
      }
      lines.push('');
    }
  }

  // Contradictions Breakdown
  lines.push('## Contradictions Breakdown');
  lines.push('');
  if (dossier.contradictions.length === 0) {
    lines.push('_No cross-source contradictions detected._');
  } else {
    for (const contra of dossier.contradictions) {
      const srcA = sourceMap.get(contra.sideA.sourceId);
      const srcB = sourceMap.get(contra.sideB.sourceId);
      const nameA = srcA ? `${srcA.publisher} (${srcA.title})` : contra.sideA.sourceId;
      const nameB = srcB ? `${srcB.publisher} (${srcB.title})` : contra.sideB.sourceId;

      lines.push(`### ${contra.id}: ${contra.topic} [${formatSeverityBadge(contra.severity)} SEVERITY]`);
      lines.push('');
      lines.push(`**Linked Claim:** \`${contra.claimId}\`  `);
      lines.push(`**Summary:** ${contra.summary}`);
      lines.push('');
      lines.push(`- **Side A — ${nameA}:** ${contra.sideA.assertion}`);
      lines.push(`  > "${contra.sideA.quote}"`);
      lines.push(`- **Side B — ${nameB}:** ${contra.sideB.assertion}`);
      lines.push(`  > "${contra.sideB.quote}"`);
      lines.push('');
    }
  }

  return lines.join('\n').trimEnd() + '\n';
}
