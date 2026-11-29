// "What changed since the last approval?" - pure diff logic, no I/O.
//
// The baseline is the time of the model's latest approval record (written by the app when a
// person approves through the gate). Everything reported comes from system-of-record
// timestamps: the Jira changelog, finding creation dates and Confluence page versions.
// A model without an approval record has no baseline, and the result says so instead of guessing.

// Field changes that should make a model risk officer look again.
export const MATERIAL_FIELDS = ['Model Tier', 'Model Owner', 'Model Owner (User)', 'Validation Evidence', 'Model Documentation'];
const TRACKED_FIELDS = [...MATERIAL_FIELDS, 'Model Type', 'Validation Due', 'Last Validated'];

/**
 * @param baseline ISO timestamp of the approval record, or null
 * @param histories Jira changelog entries ({ created, author: { accountId, displayName }, items: [{ field, fromString, toString }] })
 * @param findings  [{ key, summary, severity, created, open }]
 * @param pages     [{ kind: 'documentation' | 'evidence', title, url, versions: [{ number, createdAt, by }] }]
 */
export function changesSince(baseline, { histories = [], findings = [], pages = [] } = {}) {
  if (!baseline) {
    return { hasBaseline: false, baseline: null, fieldChanges: [], statusChanges: [], findingsRaised: [], pageEdits: [], material: false, reasons: [], total: 0 };
  }
  const after = (t) => !!t && Date.parse(t) > Date.parse(baseline);
  const fieldChanges = [];
  const statusChanges = [];
  [...histories]
    .filter((h) => after(h.created))
    .sort((a, b) => String(a.created).localeCompare(String(b.created)))
    .forEach((h) => {
      (h.items || []).forEach((it) => {
        const row = { at: h.created, by: (h.author && h.author.displayName) || 'unknown', field: it.field, from: it.fromString || '(empty)', to: it.toString || '(empty)' };
        if (it.field === 'status') statusChanges.push(row);
        else if (TRACKED_FIELDS.includes(it.field)) fieldChanges.push(row);
      });
    });
  const findingsRaised = findings.filter((f) => after(f.created)).map((f) => ({ key: f.key, url: f.url, summary: f.summary, severity: f.severity, created: f.created, open: f.open }));
  const pageEdits = pages.flatMap((p) =>
    (p.versions || []).filter((v) => after(v.createdAt)).map((v) => ({ kind: p.kind, title: p.title, url: p.url, version: v.number, at: v.createdAt, by: v.by || 'unknown' }))
  );

  const reasons = [];
  const materialFields = [...new Set(fieldChanges.filter((c) => MATERIAL_FIELDS.includes(c.field)).map((c) => c.field))];
  if (materialFields.length) reasons.push(`${materialFields.join(', ')} changed`);
  const docEdits = pageEdits.filter((e) => e.kind === 'documentation').length;
  const evidenceEdits = pageEdits.filter((e) => e.kind === 'evidence').length;
  if (docEdits) reasons.push(`model documentation edited ${docEdits} time${docEdits > 1 ? 's' : ''}`);
  if (evidenceEdits) reasons.push(`validation report edited ${evidenceEdits} time${evidenceEdits > 1 ? 's' : ''}`);
  const serious = findingsRaised.filter((f) => f.severity === 'High' || f.severity === 'Medium');
  if (serious.length) reasons.push(`${serious.length} High/Medium finding${serious.length > 1 ? 's' : ''} raised (${serious.map((f) => f.key).join(', ')})`);

  return {
    hasBaseline: true,
    baseline,
    fieldChanges,
    statusChanges,
    findingsRaised,
    pageEdits,
    material: reasons.length > 0,
    reasons,
    total: fieldChanges.length + findingsRaised.length + pageEdits.length,
  };
}

/** One-line summary used by the dashboard, the panel headline and the agent. */
export function describeChanges(c) {
  if (!c.hasBaseline) return 'No approval record yet, so there is no baseline to compare against.';
  if (!c.total) return `No changes since the approval on ${String(c.baseline).slice(0, 10)}.`;
  return c.material
    ? `Changed since the approval on ${String(c.baseline).slice(0, 10)}: ${c.reasons.join('; ')}. Revalidation is recommended.`
    : `${c.total} minor change${c.total > 1 ? 's' : ''} since the approval on ${String(c.baseline).slice(0, 10)}; none is material.`;
}
