import Resolver from '@forge/resolver';
import { makeForgeClient } from './lib/forge-client.js';
import { canBrowse, displayName, getActor, isConfigured, isJiraAdmin, loadChanges, loadInventory, loadModelDirect, summarize } from './lib/inventory.js';
import { describeChanges } from './lib/changes.js';
import { assess, evaluateGate, evaluateIndependence, explainGate, today } from './lib/gate.js';
import { withTeamContext } from './lib/teamgraph.js';
import { checkAttempts, makeAttestation, recordAttempt } from './lib/attempts.js';
import { DEFAULT_POLICY, LEVEL_LABELS, RULES, TIER_NAMES, describePolicyChange, normalisePolicy, policyProblems, policyTable, previewPolicy } from './lib/policy.js';
import { FRAMEWORKS, MAPPING_DISCLAIMER, RECORD_MAPPING } from './lib/frameworks.js';
import { publishPack } from './lib/pack.js';
import { publishEvidence } from './lib/evidence.js';
import { getSpace, pagePermission } from './lib/confluence.js';
import { DEFAULT_KEYS, VALIDATOR_ROLE } from './lib/config.js';
import { SETUP_STEPS, runSetupStep } from './lib/setup.js';
import { runAttackSuite } from './lib/attacks.js';
import { approvalGateIn } from './validator.js';
import { requestApprovalIn } from './rovo/actions.js';

// ---- Dashboard + issue panel: read only, permission-checked per user --------
const resolver = new Resolver();

resolver.define('getDashboard', async ({ context }) => {
  const client = makeForgeClient();
  if (!(await isConfigured(client))) return { configured: false };
  if (!(await canBrowse(client, context.accountId))) return { configured: true, noAccess: true };
  const models = await loadInventory(client);
  // "Changed since approval" for the models that have an approval record (a handful): read live history.
  const changed = [];
  for (const m of models.filter((x) => x.approval && x.status === 'Approved').slice(0, 12)) {
    try {
      const full = await loadModelDirect(client, m.key);
      const c = await loadChanges(client, full);
      m.changes = { material: c.material, total: c.total, summary: describeChanges(c) };
      if (c.total) changed.push({ key: m.key, name: m.name, tier: m.tier, material: c.material, summary: m.changes.summary });
    } catch (e) {
      console.error('change lookup failed', m.key, e);
    }
  }
  const policy = await client.policy();
  // The policy is sent once, not on every model.
  return { configured: true, asOf: today(), models: models.map(({ policy: _p, ...m }) => m), summary: summarize(models), changed, policy: { version: policy.version, updatedAt: policy.updatedAt, sharedTeam: policy.rules.SHARED_TEAM } };
});

// Issue context panel on Model issues: the gate checklist for this one model, including
// what the independence rule says about the person looking at it.
resolver.define('getIssueGate', async ({ context }) => {
  const client = makeForgeClient();
  const key = context.extension?.issue?.key;
  if (!key || !(await isConfigured(client))) return { model: null };
  if (!(await canBrowse(client, context.accountId))) return { model: null };
  const loaded = await loadModelDirect(client, key);
  if (!loaded) return { model: null };
  // Team context from Teamwork Graph, read live as the person looking at the panel.
  const { model, actor, teamContext } = await withTeamContext(client, loaded, await getActor(client, context.accountId));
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

admin.define('runSetupStep', async ({ payload, context }) => {
  const client = makeForgeClient();
  try {
    if (!(await isJiraAdmin(client, context.accountId))) return { ok: false, error: 'Only Jira administrators can run setup.' };
    const detail = await runSetupStep(client, payload.step, { accountId: context.accountId, keys: payload.keys });
    return { ok: true, detail };
  } catch (e) {
    console.error('setup step failed', payload.step, e);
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

export const adminHandler = admin.getDefinitions();

// ---- Workflow validator, approval record trigger, Rovo actions --------------
export { approvalGate } from './validator.js';
export { onIssueUpdated } from './approval-record.js';
export { listModelGaps, getModelDossier, checkApprovalReadiness, publishValidationSummary, whatChangedSinceApproval, generateRegulatorPack, getGatePolicy, getRegulatorPackData, getTeamContext, requestApproval, planRevalidationSweep, runRevalidationSweep } from './rovo/actions.js';
