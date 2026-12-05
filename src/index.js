import Resolver from '@forge/resolver';
import { Queue } from '@forge/events';
import { kvs } from '@forge/kvs';
import { twoPersonAction } from './lib/twoperson.js';
import { PROGRESS_KEY, pendingSteps, needsResume, recordStep } from './setup-worker.js';
import { makeForgeClient } from './lib/forge-client.js';
import { canBrowse, displayName, getActor, isConfigured, isJiraAdmin, loadChanges, loadInventory, loadModelDirect, ownersInValidation, summarize } from './lib/inventory.js';
import { describeChanges } from './lib/changes.js';
import { assess, evaluateGate, evaluateIndependence, explainGate, today } from './lib/gate.js';
import { refreshStaleSnapshots, withTeamContext } from './lib/teamgraph.js';
import { checkAttempts, makeAttestation, recordAttempt } from './lib/attempts.js';
import { DEFAULT_POLICY, LEVEL_LABELS, RULES, TIER_NAMES, describePolicyChange, normalisePolicy, policyProblems, policySentences, policyTable, previewPolicy } from './lib/policy.js';
import { FRAMEWORKS, MAPPING_DISCLAIMER, RECORD_MAPPING } from './lib/frameworks.js';
import { publishPack } from './lib/pack.js';
import { publishEvidence } from './lib/evidence.js';
import { getSpace, pagePermission } from './lib/confluence.js';
import { DEFAULT_KEYS, VALIDATOR_ROLE } from './lib/config.js';
import { SETUP_STEPS, runSetupStep } from './lib/setup.js';
import { REPORT_ELEMENTS } from './lib/report-screen.js';
import { ATTACKS, runAttackSuite } from './lib/attacks.js';
import { resetJudgeDemo } from './lib/judgedemo.js';
import { approvalGateIn } from './validator.js';
import { requestApprovalIn } from './rovo/actions.js';

/** Keeps the team snapshots the workflow validator relies on fresh (best effort; never fails the view). */
async function healSnapshots(client, viewerId, owners) {
  try {
    const ids = [viewerId, ...(owners || (await ownersInValidation(client)))];
    const n = await refreshStaleSnapshots(client, ids);
    if (n) console.log(`refreshed ${n} team snapshot(s)`);
  } catch (e) {
    console.error('team snapshot refresh failed', e.message);
  }
}

// ---- Dashboard + issue panel: read only, permission-checked per user --------
const resolver = new Resolver();

resolver.define('getDashboard', async ({ context }) => {
  const client = makeForgeClient();
  if (!(await isConfigured(client))) return { configured: false };
  if (!(await canBrowse(client, context.accountId))) return { configured: true, noAccess: true };
  const models = await loadInventory(client);
  // "Changed since approval" for the models that have an approval record (a handful): read live history.
  const changed = [];
  await Promise.all(models.filter((x) => x.approval && x.status === 'Approved').slice(0, 12).map(async (m) => {
    try {
      const c = await loadChanges(client, m);
      m.changes = { material: c.material, total: c.total, summary: describeChanges(c) };
      if (c.total) changed.push({ key: m.key, name: m.name, tier: m.tier, material: c.material, summary: m.changes.summary });
    } catch (e) {
      console.error('change lookup failed', m.key, e);
    }
  }));
  changed.sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));
  await healSnapshots(client, context.accountId, models.filter((m) => m.status === 'In Validation').map((m) => m.ownerAccountId));
  const policy = await client.policy();
  // The policy is sent once, not on every model.
  return { configured: true, asOf: today(), models: models.map(({ policy: _p, ...m }) => m), summary: summarize(models), changed, policy: { version: policy.version, updatedAt: policy.updatedAt, sharedTeam: policy.rules.SHARED_TEAM } };
});

// Issue context panel on Model issues: the gate checklist for this one model, including
// what the independence rule says about the person looking at it.
// Read-only policy view for everyone who can see the inventory (the editable page is admin-only).
resolver.define('getPolicyView', async ({ context }) => {
  const client = makeForgeClient();
  if (!(await isConfigured(client))) return { error: 'The app has not been set up yet.' };
  if (!(await canBrowse(client, context.accountId))) return { error: 'You do not have access to the model inventory.' };
  const policy = await client.policy();
  return { rows: policyTable(policy), sentences: policySentences(policy), version: policy.version };
});

resolver.define('getIssueGate', async ({ context }) => {
  const client = makeForgeClient();
  const key = context.extension?.issue?.key;
  if (!key || !(await isConfigured(client))) return { model: null };
  if (!(await canBrowse(client, context.accountId))) return { model: null };
  const loaded = await loadModelDirect(client, key);
  if (!loaded) return { model: null };
  // Team context from Teamwork Graph, read live as the person looking at the panel.
  const { model, actor, teamContext } = await withTeamContext(client, loaded, await getActor(client, context.accountId));
  await healSnapshots(client, context.accountId);
  const reasons = evaluateIndependence(model, actor);
  let changes = null;
  try {
    const c = await loadChanges(client, model);
    changes = { ...c, summary: describeChanges(c) };
  } catch (e) {
    console.error('change lookup failed', key, e);
  }
  // Why the gate would refuse THIS viewer, with the sources to check (same text as the refusal).
  const explain = explainGate(model, model.status === 'Approved' ? model.gate : evaluateGate(model, actor));
  return {
    model,
    changes,
    explain,
    teamContext,
    attemptChain: await checkAttempts(client, model.key, model.attempts),
    viewerGate: model.status === 'Approved' ? null : evaluateGate(model, actor),
    asOf: today(),
    viewerIsAdmin: await isJiraAdmin(client, context.accountId),
    viewer: { isValidator: actor.isValidator, isOwner: !!model.ownerAccountId && model.ownerAccountId === actor.accountId, canApprove: reasons.length === 0, reasons: reasons.map((r) => r.code), role: VALIDATOR_ROLE },
  };
});

// A Jira administrator vouches for log entries written before signing existed. Appends one signed
// attestation entry (who, when, how many, their fingerprint); the old entries themselves are not rewritten.
// "Reset this demo model": puts a labelled demo model that is Approved back In Validation (the workflow's own
// "Start revalidation"). Any viewer with browse access may use it; real models (no label) are never touched.
resolver.define('resetDemoModel', async ({ context }) => {
  const client = makeForgeClient();
  const key = context.extension?.issue?.key;
  if (!key || !(await isConfigured(client)) || !(await canBrowse(client, context.accountId))) return { reset: false };
  const keys = await resetJudgeDemo(client, { force: true, only: key });
  console.log(`demo reset by ${context.accountId}: ${keys.join(', ') || 'nothing to reset'}`);
  return { reset: keys.includes(key) };
});

// "Try the two-person rule with one account" on the labelled demo model (see src/lib/twoperson.js). Jira admins only.
resolver.define('twoPersonDemo', async ({ payload, context }) => {
  const client = makeForgeClient();
  const key = context.extension?.issue?.key;
  try {
    if (!key || !(await isConfigured(client)) || !(await isJiraAdmin(client, context.accountId))) return { ok: false, error: 'Only a Jira administrator can use the two-person demo.' };
    const said = await twoPersonAction(client, key, String(payload.action), context.accountId);
    console.log(`two-person demo ${payload.action} on ${key} by ${context.accountId}`);
    return { ok: true, said };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

resolver.define('attestAttempts', async ({ context }) => {
  const client = makeForgeClient();
  const key = context.extension?.issue?.key;
  if (!key || !(await isConfigured(client))) return { ok: false, error: 'Not available here.' };
  if (!(await isJiraAdmin(client, context.accountId))) return { ok: false, error: 'Only a Jira administrator can attest earlier log entries.' };
  const model = await loadModelDirect(client, key);
  if (!model) return { ok: false, error: 'This work item is not in the model inventory.' };
  const before = await checkAttempts(client, key, model.attempts);
  if (before.status === 'broken') return { ok: false, error: 'The log does not verify, so it cannot be attested.' };
  const entry = makeAttestation(model.attempts, { at: new Date().toISOString(), accountId: context.accountId, displayName: await displayName(client, context.accountId) });
  if (!entry) return { ok: true, nothingToDo: true };
  await recordAttempt(client, key, entry);
  return { ok: true };
});

// One click: an exam-ready snapshot page in Confluence, written on behalf of the person who asked.
resolver.define('generatePack', async ({ context }) => {
  const client = makeForgeClient();
  try {
    if (!(await isConfigured(client))) return { error: 'The app has not been set up yet.' };
    if (!(await canBrowse(client, context.accountId))) return { error: 'You do not have access to the model inventory.' };
    const space = await getSpace(client);
    if (!space) return { error: 'The Model Risk Confluence space does not exist yet.' };
    if (!(await pagePermission(client, space.homepageId, context.accountId, 'update'))) return { error: 'You need edit permission in the model-risk Confluence space to generate a regulator pack.' };
    const requestedBy = { accountId: context.accountId, displayName: await displayName(client, context.accountId) };
    return await publishPack(client, requestedBy);
  } catch (e) {
    console.error('pack failed', e);
    return { error: `The pack could not be generated: ${e.message}` };
  }
});

// One click: every attempt, refusal and approval as a CSV with a signed summary, on a Confluence page.
resolver.define('exportEvidence', async ({ context }) => {
  const client = makeForgeClient();
  try {
    if (!(await isConfigured(client))) return { error: 'The app has not been set up yet.' };
    if (!(await canBrowse(client, context.accountId))) return { error: 'You do not have access to the model inventory.' };
    const space = await getSpace(client);
    if (!space) return { error: 'The Model Risk Confluence space does not exist yet.' };
    if (!(await pagePermission(client, space.homepageId, context.accountId, 'update'))) return { error: 'You need edit permission in the model-risk Confluence space to export evidence.' };
    const requestedBy = { accountId: context.accountId, displayName: await displayName(client, context.accountId) };
    const models = await loadInventory(client);
    return await publishEvidence(client, models, (key, attempts) => checkAttempts(client, key, attempts), requestedBy);
  } catch (e) {
    console.error('evidence export failed', e);
    return { error: `The evidence export could not be generated: ${e.message}` };
  }
});

export const handler = resolver.getDefinitions();

// ---- Setup (jira:adminPage) ------------------------------------------------
// The admin page is only shown to Jira admins; the explicit check is defence in depth.
const admin = new Resolver();

admin.define('getSetupStatus', async ({ context }) => {
  const client = makeForgeClient();
  if (!(await isJiraAdmin(client, context.accountId))) return { forbidden: true };
  const configured = await isConfigured(client);
  let modelCount = 0;
  if (configured) modelCount = (await loadInventory(client)).length;
  return { configured, modelCount, steps: SETUP_STEPS, keys: configured ? await client.keys() : DEFAULT_KEYS };
});

// Background setup: queue all steps; the worker (src/setup-worker.js) runs them even if the page is closed.
admin.define('startSetup', async ({ payload, context }) => {
  const client = makeForgeClient();
  if (!(await isJiraAdmin(client, context.accountId))) return { ok: false, error: 'Only Jira administrators can run setup.' };
  const steps = (payload.steps || []).map(String);
  const at = new Date().toISOString();
  // The run is recorded first (who, which steps, which keys), so it can be resumed whichever way it is driven.
  const prev = (await kvs.get(PROGRESS_KEY)) || null;
  const keep = {};
  if (prev && prev.steps) for (const [k, v] of Object.entries(prev.steps)) if (v && v.state === 'done' && steps.includes(k)) keep[k] = v;
  await kvs.set(PROGRESS_KEY, { steps: keep, running: true, startedAt: at, lastActivityAt: at, queued: steps, accountId: context.accountId, keys: payload.keys, mode: 'background' });
  try {
    await new Queue({ key: 'mrm-setup' }).push([{ body: { steps } }]);
    return { ok: true };
  } catch (e) {
    // No background queue on this site: the page drives the steps, and the five-minute trigger resumes them if the page closes.
    console.error('setup queue push failed; page-driven setup with background resume', e.message);
    const p = await kvs.get(PROGRESS_KEY);
    await kvs.set(PROGRESS_KEY, { ...p, mode: 'page' });
    return { ok: false, error: e.message };
  }
});
// Called by the setup page when it opens: a run left half-way is resumed (steps are idempotent).
admin.define('resumeInfo', async ({ context }) => {
  const client = makeForgeClient();
  if (!(await isJiraAdmin(client, context.accountId))) return { forbidden: true };
  const p = (await kvs.get(PROGRESS_KEY)) || null;
  const failed = !!p && Object.values(p.steps || {}).some((s) => s && s.state === 'failed');
  return { progress: p, pending: failed ? [] : pendingSteps(p), resume: needsResume(p) };
});
admin.define('getSetupProgress', async ({ context }) => {
  const client = makeForgeClient();
  if (!(await isJiraAdmin(client, context.accountId))) return { forbidden: true };
  return (await kvs.get(PROGRESS_KEY)) || null;
});

admin.define('runSetupStep', async ({ payload, context }) => {
  const client = makeForgeClient();
  try {
    if (!(await isJiraAdmin(client, context.accountId))) return { ok: false, error: 'Only Jira administrators can run setup.' };
    const prog = (await kvs.get(PROGRESS_KEY)) || {};
    const keys = payload.keys || (payload.step === 'jira' ? prog.keys : undefined);
    const detail = await runSetupStep(client, payload.step, { accountId: prog.accountId || context.accountId, keys });
    await recordStep(payload.step, { state: 'done', detail });
    return { ok: true, detail };
  } catch (e) {
    console.error('setup step failed', payload.step, e);
    await recordStep(payload.step, { state: 'failed', detail: e.message }).catch(() => {});
    return { ok: false, error: e.message };
  }
});

// ---- Gate policy (second admin page) ----------------------------------------
const rulesForUi = () => RULES.map((r) => ({ code: r.code, group: r.group, label: r.label, help: r.help, default: r.default, allowed: r.allowed.map((v) => ({ value: v, label: LEVEL_LABELS[v] })) }));

admin.define('getPolicy', async ({ context }) => {
  const client = makeForgeClient();
  if (!(await isJiraAdmin(client, context.accountId))) return { forbidden: true };
  const policy = await client.policy();
  // Keep the published read-only copy in step with the authoritative policy (self-healing).
  if (policy.version && (await isConfigured(client))) await client.publishPolicy();
  return {
    policy,
    defaults: DEFAULT_POLICY,
    rules: rulesForUi(),
    reportElements: REPORT_ELEMENTS.map((e) => ({ id: e.id, label: e.label, sr117: e.sr117 })),
    tiers: TIER_NAMES,
    table: policyTable(policy),
    frameworks: FRAMEWORKS,
    recordMapping: RECORD_MAPPING,
    disclaimer: MAPPING_DISCLAIMER,
    log: await client.policyLog(),
    configured: await isConfigured(client),
  };
});

// What a proposed policy would change for the models in validation, before anything is saved.
admin.define('previewPolicy', async ({ payload, context }) => {
  const client = makeForgeClient();
  if (!(await isJiraAdmin(client, context.accountId))) return { error: 'Only Jira administrators can change the gate policy.' };
  const problems = policyProblems(payload.policy);
  if (problems.length) return { problems };
  if (!(await isConfigured(client))) return { preview: null };
  const current = await client.policy();
  const proposed = normalisePolicy({ ...payload.policy, version: current.version });
  const models = await loadInventory(client);
  return { preview: previewPolicy(models, current, proposed, (m, p) => assess(m, undefined, p).gate), changes: describePolicyChange(current, proposed) };
});

admin.define('savePolicy', async ({ payload, context }) => {
  const client = makeForgeClient();
  try {
    if (!(await isJiraAdmin(client, context.accountId))) return { ok: false, error: 'Only Jira administrators can change the gate policy.' };
    const problems = policyProblems(payload.policy);
    if (problems.length) return { ok: false, problems };
    const current = await client.policy();
    const changes = describePolicyChange(current, payload.reset ? DEFAULT_POLICY : payload.policy);
    if (!changes.length) return { ok: true, unchanged: true, policy: current };
    const by = { accountId: context.accountId, displayName: await displayName(client, context.accountId) };
    const at = new Date().toISOString();
    const next = normalisePolicy({ ...(payload.reset ? DEFAULT_POLICY : payload.policy), version: current.version + 1, updatedAt: at, updatedBy: by });
    // Every change is logged with who, when and what: the policy of a control is itself controlled.
    const saved = await client.setPolicy(next, { version: next.version, at, by, changes });
    return { ok: true, policy: saved, table: policyTable(saved), log: await client.policyLog() };
  } catch (e) {
    console.error('policy save failed', e);
    return { ok: false, error: e.message };
  }
});

// The attack suite: 25 attempts to get a model approved that should not be, run through the deployed
// validator and request-approval code under the policy in force. It runs in a sandbox and writes nothing.
admin.define('runAttackSuite', async ({ context }) => {
  const client = makeForgeClient();
  try {
    if (!(await isJiraAdmin(client, context.accountId))) return { error: 'Only Jira administrators can run the attack suite.' };
    if (!(await isConfigured(client))) return { error: 'Run setup first: there is no gate to attack yet.' };
    return await runAttackSuite(client, { approve: approvalGateIn, request: requestApprovalIn });
  } catch (e) {
    console.error('attack suite failed', e);
    return { error: `The attack suite could not run: ${e.message}` };
  }
});

// One click, no second user needed: the real gate decides two sandbox approvals - a validator on the same Atlassian team as
// the owner (refused, team named) and one on a different team (approved). Sandbox people; nothing on the site changes.
admin.define('runTeamDemo', async ({ context }) => {
  const client = makeForgeClient();
  try {
    if (!(await isJiraAdmin(client, context.accountId))) return { error: 'Only Jira administrators can run the demo.' };
    if (!(await isConfigured(client))) return { error: 'Run setup first.' };
    const out = await runAttackSuite(client, { approve: approvalGateIn, request: requestApprovalIn }, ATTACKS.filter((a) => a.id === 'B7'));
    const b7 = out.results[0];
    return { sameTeam: { refused: b7.refused, reason: b7.reason }, otherTeam: { approved: out.control.passed, reason: out.control.passed ? 'Approved: no shared team, and every other check passes.' : out.control.reason } };
  } catch (e) {
    console.error('team demo failed', e);
    return { error: `The demo could not run: ${e.message}` };
  }
});

export const adminHandler = admin.getDefinitions();

// ---- Workflow validator, approval record trigger, Rovo actions --------------
export { approvalGate } from './validator.js';
export { onIssueUpdated } from './approval-record.js';
export { setupWorker, setupResume } from './setup-worker.js';

/** Hourly: puts labelled judge-demo models that were approved back In Validation, so the success path is always open. */
export async function judgeDemoReset() {
  try {
    const client = makeForgeClient();
    if (!(await isConfigured(client))) return;
    const keys = await resetJudgeDemo(client);
    if (keys.length) console.log(`judge demo reset: ${keys.join(', ')}`);
  } catch (e) {
    console.error('judge demo reset failed', e.message);
  }
}
export { listModelGaps, getModelDossier, checkApprovalReadiness, publishValidationSummary, whatChangedSinceApproval, generateRegulatorPack, getGatePolicy, getRegulatorPackData, getTeamContext, requestApproval, planRevalidationSweep, runRevalidationSweep } from './rovo/actions.js';
