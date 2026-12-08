import type {
  CitationSpan,
  CitationStance,
  ResearchDossier,
  SourceDocument,
} from './types.js';

/**
 * Helper to compute exact zero-based character offsets for a quote inside a SourceDocument.
 * Throws during module evaluation if a sample quote does not match verbatim, guaranteeing
 * 100% accurate inline citation spans out of the box.
 */
function makeSpan(
  sources: SourceDocument[],
  sourceId: string,
  quote: string,
  stance: CitationStance
): CitationSpan {
  const source = sources.find((s) => s.id === sourceId);
  if (!source) {
    throw new Error(`Sample data error: source "${sourceId}" not found.`);
  }
  const startOffset = source.content.indexOf(quote);
  if (startOffset === -1) {
    throw new Error(
      `Sample data error: quote not found verbatim in source "${sourceId}": "${quote}"`
    );
  }
  return {
    sourceId,
    quote,
    startOffset,
    endOffset: startOffset + quote.length,
    stance,
  };
}

// ============================================================================
// Dossier 1: AI Data Center Energy & Grid Impact (2025-2026)
// ============================================================================

const aiEnergySources: SourceDocument[] = [
  {
    id: 'src-ai-iea',
    title: 'Electricity 2025: Data Centres and AI Demand Outlook',
    author: 'Energy Markets & Security Directorate',
    publisher: 'International Energy Agency (IEA)',
    publishedAt: '2025-04-10',
    url: 'https://www.iea.org/reports/electricity-2025-data-centres',
    reliabilityScore: 94,
    type: 'report',
    addedAt: '2026-01-14T09:15:00Z',
    content:
      'Global electricity consumption from data centres is projected to reach 945 TWh by 2030, more than doubling from 415 TWh in 2024 as AI training and inference workloads expand at roughly 30% annually. In the United States, data centres accounted for 4.4% of total national electricity consumption in 2024 and are forecast to reach 8.6% by 2028 under our base-case efficiency scenario. Regional grid congestion remains a primary bottleneck: utility transmission interconnection queues in major hubs such as Northern Virginia and ERCOT now average 4 to 5 years from application to energization. While dedicated nuclear restarts and small modular reactors are under negotiation, natural gas combined-cycle plants and grid-scale battery storage will supply over 60% of incremental U.S. data centre load through 2028.',
  },
  {
    id: 'src-ai-lbnl',
    title: '2024 United States Data Center Energy Usage Report',
    author: 'Arman Shehabi, Sarah J. Smith, Alex Hubbard, et al.',
    publisher: 'Lawrence Berkeley National Laboratory (LBNL)',
    publishedAt: '2024-12-20',
    url: 'https://eta.lbl.gov/publications/2024-lbnl-data-center-energy-usage-report',
    reliabilityScore: 92,
    type: 'paper',
    addedAt: '2026-01-14T09:18:00Z',
    content:
      'Using bottom-up server shipment tracking and hyperscale facility telemetry, we estimate U.S. data centers consumed 176 TWh in 2023, representing 4.4% of total U.S. electricity demand. Driven almost entirely by accelerated GPU server shipments for generative AI, total U.S. data center electricity usage is projected to grow to between 325 TWh and 580 TWh by 2028, which corresponds to 6.7% to 12.0% of total U.S. electricity consumption. Cooling overhead has improved markedly across new hyperscale campuses, with fleet-average Power Usage Effectiveness (PUE) declining from 1.58 in 2018 to 1.28 in 2024 as direct-to-chip liquid cooling replaces air-cooled racks.',
  },
  {
    id: 'src-ai-semianalysis',
    title: 'Hyperscale Power Bottlenecks & Gigawatt Training Clusters',
    author: 'Dylan Patel & Research Team',
    publisher: 'SemiAnalysis',
    publishedAt: '2025-09-18',
    url: 'https://semianalysis.com/2025/09/hyperscale-power-bottlenecks',
    reliabilityScore: 79,
    type: 'article',
    addedAt: '2026-01-14T09:22:00Z',
    content:
      'Institutional forecasts from agencies such as the IEA materially underestimate hyperscale capital expenditure and cluster power density. Tracking utility substation filings and transformer orders across 14 U.S. balancing authorities shows that U.S. data center electricity share will hit 15.0% of total national power by 2028, exceeding 650 TWh as multiple 1 GW training campuses come online. Standard utility interconnection queues now stretch 5 years or longer in PJM, forcing hyperscalers to deploy behind-the-meter aeroderivative gas turbines within 14 months. On the thermal side, direct liquid cooling reduces facility PUE from 1.55 down to 1.12 on next-generation rack architectures, though total IT rack power still triples per square meter.',
  },
  {
    id: 'src-ai-policy-note',
    title: 'Algorithmic Efficiency & Quantization Counter-Trend Briefing',
    author: 'Dr. Elena Rostova',
    publisher: 'Grid Modernization Policy Institute',
    publishedAt: '2025-11-05',
    reliabilityScore: 75,
    type: 'note',
    addedAt: '2026-01-14T09:25:00Z',
    content:
      'Straight-line extrapolations of 2024 GPU power curves ignore rapid algorithmic efficiency gains. Sparse mixture-of-experts (MoE) architectures combined with FP4 and INT4 quantization have already reduced energy per generated token by 60% to 75% over the past 18 months. Consequently, we argue that U.S. data center electricity demand will plateau near 6.5% of national generation by 2028 rather than doubling or tripling to 12% or 15%. Furthermore, co-located behind-the-meter generation and flexible load-shedding agreements allow new AI campuses to bypass the 5-year utility interconnection queue entirely, reducing time-to-power to under 18 months.',
  },
];

const aiEnergyDossier: ResearchDossier = {
  id: 'dossier-ai-energy',
  title: 'AI Data Center Energy & Grid Impact (2025-2026)',
  topic: 'Energy & AI Infrastructure',
  description:
    'Cross-referencing government labs, international agencies, semiconductor analysts, and grid policy notes on U.S. and global AI data center electricity growth through 2028–2030.',
  createdAt: '2026-01-14T09:15:00Z',
  updatedAt: '2026-01-14T09:30:00Z',
  sources: aiEnergySources,
  claims: [
    {
      id: 'claim-ai-1',
      text: 'U.S. data centers accounted for approximately 4.4% of total national electricity consumption in 2023–2024.',
      category: 'Baseline Consumption',
      confidence: 95,
      status: 'verified',
      numericValues: [{ raw: '4.4%', value: 4.4, unit: '%' }],
      citations: [
        makeSpan(
          aiEnergySources,
          'src-ai-iea',
          'In the United States, data centres accounted for 4.4% of total national electricity consumption in 2024',
          'supports'
        ),
        makeSpan(
          aiEnergySources,
          'src-ai-lbnl',
          'we estimate U.S. data centers consumed 176 TWh in 2023, representing 4.4% of total U.S. electricity demand.',
          'supports'
        ),
      ],
    },
    {
      id: 'claim-ai-2',
      text: 'U.S. data center share of national electricity by 2028 is projected between 8.6% and 15.0%, though efficiency analysts argue it will plateau near 6.5%.',
      category: '2028 Demand Forecast',
      confidence: 52,
      status: 'contested',
      numericValues: [
        { raw: '8.6%', value: 8.6, unit: '%' },
        { raw: '12.0%', value: 12.0, unit: '%' },
        { raw: '15.0%', value: 15.0, unit: '%' },
        { raw: '6.5%', value: 6.5, unit: '%' },
      ],
      citations: [
        makeSpan(
          aiEnergySources,
          'src-ai-iea',
          'forecast to reach 8.6% by 2028 under our base-case efficiency scenario.',
          'supports'
        ),
        makeSpan(
          aiEnergySources,
          'src-ai-lbnl',
          'corresponds to 6.7% to 12.0% of total U.S. electricity consumption.',
          'supports'
        ),
        makeSpan(
          aiEnergySources,
          'src-ai-semianalysis',
          'U.S. data center electricity share will hit 15.0% of total national power by 2028, exceeding 650 TWh',
          'contradicts'
        ),
        makeSpan(
          aiEnergySources,
          'src-ai-policy-note',
          'U.S. data center electricity demand will plateau near 6.5% of national generation by 2028 rather than doubling or tripling to 12% or 15%.',
          'contradicts'
        ),
      ],
    },
    {
      id: 'claim-ai-3',
      text: 'Utility transmission interconnection queues in major U.S. hubs average 4 to 5 years, though behind-the-meter generation can deliver power in 14–18 months.',
      category: 'Grid Bottlenecks',
      confidence: 74,
      status: 'contested',
      numericValues: [
        { raw: '4 to 5 years', value: 4.5, unit: 'years' },
        { raw: '14 months', value: 14, unit: 'months' },
        { raw: '18 months', value: 18, unit: 'months' },
      ],
      citations: [
        makeSpan(
          aiEnergySources,
          'src-ai-iea',
          'utility transmission interconnection queues in major hubs such as Northern Virginia and ERCOT now average 4 to 5 years from application to energization.',
          'supports'
        ),
        makeSpan(
          aiEnergySources,
          'src-ai-semianalysis',
          'Standard utility interconnection queues now stretch 5 years or longer in PJM, forcing hyperscalers to deploy behind-the-meter aeroderivative gas turbines within 14 months.',
          'supports'
        ),
        makeSpan(
          aiEnergySources,
          'src-ai-policy-note',
          'co-located behind-the-meter generation and flexible load-shedding agreements allow new AI campuses to bypass the 5-year utility interconnection queue entirely, reducing time-to-power to under 18 months.',
          'contradicts'
        ),
      ],
    },
    {
      id: 'claim-ai-4',
      text: 'Direct-to-chip liquid cooling is lowering hyperscale facility PUE from ~1.55–1.58 down toward 1.12–1.28.',
      category: 'Cooling Efficiency',
      confidence: 89,
      status: 'verified',
      numericValues: [
        { raw: '1.28', value: 1.28, unit: 'PUE' },
        { raw: '1.12', value: 1.12, unit: 'PUE' },
      ],
      citations: [
        makeSpan(
          aiEnergySources,
          'src-ai-lbnl',
          'fleet-average Power Usage Effectiveness (PUE) declining from 1.58 in 2018 to 1.28 in 2024 as direct-to-chip liquid cooling replaces air-cooled racks.',
          'supports'
        ),
        makeSpan(
          aiEnergySources,
          'src-ai-semianalysis',
          'direct liquid cooling reduces facility PUE from 1.55 down to 1.12 on next-generation rack architectures',
          'supports'
        ),
      ],
    },
    {
      id: 'claim-ai-5',
      text: 'Global data center electricity demand is projected to reach 945 TWh by 2030.',
      category: 'Global Forecast',
      confidence: 68,
      status: 'unverified',
      numericValues: [{ raw: '945 TWh', value: 945, unit: 'TWh' }],
      citations: [
        makeSpan(
          aiEnergySources,
          'src-ai-iea',
          'Global electricity consumption from data centres is projected to reach 945 TWh by 2030, more than doubling from 415 TWh in 2024',
          'supports'
        ),
      ],
    },
  ],
  contradictions: [
    {
      id: 'contra-ai-1',
      claimId: 'claim-ai-2',
      topic: '2028 U.S. Data Center Electricity Share',
      summary:
        'SemiAnalysis projects U.S. data centers will consume 15.0% (>650 TWh) of national electricity by 2028, whereas the Grid Modernization Policy Institute contends algorithmic efficiency will cap demand at 6.5% — a 2.3x divergence.',
      severity: 'high',
      sideA: {
        sourceId: 'src-ai-semianalysis',
        quote:
          'U.S. data center electricity share will hit 15.0% of total national power by 2028, exceeding 650 TWh as multiple 1 GW training campuses come online.',
        assertion: 'U.S. data center share reaches 15.0% (>650 TWh) by 2028.',
      },
      sideB: {
        sourceId: 'src-ai-policy-note',
        quote:
          'U.S. data center electricity demand will plateau near 6.5% of national generation by 2028 rather than doubling or tripling to 12% or 15%.',
        assertion: 'U.S. data center share plateaus near 6.5% by 2028 due to MoE/FP4 efficiency.',
      },
    },
    {
      id: 'contra-ai-2',
      claimId: 'claim-ai-3',
      topic: 'Grid Interconnection Queue as a Hard Constraint',
      summary:
        'IEA frames 4–5 year transmission interconnection queues as the primary deployment bottleneck, while the Policy Note argues behind-the-meter generation bypasses the queue entirely in under 18 months.',
      severity: 'medium',
      sideA: {
        sourceId: 'src-ai-iea',
        quote:
          'Regional grid congestion remains a primary bottleneck: utility transmission interconnection queues in major hubs such as Northern Virginia and ERCOT now average 4 to 5 years from application to energization.',
        assertion: 'Grid interconnection queues impose a 4–5 year bottleneck on AI expansion.',
      },
      sideB: {
        sourceId: 'src-ai-policy-note',
        quote:
          'co-located behind-the-meter generation and flexible load-shedding agreements allow new AI campuses to bypass the 5-year utility interconnection queue entirely, reducing time-to-power to under 18 months.',
        assertion: 'Behind-the-meter power bypasses utility queues in under 18 months.',
      },
    },
  ],
  summary:
    'All major sources corroborate a 4.4% U.S. electricity baseline in 2023–2024 and rapid PUE gains from direct-to-chip liquid cooling (1.12–1.28). However, 2028 U.S. load forecasts diverge sharply — ranging from 6.5% (algorithmic efficiency plateau) to 8.6% (IEA base case), 12.0% (LBNL high), and 15.0% (SemiAnalysis substation tracking) — alongside debate over whether behind-the-meter turbines neutralize 4–5 year grid interconnection delays.',
};

// ============================================================================
// Dossier 2: Solid-State EV Battery Commercialization Timeline
// ============================================================================

const batterySources: SourceDocument[] = [
  {
    id: 'src-bat-toyota',
    title: 'Next-Generation Battery Technology Roadmap Update',
    author: 'BEV Factory Engineering Division',
    publisher: 'Toyota Motor Corporation',
    publishedAt: '2025-06-12',
    url: 'https://global.toyota/en/newsroom/corporate/battery-roadmap-2025',
    reliabilityScore: 82,
    type: 'report',
    addedAt: '2026-01-16T14:05:00Z',
    content:
      'Toyota remains on schedule to introduce commercial electric vehicles powered by all-solid-state sulfide batteries in 2027 to 2028. Our first-generation solid-state architecture targets a WLTP driving range of 1,000 km, a 10-minute fast charge from 10% to 80% state of charge, and a cell-level gravimetric energy density of 400 Wh/kg. Joint pilot production of solid electrolyte precursors with Idemitsu Kosan is progressing toward gigawatt-hour scale to overcome historical sulfide durability and cracking challenges.',
  },
  {
    id: 'src-bat-bnef',
    title: '2025 Solid-State Battery Supply Chain & Cost Outlook',
    author: 'Evelina Stoikou & Battery Metals Team',
    publisher: 'BloombergNEF (BNEF)',
    publishedAt: '2025-08-29',
    url: 'https://about.bnef.com/insights/clean-transport/solid-state-battery-outlook-2025',
    reliabilityScore: 91,
    type: 'report',
    addedAt: '2026-01-16T14:09:00Z',
    content:
      'While semi-solid-state cells using gel-polymer electrolytes are already shipping in limited Chinese EV models, true mass-market production of all-solid-state EV batteries exceeding 500,000 vehicles per year will not arrive until 2030 to 2032. Current pilot lines for sulfide solid-state cells suffer from dry-room manufacturing yields below 65%, pushing estimated pack-level costs to $180 to $220/kWh compared to $95/kWh for mainstream lithium iron phosphate (LFP) packs. Without a 50% reduction in sulfide electrolyte synthesis costs, all-solid-state batteries will remain confined to low-volume luxury flagships through the end of the decade.',
  },
  {
    id: 'src-bat-nature',
    title: 'Dendrite Mechanics and Stack Pressure in Sulfide Solid Electrolytes',
    author: 'Prof. Shirley Meng, Jürgen Janek, et al.',
    publisher: 'Nature Energy',
    publishedAt: '2025-03-04',
    url: 'https://www.nature.com/articles/s41560-025-solid-state-review',
    reliabilityScore: 96,
    type: 'paper',
    addedAt: '2026-01-16T14:12:00Z',
    content:
      'Peer-reviewed benchmarking across 18 laboratory and automotive pouch cell formats confirms that sulfide all-solid-state cells reliably achieve 380 to 420 Wh/kg at the bare cell level. However, suppressing lithium metal dendrite penetration over 1,000 charge-discharge cycles currently requires continuous external stack pressure of 5 to 15 MPa. The heavy mechanical clamping plates required to maintain this pressure impose a severe packaging penalty, reducing practical pack-level energy density by 25% to 30% compared to headline cell-level figures.',
  },
  {
    id: 'src-bat-evtech',
    title: 'QuantumScape & Solid Power Pilot Line B-Sample Milestones',
    author: 'Marcus Vance',
    publisher: 'EV Tech Daily',
    publishedAt: '2025-10-21',
    url: 'https://evtechdaily.example.com/solid-state-b-samples-2025',
    reliabilityScore: 71,
    type: 'article',
    addedAt: '2026-01-16T14:15:00Z',
    content:
      'Automotive B-sample deliveries of anode-free ceramic solid-state cells in late 2025 demonstrated over 800 cycles with 95% capacity retention and 12-minute fast charging from 10% to 80%. Company executives and partner OEM engineers indicate that initial commercial vehicle integration could begin as early as late 2026 in halo luxury sedans, ahead of rival sulfide timelines and without requiring extreme external stack pressure.',
  },
];

const batteryDossier: ResearchDossier = {
  id: 'dossier-solid-state',
  title: 'Solid-State EV Battery Commercialization Timeline',
  topic: 'Clean Tech & Automotive',
  description:
    'Evaluating OEM roadmaps, supply-chain cost models, and peer-reviewed electrochemistry literature on when all-solid-state EV batteries reach commercial scale.',
  createdAt: '2026-01-16T14:05:00Z',
  updatedAt: '2026-01-16T14:20:00Z',
  sources: batterySources,
  claims: [
    {
      id: 'claim-bat-1',
      text: 'Sulfide all-solid-state cells achieve approximately 380–420 Wh/kg gravimetric energy density at the bare cell level.',
      category: 'Cell Performance',
      confidence: 94,
      status: 'verified',
      numericValues: [
        { raw: '400 Wh/kg', value: 400, unit: 'Wh/kg' },
        { raw: '380 to 420 Wh/kg', value: 400, unit: 'Wh/kg' },
      ],
      citations: [
        makeSpan(
          batterySources,
          'src-bat-toyota',
          'cell-level gravimetric energy density of 400 Wh/kg.',
          'supports'
        ),
        makeSpan(
          batterySources,
          'src-bat-nature',
          'sulfide all-solid-state cells reliably achieve 380 to 420 Wh/kg at the bare cell level.',
          'supports'
        ),
      ],
    },
    {
      id: 'claim-bat-2',
      text: 'All-solid-state EV fast charging reaches 10% to 80% in roughly 10 to 12 minutes.',
      category: 'Charging Speed',
      confidence: 86,
      status: 'verified',
      numericValues: [
        { raw: '10-minute', value: 10, unit: 'minutes' },
        { raw: '12-minute', value: 12, unit: 'minutes' },
      ],
      citations: [
        makeSpan(
          batterySources,
          'src-bat-toyota',
          'a 10-minute fast charge from 10% to 80% state of charge',
          'supports'
        ),
        makeSpan(
          batterySources,
          'src-bat-evtech',
          '12-minute fast charging from 10% to 80%.',
          'supports'
        ),
      ],
    },
    {
      id: 'claim-bat-3',
      text: 'Commercialization timeline for all-solid-state EVs is heavily contested between 2026–2028 (OEM targets) and 2030–2032 (mass-market supply chain forecasts).',
      category: 'Commercialization Timeline',
      confidence: 48,
      status: 'contested',
      numericValues: [
        { raw: '2026', value: 2026, unit: 'year' },
        { raw: '2027 to 2028', value: 2027.5, unit: 'year' },
        { raw: '2030 to 2032', value: 2031, unit: 'year' },
      ],
      citations: [
        makeSpan(
          batterySources,
          'src-bat-toyota',
          'introduce commercial electric vehicles powered by all-solid-state sulfide batteries in 2027 to 2028.',
          'supports'
        ),
        makeSpan(
          batterySources,
          'src-bat-evtech',
          'initial commercial vehicle integration could begin as early as late 2026 in halo luxury sedans',
          'supports'
        ),
        makeSpan(
          batterySources,
          'src-bat-bnef',
          'true mass-market production of all-solid-state EV batteries exceeding 500,000 vehicles per year will not arrive until 2030 to 2032.',
          'contradicts'
        ),
      ],
    },
    {
      id: 'claim-bat-4',
      text: 'Pack-level energy density drops 25%–30% below cell-level claims due to 5–15 MPa mechanical stack-pressure hardware.',
      category: 'Engineering Constraints',
      confidence: 62,
      status: 'contested',
      numericValues: [
        { raw: '5 to 15 MPa', value: 10, unit: 'MPa' },
        { raw: '25% to 30%', value: 27.5, unit: '%' },
      ],
      citations: [
        makeSpan(
          batterySources,
          'src-bat-nature',
          'suppressing lithium metal dendrite penetration over 1,000 charge-discharge cycles currently requires continuous external stack pressure of 5 to 15 MPa.',
          'supports'
        ),
        makeSpan(
          batterySources,
          'src-bat-nature',
          'reducing practical pack-level energy density by 25% to 30% compared to headline cell-level figures.',
          'supports'
        ),
        makeSpan(
          batterySources,
          'src-bat-evtech',
          'without requiring extreme external stack pressure.',
          'contradicts'
        ),
      ],
    },
    {
      id: 'claim-bat-5',
      text: 'Sulfide solid-state pilot yields remain below 65%, keeping pack costs at $180–$220/kWh versus $95/kWh for LFP.',
      category: 'Manufacturing Economics',
      confidence: 71,
      status: 'unverified',
      numericValues: [
        { raw: '65%', value: 65, unit: '%' },
        { raw: '$180 to $220/kWh', value: 200, unit: 'USD/kWh' },
        { raw: '$95/kWh', value: 95, unit: 'USD/kWh' },
      ],
      citations: [
        makeSpan(
          batterySources,
          'src-bat-bnef',
          'dry-room manufacturing yields below 65%, pushing estimated pack-level costs to $180 to $220/kWh compared to $95/kWh for mainstream lithium iron phosphate (LFP) packs.',
          'supports'
        ),
      ],
    },
  ],
  contradictions: [
    {
      id: 'contra-bat-1',
      claimId: 'claim-bat-3',
      topic: 'All-Solid-State EV Launch Window',
      summary:
        'Toyota (2027–2028) and EV Tech Daily (late 2026 halo vehicles) project near-term launches, while BloombergNEF concludes true mass-market production (>500k units/yr) will not occur until 2030–2032 due to <65% pilot yields.',
      severity: 'high',
      sideA: {
        sourceId: 'src-bat-toyota',
        quote:
          'Toyota remains on schedule to introduce commercial electric vehicles powered by all-solid-state sulfide batteries in 2027 to 2028.',
        assertion: 'Commercial sulfide solid-state EVs launch in 2027–2028.',
      },
      sideB: {
        sourceId: 'src-bat-bnef',
        quote:
          'true mass-market production of all-solid-state EV batteries exceeding 500,000 vehicles per year will not arrive until 2030 to 2032.',
        assertion: 'Mass-market all-solid-state production slips to 2030–2032.',
      },
    },
    {
      id: 'contra-bat-2',
      claimId: 'claim-bat-4',
      topic: 'External Stack Pressure Requirements',
      summary:
        'Nature Energy reports 5–15 MPa external clamping pressure is required to prevent dendrites in sulfide cells (cutting pack density 25–30%), whereas EV Tech Daily claims ceramic anode-free cells operate without extreme stack pressure.',
      severity: 'medium',
      sideA: {
        sourceId: 'src-bat-nature',
        quote:
          'suppressing lithium metal dendrite penetration over 1,000 charge-discharge cycles currently requires continuous external stack pressure of 5 to 15 MPa.',
        assertion: 'Cells require 5–15 MPa clamping pressure, imposing a 25–30% pack weight penalty.',
      },
      sideB: {
        sourceId: 'src-bat-evtech',
        quote:
          'initial commercial vehicle integration could begin as early as late 2026 in halo luxury sedans, ahead of rival sulfide timelines and without requiring extreme external stack pressure.',
        assertion: 'Ceramic anode-free B-samples avoid extreme external stack pressure.',
      },
    },
  ],
  summary:
    'Sources agree on cell-level performance (~380–420 Wh/kg and 10–12 minute 10–80% charging), but diverge sharply on commercialization timing and pack-level engineering. OEM roadmaps point to limited luxury launches in 2026–2028, whereas BNEF and Nature Energy highlight <65% dry-room yields, $180–$220/kWh pack costs, and 5–15 MPa stack pressure penalties pushing mass-market adoption to 2030–2032.',
};

// ============================================================================
// Dossier 3: Remote & Hybrid Work Productivity Meta-Analyses
// ============================================================================

const remoteWorkSources: SourceDocument[] = [
  {
    id: 'src-rw-stanford',
    title: 'Hybrid Working from Home Improves Retention Without Damaging Performance',
    author: 'Nicholas Bloom, Ruobing Han, & James Liang',
    publisher: 'Nature / Stanford SIEPR',
    publishedAt: '2024-06-12',
    url: 'https://www.nature.com/articles/s41586-024-07500-2',
    reliabilityScore: 95,
    type: 'paper',
    addedAt: '2026-01-19T11:00:00Z',
    content:
      'In a six-month randomized controlled trial of 1,612 graduate employees in engineering, marketing, and finance, we compared a structured hybrid schedule (2 days per week working from home) against 5 days per week in the office. Hybrid work had zero statistically significant negative effect on performance reviews, lines of code written, or promotion rates (0% productivity loss). Crucially, voluntary employee attrition fell by 33% among hybrid workers, with the largest retention gains among non-managers and employees with long commutes, while self-reported job satisfaction increased substantially.',
  },
  {
    id: 'src-rw-nber',
    title: 'Working from Home, Worker Sorting and Development',
    author: 'David Atkin, Antoinette Schoar, & Sumit Shinde',
    publisher: 'National Bureau of Economic Research (NBER)',
    publishedAt: '2024-08-15',
    url: 'https://www.nber.org/papers/w31515',
    reliabilityScore: 91,
    type: 'paper',
    addedAt: '2026-01-19T11:04:00Z',
    content:
      'In a randomized field experiment of fully remote data-entry and processing staff, workers randomly assigned to full-time home-based work exhibited 18% lower productivity than peers assigned to the office. Decomposition shows that roughly two-thirds of the gap stemmed from an immediate treatment effect of home distractions, while one-third reflected slower skill acquisition and reduced peer learning among newly hired remote employees over time.',
  },
  {
    id: 'src-rw-mitsloan',
    title: 'Engineering Velocity in Distributed vs. Co-Located Software Teams',
    author: 'Dr. Clara Lindqvist & Software Telemetry Lab',
    publisher: 'MIT Sloan Management Review',
    publishedAt: '2025-05-08',
    url: 'https://sloanreview.mit.edu/article/engineering-velocity-hybrid-teams',
    reliabilityScore: 86,
    type: 'article',
    addedAt: '2026-01-19T11:08:00Z',
    content:
      'Analyzing repository telemetry and sprint completion across 42,000 software engineers at 65 technology firms, we find that structured hybrid schedules (2 to 3 days in the office) are associated with a 4% to 7% increase in completed story points and 22% lower voluntary turnover compared to strict five-day in-office mandates. However, fully remote junior engineers took 35% longer during onboarding to reach baseline pull-request velocity due to asynchronous code-review friction.',
  },
  {
    id: 'src-rw-ceo-survey',
    title: 'Global CEO Outlook: Return-to-Office Mandates & Collaboration',
    author: 'Workplace Strategy Practice',
    publisher: 'Enterprise Executive Survey (KPMG / Fortune 500)',
    publishedAt: '2025-10-02',
    url: 'https://kpmg.example.com/ceo-outlook-rto-2025',
    reliabilityScore: 76,
    type: 'report',
    addedAt: '2026-01-19T11:12:00Z',
    content:
      'In our annual survey of 400 Fortune 500 chief executives, 79% state that full-time in-office attendance meaningfully improves cross-team innovation, mentorship, and overall organizational productivity compared to remote or hybrid work. Despite acknowledged talent-retention risks, 64% of surveyed CEOs predict a full five-day return to the office within three years, and 72% plan to link in-office attendance to annual bonuses or promotion eligibility.',
  },
];

const remoteWorkDossier: ResearchDossier = {
  id: 'dossier-remote-work',
  title: 'Remote & Hybrid Work Productivity Meta-Analyses',
  topic: 'Future of Work & Economics',
  description:
    'Synthesizing randomized controlled trials, software engineering telemetry, and executive surveys on how hybrid vs. fully remote vs. full-RTO policies affect output, onboarding, and attrition.',
  createdAt: '2026-01-19T11:00:00Z',
  updatedAt: '2026-01-19T11:18:00Z',
  sources: remoteWorkSources,
  claims: [
    {
      id: 'claim-rw-1',
      text: 'Structured hybrid work (2–3 days/week remote) reduces voluntary employee attrition by 22% to 33%.',
      category: 'Retention & Attrition',
      confidence: 93,
      status: 'verified',
      numericValues: [
        { raw: '33%', value: 33, unit: '%' },
        { raw: '22%', value: 22, unit: '%' },
      ],
      citations: [
        makeSpan(
          remoteWorkSources,
          'src-rw-stanford',
          'voluntary employee attrition fell by 33% among hybrid workers',
          'supports'
        ),
        makeSpan(
          remoteWorkSources,
          'src-rw-mitsloan',
          '22% lower voluntary turnover compared to strict five-day in-office mandates.',
          'supports'
        ),
      ],
    },
    {
      id: 'claim-rw-2',
      text: 'Remote work productivity outcomes diverge sharply by modality: hybrid yields 0% to +7% output, whereas fully remote data-entry shows -18% productivity and CEOs believe full-time office outperforms both.',
      category: 'Productivity Impact',
      confidence: 46,
      status: 'contested',
      numericValues: [
        { raw: '0%', value: 0, unit: '%' },
        { raw: '4% to 7%', value: 5.5, unit: '%' },
        { raw: '18%', value: -18, unit: '%' },
        { raw: '79%', value: 79, unit: '%' },
      ],
      citations: [
        makeSpan(
          remoteWorkSources,
          'src-rw-stanford',
          'Hybrid work had zero statistically significant negative effect on performance reviews, lines of code written, or promotion rates (0% productivity loss).',
          'supports'
        ),
        makeSpan(
          remoteWorkSources,
          'src-rw-mitsloan',
          'structured hybrid schedules (2 to 3 days in the office) are associated with a 4% to 7% increase in completed story points',
          'supports'
        ),
        makeSpan(
          remoteWorkSources,
          'src-rw-nber',
          'workers randomly assigned to full-time home-based work exhibited 18% lower productivity than peers assigned to the office.',
          'contradicts'
        ),
        makeSpan(
          remoteWorkSources,
          'src-rw-ceo-survey',
          '79% state that full-time in-office attendance meaningfully improves cross-team innovation, mentorship, and overall organizational productivity compared to remote or hybrid work.',
          'contradicts'
        ),
      ],
    },
    {
      id: 'claim-rw-3',
      text: 'Fully remote onboarding slows skill acquisition and ramp-up time for new hires (up to 35% longer to reach baseline velocity).',
      category: 'Onboarding & Mentorship',
      confidence: 90,
      status: 'verified',
      numericValues: [{ raw: '35%', value: 35, unit: '%' }],
      citations: [
        makeSpan(
          remoteWorkSources,
          'src-rw-nber',
          'one-third reflected slower skill acquisition and reduced peer learning among newly hired remote employees over time.',
          'supports'
        ),
        makeSpan(
          remoteWorkSources,
          'src-rw-mitsloan',
          'fully remote junior engineers took 35% longer during onboarding to reach baseline pull-request velocity due to asynchronous code-review friction.',
          'supports'
        ),
      ],
    },
    {
      id: 'claim-rw-4',
      text: '64% of Fortune 500 CEOs predict a full five-day return to the office within three years.',
      category: 'Corporate Policy',
      confidence: 65,
      status: 'unverified',
      numericValues: [
        { raw: '64%', value: 64, unit: '%' },
        { raw: '72%', value: 72, unit: '%' },
      ],
      citations: [
        makeSpan(
          remoteWorkSources,
          'src-rw-ceo-survey',
          '64% of surveyed CEOs predict a full five-day return to the office within three years, and 72% plan to link in-office attendance to annual bonuses or promotion eligibility.',
          'supports'
        ),
      ],
    },
  ],
  contradictions: [
    {
      id: 'contra-rw-1',
      claimId: 'claim-rw-2',
      topic: 'Hybrid vs. Fully Remote Productivity',
      summary:
        'Stanford RCT (0% loss) and MIT Sloan (+4% to +7% velocity) show structured hybrid schedules maintain or boost productivity, whereas the NBER experiment finds fully remote workers are 18% less productive.',
      severity: 'high',
      sideA: {
        sourceId: 'src-rw-stanford',
        quote:
          'Hybrid work had zero statistically significant negative effect on performance reviews, lines of code written, or promotion rates (0% productivity loss).',
        assertion: 'Structured hybrid work causes zero productivity loss (and +4–7% in engineering telemetry).',
      },
      sideB: {
        sourceId: 'src-rw-nber',
        quote:
          'workers randomly assigned to full-time home-based work exhibited 18% lower productivity than peers assigned to the office.',
        assertion: 'Full-time remote work reduces worker productivity by 18%.',
      },
    },
    {
      id: 'contra-rw-2',
      claimId: 'claim-rw-2',
      topic: 'Executive RTO Perception vs. Empirical RCT Evidence',
      summary:
        '79% of surveyed Fortune 500 CEOs assert full-time in-office work outperforms hybrid on productivity, directly contradicting both the Stanford Nature RCT and MIT Sloan telemetry of 42,000 engineers.',
      severity: 'medium',
      sideA: {
        sourceId: 'src-rw-ceo-survey',
        quote:
          '79% state that full-time in-office attendance meaningfully improves cross-team innovation, mentorship, and overall organizational productivity compared to remote or hybrid work.',
        assertion: '79% of CEOs believe full-time office attendance outperforms hybrid work.',
      },
      sideB: {
        sourceId: 'src-rw-mitsloan',
        quote:
          'structured hybrid schedules (2 to 3 days in the office) are associated with a 4% to 7% increase in completed story points and 22% lower voluntary turnover compared to strict five-day in-office mandates.',
        assertion: 'Empirical telemetry shows hybrid schedules outperform strict 5-day RTO by 4–7%.',
      },
    },
  ],
  summary:
    'Empirical evidence draws a clear line between structured hybrid work and fully remote work: hybrid schedules (2–3 days/week) maintain or improve output (0% to +7%) while cutting voluntary attrition by 22%–33%. Conversely, fully remote arrangements show measurable onboarding friction (+35% ramp time) and an 18% productivity deficit in routine tasks, while executive sentiment (79% favoring full-time RTO) remains misaligned with randomized trial data.',
};

export const SAMPLE_DOSSIERS: ResearchDossier[] = [
  aiEnergyDossier,
  batteryDossier,
  remoteWorkDossier,
];
