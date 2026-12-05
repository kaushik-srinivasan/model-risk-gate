// Reads the validation report itself. A linked page is not evidence of a validation unless it shows
// the work: the US supervisory guidance (SR 26-2, which replaced SR 11-7 in 2026) names conceptual soundness,
// outcomes analysis and ongoing monitoring as the components of validation, and expects data and limitations
// to be assessed. This screen looks for a SECTION (a heading) for
// each required element and checks that there is real text under it. It is deterministic: headings and
// character counts, no language model. It does not judge whether the analysis is any good.

/** The elements a policy can require, with the SR 26-2 passage each comes from (our reading, not legal advice). */
export const REPORT_ELEMENTS = [
  { id: 'conceptual', label: 'Conceptual soundness', sr117: 'SR 26-2 Section V, Components of Model Validation: Conceptual Soundness', patterns: [/conceptual soundness/i, /\bconceptual (review|assessment)/i, /\b(methodology|design|theory) (review|assessment|evaluation)/i, /\breview of (the )?(methodology|model design)/i] },
  { id: 'data', label: 'Data quality', sr117: 'SR 26-2 Section IV, Model Development: critical assessment of data quality, relevance, and inputs', patterns: [/\bdata (quality|review|assessment|integrity|relevance)/i, /\binput data\b/i, /\b(quality|review|assessment) of (the )?(input )?data\b/i] },
  { id: 'outcomes', label: 'Outcomes analysis and back-testing', sr117: 'SR 26-2 Section V, Components of Model Validation: Outcomes Analysis', patterns: [/\boutcomes? analysis/i, /\bback-?test/i, /\bbenchmarking\b/i, /\bperformance testing\b/i] },
  { id: 'monitoring', label: 'Ongoing monitoring', sr117: 'SR 26-2 Section V, Components of Model Validation: Ongoing Model Monitoring', patterns: [/\bongoing monitoring\b/i, /\bmonitoring\b/i] },
  { id: 'limitations', label: 'Limitations and assumptions', sr117: 'SR 26-2 Section V: sound validation identifies model limitations', patterns: [/\blimitations?\b/i, /\bassumptions?\b/i, /\bmodel weaknesses\b/i] },
];
export const REPORT_ELEMENT_IDS = REPORT_ELEMENTS.map((e) => e.id);
const BY_ID = Object.fromEntries(REPORT_ELEMENTS.map((e) => [e.id, e]));

/** A section counts as written when it has at least this many characters that are not a placeholder. */
export const MIN_SECTION_CHARS = 40;
const PLACEHOLDER = /^(\W|tbd|tbc|todo|n\/?a|none|nil|pending|to be (completed|confirmed|added|written|provided|done)|not applicable|see above|see below|coming soon|placeholder|lorem ipsum[\s\S]*)*$/i;

const textOf = (html) =>
  String(html || '')
    .replace(/<ac:parameter[^>]*>[\s\S]*?<\/ac:parameter>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

/** Pure: the page as sections, [{ heading, text }], split at every heading (h1-h6). Text before the first heading is dropped. */
export function reportSections(storageHtml) {
  const html = String(storageHtml || '');
  const re = /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
  const marks = [];
  let m;
  while ((m = re.exec(html))) marks.push({ heading: textOf(m[2]), start: m.index, end: m.index + m[0].length });
  return marks.map((h, i) => ({ heading: h.heading, text: textOf(html.slice(h.end, i + 1 < marks.length ? marks[i + 1].start : html.length)) }));
}

/** Pure: true when the text under a heading is real content, not a placeholder. */
export const isWritten = (text) => {
  const t = String(text || '').trim();
  return t.length >= MIN_SECTION_CHARS && !PLACEHOLDER.test(t);
};

/**
 * Pure: screens a report for the required elements. Each element is 'present' (a section with real
 * text), 'empty' (a section heading with nothing or a placeholder under it) or 'missing' (no section).
 */
export function screenReport(storageHtml, required = REPORT_ELEMENT_IDS) {
  const sections = reportSections(storageHtml);
  const elements = required.filter((id) => BY_ID[id]).map((id) => {
    const el = BY_ID[id];
    const hits = sections.filter((s) => el.patterns.some((p) => p.test(s.heading)));
    const written = hits.find((s) => isWritten(s.text));
    return { id, label: el.label, sr117: el.sr117, state: written ? 'present' : hits.length ? 'empty' : 'missing', heading: (written || hits[0] || {}).heading || null };
  });
  return {
    checked: true,
    sections: sections.length,
    elements,
    missing: elements.filter((e) => e.state === 'missing').map((e) => e.label),
    empty: elements.filter((e) => e.state === 'empty').map((e) => e.label),
    ok: elements.every((e) => e.state === 'present'),
  };
}

/** Pure: the refusal sentence for a screen result, naming every element that is missing or empty. */
export function describeReportGaps(screen, tier) {
  if (!screen) return null;
  if (!screen.checked) return 'the validation report is not a Confluence page on this site, so its required sections cannot be checked';
  if (screen.ok) return null;
  const parts = [];
  if (screen.missing.length) parts.push(`no section on ${screen.missing.join(', ')}`);
  if (screen.empty.length) parts.push(`an empty section on ${screen.empty.join(', ')}`);
  return `the validation report does not cover what the policy requires for ${tier || 'this tier'}: ${parts.join('; ')}`;
}
