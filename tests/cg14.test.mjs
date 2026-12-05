import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blockedSentence } from '../src/lib/panel-copy.js';
import { assess, isHistoricalReplay, validationBucket } from '../src/lib/gate.js';

const YOU = 'You own this model, so you cannot approve it';
test('panel verdict count equals the Fail rows shown (2 for everyone + 1 about you = 3)', () => {
  const rows = [{ level: 'block', label: 'High finding' }, { level: null, label: 'ok' }, { level: 'block', label: YOU }, { level: 'block', label: 'stale' }, { level: 'warn', label: 'w' }];
  const s = blockedSentence(rows, YOU);
  assert.match(s, /^3 Fail rows below: 2 must be fixed before anyone can approve it, and 1 is about you/);
});
test('panel verdict without a personal Fail row counts every Fail row', () => {
  assert.equal(blockedSentence([{ level: 'block', label: 'a' }], YOU), 'Not yet: the 1 Fail row below must be fixed before anyone can approve it.');
});
test('a public-record replay has no current due date (never thousands of days overdue)', () => {
  const m = { key: 'MRM-42', tier: 'Tier 1', status: 'In Validation', labels: ['public-record-replay'], validationDue: '2013-01-30', lastValidated: '2012-01-30', findings: [], evidenceUrl: 'x' };
  assert.equal(isHistoricalReplay(m), true);
  const a = assess(m, '2026-12-04');
  assert.equal(a.daysOverdue, 0);
  assert.equal(a.flags.overdue, false);
  assert.equal(a.daysToDue, null);
  assert.equal(validationBucket(m, '2026-12-04'), 'unscheduled');
  const live = assess({ ...m, labels: [] }, '2026-12-04');
  assert.ok(live.daysOverdue > 5000);
});

import { needsResume, pendingSteps, withStep, STALE_MS } from '../src/lib/setup-progress.js';
test('setup resume: pending steps, staleness and failure handling', () => {
  const t0 = Date.parse('2026-12-04T18:00:00Z');
  const p = { queued: ['jira', 'workflow', 'models:1'], steps: { jira: { state: 'done' } }, startedAt: new Date(t0).toISOString(), lastActivityAt: new Date(t0).toISOString(), running: true };
  assert.deepEqual(pendingSteps(p), ['workflow', 'models:1']);
  assert.equal(needsResume(p, t0 + 10000), false, 'fresh activity: someone is driving it');
  assert.equal(needsResume(p, t0 + STALE_MS + 1000), true, 'abandoned: resume');
  const q = withStep(p, 'workflow', { state: 'done' }, new Date(t0 + 5000).toISOString());
  assert.deepEqual(pendingSteps(q), ['models:1']);
  const r = withStep(q, 'models:1', { state: 'done' });
  assert.equal(r.running, false);
  assert.equal(needsResume(r, t0 + 10 * STALE_MS), false, 'finished: nothing to resume');
  const f = withStep(p, 'workflow', { state: 'failed', detail: 'x' });
  assert.equal(needsResume(f, t0 + 10 * STALE_MS), false, 'a failed step is shown, never retried silently');
  assert.equal(needsResume(null), false);
});

import { twoPersonAction, TWO_PERSON_LABEL } from '../src/lib/twoperson.js';
import { FIELDS } from '../src/lib/config.js';
function fakeJira({ labels = [TWO_PERSON_LABEL], status = 'In Validation' } = {}) {
  const calls = [];
  const fieldList = Object.entries(FIELDS).map(([k, d], i) => ({ id: `customfield_${100 + i}`, name: d.name, custom: true, logical: k }));
  const ownerId = fieldList.find((x) => x.logical === 'ownerUser').id;
  const st = { status };
  const client = {
    cache: {},
    appAccountId: async () => 'app-1',
    jira: async (method, path, body) => {
      calls.push([method, path, body]);
      if (path === '/rest/api/3/field') return fieldList;
      if (method === 'GET' && path.includes('/transitions')) return { transitions: st.status === 'In Validation' ? [{ id: '31', name: 'Return to developer' }, { id: '21', name: 'Approve' }] : [{ id: '11', name: 'Submit for validation' }] };
      if (method === 'POST' && path.includes('/transitions')) { st.status = body.transition.id === '31' ? 'Draft' : 'In Validation'; return {}; }
      if (method === 'GET') return { fields: { labels, status: { name: st.status } } };
      return {};
    },
  };
  return { client, calls, ownerId, st };
}
test('two-person demo: take makes the viewer the owner; newCycle hands back and restarts the cycle', async () => {
  const { client, calls, ownerId, st } = fakeJira();
  await twoPersonAction(client, 'MRM-18', 'take', 'me-1');
  assert.deepEqual(calls.find((c) => c[0] === 'PUT')[2], { fields: { [ownerId]: { accountId: 'me-1' } } });
  await twoPersonAction(client, 'MRM-18', 'newCycle', 'me-1');
  const puts = calls.filter((c) => c[0] === 'PUT');
  assert.deepEqual(puts[puts.length - 1][2], { fields: { [ownerId]: { accountId: 'app-1' } } });
  assert.equal(st.status, 'In Validation');
  assert.equal(calls.filter((c) => c[0] === 'POST' && c[1].includes('/transitions')).length, 2);
});
test('two-person demo never touches an unlabelled (real) model', async () => {
  const { client, calls } = fakeJira({ labels: [] });
  await assert.rejects(twoPersonAction(client, 'MRM-1', 'take', 'me-1'), /not the two-person demo/);
  assert.equal(calls.filter((c) => c[0] !== 'GET').length, 0);
});

import { shortReason } from '../src/lib/gate.js';
test('the Jira refusal leads with short reasons (about four flag lines), details after', () => {
  assert.equal(shortReason('validation evidence is stale: last validated 377 days ago, policy maximum for Tier 1 is 365 days'), 'evidence is stale (validated 377 days ago; Tier 1 limit 365 days)');
  assert.equal(shortReason('the approver is the model owner'), 'the approver is the model owner');
});
