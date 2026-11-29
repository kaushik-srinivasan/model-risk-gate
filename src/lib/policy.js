// The gate's policy as DATA. Pure (no I/O): the admin page edits it, Forge storage keeps it per
// installation, and gate.js reads it. DEFAULT_POLICY is the policy the app ships with; a site
// that never opens the policy page behaves exactly as before the policy became configurable.
//
// A rule has a LEVEL: 'block' (the approval is refused), 'block-tier1' (refused for Tier 1 models,
// a warning for the others), 'warn' (shown, never refuses) or 'off'.
import { frameworksFor } from './frameworks.js';

export const LEVELS = ['block-strict', 'block', 'block-tier1', 'warn', 'off'];
export const LEVEL_LABELS = { 'block-strict': 'Block, and require team data', block: 'Block approval', 'block-tier1': 'Block Tier 1, warn others', warn: 'Warn only', off: 'Off' };
export const TIER_NAMES = ['Tier 1', 'Tier 2', 'Tier 3'];
export const AI_MODEL_TYPE = 'AI / ML';

// Every rule the gate knows. `allowed` lists the levels an admin may choose; a rule with a single
// allowed level is locked (it protects the integrity of the control itself).
export const RULES = [
  { code: 'OPEN_HIGH_FINDINGS', group: 'Findings', label: 'Open High-severity finding', help: 'The model has an unresolved High-severity validation finding.', default: 'block', allowed: ['block', 'block-tier1', 'warn'] },
  { code: 'OPEN_MEDIUM_FINDINGS', group: 'Findings', label: 'Open Medium-severity finding', help: 'The model has an unresolved Medium-severity validation finding.', default: 'warn', allowed: ['block', 'block-tier1', 'warn', 'off'] },
  { code: 'MISSING_EVIDENCE', group: 'Required evidence', label: 'No validation report linked', help: 'The Validation Evidence field is empty.', default: 'block', allowed: ['block', 'block-tier1', 'warn'] },
  { code: 'EVIDENCE_IS_DRAFT', group: 'Required evidence', label: 'Evidence is an agent draft', help: 'The Validation Evidence field points to a page the AI agent drafted. Locked: an AI draft is never evidence.', default: 'block', allowed: ['block'] },
  { code: 'STALE_EVIDENCE', group: 'Required evidence', label: 'Validation older than the tier limit', help: 'The last validation is older than the maximum age set for the tier below.', default: 'warn', allowed: ['block', 'block-tier1', 'warn', 'off'] },
  { code: 'MISSING_DOCUMENTATION', group: 'Required evidence', label: 'No model documentation linked', help: 'The Model Documentation field is empty.', default: 'warn', allowed: ['block', 'block-tier1', 'warn', 'off'] },
  { code: 'APPROVER_IS_OWNER', group: 'Independence', label: 'Approver owns the model', help: 'Also covers anyone who owned the model, or edited the owner field, earlier in the same validation cycle.', default: 'block', allowed: ['block', 'warn'] },
  { code: 'NOT_A_VALIDATOR', group: 'Independence', label: 'Approver is not in the Model Validators role', help: 'Only members of the Model Validators project role may approve.', default: 'block', allowed: ['block', 'warn', 'off'] },
  { code: 'SHARED_TEAM', group: 'Independence', label: 'Approver shares an Atlassian team with the owner', help: 'Team membership is read from Teamwork Graph. Applies when the Model Owner (User) field names another person. "Block, and require team data" also refuses when the graph does not place both people in a team.', default: 'block', allowed: ['block-strict', 'block', 'warn', 'off'] },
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
  return {
    version: Number.isInteger(src.version) && src.version >= 0 ? src.version : 0,
    updatedAt: typeof src.updatedAt === 'string' ? src.updatedAt : null,
    updatedBy: src.updatedBy && typeof src.updatedBy === 'object' ? { accountId: src.updatedBy.accountId || null, displayName: String(src.updatedBy.displayName || 'Unknown user') } : null,
    evidenceMaxAgeDays,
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
  const a = src.evidenceMaxAgeDays || {};
  if (!out.length && !(Number(a['Tier 1']) <= Number(a['Tier 2']) && Number(a['Tier 2']) <= Number(a['Tier 3']))) {
    out.push('A more material tier cannot have an older evidence limit than a less material one (Tier 1 <= Tier 2 <= Tier 3).');
  }
  return out;
}

/** Pure: 'block' | 'warn' | 'off' for one rule on one model tier. */
export function levelFor(policy, code, tier) {
  const p = policy || DEFAULT_POLICY;
  const key = ALIASES[code] || code;
  const level = (p.rules && p.rules[key]) || (RULE_BY_CODE[key] ? RULE_BY_CODE[key].default : 'block');
  if (level === 'block-tier1') return tier === 'Tier 1' ? 'block' : 'warn';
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
