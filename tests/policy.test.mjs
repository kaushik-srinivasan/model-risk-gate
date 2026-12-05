// Unit tests for the rules added after the judge review: independence, draft evidence,
// recommendation normalisation, approval record, key validation. Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { assess, evaluateGate, evaluateIndependence } from '../src/lib/gate.js';
import { buildSummaryBody, normaliseRecommendation } from '../src/lib/summary.js';
import { buildApprovalRecord } from '../src/lib/approval.js';
import { normaliseKeys } from '../src/lib/setup.js';

const finding = (key, severity, open = true) => ({ key, summary: `${severity} finding`, severity, status: open ? 'Open' : 'Closed', open });
const model = (over = {}) => ({
  key: 'MRM-1',
  name: 'Test model',
  tier: 'Tier 1',
  status: 'In Validation',
  validationDue: '2099-01-01',
  lastValidated: new Date(Date.now() - 100 * 86400000).toISOString().slice(0, 10),
  evidenceUrl: 'https://x.atlassian.net/wiki/spaces/MRM/pages/1/Validation+Report',
  documentationUrl: 'https://x.atlassian.net/wiki/spaces/MRM/pages/2',
  ownerAccountId: 'owner-1',
  findings: [],
  ...over,
});
const codes = (list) => list.map((b) => b.code);
const validator = { accountId: 'val-1', isValidator: true, isApp: false };

// ---- independence ----------------------------------------------------------
test('an independent validator passes the independence rule', () => {
  assert.deepEqual(evaluateIndependence(model(), validator), []);
  assert.equal(evaluateGate(model(), validator).ok, true);
});

test('the model owner cannot approve, even when they hold the validators role', () => {
  const g = evaluateGate(model(), { accountId: 'owner-1', isValidator: true, isApp: false });
  assert.equal(g.ok, false);
  assert.deepEqual(codes(g.blockers), ['APPROVER_IS_OWNER']);
  assert.match(g.blockers[0].message, /model owner/);
});

test('someone outside the Model Validators role cannot approve', () => {
  const g = evaluateGate(model(), { accountId: 'dev-9', isValidator: false, isApp: false });
  assert.deepEqual(codes(g.blockers), ['NOT_A_VALIDATOR']);
  assert.match(g.blockers[0].message, /Model Validators/);
});

test('an owner outside the role gets both independence blockers', () => {
  assert.deepEqual(codes(evaluateIndependence(model(), { accountId: 'owner-1', isValidator: false })), ['APPROVER_IS_OWNER', 'NOT_A_VALIDATOR']);
});

test('an unidentified approver is blocked (fail closed)', () => {
  assert.deepEqual(codes(evaluateIndependence(model(), { accountId: null, isValidator: false })), ['UNKNOWN_APPROVER']);
  assert.deepEqual(codes(evaluateIndependence(model(), null)), ['UNKNOWN_APPROVER']);
  assert.equal(evaluateGate(model(), null).ok, false);
});

test('a model with no owner user fails closed for Tiers 1-2 and warns for Tier 3', () => {
  assert.deepEqual(codes(evaluateIndependence(model({ tier: 'Tier 1', ownerAccountId: null }), validator)), ['OWNER_UNKNOWN']);
  assert.equal(evaluateGate(model({ tier: 'Tier 2', ownerAccountId: null }), validator).ok, false);
  const t3 = evaluateGate(model({ tier: 'Tier 3', ownerAccountId: null }), validator);
  assert.equal(t3.ok, true);
  assert.ok(t3.warnings.some((w) => w.code === 'OWNER_UNKNOWN'));
  assert.equal(evaluateGate(model({ tier: 'Unrated', ownerAccountId: null }), validator).ok, false);
});

test('the app identity (demo seeding) is exempt from independence but not from the rest of the gate', () => {
  const app = { accountId: 'app-1', isValidator: false, isApp: true };
  assert.equal(evaluateGate(model(), app).ok, true);
  assert.deepEqual(codes(evaluateGate(model({ findings: [finding('MRM-2', 'High')] }), app).blockers), ['OPEN_HIGH_FINDINGS']);
});

test('independence blockers add to, and never replace, the other blockers', () => {
  const g = evaluateGate(model({ evidenceUrl: null, findings: [finding('MRM-2', 'High')] }), { accountId: 'owner-1', isValidator: true });
  assert.deepEqual(codes(g.blockers), ['OPEN_HIGH_FINDINGS', 'MISSING_EVIDENCE', 'APPROVER_IS_OWNER']);
});

test('without an actor the gate reports model-level blockers only (dashboard / agent view)', () => {
  assert.equal(evaluateGate(model()).ok, true);
});

// ---- agent drafts are not evidence -----------------------------------------
test('an agent draft in the evidence field blocks approval and counts as missing evidence', () => {
  const m = model({ evidenceIsDraft: true });
  const g = evaluateGate(m, validator);
  assert.deepEqual(codes(g.blockers), ['EVIDENCE_IS_DRAFT']);
  const a = assess(m);
  assert.equal(a.flags.missingEvidence, true);
  assert.equal(a.flags.staleEvidence, false);
  assert.equal(a.hasGap, true);
});

// ---- recommendation normalisation ------------------------------------------
test('recommendation: plain approvals, including text containing "nothing" or "noted"', () => {
  for (const r of ['Approve', 'approve', 'Approved', 'Approve - nothing outstanding', 'Approve. Findings noted and closed.', 'Recommended for approval'])
    assert.equal(normaliseRecommendation(r), 'Approve', r);
});

test('recommendation: conditional approvals', () => {
  for (const r of ['Approve with conditions', 'Conditional approval', 'Approve, subject to conditions below'])
    assert.equal(normaliseRecommendation(r), 'Approve with conditions', r);
});

test('recommendation: negations in any common phrasing', () => {
  for (const r of ['Do not approve', 'do NOT approve', 'Not approved', "Don't approve", 'Cannot be approved', 'Not recommended for approval', 'Approval not recommended', 'Approval is withheld', 'Reject', 'Rejected pending remediation', 'Decline'])
    assert.equal(normaliseRecommendation(r), 'Do not approve', r);
});

test('recommendation: anything unclear or empty is treated as "Do not approve"', () => {
  for (const r of ['', null, undefined, 'See assessment', 'Looks fine to me']) assert.equal(normaliseRecommendation(r), 'Do not approve', String(r));
});

test('summary page: a favourable recommendation is overridden when the gate is blocked', () => {
  const blocked = assess(model({ findings: [finding('MRM-2', 'High')] }));
  const out = buildSummaryBody(blocked, { recommendation: 'Approve - nothing outstanding', executiveSummary: 'x', assessment: 'y' }, 'https://x.atlassian.net', { displayName: 'Ana Validator' });
  assert.equal(out.recommendation, 'Do not approve');
  assert.equal(out.overridden, true);
  assert.match(out.body, /requested and confirmed by Ana Validator/);
  const clean = buildSummaryBody(assess(model()), { recommendation: 'Approve - nothing outstanding', executiveSummary: 'x', assessment: 'y' }, 'https://x.atlassian.net');
  assert.equal(clean.recommendation, 'Approve');
  assert.equal(clean.overridden, false);
});

test('summary page escapes agent text (no markup injection into Confluence)', () => {
  const out = buildSummaryBody(assess(model()), { recommendation: 'Approve', executiveSummary: '<script>alert(1)</script>', assessment: 'a & b' }, 'https://x.atlassian.net');
  assert.ok(!out.body.includes('<script>'));
  assert.ok(out.body.includes('&lt;script&gt;'));
});

// ---- approval record -------------------------------------------------------
test('approval record captures approver, gate result, evidence age and open findings', () => {
  const m = assess(model({ findings: [finding('MRM-3', 'Medium'), finding('MRM-4', 'Low', false)] }));
  const rec = buildApprovalRecord(m, validator, 'Ana Validator', '2026-12-01T10:00:00.000Z');
  assert.deepEqual(rec.approvedBy, { accountId: 'val-1', displayName: 'Ana Validator' });
  assert.equal(rec.at, '2026-12-01T10:00:00.000Z');
  assert.equal(rec.gate.ok, true);
  assert.equal(rec.gate.warnings.length, 1);
  assert.deepEqual(rec.independence, { inValidatorsRole: true, isModelOwner: false });
  assert.equal(rec.evidenceAgeDays, 100);
  assert.equal(rec.evidenceMaxAgeDays, 365);
  assert.deepEqual(rec.openFindingsAtApproval, [{ key: 'MRM-3', severity: 'Medium' }]);
});

// ---- setup keys ------------------------------------------------------------
test('setup keys: defaults, upper-casing and validation', () => {
  assert.deepEqual(normaliseKeys(undefined), { projectKey: 'MRM', spaceKey: 'MRM' });
  assert.deepEqual(normaliseKeys({ projectKey: ' risk ', spaceKey: 'mrisk2' }), { projectKey: 'RISK', spaceKey: 'MRISK2' });
  for (const bad of ['A', '1ABC', 'TOO-LONG', 'ABCDEFGHIJK', 'AB CD']) assert.throws(() => normaliseKeys({ projectKey: bad }), /not a valid key/, bad);
});
