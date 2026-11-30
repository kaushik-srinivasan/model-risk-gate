// Pure model-risk rules. No I/O here, so the SAME code drives the Jira workflow
// validator, the dashboard and the Rovo agent - one source of truth for the policy.
import { STATUSES, VALIDATOR_ROLE } from './config.js';
import { AI_MODEL_TYPE, DEFAULT_POLICY, levelFor } from './policy.js';

/** The policy a model was assessed under (attached by assess), or the shipped default. */
export const policyOf = (model, policy) => policy || (model && model.policy) || DEFAULT_POLICY;

const DAY = 24 * 60 * 60 * 1000;

/** Current date as YYYY-MM-DD (UTC). */
export const today = () => new Date().toISOString().slice(0, 10);

/** Whole days from date string a to date string b (b - a). */
export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

/**
 * Evidence freshness. Evidence is stale when the validation it documents is older
 * than the policy window for the model's tier (or has no validation date at all).
 * Unlike the due date, this cannot be "fixed" by pushing a date out.
 */
export function evidenceFreshness(model, now = today(), policy) {
  const ages = policyOf(model, policy).evidenceMaxAgeDays;
  const maxAgeDays = ages[model.tier] || ages['Tier 3'];
  if (!model.evidenceUrl || model.evidenceIsDraft) return { ageDays: null, maxAgeDays, stale: false };
  if (!model.lastValidated) return { ageDays: null, maxAgeDays, stale: true };
  const ageDays = daysBetween(model.lastValidated, now);
  return { ageDays, maxAgeDays, stale: ageDays > maxAgeDays };
}

/**
 * Independence (SR 11-7 "effective challenge"): the people who build or own a model cannot
 * approve it. `actor` = { accountId, isValidator, isApp }. The app's own identity is exempt
 * because it is only ever the actor while setup seeds demo data.
 */
export function evaluateIndependence(model, actor, policy) {
  return independenceItems(model, actor, policy).filter((x) => x.level === 'block').map(({ level, ...rest }) => rest);
}

/** Pure: teams (from Teamwork Graph) that both the approver and the model owner belong to. */
export function sharedTeams(actorTeams, ownerTeams) {
  const mine = new Set((actorTeams || []).map((t) => t.id));
  return (ownerTeams || []).filter((t) => mine.has(t.id));
}

/**
 * Pure: every independence finding with the level the policy gives it ('block' or 'warn').
 * Team context comes from Teamwork Graph: `actor.teams` and `model.ownerTeams` are lists of
 * { id, name }, or null/undefined when the graph could not be read for that person.
 */
export function independenceItems(model, actor, policy) {
  if (actor && actor.isApp) return [];
  const p = policyOf(model, policy);
  const out = [];
  const add = (code, message, extra) => {
    const level = levelFor(p, code, model.tier);
    if (level !== 'off') out.push({ code, message, level, ...(extra || {}) });
  };
  if (!actor || !actor.accountId) {
    add('UNKNOWN_APPROVER', 'the approver could not be identified');
    return out;
  }
  if (model.ownerAccountId && model.ownerAccountId === actor.accountId) {
    add('APPROVER_IS_OWNER', 'the approver is the model owner');
  } else if ((model.ownersInCycle || []).includes(actor.accountId)) {
    // Changing or clearing the owner field does not launder ownership within a validation cycle.
    add('APPROVER_WAS_OWNER', 'the approver was the model owner earlier in this validation cycle');
  }
  if ((model.ownerChangedBy || []).includes(actor.accountId)) {
    add('OWNER_CHANGED_BY_APPROVER', 'the approver changed the Model Owner field during this validation cycle');
  }
  if (!actor.isValidator) {
    add('NOT_A_VALIDATOR', `the approver is not in the "${VALIDATOR_ROLE}" project role`);
  }
  // Team independence only applies when the owner is a real, different person.
  if (model.ownerAccountId && model.ownerAccountId !== actor.accountId) {
    const known = Array.isArray(actor.teams) && Array.isArray(model.ownerTeams);
    const shared = known ? sharedTeams(actor.teams, model.ownerTeams) : [];
    if (shared.length) {
      add('SHARED_TEAM', `the approver and the model owner are in the same Atlassian team (${shared.map((t) => t.name).join(', ')})`, { teams: shared.map((t) => t.name) });
    } else if (p.rules && p.rules.SHARED_TEAM === 'block-strict' && (!known || !actor.teams.length || !model.ownerTeams.length)) {
      // The strict level makes team independence a hard requirement, so "not known" is a refusal:
      // an empty answer from the graph can also mean the app was not allowed to read teams.
      add('TEAM_CONTEXT_UNAVAILABLE', 'Teamwork Graph does not place both the approver and the model owner in an Atlassian team, so team independence cannot be shown');
    }
  }
  return out;
}

/**
 * Pure: reads a Jira changelog and returns who owned the model, and who edited the owner
 * field, since the model last entered "In Validation" (or since creation if it never did).
 * `histories` = changelog entries ({ created, author: { accountId }, items: [{ field, fieldId, from, to, toString }] }).
 */
export function ownerHistory(histories, ownerFieldId, currentOwnerId) {
  const sorted = [...(histories || [])].sort((a, b) => String(a.created).localeCompare(String(b.created)));
  let cycleStart = -1;
  sorted.forEach((h, i) => {
    if ((h.items || []).some((it) => it.field === 'status' && it.toString === STATUSES.inValidation.name)) cycleStart = i;
  });
  const owners = new Set(currentOwnerId ? [currentOwnerId] : []);
  const changedBy = new Set();
  sorted.slice(cycleStart + 1).forEach((h) => {
    (h.items || []).forEach((it) => {
      if (it.fieldId !== ownerFieldId) return;
      if (it.from) owners.add(it.from);
      if (it.to) owners.add(it.to);
      if (h.author && h.author.accountId) changedBy.add(h.author.accountId);
    });
  });
  return { ownersInCycle: [...owners], ownerChangedBy: [...changedBy] };
}

/**
 * Pure: the validator's decision. Anything that is not a Model work item is none of our
 * business; a Model that the app cannot find in its inventory is BLOCKED (fail closed).
 */
export function decideApproval(issueTypeName, model, actor) {
  if (issueTypeName !== 'Model') return { result: true };
  if (!model) {
    return { result: false, errorMessage: 'Model Risk gate: this Model is not in the Model Risk inventory project, so it cannot be verified. The approval was blocked.' };
  }
  const gate = evaluateGate(model, actor);
  if (gate.ok) return { result: true };
  // The refusal explains itself: what failed, why the rule exists, and where to look.
  const x = explainGate(model, gate);
  // Kept short: Jira shows this text in a small flag. The panel and the agent carry the full source labels.
  const cite = x.sources.length ? ` See ${x.sources.map((s) => s.ref).join(', ')}.` : '';
  return { result: false, errorMessage: `Model Risk gate: ${model.key} cannot be approved - ${gate.blockers.map((b) => b.message).join('; ')}. Why: ${x.why}.${cite}` };
}

// One plain-English reason per rule. Shown in refusals, the panel, the agent and the regulator pack.
export const WHY = {
  OPEN_HIGH_FINDINGS: 'an unresolved High-severity finding is a known material weakness, so the model must not go into use',
  MISSING_EVIDENCE: 'an approval has to rest on a validation report, and none is linked',
  EVIDENCE_IS_DRAFT: 'an agent draft is not validation evidence until an independent validator has signed it',
  APPROVER_IS_OWNER: 'effective challenge needs an approver who is independent of the model owner',
  APPROVER_WAS_OWNER: 'effective challenge needs an approver who is independent of the model owner',
  OWNER_CHANGED_BY_APPROVER: 'editing the owner field does not make the approver independent',
  NOT_A_VALIDATOR: 'only members of the validators role may approve a model',
  SHARED_TEAM: 'a validator on the same team as the model owner is not organisationally independent',
  TEAM_CONTEXT_UNAVAILABLE: 'the policy requires proof that the approver is on a different team from the owner',
  AI_RISK_UNCLASSIFIED: 'an AI model cannot be governed until its risk class is known',
  AI_PROHIBITED: 'a prohibited AI practice must not be put into use',
  AI_MISSING_IMPACT_ASSESSMENT: 'a high-risk AI model needs an impact assessment on record before it is used',
  AI_MISSING_TECH_DOC: 'a high-risk AI model needs technical documentation before it is used',
  UNKNOWN_APPROVER: 'an approval must be attributable to an identified person',
  STALE_EVIDENCE: 'evidence older than the tier limit may no longer describe the model in use',
  MISSING_DOCUMENTATION: 'a validator cannot assess conceptual soundness without the model documentation',
  OPEN_MEDIUM_FINDINGS: 'open Medium-severity findings should be tracked to closure',
};

// Cuts at a word boundary and never leaves a dangling bracket or comma before the ellipsis.
const short = (t, n = 64) => {
  const text = String(t || '').trim();
  if (text.length <= n) return text;
  const cut = text.slice(0, n);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 20)).replace(/[\s(,;:-]+$/, '')}…`;
};

/** Pure: where a reader can verify one gate item. Every source is a real Jira or Confluence URL. */
function sourcesFor(model, code) {
  const finding = (f) => ({ kind: 'finding', ref: f.key, label: `${f.key} "${short(f.summary)}"`, url: f.url || null });
  const open = (sev) => model.findings.filter((f) => f.open && f.severity === sev).map(finding);
  const item = (what) => ({ kind: 'model', ref: `the ${what} of ${model.key}`, label: `${model.key} ${what}`, url: model.url || null });
  const report = () => ({ kind: 'evidence', ref: `the validation report of ${model.key}`, label: `Validation report of ${model.key}`, url: model.evidenceUrl });
  switch (code) {
    case 'OPEN_HIGH_FINDINGS': return open('High');
    case 'OPEN_MEDIUM_FINDINGS': return open('Medium');
    case 'MISSING_EVIDENCE': return [item('Validation Evidence field')];
    case 'EVIDENCE_IS_DRAFT': return [report()];
    case 'STALE_EVIDENCE': return [report(), item('Last Validated field')];
    case 'MISSING_DOCUMENTATION': return [item('Model Documentation field')];
    case 'NOT_A_VALIDATOR': return [item('Model Validators project role')];
    case 'SHARED_TEAM': return [{ kind: 'team', ref: `Atlassian team membership in Teamwork Graph${model.teamsReadNote ? ` (${model.teamsReadNote})` : ''}`, label: 'Team membership of the approver and the owner (Teamwork Graph)', url: null }];
    case 'TEAM_CONTEXT_UNAVAILABLE': return [{ kind: 'team', ref: 'the gate panel on this work item (opening it reads your teams from Teamwork Graph)', label: 'Team membership of the approver and the owner (Teamwork Graph)', url: null }];
    case 'AI_RISK_UNCLASSIFIED':
    case 'AI_PROHIBITED': return [item('AI Risk Class field')];
    case 'AI_MISSING_IMPACT_ASSESSMENT': return [item('AI Impact Assessment field')];
    case 'AI_MISSING_TECH_DOC': return [item('Model Documentation field')];
    case 'UNKNOWN_APPROVER': return [];
    default: return [item('Model Owner field and history')];
  }
}

/**
 * Pure: a gate result a person can audit. Each blocker and warning gets its plain-English reason
 * and its sources; `plainEnglish` is the one-line answer and `sources` the de-duplicated list.
 */
export function explainGate(model, gate) {
  const item = (level) => (x) => ({ code: x.code, level, what: x.message, why: WHY[x.code] || '', sources: sourcesFor(model, x.code) });
  const items = [...gate.blockers.map(item('blocker')), ...gate.warnings.map(item('warning'))];
  const blockers = items.filter((i) => i.level === 'blocker');
  const seen = new Set();
  const sources = (blockers.length ? blockers : items).flatMap((i) => i.sources).filter((s) => {
    const k = `${s.label}|${s.url}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const why = [...new Set(blockers.map((b) => b.why).filter(Boolean))].join('; and ');
  const plainEnglish = blockers.length
    ? `${model.key} cannot be approved because ${why}.`
    : items.length
      ? `${model.key} passes the blocking checks, with ${items.length} warning${items.length > 1 ? 's' : ''} to note.`
      : `${model.key} passes every gate check.`;
  return { decision: blockers.length ? 'blocked' : 'pass', plainEnglish, why, items, sources };
}

/** Pure: is this model governed as an AI system? (type "AI / ML", or any model given an AI risk class) */
export const isAiModel = (model) => model.modelType === AI_MODEL_TYPE || !!model.aiRiskClass;

/**
 * The approval gate. Which checks refuse an approval and which only warn is decided by the
 * policy (src/lib/policy.js); with the shipped policy a model may only move to "Approved" when:
 *   1. it has no open High-severity findings,
 *   2. validation evidence (a Confluence validation report, not an agent draft) is attached,
 *   3. when an approver is given, that person is an independent validator, and
 *   4. an AI model has a risk class, and a high-risk one has an impact assessment and documentation.
 * A shared team between approver and owner also refuses. Stale evidence, missing documentation and
 * open Medium findings are warnings.
 */
export function evaluateGate(model, actor, policy) {
  const p = policyOf(model, policy);
  const blockers = [];
  const warnings = [];
  const add = (code, blockMessage, warnMessage, extra) => {
    const level = levelFor(p, code, model.tier);
    if (level === 'block') blockers.push({ code, message: blockMessage, ...(extra || {}) });
    else if (level === 'warn') warnings.push({ code, message: warnMessage || blockMessage, ...(extra || {}) });
  };
  const openHigh = model.findings.filter((f) => f.open && f.severity === 'High');
  if (openHigh.length) {
    const text = `${openHigh.length} open High-severity finding${openHigh.length > 1 ? 's' : ''} (${openHigh.map((f) => f.key).join(', ')})`;
    add('OPEN_HIGH_FINDINGS', text, text, { findings: openHigh.map((f) => f.key) });
  }
  if (!model.evidenceUrl) {
    add('MISSING_EVIDENCE', 'no validation evidence attached (the Validation Evidence field is empty)', 'No validation evidence is attached');
  } else if (model.evidenceProblem && EVIDENCE_PROBLEMS[model.evidenceProblem]) {
    add('MISSING_EVIDENCE', EVIDENCE_PROBLEMS[model.evidenceProblem], 'The linked validation evidence is not a validation report');
  } else if (model.evidenceIsDraft) {
    add('EVIDENCE_IS_DRAFT', 'the Validation Evidence field points to an agent draft, which does not count as validation evidence');
  }
  if (actor !== undefined) {
    for (const { level, ...x } of independenceItems(model, actor, p)) {
      if (level === 'block') blockers.push(x);
      else warnings.push({ ...x, message: `Independence: ${x.message}` });
    }
  }
  // AI governance: the same gate, with the checks an AI system needs on top.
  const highRiskAi = isAiModel(model) && model.aiRiskClass === 'High-risk';
  if (isAiModel(model)) {
    if (!model.aiRiskClass) add('AI_RISK_UNCLASSIFIED', 'the AI Risk Class field is empty, so the AI model has not been classified', 'The AI model has no risk class');
    else if (model.aiRiskClass === 'Prohibited practice') add('AI_PROHIBITED', 'the AI model is classed as a prohibited practice', 'The AI model is classed as a prohibited practice');
    if (highRiskAi && !model.aiImpactAssessmentUrl) add('AI_MISSING_IMPACT_ASSESSMENT', 'the high-risk AI model has no impact assessment linked (the AI Impact Assessment field is empty)', 'High-risk AI model without an impact assessment');
    if (highRiskAi && !model.documentationUrl) add('AI_MISSING_TECH_DOC', 'the high-risk AI model has no technical documentation linked', 'High-risk AI model without technical documentation');
  }
  const fresh = evidenceFreshness(model, undefined, p);
  if (fresh.stale) {
    const text =
      fresh.ageDays === null
        ? 'Validation evidence is attached but no validation date is recorded'
        : `Validation evidence is stale: last validated ${fresh.ageDays} days ago, policy maximum for ${model.tier} is ${fresh.maxAgeDays} days`;
    add('STALE_EVIDENCE', `v${text.slice(1)}`, text);
  }
  // A high-risk AI model without documentation is already reported by the stricter AI rule.
  if (!model.documentationUrl && !(highRiskAi && levelFor(p, 'AI_MISSING_TECH_DOC', model.tier) !== 'off')) {
    add('MISSING_DOCUMENTATION', 'no model documentation page is linked', 'No model documentation page is linked');
  }
  const openMedium = model.findings.filter((f) => f.open && f.severity === 'Medium');
  if (openMedium.length) {
    add('OPEN_MEDIUM_FINDINGS', `${openMedium.length} open Medium-severity finding(s) (${openMedium.map((f) => f.key).join(', ')})`);
  }
  return { ok: blockers.length === 0, blockers, warnings };
}

/**
 * Pure: why a filled-in Validation Evidence field still is not a validation report, or null.
 * 'self-doc' = it is the model's own documentation page; 'self-issue' = it is the model's own work item.
 */
export function evidenceProblemOf({ key, evidenceUrl, documentationUrl }) {
  if (!evidenceUrl) return null;
  const norm = (u) => String(u || '').trim().toLowerCase().replace(/[#?].*$/, '').replace(/\/+$/, '');
  const pageId = (u) => (/\/pages\/(\d+)/.exec(u || '') || /pageid=(\d+)/i.exec(u || '') || [])[1] || null;
  const e = norm(evidenceUrl);
  if (documentationUrl && (e === norm(documentationUrl) || (pageId(evidenceUrl) && pageId(evidenceUrl) === pageId(documentationUrl)))) return 'self-doc';
  if (key && new RegExp(`/browse/${String(key).toLowerCase()}$`).test(e)) return 'self-issue';
  return null;
}

export const EVIDENCE_PROBLEMS = {
  'self-doc': 'the Validation Evidence field points to the model\'s own documentation page, which is not a validation report',
  'self-issue': 'the Validation Evidence field points to the model\'s own work item, which is not a validation report',
  unreadable: 'the page linked in the Validation Evidence field could not be opened (deleted, restricted, or it never existed)',
};

/** Bucket used by the heatmap columns. */
export function validationBucket(model, now = today()) {
  if (model.status === STATUSES.retired.name) return 'retired';
  if (!model.validationDue) return 'unscheduled';
  const d = daysBetween(model.validationDue, now); // > 0 means overdue
  if (d > 90) return 'overdue90';
  if (d > 0) return 'overdue';
  if (d >= -30) return 'dueSoon';
  return 'current';
}

/** Adds derived risk attributes to a raw model record. */
export function assess(model, now = today(), policy) {
  const p = policyOf(model, policy);
  const retired = model.status === STATUSES.retired.name;
  const draft = model.status === STATUSES.draft.name;
  const daysOverdue = model.validationDue && !retired ? Math.max(0, daysBetween(model.validationDue, now)) : 0;
  const daysToDue = model.validationDue ? daysBetween(now, model.validationDue) : null;
  const openFindings = model.findings.filter((f) => f.open);
  const openHigh = openFindings.filter((f) => f.severity === 'High').length;
  const fresh = evidenceFreshness(model, now, p);
  const flags = {
    overdue: daysOverdue > 0,
    staleEvidence: !retired && fresh.stale,
    // Evidence is expected once a model is in validation or in use.
    missingEvidence: !retired && !draft && (!model.evidenceUrl || !!model.evidenceIsDraft),
    missingDocumentation: !retired && !model.documentationUrl,
    openHighFindings: !retired && openHigh > 0,
  };
  const gate = evaluateGate(model, undefined, p);
  // Simple, explainable priority score: tier weight x (overdue + evidence + findings).
  const tierWeight = { 'Tier 1': 3, 'Tier 2': 2, 'Tier 3': 1 }[model.tier] || 1;
  const riskScore = retired
    ? 0
    : tierWeight * (Math.min(daysOverdue, 180) / 30 + (flags.missingEvidence ? 3 : 0) + (flags.staleEvidence ? 2 : 0) + openHigh * 3 + (openFindings.length - openHigh));
  return {
    ...model,
    policy: p,
    isAi: isAiModel(model),
    aiRiskClass: model.aiRiskClass || null,
    aiImpactAssessmentUrl: model.aiImpactAssessmentUrl || null,
    daysOverdue,
    daysToDue,
    openFindings: openFindings.length,
    openHighFindings: openHigh,
    flags,
    evidenceAgeDays: fresh.ageDays,
    evidenceMaxAgeDays: fresh.maxAgeDays,
    hasGap: flags.overdue || flags.missingEvidence || flags.staleEvidence || flags.openHighFindings,
    bucket: validationBucket(model, now),
    gate,
    riskScore: Math.round(riskScore * 10) / 10,
  };
}
