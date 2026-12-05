// Unit tests for the policy module. Run with: npm test  (node --test, no dependencies)
import test from 'node:test';
import assert from 'node:assert/strict';
import { assess, daysBetween, evaluateGate, evidenceFreshness, validationBucket } from '../src/lib/gate.js';
import { summarize } from '../src/lib/inventory.js';

const NOW = '2026-12-01';
const ago = (d) => new Date(Date.parse(NOW) - d * 86400000).toISOString().slice(0, 10);
const finding = (key, severity, open = true) => ({ key, summary: `${severity} finding`, severity, status: open ? 'Open' : 'Closed', open });
const model = (over = {}) => ({
  key: 'MRM-1',
  name: 'Test model',
  tier: 'Tier 1',
  status: 'In Validation',
  validationDue: ago(-60), // due in 60 days
  lastValidated: ago(100),
  evidenceUrl: 'https://x.atlassian.net/wiki/spaces/MRM/pages/1',
  documentationUrl: 'https://x.atlassian.net/wiki/spaces/MRM/pages/2',
  findings: [],
  ...over,
});
const codes = (list) => list.map((b) => b.code);

test('clean model with no findings passes the gate with no warnings', () => {
  const g = evaluateGate(model());
  assert.equal(g.ok, true);
  assert.deepEqual(g.blockers, []);
  assert.deepEqual(g.warnings, []);
});

test('one open High finding blocks and names the finding', () => {
  const g = evaluateGate(model({ findings: [finding('MRM-2', 'High')] }));
  assert.equal(g.ok, false);
  assert.deepEqual(codes(g.blockers), ['OPEN_HIGH_FINDINGS']);
  assert.match(g.blockers[0].message, /1 open High-severity finding \(MRM-2\)/);
});

test('multiple open High findings are all listed in one blocker', () => {
  const g = evaluateGate(model({ findings: [finding('MRM-2', 'High'), finding('MRM-3', 'High'), finding('MRM-4', 'High', false)] }));
  assert.equal(g.blockers.length, 1);
  assert.deepEqual(g.blockers[0].findings, ['MRM-2', 'MRM-3']);
  assert.match(g.blockers[0].message, /2 open High-severity findings/);
});

test('closed High findings do not block', () => {
  assert.equal(evaluateGate(model({ findings: [finding('MRM-2', 'High', false)] })).ok, true);
});

test('open Medium and Low findings warn but do not block', () => {
  const g = evaluateGate(model({ findings: [finding('MRM-2', 'Medium'), finding('MRM-3', 'Low')] }));
  assert.equal(g.ok, true);
  assert.deepEqual(codes(g.warnings), ['OPEN_MEDIUM_FINDINGS']);
});

test('missing evidence blocks; missing documentation only warns', () => {
  const g = evaluateGate(model({ evidenceUrl: null, documentationUrl: null }));
  assert.deepEqual(codes(g.blockers), ['MISSING_EVIDENCE']);
  assert.deepEqual(codes(g.warnings), ['MISSING_DOCUMENTATION']);
});

test('High finding and missing evidence produce two blockers', () => {
  const g = evaluateGate(model({ evidenceUrl: null, findings: [finding('MRM-2', 'High')] }));
  assert.deepEqual(codes(g.blockers), ['OPEN_HIGH_FINDINGS', 'MISSING_EVIDENCE']);
});

test('freshness windows: Tier 1 365, Tier 2 548, Tier 3 730 days, boundary inclusive', () => {
  for (const [tier, max] of [['Tier 1', 365], ['Tier 2', 548], ['Tier 3', 730]]) {
    assert.equal(evidenceFreshness(model({ tier, lastValidated: ago(max) }), NOW).stale, false, `${tier} at limit`);
    const over = evidenceFreshness(model({ tier, lastValidated: ago(max + 1) }), NOW);
    assert.equal(over.stale, true, `${tier} one day over`);
    assert.equal(over.maxAgeDays, max);
    assert.equal(over.ageDays, max + 1);
  }
});

test('a Tier 3 model validated 500 days ago is fresh, the same age on Tier 1 is stale', () => {
  assert.equal(assess(model({ tier: 'Tier 3', lastValidated: ago(500) }), NOW).flags.staleEvidence, false);
  assert.equal(assess(model({ tier: 'Tier 1', lastValidated: ago(500) }), NOW).flags.staleEvidence, true);
});

test('unknown tier falls back to the Tier 3 window', () => {
  assert.equal(evidenceFreshness(model({ tier: 'Unrated', lastValidated: ago(700) }), NOW).maxAgeDays, 730);
});

test('missing evidence is never also reported as stale', () => {
  const m = assess(model({ evidenceUrl: null, lastValidated: ago(900) }), NOW);
  assert.equal(m.flags.missingEvidence, true);
  assert.equal(m.flags.staleEvidence, false);
  assert.equal(m.evidenceAgeDays, null);
});

test('evidence with no validation date is stale', () => {
  const f = evidenceFreshness(model({ lastValidated: null }), NOW);
  assert.equal(f.stale, true);
  assert.equal(f.ageDays, null);
});

test('stale evidence blocks Tier 1 (fail closed) and is a warning for Tiers 2-3', () => {
  // evaluateGate uses the real clock, so use a date that is stale on any run date.
  const t1 = evaluateGate(model({ tier: 'Tier 1', lastValidated: '2020-01-01' }));
  assert.equal(t1.ok, false);
  assert.deepEqual(codes(t1.blockers), ['STALE_EVIDENCE']);
  const g = evaluateGate(model({ tier: 'Tier 2', lastValidated: '2020-01-01' }));
  assert.equal(g.ok, true);
  assert.deepEqual(codes(g.warnings), ['STALE_EVIDENCE']);
});

test('overdue days and heatmap buckets', () => {
  const b = (dueAgo) => validationBucket(model({ validationDue: ago(dueAgo) }), NOW);
  assert.equal(b(91), 'overdue90');
  assert.equal(b(90), 'overdue');
  assert.equal(b(1), 'overdue');
  assert.equal(b(0), 'dueSoon'); // due today is not overdue yet
  assert.equal(b(-30), 'dueSoon');
  assert.equal(b(-31), 'current');
  assert.equal(validationBucket(model({ validationDue: null }), NOW), 'unscheduled');
  assert.equal(assess(model({ validationDue: ago(45) }), NOW).daysOverdue, 45);
  assert.equal(daysBetween('2026-01-01', '2026-01-31'), 30);
});

test('draft models are not flagged for missing evidence, but the gate still requires it', () => {
  const m = assess(model({ status: 'Draft', evidenceUrl: null }), NOW);
  assert.equal(m.flags.missingEvidence, false);
  assert.equal(m.hasGap, false);
  assert.equal(m.gate.ok, false);
});

test('retired models carry no flags, no score and their own bucket', () => {
  const m = assess(model({ status: 'Retired', validationDue: ago(400), evidenceUrl: null, lastValidated: ago(900), findings: [finding('MRM-2', 'High')] }), NOW);
  assert.equal(m.bucket, 'retired');
  assert.equal(m.daysOverdue, 0);
  assert.equal(m.hasGap, false);
  assert.equal(m.riskScore, 0);
});

test('priority score is tier weighted and grows with each gap', () => {
  const gaps = { validationDue: ago(60), findings: [finding('MRM-2', 'High')] };
  const t1 = assess(model({ tier: 'Tier 1', ...gaps }), NOW).riskScore;
  const t3 = assess(model({ tier: 'Tier 3', ...gaps }), NOW).riskScore;
  assert.equal(t1, 15); // 3 x (60/30 + 3)
  assert.equal(t3, 5);
  assert.equal(assess(model(), NOW).riskScore, 0);
  assert.ok(assess(model({ tier: 'Tier 1', ...gaps, evidenceUrl: null }), NOW).riskScore > t1);
});

test('overdue contribution to the score is capped at 180 days', () => {
  const a = assess(model({ validationDue: ago(180) }), NOW).riskScore;
  const b = assess(model({ validationDue: ago(900) }), NOW).riskScore;
  assert.equal(a, b);
});

test('summarize counts gaps and excludes retired models from totals', () => {
  const models = [
    assess(model({ key: 'MRM-1' }), NOW),
    assess(model({ key: 'MRM-2', findings: [finding('MRM-9', 'High')] }), NOW),
    assess(model({ key: 'MRM-3', tier: 'Tier 3', status: 'Approved', evidenceUrl: null, validationDue: ago(10) }), NOW),
    assess(model({ key: 'MRM-4', status: 'Approved', lastValidated: ago(400) }), NOW),
    assess(model({ key: 'MRM-5', status: 'Retired' }), NOW),
  ];
  const s = summarize(models);
  assert.equal(s.total, 4);
  assert.equal(s.retired, 1);
  assert.equal(s.overdue, 1);
  assert.equal(s.missingEvidence, 1);
  assert.equal(s.staleEvidence, 1);
  assert.equal(s.openHigh, 1);
  assert.equal(s.ready, 1);
  assert.equal(s.blocked, 1);
  assert.equal(s.tier1AtRisk, 2);
  const cellTotal = s.heatmap.flatMap((r) => r.cells).reduce((n, c) => n + c.count, 0);
  assert.equal(cellTotal, 4);
});
