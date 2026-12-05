// The gate reads the report's NUMBERS: Key results stated, in range for the tier, consistent, and about this work item.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_RESULT_MINIMUMS, checkResults, describeResultProblems, extractFacts, keyResultsHtml, parseMetric, parseThreshold } from '../src/lib/report-facts.js';
import { DEFAULT_POLICY, levelFor, normalisePolicy, policySentences, policyTable } from '../src/lib/policy.js';
import { assess, evaluateGate } from '../src/lib/gate.js';
import { frameworksFor } from '../src/lib/frameworks.js';
import { keyResultsFor } from '../src/lib/setup.js';
import { MODELS } from '../src/lib/seed-data.js';

const NOW = Date.parse('2026-11-30T12:00:00Z');
const MODEL = { key: 'MRM-15', name: 'Swaption SABR Calibrator v2', tier: 'Tier 2', lastValidated: '2026-10-31' };
const base = { model: 'Swaption SABR Calibrator v2', tier: 'Tier 2', validationDate: '2026-10-31', from: '2025-10-01', to: '2026-09-30', sample: '2,940', metric: 'Accuracy ratio 0.61', threshold: '>= 0.55', result: 'Pass' };
const report = (over = {}) => `<h2>Scope</h2><p>Full scope.</p>${keyResultsHtml({ ...base, ...over })}<h2>Conceptual soundness</h2><p>Reviewed.</p>`;
const check = (over, model = MODEL) => checkResults(report(over), model, DEFAULT_RESULT_MINIMUMS, NOW);

test('the Key results block is read from a table or from "Label: value" lines, and only from that section', () => {
  const f = extractFacts(report());
  assert.equal(f.found, true);
  assert.equal(f.model, 'Swaption SABR Calibrator v2');
  assert.equal(f.period, '2025-10-01 to 2026-09-30');
  assert.equal(f.threshold, '>= 0.55'); // &gt; in the page is read back as >
  const lines = extractFacts('<h3>Quantitative results</h3><p><strong>Sample size:</strong> 400</p><ul><li>Result: Pass</li></ul><h2>Next</h2><p>Model: something else</p>');
  assert.deepEqual([lines.sample, lines.result, lines.model], ['400', 'Pass', undefined]);
  assert.deepEqual(extractFacts('<h2>Results</h2><p>Sample size: 400</p>'), { found: false });
});

test('thresholds and metrics parse the forms validators write', () => {
  assert.deepEqual(parseThreshold('>= 0.55'), { op: '>=', value: 0.55 });
  assert.deepEqual(parseThreshold('≤ 4 exceptions'), { op: '<=', value: 4 });
  assert.deepEqual(parseThreshold('at least 90%'), { op: '>=', value: 90 });
  assert.deepEqual(parseThreshold('no more than 0.5 bp'), { op: '<=', value: 0.5 });
  assert.equal(parseThreshold('0.55'), null); // a number without a direction is not a threshold
  assert.deepEqual(parseMetric('VaR exceptions at 99% 3'), { name: 'VaR exceptions at 99%', value: 3, unit: '', threshold: null });
  assert.deepEqual(parseMetric('Exposure back-test pass rate 94%'), { name: 'Exposure back-test pass rate', value: 94, unit: '%', threshold: null });
  assert.deepEqual(parseMetric('Gini 0.61 (threshold >= 0.55)').threshold, { op: '>=', value: 0.55 });
  assert.equal(parseMetric('not computed'), null);
});

test('a consistent report about this work item passes', () => {
  const r = check();
  assert.deepEqual(r.problems, []);
  assert.equal(r.ok, true);
  assert.equal(describeResultProblems(r), null);
  assert.equal(r.facts.threshold, '>= 0.55'); // the panel shows the text as written
  assert.deepEqual(r.facts.thresholdParsed, { op: '>=', value: 0.55 });
  assert.equal(check({ model: 'MRM-15' }).ok, true); // named by key
  assert.equal(check({ tier: 'Tier 1' }).ok, true); // validated to a stricter tier is fine
  assert.equal(check({ metric: 'Gini 0.61 (threshold >= 0.55)', threshold: '' }).ok, true); // threshold inline
});

test('a report about another model, or validated to a lower tier, is refused by name', () => {
  assert.deepEqual(check({ model: 'MRM-12 CVA Monte Carlo Exposure Engine' }).problems, ['it is the report for MRM-12, not MRM-15']);
  assert.deepEqual(check({ model: 'CVA Monte Carlo Exposure Engine' }).problems, ['it is the report for "CVA Monte Carlo Exposure Engine", not "Swaption SABR Calibrator v2"']);
  assert.match(check({ tier: 'Tier 3' }).problems[0], /validated the model as Tier 3, but Jira rates it Tier 2/);
});

test('dates must match Jira, not lie in the future, and the back-test must finish before the validation', () => {
  assert.match(check({ validationDate: '2026-06-01' }).problems.join(), /does not match the Last Validated field in Jira \(2026-10-31\)/);
  assert.equal(check({ validationDate: '2026-11-20' }).ok, true); // within a month of the Jira date
  assert.match(check({ validationDate: '2027-01-05' }, { ...MODEL, lastValidated: null }).problems.join(), /2027-01-05 is in the future/);
  assert.match(check({ validationDate: 'last autumn' }).problems.join(), /is not a date/);
  assert.match(check({ to: '2026-11-15', from: '2025-11-01' }).problems.join(), /ends on 2026-11-15, after the validation date 2026-10-31/);
  assert.match(check({ from: '2026-09-30', to: '2025-10-01' }).problems.join(), /ends \(2025-10-01\) before it starts \(2026-09-30\)/);
  assert.match(check({ from: 'Q3', to: '' }).problems.join(), /does not give a start and end date/);
});

test('the back-test length and sample size are held to the tier minimums', () => {
  assert.deepEqual(check({ from: '2026-04-01', to: '2026-09-30' }).problems, ['the back-test period 2026-04-01 to 2026-09-30 covers 6 months; Tier 2 needs at least 12']);
  assert.deepEqual(check({ sample: '60' }).problems, ['the sample size is 60; Tier 2 needs at least 250']);
  assert.match(check({ sample: 'about a year' }).problems.join(), /is not a number/);
  // Tier 3 asks for less
  assert.equal(check({ tier: 'Tier 3', from: '2026-04-01', to: '2026-09-30', sample: '120' }, { ...MODEL, tier: 'Tier 3' }).ok, true);
  // an unrated model is held to Tier 1
  assert.match(check({ sample: '200' }, { ...MODEL, tier: 'Unrated' }).problems.join(), /Tier 1 needs at least 250/);
});

test('the stated result must agree with the metric and its own threshold', () => {
  assert.deepEqual(check({ metric: 'Accuracy ratio 0.48' }).problems, ['the report says "Pass", but Accuracy ratio 0.48 is below its own threshold of 0.55']);
  assert.deepEqual(check({ metric: 'VaR exceptions at 99% 6', threshold: '<= 4' }).problems, ['the report says "Pass", but VaR exceptions at 99% 6 is above its own threshold of 4']);
  assert.deepEqual(check({ result: 'Fail', metric: 'Accuracy ratio 0.48' }).problems, ['the report\'s own result is "Fail"']);
  assert.match(check({ result: 'Looks fine' }).problems.join(), /neither Pass nor Fail/);
  assert.match(check({ threshold: 'agreed with the owner' }).problems.join(), /has no comparison/);
  assert.match(check({ metric: 'not computed' }).problems.join(), /has no value/);
  assert.deepEqual(check({ metric: 'Mean absolute error 14%', threshold: '<= 10%' }).problems, ['the report says "Pass", but Mean absolute error 14% is above its own threshold of 10%']);
});

test('missing facts and a missing Key results section are named', () => {
  const r = check({ sample: '', result: '' });
  assert.equal(r.problems[0], 'its Key results do not state the sample size, result');
  const none = checkResults('<h2>Conceptual soundness</h2><p>Reviewed.</p>', MODEL, DEFAULT_RESULT_MINIMUMS, NOW);
  assert.equal(none.found, false);
  assert.match(describeResultProblems(none), /^the validation report's key results do not hold up: it has no Key results section/);
  assert.equal(describeResultProblems(null), null);
  assert.equal(describeResultProblems({ checked: false }), null);
});

test('the gate refuses on the numbers under the shipped policy, and the rule follows its level', () => {
  const bad = check({ metric: 'Accuracy ratio 0.48' });
  const m = (over) => assess({ key: 'MRM-15', name: MODEL.name, tier: 'Tier 2', status: 'In Validation', statusCategory: 'indeterminate', evidenceUrl: 'https://x/wiki/p/1', documentationUrl: 'https://x/wiki/p/2', lastValidated: new Date().toISOString().slice(0, 10), findings: [], reportResults: bad, ...over });
  const g = evaluateGate(m());
  assert.deepEqual(g.blockers.map((b) => b.code), ['REPORT_RESULTS']);
  assert.match(g.blockers[0].message, /key results do not hold up: the report says "Pass", but Accuracy ratio 0\.48/);
  assert.equal(evaluateGate(m({ reportResults: check() })).ok, true);
  const withRule = (level) => normalisePolicy({ ...DEFAULT_POLICY, rules: { ...DEFAULT_POLICY.rules, REPORT_RESULTS: level } });
  assert.equal(evaluateGate(m(), undefined, withRule('warn')).ok, true);
  assert.match(evaluateGate(m(), undefined, withRule('warn')).warnings.find((w) => w.code === 'REPORT_RESULTS').message, /^Validation report: /);
  assert.equal(levelFor(withRule('block-tier1'), 'REPORT_RESULTS', 'Tier 2'), 'warn');
  assert.equal(evaluateGate(m(), undefined, withRule('off')).warnings.some((w) => w.code === 'REPORT_RESULTS'), false);
  // an agent draft is reported as a draft, not as a numbers problem
  assert.deepEqual(evaluateGate(m({ evidenceIsDraft: true })).blockers.map((b) => b.code), ['EVIDENCE_IS_DRAFT']);
});

test('the policy carries the tier minimums as data, repairs bad values and states them', () => {
  assert.deepEqual(DEFAULT_POLICY.resultMinimums['Tier 1'], { periodMonths: 12, sample: 250 });
  assert.equal(DEFAULT_POLICY.rules.REPORT_RESULTS, 'block');
  const old = normalisePolicy({ version: 6, rules: {} }); // saved before this rule existed
  assert.equal(old.rules.REPORT_RESULTS, 'block');
  assert.deepEqual(old.resultMinimums['Tier 3'], { periodMonths: 6, sample: 100 });
  assert.deepEqual(normalisePolicy({ resultMinimums: { 'Tier 2': { periodMonths: 24, sample: 'x' } } }).resultMinimums['Tier 2'], { periodMonths: 24, sample: 250 });
  assert.ok(policySentences(DEFAULT_POLICY).some((x) => /at least 12 months on 250 observations \(Tier 1\)/.test(x)));
  assert.ok(policyTable(DEFAULT_POLICY).find((r) => r.code === 'REPORT_RESULTS'));
  assert.match(frameworksFor('REPORT_RESULTS').sr117 || JSON.stringify(frameworksFor('REPORT_RESULTS')), /Outcomes Analysis/);
});

test('every seeded report passes the numbers check except the one model seeded to show the refusal', () => {
  const now = Date.now();
  const checked = MODELS.filter((m) => m.evidence).map((m) => {
    const lastValidated = new Date(now - (m.validatedAgo || 30) * 86400000).toISOString().slice(0, 10);
    return { m, r: checkResults(keyResultsFor(m), { key: 'MRM-1', name: m.name, tier: m.tier, lastValidated }, DEFAULT_RESULT_MINIMUMS, now) };
  });
  assert.ok(checked.length >= 15);
  const failing = checked.filter((x) => !x.r.ok);
  assert.deepEqual(failing.map((x) => x.m.name), ['Credit Underwriting Gradient Boosting Model']);
  assert.deepEqual(failing[0].r.problems, ['the report says "Pass", but Out-of-time Gini 0.61 is below its own threshold of 0.62']);
});
