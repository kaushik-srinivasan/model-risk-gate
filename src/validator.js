// Jira workflow validator on the "Approve" transition of a Model.
// Blocks while the approval gate (src/lib/gate.js) reports blockers, including the
// independence rule. It FAILS CLOSED: on any error, and for any Model work item that the
// app cannot find in its inventory (wrong project, stale configuration).
import { makeForgeClient } from './lib/forge-client.js';
import { getActor, loadModelDirect } from './lib/inventory.js';
import { decideApproval } from './lib/gate.js';
import { withTeamContext } from './lib/teamgraph.js';
import { evaluateGate, explainGate } from './lib/gate.js';
import { makeAttempt, recordAttempt } from './lib/attempts.js';
import { displayName } from './lib/inventory.js';

export const approvalGate = (args) => approvalGateIn(makeForgeClient(), args);

/** The validator itself, against the given client (Forge in production, the sandbox in the attack suite). */
export async function approvalGateIn(client, args) {
  try {
    // "Is this a Model?" is decided from the work item itself, never from our own inventory query.
    const issue = await client.jira('GET', `/rest/api/3/issue/${args.issue.id || args.issue.key}?fields=issuetype`);
    const type = issue.fields.issuetype.name;
    if (type !== 'Model') return decideApproval(type, null, null);
    // Read the model from the issue API, not from search: search lags behind recent edits.
    const model = await loadModelDirect(client, issue.key);
    const actor = await getActor(client, args?.user?.accountId);
    if (!model) return decideApproval(type, model, actor);
    // Team context from Teamwork Graph, read as the approver; falls back to the stored snapshot.
    const ctx = await withTeamContext(client, model, actor, { as: actor.accountId });
    if (ctx.teamContext) console.log(`team context for ${model.key}: ${ctx.teamContext.status}, approver via ${ctx.teamContext.source.approver}, owner via ${ctx.teamContext.source.owner}`);
    const decision = decideApproval(type, ctx.model, ctx.actor);
    if (!decision.result && !ctx.actor.isApp) { // only setup's seeding replay is not logged; agent attempts are
      // Jira keeps no history of a transition that did not happen, so the app does.
      const gate = evaluateGate(ctx.model, ctx.actor);
      await recordAttempt(client, model.key, makeAttempt({ at: new Date().toISOString(), accountId: ctx.actor.accountId, displayName: ctx.actor.accountId ? await displayName(client, ctx.actor.accountId) : 'Unidentified', surface: 'jira-workflow', outcome: 'refused', gate, x: explainGate(ctx.model, gate), policyVersion: ctx.model.policy && ctx.model.policy.version }));
    }
    return decision;
  } catch (e) {
    console.error('approval gate failed', e);
    return { result: false, errorMessage: 'Model Risk gate could not verify this model (app error). The approval was blocked to be safe - please retry.' };
  }
}
