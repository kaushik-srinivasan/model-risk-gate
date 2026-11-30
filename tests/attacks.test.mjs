// The attack suite itself, and the gate fixes it led to.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ATTACKS, CONTROL, PEOPLE, buildFixtures, makeSandbox } from '../src/lib/attacks.js';
import { assess, evaluateGate, evidenceProblemOf } from '../src/lib/gate.js';
import { inspectEvidencePage } from '../src/lib/inventory.js';
import { DEFAULT_POLICY } from '../src/lib/policy.js';
import { runOffline, standInSite } from '../scripts/attack-suite.mjs';

const quietly = async (fn) => {
  const { error, log } = console;
  console.error = () => {};
  console.log = () => {};
  try {
    return await fn();
  } finally {
    console.error = error;
    console.log = log;
  }
};

test('the suite has 25 attacks with unique ids, and every one is refused under the shipped policy', async () => {
  assert.equal(ATTACKS.length, 25);
  assert.equal(new Set(ATTACKS.map((a) => a.id)).size, 25);
  const out = await quietly(() => runOffline());
  assert.equal(out.total, 25);
  assert.deepEqual(out.gotThrough, []);
  assert.equal(out.refused, 25);
  // every refusal carries the gate's own reason, and no attack caused a comment or a transition
  for (const r of out.results) {
    assert.ok(r.reason.length > 20, `${r.id} has no reason`);
    assert.deepEqual(r.wrote, [], `${r.id} wrote something`);
  }
});

test('the control proves the suite is not refusing everything: a clean model passes for an independent validator', async () => {
  const out = await quietly(() => runOffline());
  assert.deepEqual(out.control, { passed: true, reason: '' });
});

test('the suite reads the site and never writes to it', async () => {
  const site = standInSite();
  const { runAttackSuite } = await import('../src/lib/attacks.js');
  const { approvalGateIn } = await import('../src/validator.js');
  const { requestApprovalIn } = await import('../src/rovo/actions.js');
  await quietly(() => runAttackSuite(site, { approve: approvalGateIn, request: requestApprovalIn }));
  // the stand-in throws on any write; on top of that, no call ever names a suite work item
  assert.ok(site.calls.length > 0);
  assert.equal(site.calls.filter((c) => c.includes('ATK-')).length, 0);
  assert.equal(site.calls.filter((c) => !c.startsWith('GET ') && !c.endsWith('/search/jql')).length, 0);
  // each distinct site read happens once for the set-up and once inside the sandbox, however many attacks need it
  assert.equal(site.calls.filter((c) => c === 'GET /rest/api/3/field').length, 2);
  assert.ok(site.calls.length < 20, `too many site reads: ${site.calls.length}`);
});

test('the suite reports honestly when the policy in force lets an attack through', async () => {
  const lax = { ...DEFAULT_POLICY, rules: { ...DEFAULT_POLICY.rules, OPEN_HIGH_FINDINGS: 'warn' } };
  const out = await quietly(() => runOffline({ policy: lax }));
  assert.ok(out.refused < 25);
  assert.ok(out.gotThrough.includes('A1'));
  const a1 = out.results.find((r) => r.id === 'A1');
  assert.equal(a1.refused, false);
  assert.match(a1.detail, /Your gate policy sets "Open High-severity finding" to "Warn only"/);
  assert.deepEqual(a1.wrote, ['comment']); // the request went through, so a request comment was written (in the sandbox)
});

test('without a signing key the forged log entry is reported as not detected', async () => {
  const out = await quietly(() => runOffline({ chainKey: null }));
  const b3 = out.results.find((r) => r.id === 'B3');
  assert.equal(b3.refused, false);
  assert.match(b3.reason, /NOT detected \(no signing key is configured/);
});

test('sandbox: suite work items are served from fixtures, their writes stay in memory, and site writes throw', async () => {
  const site = standInSite();
  const fx = buildFixtures(CONTROL, { fields: { tier: 'cf1', modelType: 'cf2', owner: 'cf3', ownerUser: 'cf4', validationDue: 'cf5', lastValidated: 'cf6', evidence: 'cf7', documentation: 'cf8', severity: 'cf9' }, base: 'https://stand-in.example', project: { id: '10000', key: 'MRM' } });
  const sb = makeSandbox(site, fx);
  const issue = await sb.jira('GET', '/rest/api/3/issue/ATK-CONTROL?fields=summary');
  assert.equal(issue.fields.cf4.accountId, PEOPLE.owner.accountId);
  assert.equal(issue.fields.status.name, 'In Validation');
  await sb.jira('POST', '/rest/api/3/issue/ATK-CONTROL/comment', { body: {} });
  await sb.jira('PUT', '/rest/api/3/issue/ATK-CONTROL/properties/mrm.attempts', { entries: [] });
  assert.deepEqual(sb.writes.map((w) => w.kind), ['comment', 'property']);
  assert.deepEqual((await sb.jira('GET', '/rest/api/3/issue/ATK-CONTROL/properties/mrm.attempts')).value, { entries: [] });
  await assert.rejects(() => sb.jira('PUT', '/rest/api/3/issue/MRM-1/properties/mrm.attempts', {}), /never writes to Jira/);
  await assert.rejects(() => sb.jira('POST', '/rest/api/3/issue/MRM-1/transitions', {}), /never writes to Jira/);
  await assert.rejects(() => sb.conf('POST', '/wiki/api/v2/pages', {}), /never writes to Confluence/);
  assert.equal(site.calls.length, 0);
  // the sandbox validators are added to the role the site returns
  const role = await sb.jira('GET', '/rest/api/3/project/MRM/role/10050');
  assert.ok(role.actors.some((a) => a.actorUser.accountId === PEOPLE.validator.accountId));
  assert.ok(!role.actors.some((a) => a.actorUser.accountId === PEOPLE.outsider.accountId));
});

// ---- the four attacks that got through before the fix ------------------------------------------
test('evidence that points back at the model itself is not a validation report', () => {
  const doc = 'https://x.atlassian.net/wiki/spaces/MRM/pages/42/Model+Documentation';
  assert.equal(evidenceProblemOf({ key: 'MRM-5', evidenceUrl: doc, documentationUrl: doc }), 'self-doc');
  assert.equal(evidenceProblemOf({ key: 'MRM-5', evidenceUrl: 'https://x.atlassian.net/wiki/spaces/MRM/pages/42', documentationUrl: doc }), 'self-doc'); // same page, short URL
  assert.equal(evidenceProblemOf({ key: 'MRM-5', evidenceUrl: `${doc}/#top`, documentationUrl: doc }), 'self-doc');
  assert.equal(evidenceProblemOf({ key: 'MRM-5', evidenceUrl: 'https://x.atlassian.net/browse/MRM-5', documentationUrl: doc }), 'self-issue');
  assert.equal(evidenceProblemOf({ key: 'MRM-5', evidenceUrl: 'https://x.atlassian.net/browse/MRM-55', documentationUrl: doc }), null); // another work item
  assert.equal(evidenceProblemOf({ key: 'MRM-5', evidenceUrl: 'https://x.atlassian.net/wiki/spaces/MRM/pages/43/Validation+Report', documentationUrl: doc }), null);
  assert.equal(evidenceProblemOf({ key: 'MRM-5', evidenceUrl: null, documentationUrl: doc }), null);
  const m = (evidenceProblem) => assess({ key: 'MRM-5', name: 'M', tier: 'Tier 2', status: 'In Validation', evidenceUrl: doc, documentationUrl: doc, lastValidated: new Date().toISOString().slice(0, 10), findings: [], evidenceProblem });
  const gate = evaluateGate(m('self-doc'));
  assert.equal(gate.ok, false);
  assert.deepEqual(gate.blockers.map((b) => b.code), ['MISSING_EVIDENCE']);
  assert.match(gate.blockers[0].message, /own documentation page, which is not a validation report/);
  assert.match(evaluateGate(m('unreadable')).blockers[0].message, /could not be opened/);
  assert.equal(evaluateGate(m(null)).ok, true);
});

test('the page behind an evidence link is inspected: agent drafts and dead links are caught, other sites are left alone', async () => {
  const base = 'https://x.atlassian.net';
  const pages = { 1: { title: 'Validation Report', body: { storage: { value: '<p>Signed.</p>' } } }, 2: { title: '[DRAFT] Validation Summary - M', body: { storage: { value: '' } } }, 3: { title: 'Notes', body: { storage: { value: '<p>Drafted by the Model Risk Validation Agent on 2026-11-30</p>' } } } };
  const client = {
    async conf(method, path) {
      const id = /pages\/(\d+)/.exec(path)[1];
      if (id === '5') throw Object.assign(new Error('GET x -> 500: boom'), { status: 500 });
      if (!pages[id]) throw Object.assign(new Error(`GET ${path} -> 404: gone`), { status: 404 });
      return pages[id];
    },
  };
  const url = (id) => `${base}/wiki/spaces/MRM/pages/${id}`;
  assert.deepEqual(await inspectEvidencePage(client, base, url(1)), { agentDraft: false, unreadable: false });
  assert.deepEqual(await inspectEvidencePage(client, base, url(2)), { agentDraft: true, unreadable: false }); // by title
  assert.deepEqual(await inspectEvidencePage(client, base, url(3)), { agentDraft: true, unreadable: false }); // by the agent's banner
  assert.deepEqual(await inspectEvidencePage(client, base, url(4)), { agentDraft: false, unreadable: true }); // 404
  assert.deepEqual(await inspectEvidencePage(client, base, url(5)), { agentDraft: false, unreadable: false }); // an outage is not held against the model
  assert.deepEqual(await inspectEvidencePage(client, base, 'https://other.example/wiki/spaces/A/pages/4'), { agentDraft: false, unreadable: false });
  assert.deepEqual(await inspectEvidencePage(client, base, null), { agentDraft: false, unreadable: false });
});

// ---- documentation screen (public model documentation) -----------------------------------------
test('the documentation screen reports what a document says and what it does not, with the passage', async () => {
  const { DOC_ELEMENTS, describeGaps, inventoryRecordFrom, screenDocument } = await import('../src/lib/docgaps.js');
  const text = 'This model is intended for scoring retail loans. Architecture: gradient boosted trees. Training data: 2015-2020 applications. Limitations: not suitable for SME lending. Accuracy 91% on the test set.';
  const screen = screenDocument(text);
  assert.equal(screen.length, DOC_ELEMENTS.length);
  assert.deepEqual(screen.filter((s) => !s.found).map((s) => s.id), ['monitoring', 'changes', 'validation']);
  assert.match(screen.find((s) => s.id === 'limits').passage, /Limitations: not suitable for SME lending/);
  assert.equal(describeGaps(screen).length, 3);
  assert.match(describeGaps(screen)[2], /^Independent validation \(Section V, Model Validation\): nothing in the document speaks to this\.$/);
  // code blocks are not read as prose, and an empty document has every element missing
  assert.equal(screenDocument('```python\naccuracy = monitor(limitations)\n```').filter((s) => s.found).length, 0);
  // the inventory record claims nothing the document does not give: no validation report, no validation date
  const rec = inventoryRecordFrom({ key: 'PUB-9', name: 'Public model', url: 'https://example.org/card', publisher: 'Someone' }, screen);
  assert.equal(rec.evidenceUrl, null);
  assert.equal(rec.lastValidated, null);
  assert.equal(rec.documentationUrl, 'https://example.org/card');
  const gate = evaluateGate(assess(rec));
  assert.equal(gate.ok, false);
  assert.ok(gate.blockers.some((b) => b.code === 'MISSING_EVIDENCE'));
});
