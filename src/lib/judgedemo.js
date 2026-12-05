// Self-resetting judge path. A reviewer's success path is "Start revalidation, then Approve" on a demo model. After one
// reviewer approves it, the next would find it already Approved. Work items labelled JUDGE_DEMO_LABEL are put back
// In Validation (the workflow's own "Start revalidation" transition; never an approval) once they have been Approved
// for RESET_AFTER_MINUTES. Runs hourly (scheduledTrigger) and on demand from the setup page. Only labelled demo models
// are touched; the approval record and attempt log stay as history.
import { APPROVAL_PROPERTY, ISSUE_TYPES, TRANSITIONS } from './config.js';
import { resolveFields } from './inventory.js';

export const JUDGE_DEMO_LABEL = 'judge-demo';
export const RESET_AFTER_MINUTES = 30;

/** Pure: should this demo work item be reset now? `approvedAt` = the approval record's time (or null). */
export function needsReset({ status, labels, approvedAt }, nowMs = Date.now()) {
  if (status !== 'Approved' || !(labels || []).includes(JUDGE_DEMO_LABEL)) return false;
  if (!approvedAt) return true;
  const age = nowMs - Date.parse(approvedAt);
  return Number.isFinite(age) && age >= RESET_AFTER_MINUTES * 60000;
}

/** Resets every labelled demo model that has been Approved long enough. Returns the keys reset. */
export async function resetJudgeDemo(client, { nowMs = Date.now(), force = false, only = null } = {}) {
  const { projectKey } = await client.keys();
  await resolveFields(client);
  const res = await client.jira('POST', '/rest/api/3/search/jql', {
    jql: `project = "${projectKey}" AND issuetype = "${ISSUE_TYPES.model.name}" AND labels = "${JUDGE_DEMO_LABEL}" AND status = "Approved"`,
    fields: ['status', 'labels'],
    properties: [APPROVAL_PROPERTY],
    maxResults: 20,
  });
  const done = [];
  for (const i of (res.issues || []).filter((x) => !only || x.key === only)) {
    const approvedAt = (i.properties && i.properties[APPROVAL_PROPERTY] && i.properties[APPROVAL_PROPERTY].at) || null;
    if (!force && !needsReset({ status: i.fields.status.name, labels: i.fields.labels, approvedAt }, nowMs)) continue;
    // Search lags behind edits: the model may already be back In Validation (reset by the panel button). Re-read, and
    // never let one model's failure stop the others.
    try {
      const tr = await client.jira('GET', `/rest/api/3/issue/${i.key}/transitions`);
      const t = (tr.transitions || []).find((x) => x.name === TRANSITIONS.revalidate);
      if (!t) continue;
      await client.jira('POST', `/rest/api/3/issue/${i.key}/transitions`, { transition: { id: t.id } });
      done.push(i.key);
    } catch (e) {
      console.error('judge demo reset skipped', i.key, e.message);
    }
  }
  return done;
}
