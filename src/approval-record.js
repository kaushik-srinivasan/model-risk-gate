// Approval record. Fires on every Jira issue update; when a Model has just moved to
// "Approved" it stores WHO approved, WHEN, and WHAT the gate saw at that moment as an issue
// property, and posts the same facts as a comment. The comment is built from the record, so
// if someone removed the gate from the workflow the record says "NOT PASSED" instead of
// pretending.
import { makeForgeClient } from './lib/forge-client.js';
import { APPROVAL_PROPERTY, ISSUE_TYPES, STATUSES } from './lib/config.js';
import { displayName, getActor, isConfigured, loadModelDirect } from './lib/inventory.js';
import { today } from './lib/gate.js';
import { approvalCommentLines, buildApprovalRecord } from './lib/approval.js';
import { withTeamContext } from './lib/teamgraph.js';
import { makeAttempt, recordAttempt, summariseAttempts } from './lib/attempts.js';

const text = (t, marks) => ({ type: 'text', text: t, ...(marks ? { marks } : {}) });

export async function onIssueUpdated(event) {
  const client = makeForgeClient();
  try {
    const toApproved = (event.changelog?.items || []).some((i) => i.field === 'status' && i.toString === STATUSES.approved.name);
    if (!toApproved) return;
    const type = event.issue?.fields?.issuetype?.name;
    if (type && type !== ISSUE_TYPES.model.name) return;
    if (!(await isConfigured(client))) return;
    const model = await loadModelDirect(client, event.issue.key);
    if (!model) return;
    const accountId = event.atlassianId;
    const [actor, name] = await Promise.all([getActor(client, accountId), displayName(client, accountId)]);
    // The trigger has no user session: use the snapshot the validator or the panel stored moments ago.
    const ctx = await withTeamContext(client, model, actor, { live: false });
    const record = buildApprovalRecord(ctx.model, ctx.actor, name, new Date().toISOString(), ctx.teamContext);
    // What was tried before this approval, since the previous one (refusals from people and agents).
    record.priorAttempts = summariseAttempts(model.attempts, model.approval && model.approval.at);
    await recordAttempt(client, model.key, makeAttempt({ at: record.at, accountId, displayName: name, surface: 'jira-workflow', outcome: 'approved', gate: { blockers: [] }, policyVersion: record.policyVersion }));
    await client.jira('PUT', `/rest/api/3/issue/${model.key}/properties/${APPROVAL_PROPERTY}`, record);

    const first = [text('Approval record', [{ type: 'strong' }]), text(` (${today()}): approved by `), { type: 'mention', attrs: { id: accountId, text: `@${name}` } }, text('.')];
    const evidence = model.evidenceUrl ? [[text('Evidence: '), text('validation report', [{ type: 'link', attrs: { href: model.evidenceUrl } }]), text('.')]] : [];
    const lines = [first, ...approvalCommentLines(record).map((l) => [text(l)]), ...evidence];
    await client.jira('POST', `/rest/api/3/issue/${model.key}/comment`, {
      body: { type: 'doc', version: 1, content: lines.map((content) => ({ type: 'paragraph', content })) },
    });
  } catch (e) {
    console.error('approval record failed', e);
  }
}
