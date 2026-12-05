// Unit tests for round 3: configurable policy, AI governance rules, Teamwork Graph team
// independence, framework mapping, regulator pack data (MCP tool) and the manifest's MCP module.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assess, evaluateGate, evaluateIndependence, explainGate, independenceItems, sharedTeams, decideApproval } from '../src/lib/gate.js';
import { DEFAULT_POLICY, RULES, describePolicyChange, levelFor, normalisePolicy, policyProblems, policySentences, policyTable, previewPolicy } from '../src/lib/policy.js';
import { frameworksFor, RECORD_MAPPING } from '../src/lib/frameworks.js';
import { describeTeamContext, parseTeams, snapshotIsFresh, teamsOf, userAri, withTeamContext } from '../src/lib/teamgraph.js';
import { buildApprovalRecord, approvalCommentLines, decideApprovalRequest } from '../src/lib/approval.js';
import { buildPackBody, buildPackData } from '../src/lib/pack.js';
import { MODELS } from '../src/lib/seed-data.js';
import { FIELDS, REQUIRED_FIELD_COUNT } from '../src/lib/config.js';
import { MAX_SWEEP, SWEEP_MARKER, buildPlanBody, planSteps, planSweep, sweepReasons, sweepSeverity } from '../src/lib/sweep.js';
import { legacyDigest, makeAttestation } from '../src/lib/attempts.js';
import { CSV_COLUMNS, buildEvidenceBody, buildEvidenceRows, signExport, summariseEvidence, toCsv, verifyExport } from '../src/lib/evidence.js';
import { appendAttempt, checkAttempts, describeAttempt, makeAttempt, recordAttempt, signAttempt, summariseAttempts, surfaceOf, verifyChain, MAX_ATTEMPTS } from '../src/lib/attempts.js';

const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const finding = (key, severity, open = true) => ({ key, summary: `${severity} finding`, severity, status: open ? 'Open' : 'Closed', open, url: `https://x/browse/${key}` });
const model = (over = {}) => ({
  key: 'MRM-1', url: 'https://x/browse/MRM-1', name: 'Test model', tier: 'Tier 1', modelType: 'Pricing', status: 'In Validation',
  validationDue: '2099-01-01', lastValidated: daysAgo(100),
  evidenceUrl: 'https://x.atlassian.net/wiki/spaces/MRM/pages/1/Validation+Report', documentationUrl: 'https://x.atlassian.net/wiki/spaces/MRM/pages/2',
  ownerAccountId: 'owner-1', findings: [], ...over,
});
const codes = (list) => list.map((b) => b.code);
const validator = (over = {}) => ({ accountId: 'val-1', isValidator: true, isApp: false, ...over });
const policy = (rules = {}, ages) => normalisePolicy({ rules: { ...DEFAULT_POLICY.rules, ...rules }, evidenceMaxAgeDays: ages || DEFAULT_POLICY.evidenceMaxAgeDays });
const T = (id, name) => ({ id, name: name || id });

// ---- policy as data ---------------------------------------------------------
test('the shipped policy reproduces the original gate: High finding and missing evidence block, the rest warn', () => {
  const g = evaluateGate(model({ findings: [finding('MRM-2', 'High'), finding('MRM-3', 'Medium')], evidenceUrl: null, documentationUrl: null }));
  assert.deepEqual(codes(g.blockers), ['OPEN_HIGH_FINDINGS', 'MISSING_EVIDENCE']);
  assert.deepEqual(codes(g.warnings), ['MISSING_DOCUMENTATION', 'OPEN_MEDIUM_FINDINGS']);
});

test('normalisePolicy repairs junk: unknown rules dropped, illegal levels fall back, ages clamped', () => {
  const p = normalisePolicy({ rules: { OPEN_HIGH_FINDINGS: 'off', EVIDENCE_IS_DRAFT: 'warn', NOPE: 'block', STALE_EVIDENCE: 'block' }, evidenceMaxAgeDays: { 'Tier 1': 1, 'Tier 2': 'abc', 'Tier 3': 99999 } });
  assert.equal(p.rules.OPEN_HIGH_FINDINGS, 'block'); // "off" is not allowed for this rule
  assert.equal(p.rules.EVIDENCE_IS_DRAFT, 'block'); // locked
  assert.equal(p.rules.NOPE, undefined);
  assert.equal(p.rules.STALE_EVIDENCE, 'block');
  assert.deepEqual(p.evidenceMaxAgeDays, { 'Tier 1': 30, 'Tier 2': 548, 'Tier 3': 3650 });
  assert.deepEqual(normalisePolicy(null).rules, DEFAULT_POLICY.rules);
});

test('policyProblems reports what an admin typed wrong instead of silently repairing it', () => {
  assert.deepEqual(policyProblems({ rules: DEFAULT_POLICY.rules, evidenceMaxAgeDays: DEFAULT_POLICY.evidenceMaxAgeDays }), []);
  assert.match(policyProblems({ rules: {}, evidenceMaxAgeDays: { 'Tier 1': '', 'Tier 2': 548, 'Tier 3': 730 } })[0], /Tier 1/);
  assert.match(policyProblems({ rules: { EVIDENCE_IS_DRAFT: 'off' }, evidenceMaxAgeDays: DEFAULT_POLICY.evidenceMaxAgeDays })[0], /cannot be set/);
  assert.match(policyProblems({ rules: {}, evidenceMaxAgeDays: { 'Tier 1': 800, 'Tier 2': 548, 'Tier 3': 730 } })[0], /more material tier/i);
});

test('every rule has a default among its allowed levels and a framework mapping', () => {
  for (const r of RULES) {
    assert.ok(r.allowed.includes(r.default), r.code);
    const f = frameworksFor(r.code);
    assert.ok(f && f.sr117 && f.euAiAct && f.iso42001, `mapping for ${r.code}`);
  }
  assert.ok(frameworksFor('APPROVER_WAS_OWNER'));
  assert.equal(frameworksFor('NOPE'), null);
  assert.ok(RECORD_MAPPING.length >= 3);
});

test('an admin can make stale evidence a blocker, and "block Tier 1" only blocks Tier 1', () => {
  const stale = { lastValidated: daysAgo(400) };
  assert.equal(evaluateGate(model({ ...stale, tier: 'Tier 2' })).ok, true); // shipped: stale blocks Tier 1 only
  assert.deepEqual(codes(evaluateGate(model(stale)).blockers), ['STALE_EVIDENCE']);
  assert.deepEqual(codes(evaluateGate(model(stale), undefined, policy({ STALE_EVIDENCE: 'block' })).blockers), ['STALE_EVIDENCE']);
  const t1only = policy({ MISSING_DOCUMENTATION: 'block-tier1' });
  assert.equal(levelFor(t1only, 'MISSING_DOCUMENTATION', 'Tier 1'), 'block');
  assert.equal(levelFor(t1only, 'MISSING_DOCUMENTATION', 'Tier 2'), 'warn');
  assert.equal(evaluateGate(model({ documentationUrl: null }), undefined, t1only).ok, false);
  assert.equal(evaluateGate(model({ documentationUrl: null, tier: 'Tier 2' }), undefined, t1only).ok, true);
});

test('a rule switched off disappears; the evidence age limit follows the policy', () => {
  const off = policy({ OPEN_MEDIUM_FINDINGS: 'off' });
  assert.deepEqual(evaluateGate(model({ findings: [finding('MRM-3', 'Medium')] }), undefined, off).warnings, []);
  const strict = policy({}, { 'Tier 1': 90, 'Tier 2': 548, 'Tier 3': 730 });
  const a = assess(model(), undefined, strict);
  assert.equal(a.evidenceMaxAgeDays, 90);
  assert.equal(a.flags.staleEvidence, true);
  assert.equal(a.policy, strict); // the model carries the policy it was assessed under
  assert.deepEqual(codes(evaluateGate(a).blockers), ['STALE_EVIDENCE']); // ...and later gate calls use it (Tier 1: blocks)
});

test('independence levels are policy-driven: owner block can be relaxed to a warning, role check can be switched off', () => {
  const owner = { accountId: 'owner-1', isValidator: true, isApp: false };
  assert.deepEqual(codes(evaluateIndependence(model(), owner)), ['APPROVER_IS_OWNER']);
  const relaxed = policy({ APPROVER_IS_OWNER: 'warn', NOT_A_VALIDATOR: 'off' });
  assert.deepEqual(evaluateIndependence(model(), owner, relaxed), []);
  const g = evaluateGate(model(), owner, relaxed);
  assert.equal(g.ok, true);
  assert.match(g.warnings[0].message, /^Independence: the approver is the model owner/);
  assert.deepEqual(evaluateIndependence(model(), { accountId: 'x', isValidator: false, isApp: false }, relaxed), []);
  // the owner-history aliases follow the owner rule
  assert.equal(levelFor(relaxed, 'APPROVER_WAS_OWNER', 'Tier 1'), 'warn');
  assert.equal(levelFor(relaxed, 'OWNER_CHANGED_BY_APPROVER', 'Tier 1'), 'warn');
});

test('describePolicyChange, policyTable, policySentences and previewPolicy describe a change truthfully', () => {
  const next = policy({ STALE_EVIDENCE: 'block' }, { 'Tier 1': 180, 'Tier 2': 548, 'Tier 3': 730 });
  const changes = describePolicyChange(DEFAULT_POLICY, next);
  assert.equal(changes.length, 2);
  assert.match(changes[0], /Block Tier 1, warn others -> Block approval/);
  assert.match(changes[1], /365 -> 180 days/);
  assert.deepEqual(describePolicyChange(DEFAULT_POLICY, DEFAULT_POLICY), []);
  const row = policyTable(next).find((r) => r.code === 'STALE_EVIDENCE');
  assert.equal(row.isDefault, false);
  assert.equal(row.levelLabel, 'Block approval');
  assert.ok(policyTable(next).find((r) => r.code === 'EVIDENCE_IS_DRAFT').locked);
  assert.match(policySentences(next).join(' '), /180 days \(Tier 1\)/);
  assert.match(policySentences(DEFAULT_POLICY).join(' '), /has not been edited/);
  const models = [assess(model({ key: 'MRM-1', lastValidated: daysAgo(200) })), assess(model({ key: 'MRM-2', lastValidated: daysAgo(10) })), assess(model({ key: 'MRM-3', status: 'Approved', lastValidated: daysAgo(300) }))];
  const pv = previewPolicy(models, DEFAULT_POLICY, next, (m, p) => assess(m, undefined, p).gate);
  assert.equal(pv.inValidation, 2);
  assert.equal(pv.newlyBlocked, 1);
  assert.equal(pv.changed[0].key, 'MRM-1');
  assert.equal(pv.changed[0].after, 'blocked');
});

// ---- AI governance ----------------------------------------------------------
const ai = (over = {}) => model({ modelType: 'AI / ML', ...over });

test('an AI model with no risk class is refused; a classified limited-risk one passes', () => {
  assert.deepEqual(codes(evaluateGate(ai()).blockers), ['AI_RISK_UNCLASSIFIED']);
  assert.equal(evaluateGate(ai({ aiRiskClass: 'Limited risk' })).ok, true);
  assert.equal(evaluateGate(model()).ok, true); // not an AI model: the AI rules do not apply
});

test('a high-risk AI model needs an impact assessment and technical documentation', () => {
  const g = evaluateGate(ai({ aiRiskClass: 'High-risk', documentationUrl: null }));
  assert.deepEqual(codes(g.blockers), ['AI_MISSING_IMPACT_ASSESSMENT', 'AI_MISSING_TECH_DOC']);
  assert.ok(!codes(g.warnings).includes('MISSING_DOCUMENTATION')); // not reported twice
  assert.equal(evaluateGate(ai({ aiRiskClass: 'High-risk', aiImpactAssessmentUrl: 'https://x/wiki/pages/9' })).ok, true);
});

test('a prohibited practice is refused, and any model given an AI risk class is governed as AI', () => {
  assert.deepEqual(codes(evaluateGate(ai({ aiRiskClass: 'Prohibited practice' })).blockers), ['AI_PROHIBITED']);
  const scorecard = model({ modelType: 'Credit Risk', aiRiskClass: 'High-risk' });
  assert.equal(assess(scorecard).isAi, true);
  assert.deepEqual(codes(evaluateGate(scorecard).blockers), ['AI_MISSING_IMPACT_ASSESSMENT']);
});

test('AI refusals explain themselves and the validator message names the field', () => {
  const m = assess(ai({ aiRiskClass: 'High-risk' }));
  const x = explainGate(m, m.gate);
  assert.match(x.plainEnglish, /impact assessment/);
  assert.equal(x.sources[0].label, 'MRM-1 AI Impact Assessment field');
  const d = decideApproval('Model', m, validator());
  assert.equal(d.result, false);
  assert.match(d.errorMessage, /impact assessment/);
});

test('AI rules can be relaxed by policy', () => {
  const p = policy({ AI_RISK_UNCLASSIFIED: 'warn', AI_MISSING_IMPACT_ASSESSMENT: 'off' });
  assert.equal(evaluateGate(ai(), undefined, p).ok, true);
  assert.deepEqual(codes(evaluateGate(ai(), undefined, p).warnings), ['AI_RISK_UNCLASSIFIED']);
  assert.equal(evaluateGate(ai({ aiRiskClass: 'High-risk' }), undefined, p).ok, true);
});

test('seed data: three AI models are classified, and "draft" never appears in a model name (it would look like an agent draft)', () => {
  const classified = MODELS.filter((m) => m.aiClass);
  assert.equal(classified.length, 3);
  assert.equal(MODELS.length, 20);
  for (const m of MODELS) assert.ok(!/draft/i.test(m.name), m.name);
  // a seeded Approved high-risk AI model must be able to pass the real gate
  for (const m of classified.filter((x) => x.status === 'Approved' && x.aiClass === 'High-risk')) assert.ok(m.aiAssessment && m.doc && m.evidence === true, m.name);
});

test('the AI fields are optional, so a site set up before they existed still counts as configured', () => {
  assert.equal(FIELDS.aiRiskClass.optional, true);
  assert.equal(FIELDS.aiImpactAssessment.optional, true);
  assert.equal(REQUIRED_FIELD_COUNT, Object.keys(FIELDS).length - 2);
});

// ---- Teamwork Graph: team independence ---------------------------------------
test('parseTeams reads the curated query response, de-duplicates and sorts; errors without data throw', () => {
  const res = { data: { atlassianUserInTeams: { edges: [{ node: { __typename: 'AtlassianTeam', id: 't2', displayName: 'Quant' } }, { node: { id: 't1', displayName: 'Audit' } }, { node: { id: 't2', displayName: 'Quant' } }, { node: null }] } } };
  assert.deepEqual(parseTeams(res), [T('t1', 'Audit'), T('t2', 'Quant')]);
  assert.deepEqual(parseTeams({ data: { atlassianUserInTeams: { edges: [] } } }), []);
  assert.throws(() => parseTeams({ data: { atlassianUserInTeams: null }, errors: [{ message: 'no scope' }] }), /no scope/);
  assert.equal(userAri('712020:abc'), 'ari:cloud:identity::user/712020:abc');
});

test('a shared team is a refusal under the shipped policy and a warning when the admin relaxes it', () => {
  const m = model({ ownerTeams: [T('t1', 'Quant Dev'), T('t9')] });
  const sameTeam = validator({ teams: [T('t1', 'Quant Dev')] });
  assert.deepEqual(sharedTeams(sameTeam.teams, m.ownerTeams), [T('t1', 'Quant Dev')]);
  assert.equal(DEFAULT_POLICY.rules.SHARED_TEAM, 'block');
  const warn = evaluateGate(m, sameTeam, policy({ SHARED_TEAM: 'warn' }));
  assert.equal(warn.ok, true);
  assert.match(warn.warnings.find((w) => w.code === 'SHARED_TEAM').message, /Quant Dev/);
  const block = evaluateGate(m, sameTeam);
  assert.deepEqual(codes(block.blockers), ['SHARED_TEAM']);
  assert.match(block.blockers[0].message, /same Atlassian team \(Quant Dev\)/);
  assert.match(explainGate(m, block).why, /organisationally independent/);
  assert.equal(evaluateGate(m, validator({ teams: [T('t2', 'Validation')] }), policy({ SHARED_TEAM: 'block' })).ok, true);
  assert.deepEqual(evaluateGate(m, sameTeam, policy({ SHARED_TEAM: 'off' })).warnings, []);
});

test('with the strict level, not knowing the teams is a refusal (fail closed); otherwise it is silent', () => {
  const strict = policy({ SHARED_TEAM: 'block-strict' });
  assert.equal(levelFor(strict, 'SHARED_TEAM', 'Tier 2'), 'block');
  assert.deepEqual(codes(evaluateGate(model(), validator(), strict).blockers), ['TEAM_CONTEXT_UNAVAILABLE']); // graph not read
  assert.deepEqual(codes(evaluateGate(model({ ownerTeams: [] }), validator({ teams: [T('t2')] }), strict).blockers), ['TEAM_CONTEXT_UNAVAILABLE']); // owner in no team
  assert.equal(evaluateGate(model(), validator()).ok, true); // shipped policy: refuses a KNOWN shared team only; no team data, no finding
  assert.deepEqual(codes(evaluateGate(model({ ownerTeams: [T('t1')] }), validator({ teams: [T('t1')] }), strict).blockers), ['SHARED_TEAM']);
  // no owner user, or the app seeding demo data: the rule does not apply
  assert.deepEqual(codes(evaluateGate(model({ ownerAccountId: null }), validator(), strict).blockers), ['OWNER_UNKNOWN']); // no owner: fails closed
  assert.deepEqual(independenceItems(model(), { accountId: 'app', isApp: true }, strict), []);
});

test('teamsOf reads the graph live, stores a snapshot, and falls back to a fresh snapshot only', async () => {
  const store = {};
  const live = {
    graph: async (q, v, as) => {
      live.calls.push({ userId: v.userId, as });
      return { data: { atlassianUserInTeams: { edges: [{ node: { id: 't1', displayName: 'Validation' } }] } } };
    },
    calls: [],
    getTeamSnapshot: async (id) => store[id],
    setTeamSnapshot: async (id, s) => { store[id] = s; },
  };
  const a = await teamsOf(live, 'u1', { as: 'u1' });
  assert.equal(a.source, 'live');
  assert.deepEqual(a.teams, [T('t1', 'Validation')]);
  assert.deepEqual(live.calls[0], { userId: 'ari:cloud:identity::user/u1', as: 'u1' });
  assert.ok(snapshotIsFresh(store.u1));
  // graph down: the snapshot answers
  const down = { ...live, graph: async () => { throw new Error('consent required'); } };
  assert.equal((await teamsOf(down, 'u1')).source, 'snapshot');
  // stale snapshot or none: unavailable, with the reason
  store.u1.at = new Date(Date.now() - 40 * 86400000).toISOString();
  const none = await teamsOf(down, 'u1');
  assert.equal(none.teams, null);
  assert.equal(none.source, 'unavailable');
  assert.match(none.error, /consent required/);
  assert.equal((await teamsOf({}, 'u1')).source, 'unavailable'); // script client without a graph
  assert.equal(snapshotIsFresh({ teams: [], at: 'garbage' }), false);
});

test('withTeamContext feeds the gate and describes the result for people', async () => {
  const teams = { 'val-1': [T('t2', 'Model Validation')], 'owner-1': [T('t1', 'Quant Dev')] };
  const client = { graph: async (q, v) => ({ data: { atlassianUserInTeams: { edges: (teams[v.userId.split('/').pop()] || []).map((t) => ({ node: { id: t.id, displayName: t.name } })) } } }), getTeamSnapshot: async () => null, setTeamSnapshot: async () => {} };
  const ok = await withTeamContext(client, model(), validator());
  assert.equal(ok.teamContext.status, 'independent');
  assert.match(ok.teamContext.text, /^No shared team\. You are in 1 team, the model owner in 1 team/);
  assert.equal(evaluateGate(ok.model, ok.actor, policy({ SHARED_TEAM: 'block' })).ok, true);
  teams['val-1'] = [T('t1', 'Quant Dev')];
  const shared = await withTeamContext(client, model(), validator());
  assert.equal(shared.teamContext.status, 'shared');
  assert.deepEqual(codes(evaluateGate(shared.model, shared.actor, policy({ SHARED_TEAM: 'block' })).blockers), ['SHARED_TEAM']);
  // the owner approving: no team comparison at all (the owner rule already covers it)
  const self = await withTeamContext(client, model(), validator({ accountId: 'owner-1' }));
  assert.equal(self.teamContext.status, 'no-owner');
  assert.equal(describeTeamContext({ teams: [], source: 'live' }, { teams: [T('t1')], source: 'live' }, true).status, 'no-teams');
  assert.equal(describeTeamContext({ teams: null }, { teams: null }, true).status, 'unknown');
});

test('the approval record keeps the team context, policy version and AI class seen at approval', async () => {
  const m = assess(ai({ aiRiskClass: 'High-risk', aiImpactAssessmentUrl: 'https://x/wiki/pages/9', ownerTeams: [T('t1', 'Quant Dev')] }), undefined, policy({ SHARED_TEAM: 'block' }));
  const actor = validator({ teams: [T('t2', 'Model Validation')] });
  const ctx = describeTeamContext({ teams: actor.teams, source: 'live' }, { teams: m.ownerTeams, source: 'live' }, true);
  const rec = buildApprovalRecord(m, actor, 'Val', '2026-12-01T10:00:00Z', ctx);
  assert.equal(rec.gate.ok, true);
  assert.deepEqual(rec.teams, { status: 'independent', approver: ['Model Validation'], owner: ['Quant Dev'], shared: [] });
  assert.deepEqual(rec.ai, { riskClass: 'High-risk', impactAssessmentUrl: 'https://x/wiki/pages/9' });
  const text = approvalCommentLines(rec).join(' ');
  assert.match(text, /Team independence \(Teamwork Graph\): no shared team \(approver in 1 team, owner in 1; owner's: Quant Dev\)/);
  assert.match(text, /AI governance: risk class High-risk; impact assessment linked/);
  assert.equal(buildApprovalRecord(assess(model()), validator(), 'Val', '2026-12-01T10:00:00Z').teams, null);
});

// ---- regulator pack: page + data (MCP tool) ------------------------------------
test('the regulator pack shows the policy in force, the AI models and the control mapping', () => {
  const p = policy({ STALE_EVIDENCE: 'block' });
  const models = [assess(model(), undefined, p), assess(ai({ key: 'MRM-2', url: 'https://x/browse/MRM-2', name: 'Credit ML', aiRiskClass: 'High-risk' }), undefined, p)];
  const html = buildPackBody({ models, generatedAt: '2026-12-01T10:00:00Z', policy: p });
  assert.match(html, /AI \/ ML models/);
  assert.match(html, /Control mapping/);
  assert.match(html, /Art\. 27 fundamental rights impact assessment/);
  assert.match(html, /validation older than the tier limit/);
  assert.doesNotMatch(html, /undefined/);
  const data = buildPackData({ models, generatedAt: '2026-12-01T10:00:00Z', elapsedSeconds: 1.234, policy: p });
  assert.equal(data.summary.models, 2);
  assert.equal(data.summary.aiModels.highRisk, 1);
  assert.equal(data.inventory.find((m) => m.key === 'MRM-2').aiRiskClass, 'High-risk');
  assert.equal(data.approvalGate.find((m) => m.key === 'MRM-2').decision, 'blocked');
  assert.equal(data.assembledFrom.elapsedSeconds, 1.2);
  assert.ok(JSON.stringify(data).length < 20000);
  assert.doesNotMatch(JSON.stringify(data), /"policy":\{"version":0,"updatedAt"/); // per-model policy objects are not leaked into the pack
});

// ---- manifest: MCP server -------------------------------------------------------
test('the rovo:mcp module exposes only read-only (GET) actions that exist, within Atlassian limits', () => {
  const y = readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8');
  const at0 = (heading) => y.search(new RegExp(`^  ${heading}:\\r?$`, 'm'));
  const mcp = y.slice(at0('rovo:mcp'), at0('action'));
  const name = /name: (.+)/.exec(mcp)[1].trim();
  assert.ok(name.length <= 30, 'MCP server name is at most 30 characters');
  const tools = [...mcp.matchAll(/^\s{8}- ([a-z-]+)$/gm)].map((m) => m[1]);
  assert.ok(tools.length >= 5 && tools.length <= 50);
  const actions = y.slice(at0('action'), at0('function'));
  for (const t of tools) {
    assert.ok(t.length < 64);
    const at = actions.indexOf(`    - key: ${t}\n`);
    assert.ok(at >= 0, `action ${t} exists`);
    const verb = /actionVerb: (\w+)/.exec(actions.slice(at))[1];
    // Exactly one tool writes, and it is the one that goes through the gate first.
    assert.equal(verb, t === 'request-approval' ? 'CREATE' : 'GET', `${t} must be read-only`);
  }
  assert.ok(tools.includes('request-approval'));
  for (const writer of ['publish-validation-summary', 'generate-regulator-pack']) assert.ok(!tools.includes(writer), `${writer} is not exposed over MCP`);
  // app.rovo metadata (required for rovo:mcp from 2027-01-05)
  const tag = /rovo:\n\s+tag: (\S+)/.exec(y)[1];
  assert.ok(tag.length <= 8);
  assert.ok(/description: (.+)/.exec(y.slice(y.indexOf('  rovo:\n    tag')))[1].length <= 100);
  assert.match(y, /read:graph:user:atlassian/);
  assert.match(y, /read:graph:team:atlassian/);
});

// ---- request-approval: the one write tool, governed by the gate -------------------------------
test('request-approval writes nothing when the gate refuses, and returns the reason and sources', () => {
  const m = assess(model({ findings: [finding('MRM-2', 'High')] }));
  const gate = evaluateGate(m, validator({ teams: [] }), policy({ SHARED_TEAM: 'warn' }));
  const d = decideApprovalRequest(m, gate, explainGate(m, gate), { canComment: true, requesterName: 'Val' });
  assert.equal(d.requested, false);
  assert.equal(d.refused, true);
  assert.equal(d.written, false);
  assert.equal(d.comment, undefined);
  assert.deepEqual(d.blockers, ['1 open High-severity finding (MRM-2)']);
  assert.match(d.reason, /cannot be approved because/);
  assert.equal(d.sources[0].ref, 'MRM-2');
});

test('request-approval is refused for the model owner, for a shared team, and for a model that is not in validation', () => {
  const relaxed = policy({ SHARED_TEAM: 'warn' });
  const m = assess(model(), undefined, relaxed);
  const owner = { accountId: 'owner-1', isValidator: true, isApp: false };
  const g1 = evaluateGate(m, owner);
  assert.equal(decideApprovalRequest(m, g1, explainGate(m, g1), { canComment: true, requesterName: 'Owner' }).refused, true);
  const strict = assess(model({ ownerTeams: [T('t1', 'Quant Dev')] }));
  const g2 = evaluateGate(strict, validator({ teams: [T('t1', 'Quant Dev')] }));
  const d2 = decideApprovalRequest(strict, g2, explainGate(strict, g2), { canComment: true, requesterName: 'Val' });
  assert.equal(d2.refused, true);
  assert.match(d2.blockers[0], /same Atlassian team/);
  const approved = assess(model({ status: 'Approved' }), undefined, relaxed);
  const g3 = evaluateGate(approved, validator());
  assert.match(decideApprovalRequest(approved, g3, explainGate(approved, g3), { canComment: true, requesterName: 'Val' }).reason, /only be requested for a model that is In Validation/);
});

test('request-approval records a request (never an approval) when the gate passes, and needs comment permission', () => {
  const m = assess(model({ findings: [finding('MRM-3', 'Medium')] }), undefined, policy({ SHARED_TEAM: 'warn' }));
  const gate = evaluateGate(m, validator());
  const x = explainGate(m, gate);
  const ok = decideApprovalRequest(m, gate, x, { canComment: true, requesterName: 'Val', note: '  ready   for\nsign-off ' });
  assert.equal(ok.requested, true);
  assert.equal(ok.refused, false);
  assert.match(ok.comment[0], /Approval requested by Val/);
  assert.match(ok.comment[1], /PASS, with 1 warning/);
  assert.equal(ok.comment[2], 'Note: ready for sign-off');
  assert.match(ok.comment[3], /not approved until an independent validator uses the Approve transition/);
  const no = decideApprovalRequest(m, gate, x, { canComment: false, requesterName: 'Val' });
  assert.equal(no.requested, false);
  assert.equal(no.written, false);
});

// ---- audit trail of approval attempts -------------------------------------------------------
test('surfaceOf tells a Rovo agent call from an external MCP call by what Atlassian sends', () => {
  assert.equal(surfaceOf({ model: 'MRM-1', context: { agentId: 'aace', accountId: 'u', cloudId: 'c', moduleKey: 'request-approval' } }), 'rovo');
  assert.equal(surfaceOf({ model: 'MRM-1', context: { cloudId: 'c', moduleKey: 'request-approval' } }), 'mcp');
  assert.equal(surfaceOf({ model: 'MRM-1' }), 'agent');
  assert.equal(surfaceOf(null), 'agent');
});

test('a refused attempt records who, through which surface, when and why; a passing one records no reason', () => {
  const m = assess(model({ findings: [finding('MRM-2', 'High')], ownerTeams: [] }));
  const gate = evaluateGate(m, validator({ teams: [] }));
  const e = makeAttempt({ at: '2026-12-01T10:00:00.000Z', accountId: 'val-1', displayName: 'Val', surface: 'mcp', outcome: 'refused', gate, x: explainGate(m, gate), policyVersion: 3 });
  assert.deepEqual(e.by, { accountId: 'val-1', displayName: 'Val' });
  assert.equal(e.surface, 'mcp');
  assert.equal(e.outcome, 'refused');
  assert.deepEqual(e.codes, ['OPEN_HIGH_FINDINGS']);
  assert.match(e.why, /1 open High-severity finding \(MRM-2\)/);
  assert.deepEqual(e.sources, ['MRM-2']);
  assert.equal(e.policyVersion, 3);
  assert.match(describeAttempt(e), /2026-12-01 10:00 UTC {2}Refused {2}Val via MCP client: 1 open High-severity finding/);
  const ok = makeAttempt({ at: '2026-12-01T11:00:00.000Z', accountId: 'val-1', displayName: 'Val', surface: 'jira-workflow', outcome: 'approved', gate: { blockers: [] } });
  assert.equal(ok.why, '');
  assert.deepEqual(ok.codes, []);
  // unknown values never produce a misleading entry
  assert.equal(makeAttempt({ at: 'x', surface: 'telepathy', outcome: 'hacked', gate }).surface, 'agent');
  assert.equal(makeAttempt({ at: 'x', surface: 'telepathy', outcome: 'hacked', gate }).outcome, 'refused');
});

test('the attempt log keeps the newest entries, counts all of them, and summarises refusals by surface', () => {
  let log = null;
  for (let i = 0; i < MAX_ATTEMPTS + 5; i += 1) log = appendAttempt(log, { at: `2026-12-01T10:${String(i).padStart(2, '0')}:00Z`, surface: i % 2 ? 'mcp' : 'rovo', outcome: 'refused', by: { displayName: 'A' } });
  assert.equal(log.entries.length, MAX_ATTEMPTS);
  assert.equal(log.total, MAX_ATTEMPTS + 5);
  assert.equal(log.entries[0].at, `2026-12-01T10:${MAX_ATTEMPTS + 4}:00Z`); // newest first
  assert.deepEqual(appendAttempt({ entries: 'garbage' }, { at: 'x' }).entries, [{ at: 'x' }]);
  const three = { entries: [
    { at: '2026-12-03T00:00:00Z', surface: 'jira-workflow', outcome: 'approved' },
    { at: '2026-12-02T00:00:00Z', surface: 'mcp', outcome: 'refused' },
    { at: '2026-12-01T00:00:00Z', surface: 'rovo', outcome: 'requested' },
    { at: '2026-11-20T00:00:00Z', surface: 'jira-workflow', outcome: 'refused' },
  ] };
  const all = summariseAttempts(three);
  assert.equal(all.refused, 2);
  assert.equal(all.requested, 1);
  assert.deepEqual(all.refusedBySurface, { mcp: 1, 'jira-workflow': 1 });
  assert.match(all.text, /2 refused attempts \(1 via MCP client, 1 via Jira workflow \(Approve\)\)/);
  const cycle = summariseAttempts(three, '2026-11-30T00:00:00Z');
  assert.equal(cycle.refused, 1);
  assert.equal(summariseAttempts(null).text, 'no refused attempts');
});

test('recordAttempt appends to the issue property and never throws, so the log cannot break the gate', async () => {
  const store = {};
  const client = { jira: async (method, path, body) => {
    if (method === 'GET') { if (!store[path]) throw new Error('404'); return { value: store[path] }; }
    store[path] = body; return null;
  } };
  await recordAttempt(client, 'MRM-1', { at: 'a', outcome: 'refused' });
  const after = await recordAttempt(client, 'MRM-1', { at: 'b', outcome: 'refused' });
  assert.deepEqual(after.entries.map((e) => e.at), ['b', 'a']);
  assert.equal(after.total, 2);
  assert.ok(Object.keys(store)[0].endsWith('/issue/MRM-1/properties/mrm.attempts'));
  const broken = { jira: async () => { throw new Error('Jira is down'); } };
  assert.equal(await recordAttempt(broken, 'MRM-1', { at: 'c' }), null);
});

test('the approval record and its comment say what was attempted before the approval', () => {
  const m = assess(model(), undefined, policy({ SHARED_TEAM: 'warn' }));
  const rec = buildApprovalRecord(m, validator(), 'Val', '2026-12-04T10:00:00Z');
  rec.priorAttempts = summariseAttempts({ entries: [{ at: '2026-12-02T00:00:00Z', surface: 'mcp', outcome: 'refused' }, { at: '2026-12-01T00:00:00Z', surface: 'rovo', outcome: 'requested' }] });
  const text = approvalCommentLines(rec).join(' ');
  assert.match(text, /Attempts before this approval: 1 refused attempt \(1 via MCP client\); 1 approval request\(s\) recorded\./);
  assert.doesNotMatch(approvalCommentLines(buildApprovalRecord(m, validator(), 'Val', '2026-12-04T10:00:00Z')).join(' '), /Attempts before/);
});

// ---- team context shows what is relevant, not the viewer's whole team list ---------------------
test('team context names only the shared teams and gives counts for the rest', () => {
  const many = Array.from({ length: 22 }, (_, i) => T(`t${i}`, `Team ${i}`));
  const shared = describeTeamContext({ teams: [...many, T('rcm', 'Retail Credit Modelling')], source: 'live' }, { teams: [T('rcm', 'Retail Credit Modelling')], source: 'live' }, true);
  assert.equal(shared.status, 'shared');
  assert.equal(shared.text, 'You and the model owner are both in Retail Credit Modelling (1 shared; you are in 23 teams, the owner in 1 team).');
  assert.doesNotMatch(shared.text, /Team 0/);
  const apart = describeTeamContext({ teams: many, source: 'live' }, { teams: [T('rcm', 'Retail Credit Modelling')], source: 'live' }, true);
  assert.equal(apart.text, 'No shared team. You are in 22 teams, the model owner in 1 team, and none is common to both.');
  const none = describeTeamContext({ teams: many, source: 'live' }, null, false);
  assert.doesNotMatch(none.text, /Team 0|22/);
});

// ---- tamper-evident attempt log ------------------------------------------------------------
const KEY = 'test-key-not-a-secret';
const chainOf = (count) => {
  let log = null;
  for (let i = 1; i <= count; i += 1) log = appendAttempt(log, { at: `2026-12-01T10:0${i}:00Z`, by: { accountId: 'u', displayName: 'Val' }, surface: i % 2 ? 'mcp' : 'rovo', outcome: 'refused', codes: ['OPEN_HIGH_FINDINGS'], why: `reason ${i}`, policyVersion: 1 }, MAX_ATTEMPTS, KEY);
  return log;
};

test('signed entries are numbered and each stores the hash of the one before', () => {
  const log = chainOf(3);
  const [e3, e2, e1] = log.entries;
  assert.deepEqual([e1.n, e2.n, e3.n], [1, 2, 3]);
  assert.equal(e1.prev, '');
  assert.equal(e2.prev, e1.hash);
  assert.equal(e3.prev, e2.hash);
  assert.match(e3.hash, /^[0-9a-f]{64}$/);
  assert.equal(signAttempt(e3, e3.prev, KEY), e3.hash);
  assert.notEqual(signAttempt(e3, e3.prev, 'another-key'), e3.hash); // useless without the app's key
  const v = verifyChain(log, KEY, { n: 3, hash: e3.hash });
  assert.equal(v.status, 'verified');
  assert.equal(v.signed, 3);
  assert.deepEqual(v.head, { n: 3, hash: e3.hash });
});

test('editing an entry breaks the chain', () => {
  const log = chainOf(3);
  const edited = JSON.parse(JSON.stringify(log));
  edited.entries[1].why = 'nothing to see here';
  const v = verifyChain(edited, KEY);
  assert.equal(v.status, 'broken');
  assert.match(v.reason, /entry 2 was altered/);
  const who = JSON.parse(JSON.stringify(log));
  who.entries[0].by.displayName = 'Someone Else';
  assert.equal(verifyChain(who, KEY).status, 'broken');
  const flipped = JSON.parse(JSON.stringify(log));
  flipped.entries[2].outcome = 'approved';
  assert.equal(verifyChain(flipped, KEY).status, 'broken');
});

test('removing an entry from the middle, or reordering, breaks the chain', () => {
  const log = chainOf(4);
  const cut = { ...log, entries: log.entries.filter((e) => e.n !== 2) };
  assert.match(verifyChain(cut, KEY).reason, /missing or out of order before entry 3/);
  const swapped = { ...log, entries: [log.entries[1], log.entries[0], log.entries[2], log.entries[3]] };
  assert.equal(verifyChain(swapped, KEY).status, 'broken');
});

test('dropping the newest entries is caught by the anchor kept in Forge storage', () => {
  const log = chainOf(4);
  const anchor = { n: 4, hash: log.entries[0].hash };
  const rolledBack = { ...log, entries: log.entries.slice(2) }; // a valid, shorter chain
  assert.equal(verifyChain(rolledBack, KEY).status, 'verified'); // undetectable without the anchor...
  const v = verifyChain(rolledBack, KEY, anchor); // ...detected with it
  assert.equal(v.status, 'broken');
  assert.match(v.reason, /newest entries are missing \(the app recorded 4, the log ends at 2\)/);
  assert.equal(verifyChain({ entries: [] }, KEY, anchor).status, 'broken'); // wiping the whole log
  assert.equal(verifyChain(log, KEY, { n: 4, hash: 'f'.repeat(64) }).status, 'broken'); // a different entry 4
});

test('a forged entry without the key, or an unsigned entry slipped into the chain, is rejected', () => {
  const log = chainOf(2);
  const forged = { n: 3, prev: log.entries[0].hash, at: '2026-12-01T11:00:00Z', by: { accountId: 'x', displayName: 'Mallory' }, surface: 'jira-workflow', outcome: 'approved', codes: [], why: '', policyVersion: 1 };
  forged.hash = signAttempt(forged, forged.prev, 'guessed-key');
  assert.match(verifyChain({ entries: [forged, ...log.entries] }, KEY).reason, /entry 3 was altered/);
  const unsigned = { at: '2026-12-01T10:01:30Z', outcome: 'refused' };
  assert.match(verifyChain({ entries: [log.entries[0], unsigned, log.entries[1]] }, KEY).reason, /unsigned entry sits inside/);
});

test('entries written before signing stay readable and are reported as such', () => {
  const legacy = { entries: [{ at: '2026-11-30T02:50:00Z', outcome: 'refused', surface: 'mcp' }], total: 1 };
  assert.equal(verifyChain(legacy, KEY).status, 'unsigned');
  const mixed = appendAttempt(legacy, { at: '2026-12-01T10:00:00Z', outcome: 'refused', surface: 'rovo' }, MAX_ATTEMPTS, KEY);
  assert.equal(mixed.entries[0].n, 1);
  const v = verifyChain(mixed, KEY);
  assert.equal(v.status, 'verified');
  assert.equal(v.signed, 1);
  assert.equal(v.legacy, 1);
  assert.equal(verifyChain(mixed, null).status, 'unsigned'); // no key configured: never claims "verified"
  assert.equal(verifyChain(null, KEY).status, 'empty');
});

test('recordAttempt signs with the app key and moves the anchor; checkAttempts moves it forward only on a valid chain', async () => {
  const props = {};
  const anchors = {};
  const client = {
    jira: async (method, path, body) => { if (method === 'GET') { if (!props[path]) throw new Error('404'); return { value: props[path] }; } props[path] = body; return null; },
    chainKey: () => KEY,
    getAnchor: async (k) => anchors[k] || null,
    setAnchor: async (k, v) => { anchors[k] = v; },
  };
  await recordAttempt(client, 'MRM-1', { at: 'a', outcome: 'refused' });
  const two = await recordAttempt(client, 'MRM-1', { at: 'b', outcome: 'refused' });
  assert.equal(anchors['MRM-1'].n, 2);
  assert.equal(anchors['MRM-1'].hash, two.entries[0].hash);
  assert.equal((await checkAttempts(client, 'MRM-1', two)).status, 'verified');
  // an agent tool in another storage context appended entry 3: this context's anchor catches up
  const three = appendAttempt(two, { at: 'c', outcome: 'requested' }, MAX_ATTEMPTS, KEY);
  assert.equal((await checkAttempts(client, 'MRM-1', three)).status, 'verified');
  assert.equal(anchors['MRM-1'].n, 3);
  // a rewritten log does not move the anchor
  const tampered = JSON.parse(JSON.stringify(three));
  tampered.entries[0].outcome = 'approved';
  assert.equal((await checkAttempts(client, 'MRM-1', tampered)).status, 'broken');
  assert.equal(anchors['MRM-1'].n, 3);
  assert.equal((await checkAttempts(client, 'MRM-1', two)).status, 'broken'); // rolled back to 2 entries
});

// ---- revalidation sweep ---------------------------------------------------------------------
const approved = (over = {}) => assess(model({ status: 'Approved', ...over }), undefined, policy({ SHARED_TEAM: 'warn' }));

test('the sweep picks approved models with stale evidence, overdue validation or material change, and says why', () => {
  const stale = approved({ key: 'MRM-7', lastValidated: daysAgo(410) });
  const overdue = approved({ key: 'MRM-8', tier: 'Tier 2', validationDue: daysAgo(20), lastValidated: daysAgo(100) });
  const fine = approved({ key: 'MRM-9' });
  const inValidation = assess(model({ key: 'MRM-10', lastValidated: daysAgo(500) }));
  assert.deepEqual(sweepReasons(fine, null), []);
  assert.match(sweepReasons(stale, null)[0].text, /last validated 410 days ago; the limit for Tier 1 is 365 days/);
  assert.deepEqual(sweepReasons(approved({ key: 'MRM-11' }), { material: true, reasons: ['documentation edited'] }).map((r) => r.code), ['CHANGED_SINCE_APPROVAL']);
  const plan = planSweep([fine, overdue, stale, inValidation], { today: '2026-12-01' });
  assert.deepEqual(plan.selected.map((c) => c.key), ['MRM-7', 'MRM-8']); // highest risk first; the model already in validation is left alone
  assert.equal(plan.scannedApproved, 3);
  assert.equal(plan.selected[0].findingSeverity, 'High'); // evidence can no longer be relied on
  assert.equal(plan.selected[1].findingSeverity, 'Medium'); // a little overdue, evidence still inside its limit
  assert.ok(plan.selected[0].findingSummary.startsWith(SWEEP_MARKER));
  assert.equal(plan.selected[0].targetDate, '2026-12-31'); // Tier 1: 30 days
  assert.equal(plan.selected[1].targetDate, '2027-01-30'); // Tier 2: 60 days
});

test('the sweep is idempotent and bounded: an open sweep finding skips the model, and one run acts on at most three', () => {
  const again = approved({ key: 'MRM-7', lastValidated: daysAgo(410), findings: [{ key: 'MRM-50', summary: `${SWEEP_MARKER} last validated 410 days ago`, severity: 'High', status: 'Open', open: true }] });
  const closed = approved({ key: 'MRM-8', lastValidated: daysAgo(410), findings: [{ key: 'MRM-51', summary: `${SWEEP_MARKER} old`, severity: 'High', status: 'Closed', open: false }] });
  const plan = planSweep([again, closed], { today: '2026-12-01' });
  assert.deepEqual(plan.selected.map((c) => c.key), ['MRM-8']);
  assert.match(plan.skipped[0].because, /already has an open revalidation finding \(MRM-50\)/);
  const many = Array.from({ length: 6 }, (_, i) => approved({ key: `MRM-${20 + i}`, lastValidated: daysAgo(400 + i) }));
  const big = planSweep(many, { today: '2026-12-01' });
  assert.equal(big.selected.length, MAX_SWEEP);
  assert.equal(big.remaining.length, 3);
  assert.equal(sweepSeverity(approved({ validationDue: daysAgo(120) }), [{ code: 'OVERDUE' }]), 'High'); // more than 90 days overdue
});

test('a finding opened by the sweep blocks approval like any other finding, whoever asks', () => {
  const swept = assess(model({ key: 'MRM-7', findings: [finding('MRM-50', 'High')] }), undefined, policy({ SHARED_TEAM: 'warn' }));
  const gate = evaluateGate(swept, validator());
  assert.deepEqual(codes(gate.blockers), ['OPEN_HIGH_FINDINGS']);
  const d = decideApprovalRequest(swept, gate, explainGate(swept, gate), { canComment: true, requesterName: 'Agent user' });
  assert.equal(d.refused, true);
  assert.equal(d.sources[0].ref, 'MRM-50');
});

test('the draft plan page is built from the plan only, escapes text, and says it is not evidence', () => {
  const steps = planSteps(['STALE_EVIDENCE', 'CHANGED_SINCE_APPROVAL']);
  assert.equal(steps.length, 5);
  assert.match(steps[1], /every change recorded since the approval/);
  const html = buildPlanBody({
    items: [{ key: 'MRM-7', url: 'https://x/browse/MRM-7', name: 'PD <Scorecard>', tier: 'Tier 1', owner: 'E. K.', reasons: ['last validated 410 days ago; the limit for Tier 1 is 365 days'], findingKey: 'MRM-50', findingUrl: 'https://x/browse/MRM-50', findingSeverity: 'High', targetDate: '2026-12-31', steps }],
    remaining: [{ key: 'MRM-28', name: 'Haircuts', tier: 'Tier 3', reasons: ['validation was due 2026-11-10, 21 days ago'] }],
    generatedAt: '2026-12-01T10:00:00Z',
    requestedBy: { displayName: 'Val' },
  });
  assert.match(html, /DRAFT revalidation plan/);
  assert.match(html, /will not accept this page in a Validation Evidence field/);
  assert.match(html, /PD &lt;Scorecard&gt;/);
  assert.match(html, /MRM-50/);
  assert.match(html, /Also due, not included in this run/);
  assert.doesNotMatch(html, /undefined/);
});

// ---- attesting entries that predate signing --------------------------------------------------
test('an attestation covers the earlier entries with a signed count and fingerprint, without re-signing them', () => {
  const legacy = { entries: [{ at: '2026-11-30T02:59:00Z', outcome: 'refused', surface: 'rovo' }, { at: '2026-11-30T02:50:00Z', outcome: 'refused', surface: 'mcp' }], total: 2 };
  let log = appendAttempt(legacy, { at: '2026-11-30T03:42:00Z', outcome: 'refused', surface: 'jira-workflow', by: { displayName: 'TV' } }, MAX_ATTEMPTS, KEY);
  assert.equal(verifyChain(log, KEY).legacy, 2);
  const att = makeAttestation(log, { at: '2026-12-01T09:00:00Z', accountId: 'adm', displayName: 'Admin' });
  assert.equal(att.outcome, 'attested');
  assert.deepEqual(att.attests, { count: 2, digest: legacyDigest(legacy.entries) });
  assert.match(att.why, /2 entries recorded before log signing was introduced \(2026-11-30 to 2026-11-30\)/);
  log = appendAttempt(log, att, MAX_ATTEMPTS, KEY);
  const v = verifyChain(log, KEY);
  assert.equal(v.status, 'verified');
  assert.equal(v.legacy, 0);
  assert.equal(v.attested, 2);
  assert.equal(v.attestedBy, 'Admin');
  // the old entries are still exactly as they were: unsigned, unedited
  assert.equal(log.entries.filter((e) => !e.hash).length, 2);
  assert.equal(makeAttestation(log, { at: 'x', displayName: 'Admin' }).attests.count, 2); // could be repeated; nothing to forge
  assert.equal(makeAttestation(appendAttempt(null, { at: 'a' }, MAX_ATTEMPTS, KEY), { at: 'x' }), null); // nothing unsigned, nothing to attest
});

test('after attestation, changing or removing an earlier entry breaks the chain; so does a forged attestation', () => {
  const legacy = { entries: [{ at: '2026-11-30T02:59:00Z', outcome: 'refused', why: 'finding' }, { at: '2026-11-30T02:50:00Z', outcome: 'refused', why: 'finding' }], total: 2 };
  let log = appendAttempt(legacy, { at: '2026-11-30T03:42:00Z', outcome: 'refused' }, MAX_ATTEMPTS, KEY);
  log = appendAttempt(log, makeAttestation(log, { at: '2026-12-01T09:00:00Z', displayName: 'Admin' }), MAX_ATTEMPTS, KEY);
  const edited = JSON.parse(JSON.stringify(log));
  edited.entries[3].outcome = 'approved';
  assert.match(verifyChain(edited, KEY).reason, /covered by the attestation was changed or removed/);
  const removed = { ...log, entries: log.entries.slice(0, 3) };
  assert.equal(verifyChain(removed, KEY).status, 'broken');
  const forged = JSON.parse(JSON.stringify(log));
  forged.entries[3].outcome = 'approved';
  forged.entries[0].attests.digest = legacyDigest(forged.entries.filter((e) => !e.hash)); // attacker updates the fingerprint...
  assert.match(verifyChain(forged, KEY).reason, /entry 2 was altered/); // ...but cannot re-sign the attestation
  // entries signed before attestations existed still verify (the signed text did not change shape)
  assert.equal(verifyChain(chainOf(3), KEY).status, 'verified');
});

// ---- evidence export (CSV + signed summary) ---------------------------------------------------
const evidenceModels = () => {
  const log = chainOf(3); // three refused attempts, signed
  const withLog = { ...assess(model({ key: 'MRM-2', name: 'Vol, "surface" model' })), attempts: log };
  const approvedOld = { ...assess(model({ key: 'MRM-10', status: 'Approved' })), approval: { at: '2026-11-29T17:04:00Z', approvedBy: { displayName: 'Val' }, policyVersion: 0 }, attempts: null };
  return { models: [approvedOld, withLog], log };
};

test('the export has one row per attempt and per approval record, oldest first within a model, with chain status', () => {
  const { models, log } = evidenceModels();
  const chains = { 'MRM-2': verifyChain(log, KEY), 'MRM-10': verifyChain(null, KEY) };
  const rows = buildEvidenceRows(models, chains);
  assert.deepEqual(rows.map((r) => [r.model_key, r.record_type, r.entry_no]), [['MRM-2', 'attempt', 1], ['MRM-2', 'attempt', 2], ['MRM-2', 'attempt', 3], ['MRM-10', 'approval_record', '']]);
  assert.equal(rows[0].outcome, 'Refused');
  assert.equal(rows[0].surface, 'MCP client');
  assert.equal(rows[0].signed, 'yes');
  assert.equal(rows[0].chain_status, 'verified');
  assert.equal(rows[3].actor, 'Val');
  const s = summariseEvidence(rows, models, chains, '2026-12-01T10:00:00Z', { displayName: 'Val' });
  assert.deepEqual([s.rows, s.refused, s.approved, s.chainsVerified, s.chainsBroken, s.modelsWithLog], [4, 3, 1, 1, 0, 1]);
  assert.deepEqual(s.bySurface, { 'Rovo agent': 1, 'MCP client': 2 });
  // a tampered log is exported as broken, and the reason names the entry
  const bad = JSON.parse(JSON.stringify(log));
  bad.entries[1].outcome = 'requested';
  const rows2 = buildEvidenceRows(models, { 'MRM-2': verifyChain(bad, KEY), 'MRM-10': verifyChain(null, KEY) });
  assert.match(rows2[0].chain_status, /^broken: entry 2 was altered \(now reads: Request recorded, Val, 2026-12-01 10:02 UTC\)/);
});

test('the CSV is valid RFC 4180 and safe to open in a spreadsheet', () => {
  const csv = toCsv([{ record_type: 'attempt', model_key: 'MRM-2', model_name: 'Vol, "surface" model', reason: 'line one\nline two', actor: '=HYPERLINK("http://x")' }]);
  const lines = csv.split('\r\n');
  assert.equal(lines[0], CSV_COLUMNS.join(','));
  assert.ok(csv.endsWith('\r\n'));
  assert.ok(csv.includes('"Vol, ""surface"" model"'));
  assert.ok(csv.includes('"line one\nline two"'));
  assert.ok(csv.includes(`"'=HYPERLINK(""http://x"")"`)); // formula neutralised
});

test('the summary signature covers the exact CSV and the exact figures', () => {
  const { models, log } = evidenceModels();
  const chains = { 'MRM-2': verifyChain(log, KEY), 'MRM-10': verifyChain(null, KEY) };
  const rows = buildEvidenceRows(models, chains);
  const csv = toCsv(rows);
  const summary = summariseEvidence(rows, models, chains, '2026-12-01T10:00:00Z', { displayName: 'Val' });
  const signed = signExport(csv, summary, KEY);
  assert.match(signed.csvSha256, /^[0-9a-f]{64}$/);
  assert.equal(verifyExport(csv, summary, signed, KEY), true);
  assert.equal(verifyExport(csv.replace('Refused', 'Approved'), summary, signed, KEY), false); // one cell changed
  assert.equal(verifyExport(csv, { ...summary, refused: 0 }, signed, KEY), false); // one figure changed
  assert.equal(verifyExport(csv, summary, signed, 'another-key'), false);
  assert.equal(verifyExport(csv.split('\r\n').join('\n').trimEnd(), summary, signed, KEY), true); // a copy out of Confluence (LF, no final newline) still verifies
  assert.equal(signExport(csv, summary, null).signature, null); // never claims a signature without a key
  const html = buildEvidenceBody({ csv, summary, signed, chainRows: [{ key: 'MRM-2', name: 'Vol', entries: 3, status: 'verified', reason: '' }] });
  assert.match(html, /Signed summary/);
  assert.ok(html.includes(signed.signature));
  assert.ok(html.includes('CDATA[record_type,model_key'));
  assert.doesNotMatch(html, /undefined/);
});
