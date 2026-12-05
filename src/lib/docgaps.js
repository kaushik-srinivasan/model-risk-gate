// A screen of a model's documentation against what the US supervisory guidance on model risk management (SR 26-2,
// which replaced SR 11-7 in April 2026) says about a model's documentation and
// validation record to show. It is a keyword screen, not a judgement: for each element it reports
// the first passage that speaks to it, or that nothing in the text does. No language model is used.
// A missing element means "this document does not say", never "the organisation has not done it".

/** The elements, with the SR 26-2 section each comes from (our reading of the guidance, not legal advice). */
export const DOC_ELEMENTS = [
  { id: 'purpose', label: 'Statement of purpose and intended use', sr117: 'Section IV, Model Development and Model Use', patterns: [/intended (use|for|to)/i, /\bpurpose\b/i, /\bis (used|designed|built|developed) (for|to)\b/i, /\buse cases?\b/i, /\bin use since\b/i, /\bmodel to (analy[sz]e|classif|predict|detect|forecast)/i] },
  { id: 'design', label: 'Design, theory and methodology', sr117: 'Section IV, Model Development and Model Use', patterns: [/\barchitecture\b/i, /\bmethodolog/i, /\bequations?\b/i, /\boptimi[sz]ation theory\b/i, /\bfine-?tun/i, /\bgeneral equilibrium\b/i, /\bmodel details\b/i] },
  { id: 'data', label: 'Data used to build the model', sr117: 'Section IV, Model Development and Model Use', patterns: [/\btraining data\b/i, /\bdata ?sets?\b/i, /\bcorpus\b/i, /\bnational accounts\b/i, /\bhistorical data\b/i, /\btrained (on|using)\b/i] },
  { id: 'limits', label: 'Assumptions and limitations', sr117: 'Section IV, Model Use (limitations) and Section VI (documentation)', patterns: [/\blimitations?\b/i, /\bassumptions?\b/i, /\bcaveats?\b/i, /\bout[- ]of[- ]scope\b/i, /\bshould not be used\b/i, /\bbias(es)?\b/i, /\bnot (suitable|intended) for\b/i] },
  { id: 'testing', label: 'Testing and outcomes analysis (performance evidence)', sr117: 'Section IV (model testing) and Section V (outcomes analysis)', patterns: [/\baccuracy\b/i, /\bF1\b/, /\bevaluation (results|metrics|set)\b/i, /\bback-?test/i, /\bout[- ]of[- ]sample\b/i, /\bbenchmark/i, /\bprecision\b/i, /\brecall\b/i, /\btest set\b/i] },
  { id: 'monitoring', label: 'Ongoing monitoring', sr117: 'Section V, Model Validation and Monitoring (ongoing model monitoring)', patterns: [/\bongoing monitoring\b/i, /\bmonitor(ed|ing)?\b/i, /\bdrift\b/i, /\brecalibrat/i, /\bperiodic(ally)? review/i] },
  { id: 'changes', label: 'Version and change history', sr117: 'Section VI, Governance and Controls (model inventory, documentation)', patterns: [/\bchange ?log\b/i, /\brelease notes\b/i, /\bchanges to the\b/i, /\bversion \d/i, /\bv\d+\.\d+/i, /\bundergone changes\b/i, /\bupdated (in|on)\b/i] },
  { id: 'validation', label: 'Independent validation', sr117: 'Section V, Model Validation and Monitoring', patterns: [/\bindependent(ly)? (validat|review|challeng)/i, /\bvalidation report\b/i, /\bvalidated by\b/i, /\beffective challenge\b/i, /\bmodel validation\b/i, /\bexternal(ly)? (review|audit)/i] },
];

const clean = (t) => String(t || '').replace(/```[\s\S]*?```/g, ' ').replace(/\s+/g, ' ').trim();

/** Pure: for each element, whether the text speaks to it and the passage that does. */
export function screenDocument(text) {
  const t = clean(text);
  return DOC_ELEMENTS.map((el) => {
    let hit = null;
    for (const p of el.patterns) {
      const m = p.exec(t);
      if (m && (hit === null || m.index < hit.index)) hit = m;
    }
    if (!hit) return { id: el.id, label: el.label, sr117: el.sr117, found: false, passage: null };
    const start = Math.max(0, t.lastIndexOf(' ', Math.max(0, hit.index - 70)) + 1);
    const end = Math.min(t.length, hit.index + hit[0].length + 90);
    return { id: el.id, label: el.label, sr117: el.sr117, found: true, passage: `${start > 0 ? '...' : ''}${t.slice(start, end).trim()}${end < t.length ? '...' : ''}` };
  });
}

/**
 * Pure: the inventory record that the public documentation supports, and nothing more. The model is
 * recorded as in use ("Approved") because its publisher says it is in use or it is being downloaded;
 * a validation report and a validation date are recorded only if the document gives them.
 */
export function inventoryRecordFrom(doc, screen) {
  const validation = screen.find((s) => s.id === 'validation');
  return {
    key: doc.key,
    name: doc.name,
    url: doc.url,
    tier: doc.tier || 'Tier 2',
    status: 'Approved',
    statusCategory: 'done',
    modelType: doc.modelType || null,
    owner: doc.publisher,
    ownerAccountId: null,
    validationDue: null,
    lastValidated: doc.lastValidated || null,
    evidenceUrl: validation && validation.found && doc.validationReportUrl ? doc.validationReportUrl : null,
    evidenceIsDraft: false,
    documentationUrl: doc.url,
    aiRiskClass: null,
    aiImpactAssessmentUrl: null,
    approval: null,
    attempts: null,
    findings: [],
  };
}

/** Pure: one line per gap, each naming the SR 26-2 section and what the document does or does not say. */
export function describeGaps(screen) {
  return screen.filter((s) => !s.found).map((s) => `${s.label} (${s.sr117}): nothing in the document speaks to this.`);
}
