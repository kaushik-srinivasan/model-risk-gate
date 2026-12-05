// The gate reads the validation report: required sections present and written, per tier, set by policy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MIN_SECTION_CHARS, REPORT_ELEMENTS, REPORT_ELEMENT_IDS, describeReportGaps, isWritten, reportSections, screenReport } from '../src/lib/report-screen.js';
import { DEFAULT_POLICY, describePolicyChange, levelFor, normalisePolicy, policyProblems, policySentences, policyTable, requiredReportElementsFor } from '../src/lib/policy.js';
import { assess, decideApproval, evaluateGate, explainGate } from '../src/lib/gate.js';
import { reportSectionsFor } from '../src/lib/setup.js';
import { keyResultsHtml } from '../src/lib/report-facts.js';
import { MODELS } from '../src/lib/seed-data.js';

const P = (t) => `<p>${t}</p>`;
const LONG = 'The validator reviewed this area in full and recorded the results in the working papers.';
const full = ['Conceptual soundness', 'Data quality', 'Outcomes analysis and back-testing', 'Ongoing monitoring', 'Limitations and assumptions'].map((h) => `<h2>${h}</h2>${P(LONG)}`).join('');

test('report sections are split at headings and the text under each is plain text', () => {
  const s = reportSections(`<p>intro</p><h2>Scope</h2><p>Full <strong>scope</strong> &amp; more.</p><h3>Data quality</h3><ul><li>one</li><li>two</li></ul><h2>Empty</h2>`);
  assert.deepEqual(s, [{ heading: 'Scope', text: 'Full scope & more.' }, { heading: 'Data quality', text: 'one two' }, { heading: 'Empty', text: '' }]);
  assert.deepEqual(reportSections(''), []);
  assert.deepEqual(reportSections(null), []);
});

test('a section counts as written only with real text: placeholders and stubs do not count', () => {
  assert.equal(isWritten(LONG), true);
  for (const stub of ['', 'TBD', 'N/A', 'to be completed', 'TBD. To be confirmed.', 'See above', 'x'.repeat(MIN_SECTION_CHARS - 1)]) assert.equal(isWritten(stub), false, stub);
  assert.equal(isWritten('x'.repeat(MIN_SECTION_CHARS)), true);
});

test('a complete report passes the screen; a missing or empty section is named', () => {
  const ok = screenReport(full);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.elements.map((e) => e.state), ['present', 'present', 'present', 'present', 'present']);
  assert.equal(describeReportGaps(ok, 'Tier 1'), null);
  // one section removed, one left as a stub
  const thin = full.replace(`<h2>Ongoing monitoring</h2>${P(LONG)}`, '').replace(`<h2>Data quality</h2>${P(LONG)}`, '<h2>Data quality</h2><p>TBD</p>');
  const bad = screenReport(thin);
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.missing, ['Ongoing monitoring']);
  assert.deepEqual(bad.empty, ['Data quality']);
  assert.equal(describeReportGaps(bad, 'Tier 1'), 'the validation report does not cover what the policy requires for Tier 1: no section on Ongoing monitoring; an empty section on Data quality');
  // mentioning the words in a paragraph is not a section
  assert.deepEqual(screenReport('<h2>Scope</h2><p>Covers conceptual soundness, data quality, outcomes analysis, ongoing monitoring and limitations.</p>').missing.length, 5);
  // only the required elements are looked for
  assert.equal(screenReport(thin, ['conceptual', 'limitations']).ok, true);
  assert.equal(screenReport(thin, []).ok, true);
  // headings are matched whatever their level or wording variant
  const variants = `<h1>1. Review of the methodology</h1>${P(LONG)}<h3>Input data</h3>${P(LONG)}<h4>Backtesting results</h4>${P(LONG)}<h2>Monitoring</h2>${P(LONG)}<h2>Key assumptions</h2>${P(LONG)}`;
  assert.equal(screenReport(variants).ok, true);
  // a report that cannot be read is said to be unreadable, not called complete
  assert.match(describeReportGaps({ checked: false }, 'Tier 1'), /not a Confluence page on this site/);
  assert.equal(describeReportGaps(null, 'Tier 1'), null);
});

test('the policy says which sections each tier needs, and more material tiers need more by default', () => {
  assert.deepEqual(requiredReportElementsFor(DEFAULT_POLICY, 'Tier 1'), REPORT_ELEMENT_IDS);
  assert.deepEqual(requiredReportElementsFor(DEFAULT_POLICY, 'Tier 2'), ['conceptual', 'outcomes', 'limitations']);
  assert.deepEqual(requiredReportElementsFor(DEFAULT_POLICY, 'Tier 3'), ['conceptual', 'limitations']);
  assert.deepEqual(requiredReportElementsFor(DEFAULT_POLICY, 'Unrated'), REPORT_ELEMENT_IDS); // an unrated model is held to Tier 1
  assert.equal(DEFAULT_POLICY.rules.INCOMPLETE_REPORT, 'block');
  // a policy saved before this rule existed gets the shipped rule and lists
  const old = normalisePolicy({ version: 6, rules: { OPEN_HIGH_FINDINGS: 'block' }, evidenceMaxAgeDays: { 'Tier 1': 365, 'Tier 2': 548, 'Tier 3': 730 } });
  assert.equal(old.rules.INCOMPLETE_REPORT, 'block');
  assert.deepEqual(old.requiredReportElements['Tier 2'], ['conceptual', 'outcomes', 'limitations']);
  // an admin's lists are kept, in canonical order, with unknown ids dropped; an empty list is allowed
  const mine = normalisePolicy({ requiredReportElements: { 'Tier 1': ['limitations', 'conceptual', 'nonsense'], 'Tier 2': [], 'Tier 3': ['monitoring'] } });
  assert.deepEqual(mine.requiredReportElements, { 'Tier 1': ['conceptual', 'limitations'], 'Tier 2': [], 'Tier 3': ['monitoring'] });
  const ages = { 'Tier 1': 365, 'Tier 2': 548, 'Tier 3': 730 };
  assert.deepEqual(policyProblems({ evidenceMaxAgeDays: ages, requiredReportElements: { 'Tier 1': ['conceptual', 'made-up'] } }), ['Unknown report section "made-up" for Tier 1.']);
  assert.deepEqual(policyProblems({ evidenceMaxAgeDays: ages, requiredReportElements: { 'Tier 1': 'all' } }), ['Required report sections for Tier 1 must be a list.']);
  assert.deepEqual(policyProblems({ evidenceMaxAgeDays: ages }), []);
  assert.deepEqual(describePolicyChange(DEFAULT_POLICY, { ...DEFAULT_POLICY, requiredReportElements: { ...DEFAULT_POLICY.requiredReportElements, 'Tier 3': ['conceptual', 'monitoring', 'limitations'] } }), ['Tier 3 required report sections: Conceptual soundness, Limitations and assumptions -> Conceptual soundness, Ongoing monitoring, Limitations and assumptions']);
  assert.ok(policySentences(DEFAULT_POLICY).some((s) => /must have a written section on: conceptual soundness, data quality/.test(s)));
  const row = policyTable(DEFAULT_POLICY).find((r) => r.code === 'INCOMPLETE_REPORT');
  assert.equal(row.levelLabel, 'Block approval');
  assert.match(row.frameworks.sr117, /Conceptual Soundness, Outcomes Analysis, Ongoing Model Monitoring/);
  assert.equal(REPORT_ELEMENTS.every((e) => e.sr117.startsWith('SR 26-2 Section')), true);
});

const model = (over) => assess({ key: 'MRM-9', name: 'M', tier: 'Tier 1', ownerAccountId: 'owner-1', status: 'In Validation', evidenceUrl: 'https://x.atlassian.net/wiki/spaces/MRM/pages/7/Validation+Report', documentationUrl: 'https://x.atlassian.net/wiki/spaces/MRM/pages/8/Doc', lastValidated: new Date().toISOString().slice(0, 10), findings: [], ...over });

test('the gate refuses a model whose report lacks a required section, and names the sections', () => {
  const thin = full.replace(`<h2>Ongoing monitoring</h2>${P(LONG)}`, '');
  const m = model({ reportScreen: screenReport(thin, requiredReportElementsFor(DEFAULT_POLICY, 'Tier 1')) });
  const gate = evaluateGate(m);
  assert.equal(gate.ok, false);
  assert.deepEqual(gate.blockers.map((b) => b.code), ['INCOMPLETE_REPORT']);
  assert.deepEqual(gate.blockers[0].missing, ['Ongoing monitoring']);
  const refusal = decideApproval('Model', m, { accountId: 'v', isValidator: true });
  assert.equal(refusal.result, false);
  assert.match(refusal.errorMessage, /MRM-9 cannot be approved - the validation report does not cover what the policy requires for Tier 1: no section on Ongoing monitoring\. Details - Why: a linked page is only validation evidence if it shows the work/);
  assert.match(refusal.errorMessage, /See the validation report of MRM-9\./);
  assert.equal(explainGate(m, gate).sources[0].url, m.evidenceUrl);
  // the same report is enough for Tier 2, which does not require a monitoring section
  assert.equal(evaluateGate(model({ tier: 'Tier 2', reportScreen: screenReport(thin, requiredReportElementsFor(DEFAULT_POLICY, 'Tier 2')) })).ok, true);
  // a complete report passes; a model loaded in bulk (report not read) is not judged on it
  assert.equal(evaluateGate(model({ reportScreen: screenReport(full) })).ok, true);
  assert.equal(evaluateGate(model({})).ok, true);
  // a report on another site cannot be screened, and that is a refusal too
  assert.match(evaluateGate(model({ reportScreen: { checked: false } })).blockers[0].message, /cannot be checked/);
});

test('the report rule follows the policy level: warn, Tier 1 only, or off', () => {
  const thin = screenReport('<h2>Scope</h2><p>Nothing else.</p>', ['conceptual']);
  const withRule = (level) => normalisePolicy({ ...DEFAULT_POLICY, rules: { ...DEFAULT_POLICY.rules, INCOMPLETE_REPORT: level } });
  const warn = evaluateGate(model({ reportScreen: thin }), undefined, withRule('warn'));
  assert.equal(warn.ok, true);
  assert.match(warn.warnings.find((w) => w.code === 'INCOMPLETE_REPORT').message, /^Validation report: the validation report does not cover/);
  assert.equal(evaluateGate(model({ reportScreen: thin }), undefined, withRule('off')).warnings.some((w) => w.code === 'INCOMPLETE_REPORT'), false);
  assert.equal(levelFor(withRule('block-tier1'), 'INCOMPLETE_REPORT', 'Tier 1'), 'block');
  assert.equal(evaluateGate(model({ tier: 'Tier 2', reportScreen: thin }), undefined, withRule('block-tier1')).ok, true);
  assert.equal(evaluateGate(model({ tier: 'Tier 1', reportScreen: thin }), undefined, withRule('block-tier1')).ok, false);
  // a missing report and an agent draft are reported as such, not as an incomplete report
  assert.deepEqual(evaluateGate(model({ evidenceUrl: null, reportScreen: null })).blockers.map((b) => b.code), ['MISSING_EVIDENCE']);
  assert.deepEqual(evaluateGate(model({ evidenceIsDraft: true, reportScreen: thin })).blockers.map((b) => b.code), ['EVIDENCE_IS_DRAFT']);
});

test('loadModelDirect reads the linked report and screens it against the tier', async () => {
  const { loadModelDirect } = await import('../src/lib/inventory.js');
  const names = ['Model Tier', 'Model Type', 'Model Owner', 'Model Owner (User)', 'Validation Due', 'Last Validated', 'Validation Evidence', 'Model Documentation', 'Finding Severity'];
  const fields = names.map((name, i) => ({ custom: true, name, id: `customfield_${i}` }));
  const mk = (body, evidence = 'https://x.atlassian.net/wiki/spaces/MRM/pages/7/Validation+Report') => ({
    keys: async () => ({ projectKey: 'MRM', spaceKey: 'MRM' }),
    async conf(method, path) {
      if (body === 500) throw Object.assign(new Error('GET x -> 500: boom'), { status: 500 });
      assert.match(path, /pages\/7\?body-format=storage/);
      return { title: 'Validation Report - M', body: { storage: { value: body } } };
    },
    async jira(method, path) {
      if (path.endsWith('/serverInfo')) return { baseUrl: 'https://x.atlassian.net' };
      if (path === '/rest/api/3/field') return fields;
      if (path === '/rest/api/3/project/MRM') return { id: '10000', key: 'MRM' };
      if (path.includes('/properties/model-risk-app')) return { value: {} };
      if (path.includes('/changelog')) return { values: [], isLast: true };
      if (path.startsWith('/rest/api/3/issue/MRM-50')) return { key: 'MRM-50', id: '50', fields: { summary: 'M', issuetype: { name: 'Model' }, project: { id: '10000' }, status: { name: 'In Validation', statusCategory: { key: 'indeterminate' } }, customfield_0: { value: 'Tier 2' }, customfield_6: evidence, customfield_5: new Date().toISOString().slice(0, 10), customfield_7: 'https://x.atlassian.net/wiki/spaces/MRM/pages/8/Doc', issuelinks: [] }, properties: {} };
      if (path === '/rest/api/3/search/jql') return { issues: [] };
      throw new Error(`unexpected ${path}`);
    },
  });
  const today = new Date().toISOString().slice(0, 10);
  const yearAgo = new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10);
  const numbers = keyResultsHtml({ model: 'M', tier: 'Tier 2', validationDate: today, from: yearAgo, to: today, sample: '600', metric: 'Gini 0.6', threshold: '>= 0.5', result: 'Pass' });
  const good = await loadModelDirect(mk(full + numbers), 'MRM-50');
  assert.equal(good.reportResults.ok, true);
  assert.equal(good.reportScreen.ok, true);
  assert.deepEqual(good.reportScreen.elements.map((e) => e.id), ['conceptual', 'outcomes', 'limitations']); // Tier 2 list
  assert.equal(good.gate.ok, true);
  const thin = await loadModelDirect(mk('<h2>Scope</h2><p>Full scope.</p><h2>Conceptual soundness</h2><p>TBD</p>'), 'MRM-50');
  assert.equal(thin.gate.ok, false);
  assert.match(thin.gate.blockers[0].message, /no section on Outcomes analysis and back-testing, Limitations and assumptions; an empty section on Conceptual soundness/);
  // an outage while reading the page is not held against the model; a link to another site is refused as uncheckable
  assert.equal((await loadModelDirect(mk(500), 'MRM-50')).reportScreen, null);
  const external = await loadModelDirect(mk(full, 'https://files.example.com/report.pdf'), 'MRM-50');
  assert.deepEqual(external.reportScreen, { checked: false });
  assert.equal(external.gate.blockers[0].code, 'INCOMPLETE_REPORT');
});

test('seeded validation reports are complete for every tier, except the one model seeded to show the refusal', () => {
  const withReport = MODELS.filter((m) => m.evidence);
  assert.ok(withReport.length >= 10);
  const thin = withReport.filter((m) => !screenReport(reportSectionsFor(m).join('')).ok);
  assert.deepEqual(thin.map((m) => m.name), ['Swaption SABR Calibrator v2']);
  const sabr = thin[0];
  assert.deepEqual(screenReport(reportSectionsFor(sabr).join(''), requiredReportElementsFor(DEFAULT_POLICY, sabr.tier)).missing, ['Outcomes analysis and back-testing', 'Limitations and assumptions']);
});

test('the published sources are quoted with a link and never presented as endorsements', async () => {
  const { REGULATORY_SOURCES, SOURCES_NOTE } = await import('../src/lib/sources.js');
  assert.ok(REGULATORY_SOURCES.length >= 4);
  for (const s of REGULATORY_SOURCES) {
    assert.match(s.url, /^https:\/\/(www\.federalreserve\.gov|web\.archive\.org)\//);
    assert.ok(s.quote.length > 40 && s.document && s.body && s.status, s.id);
    assert.doesNotMatch(`${s.quote} ${s.status} ${s.document}`, /Model Risk Gate|endors|recommend/i);
  }
  assert.match(SOURCES_NOTE, /None of these bodies has reviewed or endorsed Model Risk Gate/);
  // the guidance in force is named as such, and the 2011 letter is marked superseded
  assert.match(REGULATORY_SOURCES.find((s) => s.id === 'sr11-7-no-stake').status, /^Superseded by SR 26-2/);
  assert.ok(REGULATORY_SOURCES.filter((s) => /SR 26-2/.test(s.document)).every((s) => /^In force/.test(s.status)));
});
