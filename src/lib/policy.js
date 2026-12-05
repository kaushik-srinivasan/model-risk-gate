// The gate's policy as DATA. Pure (no I/O): the admin page edits it, Forge storage keeps it per
// installation, and gate.js reads it. DEFAULT_POLICY is the policy the app ships with; a site
// that never opens the policy page behaves exactly as before the policy became configurable.
//
// A rule has a LEVEL: 'block' (the approval is refused), 'block-tier1' (refused for Tier 1 models,
// a warning for the others), 'warn' (shown, never refuses) or 'off'.
import { REPORT_ELEMENTS, REPORT_ELEMENT_IDS } from './report-screen.js';
import { frameworksFor } from './frameworks.js';
import { DEFAULT_RESULT_MINIMUMS } from './report-facts.js';

export const LEVELS = ['block-strict', 'block', 'block-tier12', 'block-tier1', 'warn', 'off'];
export const LEVEL_LABELS = { 'block-strict': 'Block, and require team data', block: 'Block approval', 'block-tier12': 'Block Tier 1-2, warn Tier 3', 'block-tier1': 'Block Tier 1, warn others', warn: 'Warn only', off: 'Off' };
export const TIER_NAMES = ['Tier 1', 'Tier 2', 'Tier 3'];
export const AI_MODEL_TYPE = 'AI / ML';

// Every rule the gate knows. `allowed` lists the levels an admin may choose; a rule with a single
// allowed level is locked (it protects the integrity of the control itself).
export const RULES = [
  { code: 'OPEN_HIGH_FINDINGS', group: 'Findings', label: 'Open High-severity finding', help: 'The model has an unresolved High-severity validation finding.', default: 'block', allowed: ['block', 'block-tier1', 'warn'] },
  { code: 'OPEN_MEDIUM_FINDINGS', group: 'Findings', label: 'Open Medium-severity finding', help: 'The model has an unresolved Medium-severity validation finding.', default: 'warn', allowed: ['block', 'block-tier1', 'warn', 'off'] },
  { code: 'MISSING_EVIDENCE', group: 'Required evidence', label: 'No validation report linked', help: 'The Validation Evidence field is empty.', default: 'block', allowed: ['block', 'block-tier1', 'warn'] },
  { code: 'EVIDENCE_IS_DRAFT', group: 'Required evidence', label: 'Evidence is an agent draft', help: 'The Validation Evidence field points to a page the AI agent drafted. Locked: an AI draft is never evidence.', default: 'block', allowed: ['block'] },
  { code: 'INCOMPLETE_REPORT', group: 'Required evidence', label: 'Validation report lacks a required section', help: 'The app opens the linked report and looks for a section, with real text under it, for each element the tier requires (set below). Checked at the gate, on the work item panel and for the agent.', default: 'block', allowed: ['block', 'block-tier1', 'warn', 'off'] },
  { code: 'REPORT_RESULTS', group: 'Required evidence', label: "Validation report's key results do not hold up", help: "The app reads the report's Key results: back-test period, sample size, performance metric, threshold and result must be stated, in range for the tier, consistent with each other, and about this work item (same model, tier and validation date as in Jira).", default: 'block', allowed: ['block', 'block-tier1', 'warn', 'off'] },
  { code: 'STALE_EVIDENCE', group: 'Required evidence', label: 'Validation older than the tier limit', help: 'The last validation is older than the maximum age set for the tier below.', default: 'block-tier1', allowed: ['block', 'block-tier1', 'warn', 'off'] },
  { code: 'REVALIDATION_REQUIRED', group: 'Findings', label: 'Open "Revalidation required" finding', help: 'A revalidation sweep (or a person) opened a finding whose summary starts "Revalidation required:" and it is still open. The model must be revalidated before it is approved again.', default: 'block', allowed: ['block', 'block-tier1', 'warn', 'off'] },
  { code: 'MISSING_DOCUMENTATION', group: 'Required evidence', label: 'No model documentation linked', help: 'The Model Documentation field is empty.', default: 'warn', allowed: ['block', 'block-tier1', 'warn', 'off'] },
  { code: 'APPROVER_IS_OWNER', group: 'Independence', label: 'Approver owns the model', help: 'Also covers anyone who owned the model, or edited the owner field, earlier in the same validation cycle.', default: 'block', allowed: ['block', 'warn'] },
  { code: 'OWNER_UNKNOWN', group: 'Independence', label: 'Model has no named owner', help: 'The Model Owner (User) field is empty, so the gate cannot show that the approver is independent of the owner. Fails closed for Tier 1 and 2 by default.', default: 'block-tier12', allowed: ['block', 'block-tier12', 'block-tier1', 'warn'] },
  { code: 'NOT_A_VALIDATOR', group: 'Independence', label: 'Approver is not in the Model Validators role', help: 'Only members of the Model Validators project role may approve.', default: 'block', allowed: ['block', 'warn', 'off'] },
  { code: 'SHARED_TEAM', group: 'Independence', label: 'Approver shares an Atlassian team with the owner', help: 'Team membership is read from Teamwork Graph. Applies when the Model Owner (User) field names another person. "Block, and require team data" also refuses when the graph does not place both people in a team.', default: 'block', allowed: ['block-strict', 'block', 'warn', 'off'] },
  { code: 'AGENT_CANNOT_SIGN_OFF', group: 'Independence', label: 'Approval by an app or AI-agent account', help: "Locked: an app or AI agent acting in Jira (account type 'app') can never perform the Approve transition. The app's own account may replay demo approvals only while setup is seeding.", default: 'block', allowed: ['block'] },
  { code: 'UNKNOWN_APPROVER', group: 'Independence', label: 'Approver cannot be identified', help: 'Locked: an approval must be attributable to a person.', default: 'block', allowed: ['block'] },
  { code: 'AI_RISK_UNCLASSIFIED', group: 'AI / ML models', label: 'AI model has no risk class', help: `A model of type "${AI_MODEL_TYPE}" has an empty AI Risk Class field.`, default: 'block', allowed: ['block', 'warn', 'off'] },
  { code: 'AI_PROHIBITED', group: 'AI / ML models', label: 'AI model is classed as a prohibited practice', help: 'AI Risk Class is "Prohibited practice".', default: 'block', allowed: ['block', 'warn'] },
  { code: 'AI_MISSING_IMPACT_ASSESSMENT', group: 'AI / ML models', label: 'High-risk AI model without an impact assessment', help: 'AI Risk Class is "High-risk" and the AI Impact Assessment field is empty.', default: 'block', allowed: ['block', 'warn', 'off'] },
  { code: 'AI_MISSING_TECH_DOC', group: 'AI / ML models', label: 'High-risk AI model without technical documentation', help: 'AI Risk Class is "High-risk" and the Model Documentation field is empty.', default: 'block', allowed: ['block', 'warn', 'off'] },
];
const RULE_BY_CODE = Object.fromEntries(RULES.map((r) => [r.code, r]));
// Rules that follow another rule's level (same independence concern, different evidence).
const ALIASES = { APPROVER_WAS_OWNER: 'APPROVER_IS_OWNER', OWNER_CHANGED_BY_APPROVER: 'APPROVER_IS_OWNER', TEAM_CONTEXT_UNAVAILABLE: 'SHARED_TEAM' };

export const MAX_AGE_LIMITS = { min: 30, max: 3650 };

export const DEFAULT_POLICY = Object.freeze({
  version: 0, // 0 = shipped defaults, never edited on this site
  updatedAt: null,
  updatedBy: null,
  evidenceMaxAgeDays: Object.freeze({ 'Tier 1': 365, 'Tier 2': 548, 'Tier 3': 730 }),
  // Sections a validation report must contain, per tier (ids from report-screen.js).
  // Minimum back-test length and sample size the Key results must show, per tier (report-facts.js).
  resultMinimums: DEFAULT_RESULT_MINIMUMS,
  requiredReportElements: Object.freeze({ 'Tier 1': Object.freeze(['conceptual', 'data', 'outcomes', 'monitoring', 'limitations']), 'Tier 2': Object.freeze(['conceptual', 'outcomes', 'limitations']), 'Tier 3': Object.freeze(['conceptual', 'limitations']) }),
  rules: Object.freeze(Object.fromEntries(RULES.map((r) => [r.code, r.default]))),
});

/**
 * Pure: turns anything (stored JSON, a form payload, null) into a valid policy. Unknown rules are
 * dropped, levels a rule does not allow fall back to its default, ages are clamped to whole days.
 */
export function normalisePolicy(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rules = {};
  for (const r of RULES) {
    const want = src.rules && src.rules[r.code];
    rules[r.code] = r.allowed.includes(want) ? want : r.default;
  }
  const evidenceMaxAgeDays = {};
  for (const t of TIER_NAMES) {
    const n = Math.round(Number(src.evidenceMaxAgeDays && src.evidenceMaxAgeDays[t]));
    evidenceMaxAgeDays[t] = Number.isFinite(n) && n > 0 ? Math.min(MAX_AGE_LIMITS.max, Math.max(MAX_AGE_LIMITS.min, n)) : DEFAULT_POLICY.evidenceMaxAgeDays[t];
  }
  const requiredReportElements = {};
  for (const t of TIER_NAMES) {
    const want = src.requiredReportElements && src.requiredReportElements[t];
    requiredReportElements[t] = Array.isArray(want) ? REPORT_ELEMENT_IDS.filter((id) => want.includes(id)) : [...DEFAULT_POLICY.requiredReportElements[t]];
  }
  const resultMinimums = {};
  for (const t of TIER_NAMES) {
    const want = (src.resultMinimums && src.resultMinimums[t]) || {};
    const d = DEFAULT_POLICY.resultMinimums[t];
    const months = Math.round(Number(want.periodMonths));
    const sample = Math.round(Number(want.sample));
    resultMinimums[t] = { periodMonths: Number.isFinite(months) && months >= 1 && months <= 120 ? months : d.periodMonths, sample: Number.isFinite(sample) && sample >= 1 && sample <= 10000000 ? sample : d.sample };
  }
  return {
    version: Number.isInteger(src.version) && src.version >= 0 ? src.version : 0,
    updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt : null,
    updatedBy: src.updatedBy && typeof src.updatedBy === 'object' ? { accountId: src.updatedBy.accountId || null, displayName: String(src.updatedBy.displayName || 'Unknown user') } : null,
    evidenceMaxAgeDays,
    requiredReportElements,
    resultMinimums,
    rules,
  };
}

/** Pure: problems in a form payload that normalisePolicy would silently repair. Shown to the admin instead. */
export function policyProblems(raw) {
  const out = [];
  const src = raw && typeof raw === 'object' ? raw : {};
  for (const t of TIER_NAMES) {
    const v = src.evidenceMaxAgeDays ? src.evidenceMaxAgeDays[t] : undefined;
    const n = Number(v);
    if (v === undefined || v === '' || !Number.isFinite(n) || Math.round(n) !== n || n < MAX_AGE_LIMITS.min || n > MAX_AGE_LIMITS.max) {
      out.push(`Maximum evidence age for ${t} must be a whole number of days between ${MAX_AGE_LIMITS.min} and ${MAX_AGE_LIMITS.max}.`);
    }
  }
  for (const [code, level] of Object.entries(src.rules || {})) {
    const r = RULE_BY_CODE[code];
    if (!r) out.push(`Unknown rule "${code}".`);
    else if (!r.allowed.includes(level)) out.push(`"${r.label}" cannot be set to "${LEVEL_LABELS[level] || level}".`);
  }
  for (const t of TIER_NAMES) {
    const list = src.requiredReportElements ? src.requiredReportElements[t] : undefined;
    if (list === undefined) continue; // older payloads: the shipped lists apply
    if (!Array.isArray(list)) out.push(`Required report sections for ${t} must be a list.`);
    else for (const id of list) if (!REPORT_ELEMENT_IDS.includes(id)) out.push(`Unknown report section "${id}" for ${t}.`);
  }
  const a = src.evidenceMaxAgeDays || {};
  if (!out.length && !(Number(a['Tier 1']) <= Number(a['Tier 2']) && Number(a['Tier 2']) <= Number(a['Tier 3']))) {
    out.push('A more material tier cannot have an older evidence limit than a less material one (Tier 1 <= Tier 2 <= Tier 3).');
  }
  return out;
}

/** Pure: the report sections the policy requires for a tier (an unrated model is held to the Tier 1 list). */
export function requiredReportElementsFor(policy, tier) {
  const p = (policy && policy.requiredReportElements) || DEFAULT_POLICY.requiredReportElements;
  return [...(p[tier] || p['Tier 1'] || [])];
}

/** Pure: the back-test and sample minimums for a tier (an unrated model is held to Tier 1). */
export function resultMinimumsFor(policy) {
  return (policy && policy.resultMinimums) || DEFAULT_POLICY.resultMinimums;
}

/** Pure: 'block' | 'warn' | 'off' for one rule on one model tier. */
export function levelFor(policy, code, tier) {
  const p = policy || DEFAULT_POLICY;
  const key = ALIASES[code] || code;
  const level = (p.rules && p.rules[key]) || (RULE_BY_CODE[key] ? RULE_BY_CODE[key].default : 'block');
  if (level === 'block-tier1') return tier === 'Tier 1' ? 'block' : 'warn';
  // Tier 3 is the only tier that may warn; an unrated model is held to the stricter rule.
  if (level === 'block-tier12') return tier === 'Tier 3' ? 'warn' : 'block';
  if (level === 'block-strict') return 'block';
  return level;
}

/** Pure: what an admin changed, as sentences for the audit log. */
export function describePolicyChange(before, after) {
  const a = normalisePolicy(before);
  const b = normalisePolicy(after);
  const out = [];
  for (const r of RULES) {
    if (a.rules[r.code] !== b.rules[r.code]) out.push(`${r.label}: ${LEVEL_LABELS[a.rules[r.code]]} -> ${LEVEL_LABELS[b.rules[r.code]]}`);
  }
  for (const t of TIER_NAMES) {
    if (a.evidenceMaxAgeDays[t] !== b.evidenceMaxAgeDays[t]) out.push(`${t} maximum evidence age: ${a.evidenceMaxAgeDays[t]} -> ${b.evidenceMaxAgeDays[t]} days`);
  }
  const names = (ids) => ids.map((id) => (REPORT_ELEMENTS.find((e) => e.id === id) || {}).label).join(', ') || 'none';
  for (const t of TIER_NAMES) {
    if (a.requiredReportElements[t].join() !== b.requiredReportElements[t].join()) out.push(`${t} required report sections: ${names(a.requiredReportElements[t])} -> ${names(b.requiredReportElements[t])}`);
  }
  return out;
}

/** Pure: the policy as rows a person, an auditor or an MCP client can read, with the framework mapping. */
export function policyTable(policy) {
  const p = normalisePolicy(policy);
  return RULES.map((r) => ({
    code: r.code,
    group: r.group,
    rule: r.label,
    level: p.rules[r.code],
    levelLabel: LEVEL_LABELS[p.rules[r.code]],
    isDefault: p.rules[r.code] === r.default,
    locked: r.allowed.length === 1,
    frameworks: frameworksFor(r.code),
  }));
}

/** Pure: one paragraph describing the policy in force, for the regulator pack and the agent. */
export function policySentences(policy) {
  const p = normalisePolicy(policy);
  const by = (level) => RULES.filter((r) => p.rules[r.code] === level).map((r) => r.label.toLowerCase());
  const out = [];
  out.push(`Approval is refused for: ${[...by('block'), ...by('block-strict').map((x) => `${x} (also when team membership is unknown)`)].join('; ') || 'nothing'}.`);
  if (by('block-tier1').length) out.push(`Refused for Tier 1 models and a warning for other tiers: ${by('block-tier1').join('; ')}.`);
  if (by('warn').length) out.push(`Warnings only: ${by('warn').join('; ')}.`);
  if (by('off').length) out.push(`Switched off: ${by('off').join('; ')}.`);
  out.push(`Evidence is stale when the last validation is older than ${TIER_NAMES.map((t) => `${p.evidenceMaxAgeDays[t]} days (${t})`).join(', ')}.`);
  out.push(`A validation report must have a written section on: ${TIER_NAMES.map((t) => `${p.requiredReportElements[t].map((id) => (REPORT_ELEMENTS.find((e) => e.id === id) || {}).label.toLowerCase()).join(', ') || 'nothing'} (${t})`).join('; ')}.`);
  out.push(`A report's key results must show a back-test of at least ${TIER_NAMES.map((t) => `${p.resultMinimums[t].periodMonths} months on ${p.resultMinimums[t].sample} observations (${t})`).join(', ')}, a metric that meets its stated threshold, a result that agrees with it, and the same model, tier and validation date as Jira.`);
  out.push(p.version ? `Policy version ${p.version}, last changed ${String(p.updatedAt || '').slice(0, 10)} by ${p.updatedBy ? p.updatedBy.displayName : 'an administrator'}.` : 'This is the policy the app ships with; it has not been edited on this site.');
  return out;
}

/**
 * Pure: what a proposed policy would change for the models in validation, before it is saved.
 * `evaluate(model, policy)` is gate.evaluateGate bound without an approver.
 */
export function previewPolicy(models, current, proposed, evaluate) {
  const rows = [];
  for (const m of models.filter((x) => x.status === 'In Validation')) {
    const a = evaluate(m, current);
    const b = evaluate(m, proposed);
    if (a.ok !== b.ok) rows.push({ key: m.key, name: m.name, tier: m.tier, before: a.ok ? 'pass' : 'blocked', after: b.ok ? 'pass' : 'blocked', because: (b.ok ? a.blockers : b.blockers).map((x) => x.message) });
  }
  return { inValidation: models.filter((x) => x.status === 'In Validation').length, changed: rows, newlyBlocked: rows.filter((r) => r.after === 'blocked').length, newlyPassing: rows.filter((r) => r.after === 'pass').length };
}
