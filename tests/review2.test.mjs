// Unit tests for the second review's must-fix items. Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { assess, decideApproval, evaluateIndependence, ownerHistory } from '../src/lib/gate.js';
import { approvalCommentLines, buildApprovalRecord } from '../src/lib/approval.js';
import { publishProblem } from '../src/lib/summary.js';
import { resolveFields, siteUrl } from '../src/lib/inventory.js';

const OWNER_FIELD = 'customfield_10099';
const model = (over = {}) => ({
  key: 'MRM-1', name: 'Test model', tier: 'Tier 1', status: 'In Validation', validationDue: '2099-01-01',
  lastValidated: new Date(Date.now() - 100 * 86400000).toISOString().slice(0, 10),
  evidenceUrl: 'https://x.atlassian.net/wiki/spaces/MRM/pages/1/Validation+Report', documentationUrl: 'https://x/2',
  ownerAccountId: 'owner-1', findings: [], ...over,
});
const validator = { accountId: 'val-1', isValidator: true, isApp: false };
const codes = (list) => list.map((b) => b.code);
const h = (created, author, items) => ({ created, author: { accountId: author }, items });
const status = (to) => ({ field: 'status', fieldId: 'status', toString: to });
const owner = (from, to) => ({ field: 'Model Owner (User)', fieldId: OWNER_FIELD, from, to });

// ---- (d) owner loophole ------------------------------------------------------
test('owner history: collects owners and editors since the model entered In Validation', () => {
  const hist = [
    h('2026-01-01T10:00', 'admin', [owner(null, 'old-owner')]), // before the cycle: ignored
    h('2026-02-01T10:00', 'old-owner', [status('In Validation')]),
    h('2026-02-05T10:00', 'owner-1', [owner('owner-1', null)]), // owner clears the field
    h('2026-02-06T10:00', 'friend', [owner(null, 'someone-else')]),
  ];
  const out = ownerHistory(hist, OWNER_FIELD, 'someone-else');
  assert.deepEqual(out.ownersInCycle.sort(), ['owner-1', 'someone-else']);
  assert.deepEqual(out.ownerChangedBy.sort(), ['friend', 'owner-1']);
});

test('owner history: only the latest validation cycle counts, and unsorted input is handled', () => {
  const hist = [
    h('2026-06-01T10:00', 'x', [status('In Validation')]),
    h('2026-03-01T10:00', 'x', [owner('early-owner', 'owner-1')]),
    h('2026-02-01T10:00', 'x', [status('In Validation')]),
    h('2026-04-01T10:00', 'x', [status('Approved')]),
  ];
  assert.deepEqual(ownerHistory(hist, OWNER_FIELD, 'owner-1'), { ownersInCycle: ['owner-1'], ownerChangedBy: [] });
});

test('owner history: a model that never entered In Validation uses its whole history', () => {
  const out = ownerHistory([h('2026-01-01T10:00', 'a', [owner('first', 'second')])], OWNER_FIELD, 'second');
  assert.deepEqual(out.ownersInCycle.sort(), ['first', 'second']);
  assert.deepEqual(ownerHistory([], OWNER_FIELD, null), { ownersInCycle: [], ownerChangedBy: [] });
});

test('clearing the owner field does not let the former owner approve', () => {
  const m = model({ ownerAccountId: null, ownersInCycle: ['owner-1'], ownerChangedBy: ['owner-1'] });
  assert.deepEqual(codes(evaluateIndependence(m, { accountId: 'owner-1', isValidator: true })), ['APPROVER_WAS_OWNER', 'OWNER_CHANGED_BY_APPROVER', 'OWNER_UNKNOWN']);
});

test('reassigning the owner to someone else does not let the former owner approve', () => {
  const m = model({ ownerAccountId: 'colleague', ownersInCycle: ['owner-1', 'colleague'], ownerChangedBy: ['colleague'] });
  assert.deepEqual(codes(evaluateIndependence(m, { accountId: 'owner-1', isValidator: true })), ['APPROVER_WAS_OWNER']);
  // ...and the colleague who edited the field cannot approve either
  assert.deepEqual(codes(evaluateIndependence(m, { accountId: 'colleague', isValidator: true })), ['APPROVER_IS_OWNER', 'OWNER_CHANGED_BY_APPROVER']);
});

test('a validator who merely edited the owner field in this cycle is blocked; an uninvolved validator is not', () => {
  const m = model({ ownersInCycle: ['owner-1'], ownerChangedBy: ['val-1'] });
  assert.deepEqual(codes(evaluateIndependence(m, validator)), ['OWNER_CHANGED_BY_APPROVER']);
  assert.deepEqual(evaluateIndependence(m, { accountId: 'val-2', isValidator: true }), []);
});

// ---- (b) fail closed ---------------------------------------------------------
test('validator decision: non-Model work items pass untouched', () => {
  assert.deepEqual(decideApproval('Task', null, null), { result: true });
});

test('validator decision: a Model that is not in the inventory is BLOCKED', () => {
  const d = decideApproval('Model', null, validator);
  assert.equal(d.result, false);
  assert.match(d.errorMessage, /not in the Model Risk inventory/);
});

test('validator decision: a clean Model with an independent validator passes; blockers are named', () => {
  assert.deepEqual(decideApproval('Model', model(), validator), { result: true });
  const d = decideApproval('Model', model({ evidenceUrl: null }), { accountId: 'owner-1', isValidator: true });
  assert.equal(d.result, false);
  assert.match(d.errorMessage, /MRM-1 cannot be approved/);
  assert.match(d.errorMessage, /no validation evidence/);
  assert.match(d.errorMessage, /model owner/);
});

// ---- (c) write permission ----------------------------------------------------
test('publishing needs edit + comment on the project and edit on the summaries page', () => {
  assert.equal(publishProblem({ canEdit: true, canComment: true, canWritePage: true }), null);
  assert.match(publishProblem({ canEdit: false, canComment: true, canWritePage: true }), /edit and comment/);
  assert.match(publishProblem({ canEdit: true, canComment: false, canWritePage: true }), /edit and comment/);
  assert.match(publishProblem({ canEdit: true, canComment: true, canWritePage: false }), /Validation Summaries/);
  assert.match(publishProblem({}), /edit and comment/); // browse-only user
});

// ---- approval comment is built from the record -------------------------------
test('approval comment reports a pass only when the record shows one', () => {
  const ok = approvalCommentLines(buildApprovalRecord(assess(model()), validator, 'Ana', '2026-12-01T10:00:00Z'));
  assert.match(ok[0], /Gate result: PASS/);
  assert.match(ok[1], /is not the model owner/);
  // Validator removed from the workflow: the owner got through with a High finding open.
  const bad = assess(model({ findings: [{ key: 'MRM-2', summary: 'x', severity: 'High', status: 'Open', open: true }] }));
  const lines = approvalCommentLines(buildApprovalRecord(bad, { accountId: 'owner-1', isValidator: false }, 'Owen', '2026-12-01T10:00:00Z'));
  assert.match(lines[0], /NOT PASSED/);
  assert.match(lines[1], /NOT SATISFIED \(the approver is the model owner\)/);
  assert.match(lines[2], /MRM-2 \(High\)/);
});

test('approval record treats a former owner in this cycle as the owner', () => {
  const m = assess(model({ ownerAccountId: null, ownersInCycle: ['val-1'] }));
  assert.equal(buildApprovalRecord(m, validator, 'Ana', 'now').independence.isModelOwner, true);
});

// ---- (a) no tenant state in module scope -------------------------------------
test('field ids and site URL are cached per client (per invocation), never across clients', async () => {
  const mk = (site, id) => ({
    calls: 0,
    async jira(method, path) {
      this.calls += 1;
      if (path.endsWith('/serverInfo')) return { baseUrl: `https://${site}.atlassian.net` };
      return ['Model Tier', 'Model Type', 'Model Owner', 'Model Owner (User)', 'Validation Due', 'Last Validated', 'Validation Evidence', 'Model Documentation', 'Finding Severity']
        .map((name, i) => ({ custom: true, name, id: `customfield_${id + i}` }));
    },
  });
  const a = mk('site-a', 100);
  const b = mk('site-b', 500);
  assert.equal(await siteUrl(a), 'https://site-a.atlassian.net');
  assert.equal(await siteUrl(b), 'https://site-b.atlassian.net');
  assert.equal((await resolveFields(a)).tier, 'customfield_100');
  assert.equal((await resolveFields(b)).tier, 'customfield_500');
  assert.equal((await resolveFields(a)).tier, 'customfield_100'); // still site A's ids
  const before = a.calls;
  await resolveFields(a);
  await siteUrl(a);
  assert.equal(a.calls, before); // cached within the same client
});

// ---- the control reads the work item directly, never from the search index ----
test('loadModelDirect builds the model from issue GETs and refuses foreign projects', async () => {
  const { loadModelDirect } = await import('../src/lib/inventory.js');
  const names = ['Model Tier', 'Model Type', 'Model Owner', 'Model Owner (User)', 'Validation Due', 'Last Validated', 'Validation Evidence', 'Model Documentation', 'Finding Severity'];
  const fields = names.map((name, i) => ({ custom: true, name, id: `customfield_${i}` }));
  const issue = (projectId) => ({
    key: 'MRM-50', id: '50',
    fields: {
      summary: 'Fresh model', issuetype: { name: 'Model' }, project: { id: projectId }, status: { name: 'In Validation', statusCategory: { key: 'indeterminate' } },
      customfield_0: { value: 'Tier 1' }, customfield_3: { accountId: 'owner-1', displayName: 'Owen' }, customfield_6: 'https://x.atlassian.net/wiki/spaces/MRM/pages/7/Report',
      customfield_5: '2026-06-01', issuelinks: [{ type: { name: 'Model Finding' }, outwardIssue: { key: 'MRM-51' } }],
    },
    properties: {},
  });
  const mk = (projectId, searchCalls) => ({
    keys: async () => ({ projectKey: 'MRM', spaceKey: 'MRM' }),
    async jira(method, path) {
      if (path.endsWith('/serverInfo')) return { baseUrl: 'https://x.atlassian.net' };
      if (path === '/rest/api/3/field') return fields;
      if (path === '/rest/api/3/project/MRM') return { id: '10000', key: 'MRM' };
      if (path.includes('/properties/model-risk-app')) return { value: {} };
      if (path.startsWith('/rest/api/3/issue/MRM-50/changelog')) return { values: [], isLast: true };
      if (path.startsWith('/rest/api/3/issue/MRM-50')) return issue(projectId);
      if (path.startsWith('/rest/api/3/issue/MRM-51')) return { fields: { summary: 'Big problem', status: { name: 'Open', statusCategory: { key: 'new' } }, customfield_8: { value: 'High' } } };
      if (path === '/rest/api/3/search/jql') { searchCalls.n += 1; return { issues: [] }; } // the index does not know the new issue yet
      throw new Error(`unexpected ${path}`);
    },
  });
  const calls = { n: 0 };
  const m = await loadModelDirect(mk('10000', calls), 'MRM-50');
  assert.equal(m.key, 'MRM-50');
  assert.equal(m.ownerAccountId, 'owner-1');
  assert.deepEqual(m.findings.map((f) => [f.key, f.severity, f.open]), [['MRM-51', 'High', true]]);
  assert.equal(m.gate.ok, false); // open High finding found although search returned nothing
  assert.deepEqual(m.ownersInCycle, ['owner-1']);
  assert.equal(await loadModelDirect(mk('99999', calls), 'MRM-50'), null); // a Model in some other project
});

test('runtime modules keep no mutable module-level state (tenant isolation)', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const files = ['src/index.js', 'src/validator.js', 'src/approval-record.js', 'src/rovo/actions.js', ...readdirSync('src/lib').map((f) => `src/lib/${f}`)];
  for (const f of files) {
    const top = readFileSync(f, 'utf8').split('\n').filter((l) => /^(let|var) /.test(l));
    assert.deepEqual(top, [], `${f} declares module-level mutable state`);
  }
});

test('setup keys are taken from the client of the invocation', async () => {
  const { runSetupStep } = await import('../src/lib/setup.js');
  const seen = [];
  const mk = (key) => ({
    keys: async () => ({ projectKey: key, spaceKey: key }),
    async conf(method, path) { seen.push(path); return { results: [{ id: '1', homepageId: '2', name: 'x' }] }; },
    async jira() { return {}; },
  });
  await Promise.all([runSetupStep(mk('AAA'), 'confluence').catch(() => {}), runSetupStep(mk('BBB'), 'confluence').catch(() => {})]);
  assert.ok(seen.some((p) => p.includes('keys=AAA')) && seen.some((p) => p.includes('keys=BBB')));
});
