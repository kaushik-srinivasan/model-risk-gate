// R19: one source of truth across surfaces, and fail-closed independence / revalidation rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateGate, independenceItems } from '../src/lib/gate.js';
import { DEFAULT_POLICY, levelFor, normalisePolicy } from '../src/lib/policy.js';

const model = (over = {}) => ({ key: 'MRM-1', name: 'M', tier: 'Tier 2', status: 'In Validation', ownerAccountId: 'owner-1', evidenceUrl: 'https://x/wiki/p/1', documentationUrl: 'https://x/wiki/p/2', lastValidated: new Date().toISOString().slice(0, 10), findings: [], ...over });
const validator = { accountId: 'val-1', isValidator: true };
const codes = (xs) => xs.map((x) => x.code);

test('an open "Revalidation required" finding blocks whatever its severity; a closed one does not', () => {
  const f = (state) => ({ key: 'MRM-9', severity: 'Medium', summary: 'Revalidation required: material change since approval', open: state === 'open' });
  assert.deepEqual(codes(evaluateGate(model({ findings: [f('open')] })).blockers), ['REVALIDATION_REQUIRED']);
  assert.equal(evaluateGate(model({ findings: [f('closed')] })).ok, true);
  // an ordinary Medium finding still only warns
  assert.equal(evaluateGate(model({ findings: [{ key: 'MRM-8', severity: 'Medium', summary: 'Threshold not documented', open: true }] })).ok, true);
  const relaxed = normalisePolicy({ rules: { REVALIDATION_REQUIRED: 'warn' } });
  assert.equal(evaluateGate(model({ findings: [f('open')] }), undefined, relaxed).ok, true);
});

test('team data that could not be read fails closed for Tiers 1-2 and warns for Tier 3', () => {
  // withTeamContext ran (fields present) but returned nothing usable
  const unread = { ownerTeams: null };
  const actor = { ...validator, teams: null };
  assert.deepEqual(codes(independenceItems(model(unread), actor).filter((i) => i.level === 'block')), ['TEAM_CONTEXT_UNAVAILABLE']);
  assert.equal(independenceItems(model({ ...unread, tier: 'Tier 1' }), actor)[0].level, 'block');
  assert.equal(independenceItems(model({ ...unread, tier: 'Tier 3' }), actor)[0].level, 'warn');
  // known teams that do not overlap pass; no lookup at all (pure callers) adds nothing
  assert.deepEqual(independenceItems(model({ ownerTeams: [{ id: 'a', name: 'Desk' }] }), { ...validator, teams: [{ id: 'b', name: 'Validation' }] }), []);
  assert.deepEqual(independenceItems(model(), validator), []);
  // the rule switched to warn / off follows the policy
  assert.equal(independenceItems(model(unread), actor, normalisePolicy({ rules: { SHARED_TEAM: 'warn' } })).length, 0);
});

test('shipped defaults: stale evidence blocks Tier 1, owner unknown blocks Tiers 1-2', () => {
  assert.equal(DEFAULT_POLICY.rules.STALE_EVIDENCE, 'block-tier1');
  assert.equal(DEFAULT_POLICY.rules.OWNER_UNKNOWN, 'block-tier12');
  assert.equal(levelFor(DEFAULT_POLICY, 'OWNER_UNKNOWN', 'Tier 2'), 'block');
  assert.equal(levelFor(DEFAULT_POLICY, 'OWNER_UNKNOWN', 'Tier 3'), 'warn');
  // a policy saved before R19 keeps its explicit choices and gets the new rules at their defaults
  const old = normalisePolicy({ version: 6, rules: { STALE_EVIDENCE: 'warn' } });
  assert.equal(old.rules.STALE_EVIDENCE, 'warn');
  assert.equal(old.rules.OWNER_UNKNOWN, 'block-tier12');
  assert.equal(old.rules.REVALIDATION_REQUIRED, 'block');
});

test('team snapshots heal themselves: missing or older than 7 days are re-read live, fresh ones are left alone', async () => {
  const { refreshStaleSnapshots } = await import('../src/lib/teamgraph.js');
  const now = Date.parse('2026-12-01T12:00:00Z');
  const store = {
    fresh: { teams: [{ id: 't', name: 'T' }], at: '2026-11-30T12:00:00Z' },
    old: { teams: [], at: '2026-11-20T12:00:00Z' },
  };
  const read = [];
  const client = {
    getTeamSnapshot: async (id) => store[id] || null,
    setTeamSnapshot: async (id, snap) => { store[id] = snap; },
    graph: async (q, v) => { const id = v.userId.split('/').pop(); read.push(id); if (id === 'broken') throw new Error('graph down'); return { data: { atlassianUserInTeams: { edges: [{ node: { id: 'x', displayName: 'X' } }] } } }; },
  };
  const n = await refreshStaleSnapshots(client, ['fresh', 'old', 'missing', 'broken', 'old', null], { nowMs: now });
  assert.deepEqual(read.sort(), ['broken', 'missing', 'old']);
  assert.equal(n, 2);
  assert.equal(store.old.teams[0].name, 'X');
  assert.equal(await refreshStaleSnapshots({}, ['a']), 0); // no graph access: nothing to do
});

test('the judge demo resets itself: only labelled Approved models, only after 30 minutes, only through "Start revalidation"', async () => {
  const { needsReset, resetJudgeDemo, JUDGE_DEMO_LABEL } = await import('../src/lib/judgedemo.js');
  const now = Date.parse('2026-12-01T12:00:00Z');
  const L = [JUDGE_DEMO_LABEL];
  assert.equal(needsReset({ status: 'Approved', labels: L, approvedAt: '2026-12-01T11:00:00Z' }, now), true);
  assert.equal(needsReset({ status: 'Approved', labels: L, approvedAt: '2026-12-01T11:45:00Z' }, now), false); // a reviewer may still be looking
  assert.equal(needsReset({ status: 'Approved', labels: [], approvedAt: '2026-12-01T09:00:00Z' }, now), false); // never touches real models
  assert.equal(needsReset({ status: 'In Validation', labels: L, approvedAt: null }, now), false);
  const posted = [];
  const client = {
    keys: async () => ({ projectKey: 'MRM' }),
    jira: async (method, path, body) => {
      if (path === '/rest/api/3/field' || path.startsWith('/rest/api/3/field/search')) return path.includes('search') ? { values: [], isLast: true } : [];
      if (path === '/rest/api/3/search/jql') {
        assert.match(body.jql, /labels = "judge-demo" AND status = "Approved"/);
        return { issues: [
          { key: 'MRM-35', fields: { status: { name: 'Approved' }, labels: L }, properties: { 'mrm.approval': { at: '2026-12-01T10:00:00Z' } } },
          { key: 'MRM-36', fields: { status: { name: 'Approved' }, labels: L }, properties: { 'mrm.approval': { at: '2026-12-01T11:50:00Z' } } },
        ] };
      }
      if (path.endsWith('/transitions') && method === 'GET') return { transitions: [{ id: '41', name: 'Start revalidation' }, { id: '51', name: 'Retire' }] };
      if (path.endsWith('/transitions') && method === 'POST') { posted.push([path, body.transition.id]); return null; }
      throw new Error(`unexpected ${method} ${path}`);
    },
  };
  assert.deepEqual(await resetJudgeDemo(client, { nowMs: now }), ['MRM-35']);
  assert.deepEqual(posted, [['/rest/api/3/issue/MRM-35/transitions', '41']]);
  // the panel's "Reset this demo model" button: forced, and only the work item it was pressed on
  posted.length = 0;
  assert.deepEqual(await resetJudgeDemo(client, { nowMs: now, force: true, only: 'MRM-36' }), ['MRM-36']);
  assert.deepEqual(posted, [['/rest/api/3/issue/MRM-36/transitions', '41']]);
});

test('setup can still seed every Approved demo model through the gate (the app replays historical approvals)', async () => {
  const { MODELS } = await import('../src/lib/seed-data.js');
  const { assess } = await import('../src/lib/gate.js');
  const day = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
  const app = { accountId: 'app', isApp: true, isValidator: false };
  for (const m of MODELS.filter((x) => ['Approved', 'Retired'].includes(x.status) && x.evidence === true)) {
    const model = assess({ key: 'MRM-X', name: m.name, tier: m.tier, status: 'In Validation', evidenceUrl: 'https://x/wiki/p/1', documentationUrl: m.doc ? 'https://x/wiki/p/2' : null, lastValidated: day(m.validatedAgo || 30), modelType: m.type, aiRiskClass: m.aiClass || null, aiImpactAssessmentUrl: m.aiAssessment ? 'https://x/wiki/p/3' : null, findings: [] });
    const g = evaluateGate(model, app);
    assert.equal(g.ok, true, `${m.name}: ${g.blockers.map((b) => b.code).join(',')}`);
  }
  // a person approving the same stale Tier 1 model today is refused
  const cva = MODELS.find((x) => x.name === 'CVA Monte Carlo Exposure Engine');
  const today = assess({ key: 'MRM-X', name: cva.name, tier: 'Tier 1', status: 'In Validation', ownerAccountId: 'o', evidenceUrl: 'https://x/wiki/p/1', documentationUrl: 'https://x/wiki/p/2', lastValidated: day(cva.validatedAgo), findings: [] });
  assert.ok(evaluateGate(today, { accountId: 'v', isValidator: true }).blockers.some((b) => b.code === 'STALE_EVIDENCE'));
});

test('the regulator pack reads change histories in parallel from the inventory, without reloading each model', async () => {
  const { packData } = await import('../src/lib/pack.js');
  const names = ['Model Tier', 'Model Type', 'Model Owner', 'Model Owner (User)', 'Validation Due', 'Last Validated', 'Validation Evidence', 'Model Documentation', 'Finding Severity'];
  const fields = names.map((name, i) => ({ custom: true, name, id: `customfield_${i}` }));
  let inFlight = 0;
  let maxInFlight = 0;
  const direct = [];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const issues = [1, 2, 3, 4, 5].map((n) => ({ key: `MRM-${n}`, id: String(n), fields: { summary: `M${n}`, status: { name: 'Approved', statusCategory: { key: 'done' } }, issuetype: { name: 'Model' }, issuelinks: [], updated: '2026-11-01', created: '2026-01-01', customfield_0: { value: 'Tier 2' } }, properties: { 'mrm.approval': { at: '2026-11-01T00:00:00Z' } } }));
  const client = {
    keys: async () => ({ projectKey: 'MRM', spaceKey: 'MRM' }),
    policy: async () => (await import('../src/lib/policy.js')).DEFAULT_POLICY,
    async jira(method, path) {
      if (path.endsWith('/serverInfo')) return { baseUrl: 'https://x.atlassian.net' };
      if (path === '/rest/api/3/field' || path.startsWith('/rest/api/3/field/search')) return path.includes('search') ? { values: fields, isLast: true } : fields;
      if (path === '/rest/api/3/search/jql') return { issues };
      if (path.includes('/changelog')) {
        inFlight += 1; maxInFlight = Math.max(maxInFlight, inFlight);
        await sleep(30);
        inFlight -= 1;
        return { values: [], isLast: true };
      }
      if (/^\/rest\/api\/3\/issue\/MRM-\d+\?/.test(path)) { direct.push(path); return {}; }
      if (path.startsWith('/rest/api/3/project/')) return { id: '10000', key: 'MRM' };
      if (path.includes('/properties/')) return { value: {} };
      throw new Error(`unexpected ${method} ${path}`);
    },
    async conf() { return { results: [] }; },
  };
  const t0 = Date.now();
  const data = await packData(client);
  assert.ok(data);
  assert.equal(direct.length, 0, 'no per-model reload');
  assert.ok(maxInFlight > 1, `histories read in parallel (max ${maxInFlight} at once)`);
  assert.ok(Date.now() - t0 < 5 * 30 + 500);
});

test('an app or AI-agent account can never sign off; the app itself only while setup is seeding', async () => {
  const { getActor } = await import('../src/lib/inventory.js');
  const { independenceItems } = await import('../src/lib/gate.js');
  const role = { actors: [{ actorUser: { accountId: 'agent-1' } }, { actorUser: { accountId: 'app-self' } }, { actorUser: { accountId: 'person-1' } }] };
  let seeding = false;
  const client = {
    keys: async () => ({ projectKey: 'MRM' }),
    appAccountId: async () => 'app-self',
    seedingActive: async () => seeding,
    jira: async (m, path) => {
      if (path.startsWith('/rest/api/3/user?accountId=')) return { accountType: path.includes('agent-1') ? 'app' : 'atlassian' };
      if (path.startsWith('/rest/api/3/project/MRM/role')) return path.endsWith('/role') ? { 'Model Validators': 'https://x/rest/api/3/project/MRM/role/1' } : role;
      if (path.startsWith('/rest/api/3/project/MRM')) return { id: '1', key: 'MRM', properties: {} };
      if (path.includes('/properties/')) return { value: {} };
      throw new Error(`unexpected ${path}`);
    },
    cache: {},
  };
  const m = { key: 'MRM-1', tier: 'Tier 3', ownerAccountId: null, findings: [] };
  const a = await getActor(client, 'agent-1');
  assert.equal(a.isValidator, true);
  assert.equal(a.isAgent, true);
  assert.deepEqual(independenceItems(m, a).map((i) => i.code), ['AGENT_CANNOT_SIGN_OFF']);
  // the app's own account outside setup is an agent; inside the seeding window it replays demo approvals
  assert.deepEqual(independenceItems(m, { accountId: 'app-self', isApp: false, isAgent: true, isValidator: true }).map((i) => i.code), ['AGENT_CANNOT_SIGN_OFF']);
  assert.deepEqual(independenceItems(m, { accountId: 'app-self', isApp: true, isAgent: false }), []);
  seeding = true;
  const self = await getActor(client, 'app-self');
  assert.equal(self.isApp, true);
  assert.equal(self.isAgent, false);
  seeding = false;
  assert.equal((await getActor(client, 'app-self')).isAgent, true);
  assert.equal((await getActor(client, 'person-1')).isAgent, false);
});

test('in the sandbox, an AI-agent account in the validators role is refused on a clean model (not part of the 33-attack showcase)', async () => {
  const { runAttackSuite } = await import('../src/lib/attacks.js');
  const { standInSite } = await import('../scripts/attack-suite.mjs');
  const { approvalGateIn } = await import('../src/validator.js');
  const { requestApprovalIn } = await import('../src/rovo/actions.js');
  const log = console.log; const err = console.error; console.log = () => {}; console.error = () => {};
  try {
    const out = await runAttackSuite(standInSite(), { approve: approvalGateIn, request: requestApprovalIn }, [{ id: 'X1', group: 'Extra', title: 'agent account approves', relies: 'AGENT_CANNOT_SIGN_OFF', via: 'approve', as: 'agentAccount', model: {} }]);
    assert.equal(out.results[0].refused, true);
    assert.deepEqual(out.results[0].codes, ['AGENT_CANNOT_SIGN_OFF']);
    assert.equal(out.control.passed, true);
  } finally { console.log = log; console.error = err; }
});

test('an owner known to be in no team (the demo stand-in) cannot share a team: passes even when the approver\'s teams are unread', async () => {
  const { independenceItems } = await import('../src/lib/gate.js');
  const m = { key: 'MRM-18', tier: 'Tier 2', ownerAccountId: 'app-self', ownerTeams: [], findings: [] };
  assert.deepEqual(independenceItems(m, { accountId: 'person-1', isValidator: true, teams: null }), []);
  // the strict level still demands both people in a team
  const strict = normalisePolicy({ rules: { SHARED_TEAM: 'block-strict' } });
  assert.deepEqual(independenceItems(m, { accountId: 'person-1', isValidator: true, teams: [{ id: 't', name: 'T' }] }, strict).map((i) => i.code), ['TEAM_CONTEXT_UNAVAILABLE']);
});
