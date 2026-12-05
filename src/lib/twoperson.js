// "Try the two-person rule with one account": on a new site there is one person, so the seeded Tier 2 demo model is
// owned by the app's own account, a labelled stand-in for the model developer. A reviewer can take the developer's
// place (become the owner), press Approve and see the real workflow validator refuse them; hand it back and see that
// having owned it earlier in this validation cycle still blocks them; then start a new cycle (Return to developer,
// Submit for validation) to be an independent validator again. Only work items labelled TWO_PERSON_LABEL are touched,
// only while In Validation or Draft, and every change is an ordinary Jira edit or transition in the work item's history.
import { TRANSITIONS } from './config.js';
import { resolveFields } from './inventory.js';

export const TWO_PERSON_LABEL = 'two-person-demo';
export const TWO_PERSON_ACTIONS = ['take', 'giveBack', 'newCycle'];

const transitionNamed = async (client, key, name) => {
  const tr = await client.jira('GET', `/rest/api/3/issue/${key}/transitions`);
  const t = (tr.transitions || []).find((x) => x.name === name);
  if (!t) throw new Error(`"${name}" is not available on ${key} right now`);
  await client.jira('POST', `/rest/api/3/issue/${key}/transitions`, { transition: { id: t.id } });
};

/** Runs one demo action for `accountId` on `key`. Returns a short sentence saying what changed. */
export async function twoPersonAction(client, key, action, accountId) {
  if (!TWO_PERSON_ACTIONS.includes(action)) throw new Error('unknown action');
  const f = await resolveFields(client);
  const issue = await client.jira('GET', `/rest/api/3/issue/${key}?fields=labels,status,${f.ownerUser}`);
  if (!(issue.fields.labels || []).includes(TWO_PERSON_LABEL)) throw new Error('This is not the two-person demo model.');
  const status = issue.fields.status.name;
  const stand = await client.appAccountId();
  if (action === 'take') {
    if (status !== 'In Validation') throw new Error('The demo works while the model is In Validation.');
    await client.jira('PUT', `/rest/api/3/issue/${key}`, { fields: { [f.ownerUser]: { accountId } } });
    return 'You are now the model owner (the developer). Press Approve: the gate refuses you.';
  }
  if (action === 'giveBack') {
    await client.jira('PUT', `/rest/api/3/issue/${key}`, { fields: { [f.ownerUser]: { accountId: stand } } });
    return 'The stand-in owns it again. You owned it earlier in this validation cycle, so the gate still refuses you until a new cycle starts.';
  }
  // newCycle: owner back to the stand-in, then the workflow's own Return to developer + Submit for validation.
  await client.jira('PUT', `/rest/api/3/issue/${key}`, { fields: { [f.ownerUser]: { accountId: stand } } });
  if (status === 'In Validation') await transitionNamed(client, key, TRANSITIONS.sendBack);
  await transitionNamed(client, key, TRANSITIONS.submit);
  return 'A new validation cycle has started with the stand-in as owner: you are an independent validator again.';
}
