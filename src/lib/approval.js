// Pure builder for the approval record (kept free of Forge imports so it is unit-testable).
import { evaluateGate } from './gate.js';

// Someone can be in dozens of teams: sentences name the first few and count the rest (the record keeps them all).
export const fewTeams = (names, max = 3) => (names.length > max ? `${names.length} teams` : names.join(', '));

/** Snapshot of who approved a model, when, and what the gate saw at that moment. */
export function buildApprovalRecord(model, actor, name, at, teamContext) {
  const gate = evaluateGate(model, actor);
  return {
    approvedBy: { accountId: actor.accountId, displayName: name },
    at,
    gate: { ok: gate.ok, warnings: gate.warnings.map((w) => w.message) },
    independence: {
      inValidatorsRole: !!actor.isValidator,
      isModelOwner: (!!model.ownerAccountId && model.ownerAccountId === actor.accountId) || (model.ownersInCycle || []).includes(actor.accountId),
    },
    evidenceUrl: model.evidenceUrl,
    evidenceAgeDays: model.evidenceAgeDays ?? null,
    evidenceMaxAgeDays: model.evidenceMaxAgeDays ?? null,
    openFindingsAtApproval: model.findings.filter((f) => f.open).map((f) => ({ key: f.key, severity: f.severity })),
    tier: model.tier,
    policyVersion: model.policy ? model.policy.version : 0,
    // Team context from Teamwork Graph at approval time (null when it could not be read).
    teams: teamContext ? { status: teamContext.status, approver: teamContext.approverTeams, owner: teamContext.ownerTeams, shared: teamContext.shared } : null,
    ai: model.isAi ? { riskClass: model.aiRiskClass || null, impactAssessmentUrl: model.aiImpactAssessmentUrl || null } : null,
  };
}

/**
 * Pure: what the request-approval tool does with a gate result. The tool never approves: when the
 * gate passes for the requester it asks for an approval-request comment; when the gate refuses,
 * or the requester may not comment, NOTHING is written and the refusal is returned.
 * `x` is explainGate(model, gate).
 */
export function decideApprovalRequest(model, gate, x, { canComment, requesterName, note, status }) {
  const base = { key: model.key, url: model.url, name: model.name, tier: model.tier, status: status || model.status };
  if ((status || model.status) !== 'In Validation') {
    return { ...base, requested: false, refused: true, written: false, reason: `${model.key} is "${status || model.status}", and approval can only be requested for a model that is In Validation.`, blockers: [], sources: [] };
  }
  if (!gate.ok) {
    return { ...base, requested: false, refused: true, written: false, reason: x.plainEnglish, blockers: gate.blockers.map((b) => b.message), warnings: gate.warnings.map((w) => w.message), sources: x.sources };
  }
  if (!canComment) {
    return { ...base, requested: false, refused: true, written: false, reason: 'You do not have permission to comment on this work item, so the request was not recorded.', blockers: [], sources: [] };
  }
  const clean = String(note || '').replace(/\s+/g, ' ').trim().slice(0, 240);
  return {
    ...base,
    requested: true,
    refused: false,
    warnings: gate.warnings.map((w) => w.message),
    comment: [
      `Approval requested by ${requesterName} through the Model Risk Gate tools.`,
      `Gate result for the requester at this moment: PASS${gate.warnings.length ? `, with ${gate.warnings.length} warning(s): ${gate.warnings.map((w) => w.message).join('; ')}` : ''}.`,
      ...(clean ? [`Note: ${clean}`] : []),
      'This is a request only. The model is not approved until an independent validator uses the Approve transition, where the gate is checked again.',
    ],
  };
}

/**
 * Pure: the sentences of the audit comment, built ONLY from the record. If the record shows a
 * failed gate or a non-independent approver (possible only if the validator was removed from
 * the workflow), the comment says so instead of claiming a pass.
 */
export function approvalCommentLines(record) {
  const ind = record.independence || {};
  const independent = !!ind.inValidatorsRole && !ind.isModelOwner;
  const lines = [];
  lines.push(
    record.gate && record.gate.ok
      ? `Gate result: PASS. No open High-severity findings; validation evidence attached (validated ${record.evidenceAgeDays ?? '?'} days ago, policy maximum ${record.evidenceMaxAgeDays ?? '?'} for ${record.tier}).`
      : 'Gate result: NOT PASSED. This approval did not satisfy the Model Risk gate: the gate was not attached to the workflow transition or was bypassed. Escalate to model risk management.'
  );
  lines.push(
    independent
      ? 'Independence: the approver holds the Model Validators role and is not the model owner.'
      : `Independence: NOT SATISFIED (${ind.isModelOwner ? 'the approver is the model owner' : 'the approver is not in the Model Validators role'}).`
  );
  const t = record.teams;
  if (t && t.status === 'independent') lines.push(`Team independence (Teamwork Graph): no shared team (approver in ${t.approver.length} team${t.approver.length === 1 ? '' : 's'}, owner in ${t.owner.length}; owner's: ${fewTeams(t.owner)}).`);
  else if (t && t.status === 'shared') lines.push(`Team independence (Teamwork Graph): NOT INDEPENDENT. Approver and owner are both in ${t.shared.join(', ')}.`);
  else if (t && t.status === 'no-teams') lines.push('Team independence (Teamwork Graph): no Atlassian team on record for the approver or the owner.');
  if (record.ai) lines.push(`AI governance: risk class ${record.ai.riskClass || 'not set'}; impact assessment ${record.ai.impactAssessmentUrl ? 'linked' : 'not linked'}.`);
  if (record.priorAttempts && record.priorAttempts.total) lines.push(`Attempts before this approval: ${record.priorAttempts.text}${record.priorAttempts.requested ? `; ${record.priorAttempts.requested} approval request(s) recorded` : ''}.`);
  const open = record.openFindingsAtApproval || [];
  lines.push(open.length ? `Open findings accepted at approval: ${open.map((f) => `${f.key} (${f.severity})`).join(', ')}.` : 'No findings were open at approval.');
  const warnings = (record.gate && record.gate.warnings) || [];
  if (warnings.length) lines.push(`Warnings on record: ${warnings.join('; ')}.`);
  return lines;
}
