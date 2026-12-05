// Unit tests for explainable gate decisions and the regulator pack. Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { assess, decideApproval, evaluateGate, explainGate, WHY } from '../src/lib/gate.js';
import { buildPackBody, packCounts } from '../src/lib/pack.js';
import { changesSince } from '../src/lib/changes.js';

const SITE = 'https://x.atlassian.net';
const finding = (key, severity, open = true) => ({ key, url: `${SITE}/browse/${key}`, created: '2026-10-01T09:00:00.000+0000', summary: `${severity} finding about extrapolation`, severity, status: open ? 'Open' : 'Closed', open });
const model = (over = {}) => ({
  key: 'MRM-1',
  url: `${SITE}/browse/MRM-1`,
  name: 'Test model',
  tier: 'Tier 1',
  modelType: 'Pricing',
  owner: 'Owner One',
  ownerAccountId: 'owner-1',
  status: 'In Validation',
  validationDue: '2099-01-01',
  lastValidated: new Date(Date.now() - 100 * 86400000).toISOString().slice(0, 10),
  evidenceUrl: `${SITE}/wiki/spaces/MRM/pages/1`,
  documentationUrl: `${SITE}/wiki/spaces/MRM/pages/2`,
  findings: [],
  ...over,
});
const validator = { accountId: 'v1', isValidator: true };

test('every gate code has a plain-English reason', () => {
  const m = model({ evidenceUrl: null, documentationUrl: null, findings: [finding('MRM-2', 'High'), finding('MRM-3', 'Medium')] });
  const gate = evaluateGate(m, { accountId: 'x', isValidator: false });
  for (const item of [...gate.blockers, ...gate.warnings]) assert.ok(WHY[item.code], `no reason for ${item.code}`);
});

test('a blocked model is explained in one sentence and cites the finding that blocks it', () => {
  const m = model({ findings: [finding('MRM-2', 'High'), finding('MRM-4', 'High', false)] });
  const x = explainGate(m, evaluateGate(m, validator));
  assert.equal(x.decision, 'blocked');
  assert.match(x.plainEnglish, /^MRM-1 cannot be approved because .*High-severity finding/);
  assert.deepEqual(x.sources.map((s) => s.url), [`${SITE}/browse/MRM-2`]); // the closed finding is not cited
  assert.match(x.sources[0].label, /^MRM-2 /);
});

test('sources are only ever URLs that came from the model record', () => {
  const m = model({ evidenceUrl: null, findings: [finding('MRM-2', 'High')] });
  const x = explainGate(m, evaluateGate(m, { accountId: 'o1', isValidator: false }));
  const allowed = new Set([m.url, m.evidenceUrl, ...m.findings.map((f) => f.url)]);
  for (const s of x.items.flatMap((i) => i.sources)) assert.ok(allowed.has(s.url), `unexpected source ${s.url}`);
});

test('the owner refusal explains independence and points at the owner field', () => {
  const m = model({ ownerAccountId: 'v1' });
  const d = decideApproval('Model', m, validator);
  assert.equal(d.result, false);
  assert.match(d.errorMessage, /Why: effective challenge needs an approver who is independent/);
  assert.match(d.errorMessage, /See the Model Owner field and history of MRM-1\.$/);
});

test('the workflow refusal names the finding, the reason and the source', () => {
  const m = model({ findings: [finding('MRM-2', 'High')] });
  const d = decideApproval('Model', m, validator);
  assert.match(d.errorMessage, /MRM-1 cannot be approved - 1 open High-severity finding \(MRM-2\)\./);
  assert.match(d.errorMessage, /Why: an unresolved High-severity finding is a known material weakness/);
  assert.match(d.errorMessage, /See MRM-2\.$/);
  // The reasons come first and fit the flag's first lines; the details follow.
  assert.ok(d.errorMessage.split(' Details - ')[0].length <= 180, 'the reasons are too long for the first lines of the Jira flag');
  assert.ok(d.errorMessage.length <= 220, `refusal is ${d.errorMessage.length} chars, too long for the Jira flag`);
});

test('a passing model is explained as passing, with warnings counted', () => {
  const clean = model();
  assert.match(explainGate(clean, evaluateGate(clean, validator)).plainEnglish, /passes every gate check/);
  const warned = model({ findings: [finding('MRM-3', 'Medium')] });
  const x = explainGate(warned, evaluateGate(warned, validator));
  assert.equal(x.decision, 'pass');
  assert.match(x.plainEnglish, /1 warning to note/);
});

const inventory = () =>
  [
    model({ findings: [finding('MRM-2', 'High'), finding('MRM-3', 'Medium')] }),
    model({
      key: 'MRM-15',
      url: `${SITE}/browse/MRM-15`,
      name: 'Approved <model>',
      tier: 'Tier 2',
      status: 'Approved',
      approval: { approvedBy: { displayName: 'Val Idator' }, at: '2026-11-29T17:04:00.000Z', independence: { inValidatorsRole: true, isModelOwner: false }, evidenceAgeDays: 340, evidenceMaxAgeDays: 548, openFindingsAtApproval: [] },
    }),
    model({ key: 'MRM-20', url: `${SITE}/browse/MRM-20`, name: 'Old approval', tier: 'Tier 3', status: 'Approved', evidenceUrl: null }),
  ].map((m) => assess(m));

test('pack counts are counts of records, and lookups is their sum', () => {
  const models = inventory();
  const c = packCounts(models, { 'MRM-15': {} });
  assert.deepEqual(c, { models: 3, findings: 2, linkedPages: 2, approvalRecords: 1, changeHistories: 1, lookups: 9 });
});

test('the regulator pack carries the timestamp, every model, findings, the approval record and what changed', () => {
  const models = inventory();
  const changes = {
    'MRM-15': changesSince('2026-11-29T17:04:00.000Z', {
      histories: [],
      findings: [{ key: 'MRM-33', severity: 'Medium', created: '2026-11-30T09:00:00.000+0000', open: true }],
      pages: [],
    }),
  };
  const body = buildPackBody({ models, changes, generatedAt: '2026-11-30T10:15:42.000Z', requestedBy: { displayName: 'Head of MRM' }, elapsedSeconds: 3.21 });
  assert.match(body, /Generated 2026-11-30 10:15 UTC/);
  assert.match(body, /at the request of Head of MRM/);
  for (const key of ['MRM-1', 'MRM-15', 'MRM-20', 'MRM-2', 'MRM-3']) assert.ok(body.includes(`${SITE}/browse/${key}`), `${key} missing`);
  assert.match(body, /Val Idator/);
  assert.match(body, /2026-11-29 17:04/);
  assert.match(body, /340 days \(limit 548\)/);
  assert.match(body, /MRM-33/); // the finding raised after approval
  assert.match(body, /Revalidate/);
  assert.match(body, /MRM-1 cannot be approved because/);
  assert.match(body, /1 approved model\(s\) have no approval record/);
  assert.match(body, /in 3\.2 seconds \(measured for this run\)/);
  assert.ok(!body.includes('<model>'), 'names must be escaped');
});

test('the pack never claims hours saved', () => {
  const body = buildPackBody({ models: inventory(), changes: {}, generatedAt: '2026-11-30T10:15:42.000Z' });
  assert.ok(!/hours? saved|minutes? saved|%/.test(body));
});
