// Rovo actions. Each one returns compact JSON; the agent turns it into prose.
// The actions never trust the LLM for facts: everything is re-read from Jira.
// Every action first checks that the PERSON asking may browse the model-risk project (and,
// for page text, may read the Confluence page), so the agent cannot be used to see past
// someone's permissions.
import { makeForgeClient } from '../lib/forge-client.js';
import { canBrowse, displayName, findModel, getActor, isConfigured, loadChanges, loadInventory, loadModelDirect, projectWriteAccess, summarize, withOwnerHistory } from '../lib/inventory.js';
import { describeChanges } from '../lib/changes.js';
import { canReadPage, findPage, getSpace, pagePermission, readPageText } from '../lib/confluence.js';
import { publishProblem, publishSummary } from '../lib/summary.js';
import { decideApprovalRequest } from '../lib/approval.js';
import { MAX_SWEEP, planSweep, runSweep } from '../lib/sweep.js';
import { SURFACES, checkAttempts, describeAttempt, makeAttempt, recordAttempt, summariseAttempts, surfaceOf } from '../lib/attempts.js';
import { evaluateGate, explainGate, independenceItems, today } from '../lib/gate.js';
import { withTeamContext } from '../lib/teamgraph.js';
import { policySentences, policyTable } from '../lib/policy.js';
import { FRAMEWORKS, MAPPING_DISCLAIMER, RECORD_MAPPING } from '../lib/frameworks.js';
import { packData, publishPack } from '../lib/pack.js';
import { PARENTS, VALIDATOR_ROLE } from '../lib/config.js';

// Rovo passes the person who is chatting as context.principal.accountId.
const who = (context) => (context && (context.accountId || (context.principal && context.principal.accountId))) || null;

const NOT_SET_UP = { error: 'The Model Risk app has not been set up on this site yet. A Jira admin must open Jira settings > Apps > "Model Risk Gate setup and policy" and run setup.' };
const NO_ACCESS = { error: 'You do not have permission to browse the model-risk project, so I cannot show you the inventory. Ask a Jira admin for access.' };

// Compact view of a model for list answers.
const GAP_LABELS = { overdue: 'Overdue', staleEvidence: 'Stale evidence', missingEvidence: 'Missing evidence', missingDocumentation: 'No documentation linked', openHighFindings: 'Open High-severity finding' };
const brief = (m) => ({
  key: m.key,
  url: m.url,
  name: m.name,
  tier: m.tier,
  type: m.modelType,
  owner: m.owner,
  status: m.status,
  validationDue: m.validationDue,
  daysOverdue: m.daysOverdue,
  overdueLabel: m.historicalReplay ? 'No current date (historical public-record replay)' : m.daysOverdue ? `${m.daysOverdue} days` : 'Not overdue',
  daysUntilDue: m.daysOverdue ? null : m.daysToDue,
  lastValidated: m.lastValidated,
  hasValidationEvidence: !!m.evidenceUrl && !m.evidenceIsDraft,
  evidenceAgeDays: m.evidenceAgeDays,
  evidenceMaxAgeDaysForTier: m.evidenceMaxAgeDays,
  evidenceIsStale: m.flags.staleEvidence,
  ...(m.isAi ? { aiRiskClass: m.aiRiskClass || 'Not classified', aiImpactAssessmentLinked: !!m.aiImpactAssessmentUrl } : {}),
  openFindings: m.openFindings,
  openHighFindings: m.openHighFindings,
  // Plain labels for people (the agent copies them into tables as they are).
  gaps: Object.entries(m.flags)
    .filter(([, v]) => v)
    .map(([k]) => GAP_LABELS[k] || k),
  riskScore: m.riskScore,
});

const INDEPENDENCE_NOTE = `Approval must be made by an independent validator: someone in the "${VALIDATOR_ROLE}" project role who is not the model's owner. Team membership from Atlassian Teamwork Graph is checked too: sharing a team with the owner is a warning or a refusal, depending on the site's policy. The Jira workflow enforces this.`;

async function guard(context, fn, given) {
  // One client per invocation: nothing site-specific survives in module scope.
  const client = given || makeForgeClient();
  try {
    // Actions may run in the Confluence installation's context: pick up the published keys and policy.
    await client.useReportingContext();
    if (!(await isConfigured(client))) return NOT_SET_UP;
    if (!(await canBrowse(client, who(context)))) return NO_ACCESS;
    return await fn(client);
  } catch (e) {
    console.error('action failed', e);
    return { error: `The action failed: ${e.message}` };
  }
}

async function resolveModel(client, ref) {
  const { model, candidates } = await findModel(client, ref);
  if (model) return { model };
  if (candidates && candidates.length) {
    return { problem: { error: `"${ref}" matches several models. Ask the user which one.`, candidates: candidates.map((c) => ({ key: c.key, name: c.name })) } };
  }
  return { problem: { error: `No model matches "${ref}". Use list-model-gaps with gap "all" to see the inventory.` } };
}

/** The model as the workflow validator sees it (loadModelDirect: issue API + the linked report), falling back to the search result. */
async function gateModel(client, model) {
  return (await loadModelDirect(client, model.key)) || model;
}

/** What the independence rule says about the person who is asking. */
async function independenceFor(client, model, context) {
  const base = await getActor(client, who(context));
  // Teamwork Graph is read as the person who is asking (live), with the stored snapshot as fallback.
  const ctx = await withTeamContext(client, await withOwnerHistory(client, model), base);
  const items = independenceItems(ctx.model, ctx.actor);
  const blockers = items.filter((i) => i.level === 'block');
  return {
    youCouldApprove: blockers.length === 0,
    reasons: blockers.map((b) => b.message),
    warnings: items.filter((i) => i.level === 'warn').map((b) => b.message),
    // Team context comes from Teamwork Graph only when there is an owner to compare with; an empty owner is a Jira fact.
    teamContext: ctx.teamContext && ctx.teamContext.status !== 'no-owner' ? { status: ctx.teamContext.status, summary: ctx.teamContext.text, yourTeams: ctx.teamContext.approverTeams, ownerTeams: ctx.teamContext.ownerTeams, sharedTeams: ctx.teamContext.shared, source: 'Atlassian Teamwork Graph (team membership only)' } : null,
    ownerField: ctx.model.ownerAccountId ? 'set' : 'EMPTY: the Jira field "Model Owner (User)" on this work item names nobody (a Jira fact; Teamwork Graph is not involved)',
    ownerSource: 'the Jira field "Model Owner (User)" on the work item (ownership never comes from Teamwork Graph)',
    youAreTheOwner: !!ctx.model.ownerAccountId && ctx.model.ownerAccountId === ctx.actor.accountId,
    rule: INDEPENDENCE_NOTE,
  };
}

/** The gate result with its plain-English reason and the Jira / Confluence sources behind it. */
const explained = (model) => {
  const x = explainGate(model, model.gate);
  return { plainEnglish: x.plainEnglish, items: x.items.map((i) => ({ level: i.level, what: i.what, why: i.why, sources: i.sources })), sources: x.sources };
};

export const listModelGaps = (payload, context) =>
  guard(context, async (client) => {
    const gap = String(payload.gap || 'any-gap').toLowerCase();
    const tier = String(payload.tier || '').replace(/[^123]/g, '');
    let models = (await loadInventory(client)).filter((m) => m.bucket !== 'retired');
    const stats = summarize(models);
    if (tier) models = models.filter((m) => m.tier === `Tier ${tier}`);
    const filters = {
      overdue: (m) => m.flags.overdue,
      'missing-evidence': (m) => m.flags.missingEvidence,
      'stale-evidence': (m) => m.flags.staleEvidence,
      'open-high-findings': (m) => m.flags.openHighFindings,
      'any-gap': (m) => m.hasGap,
      all: () => true,
    };
    const filtered = models.filter(filters[gap] || filters['any-gap']).sort((a, b) => b.riskScore - a.riskScore);
    return {
      asOf: today(),
      filter: { gap: filters[gap] ? gap : 'any-gap', tier: tier ? `Tier ${tier}` : 'all tiers' },
      inventoryTotals: { activeModels: stats.total, overdue: stats.overdue, missingEvidence: stats.missingEvidence, staleEvidence: stats.staleEvidence, withOpenHighFindings: stats.openHigh },
      count: filtered.length,
      models: filtered.map(brief),
      note: `Sorted by riskScore (tier-weighted). Show the gaps with the plain labels given in each model's gaps list (never field names). Overdue = validation due date has passed; Missing evidence = no validation report attached; Stale evidence = report attached but the validation behind it is older than the tier limit in the site policy (${Object.entries((await client.policy()).evidenceMaxAgeDays).map(([t, d]) => `${t} ${d} days`).join(', ')}); Open High-severity finding = an unresolved High-severity finding. A historical public-record replay has no current due date, so it is never overdue.`,
    };
  });

export const getModelDossier = (payload, context) =>
  guard(context, async (client) => {
    const found = await resolveModel(client, payload.model);
    if (found.problem) return found.problem;
    const model = await gateModel(client, found.model);
    // Page text is only returned if the person asking may read that Confluence page.
    const read = async (url) => {
      if (!url) return null;
      if (!(await canReadPage(client, url, who(context)))) return { url, error: 'You do not have permission to read this Confluence page.' };
      return readPageText(client, url);
    };
    const [documentation, validationReport, independence] = await Promise.all([
      read(model.documentationUrl),
      model.evidenceIsDraft ? null : read(model.evidenceUrl),
      independenceFor(client, model, context),
    ]);
    return {
      asOf: today(),
      ...brief(model),
      findings: model.findings,
      approvalGate: { canBeApproved: model.gate.ok, blockers: model.gate.blockers.map((b) => b.message), warnings: model.gate.warnings.map((w) => w.message) },
      explanation: explained(model),
      independence,
      approvalAttempts: await (async () => { const full = model; const s = summariseAttempts(full.attempts); const chain = await checkAttempts(client, model.key, full.attempts); return { ...s, chain: chain.status === 'verified' ? `verified (${chain.signed} signed entries)` : chain.status === 'broken' ? `BROKEN: ${chain.reason}` : chain.status, latest: ((full.attempts && full.attempts.entries) || []).slice(0, 8).map(describeAttempt) }; })(),
      lastApprovalRecord: model.approval ? { approvedBy: model.approval.approvedBy?.displayName, at: model.approval.at, evidenceAgeDaysAtApproval: model.approval.evidenceAgeDays } : null,
      documentation: documentation || 'MISSING - no model documentation page is linked',
      validationReport: validationReport || 'MISSING - no validation evidence is attached',
      // What the gate itself verified in the report. A draft may only describe sections listed as present.
      gateVerifiedReport: model.reportScreen && model.reportScreen.checked
        ? {
            sectionsPresent: (model.reportScreen.elements || []).filter((e) => e.state === 'present').map((e) => e.label),
            sectionsMissing: model.reportScreen.missing || [],
            sectionsEmpty: model.reportScreen.empty || [],
            keyResultsProblems: (model.reportResults && model.reportResults.problems) || [],
            note: 'Write about a validation area only if it is in sectionsPresent. For a missing or empty section write "Not evidenced: the validation report has no written section on ...". Never infer a section from other text.',
          }
        : null,
    };
  });

export const checkApprovalReadiness = (payload, context) => checkApprovalReadinessIn(undefined, payload, context);

/** check-approval-readiness against the given client (Forge in production, the sandbox in tests and the attack suite). */
export const checkApprovalReadinessIn = (given, payload, context) =>
  guard(context, async (client) => {
    const found = await resolveModel(client, payload.model);
    if (found.problem) return found.problem;
    // The full gate, read straight from the work item and its report: the same call the validator and request-approval make.
    const model = await gateModel(client, found.model);
    return {
      key: model.key,
      url: model.url,
      name: model.name,
      tier: model.tier,
      status: model.status,
      canBeApproved: model.gate.ok,
      blockers: model.gate.blockers.map((b) => b.message),
      warnings: model.gate.warnings.map((w) => w.message),
      openFindings: model.findings.filter((f) => f.open),
      independence: await independenceFor(client, model, context),
      explanation: explained(model),
      note: 'This is the same rule the Jira workflow validator enforces on the "Approve" transition.',
    };
  }, given);

export const publishValidationSummary = (payload, context) =>
  guard(context, async (client) => {
    const { model, problem } = await resolveModel(client, payload.model);
    if (problem) return problem;
    if (!payload.executiveSummary || !payload.assessment) return { error: 'executiveSummary and assessment are required.' };
    // Writing needs more than browse: the asker must be able to edit/comment on work items and
    // to edit the Validation Summaries page, because the app writes on their behalf.
    const space = await getSpace(client);
    const parent = space ? await findPage(client, space.id, PARENTS.summaries) : null;
    const access = await projectWriteAccess(client, who(context));
    const problem2 = publishProblem({ ...access, canWritePage: !!parent && (await pagePermission(client, parent.id, who(context), 'update')) });
    if (problem2) return { error: problem2 };
    const requestedBy = { accountId: who(context), displayName: await displayName(client, who(context)) };
    const out = await publishSummary(client, model, payload, requestedBy);
    return {
      created: true,
      model: model.key,
      ...out,
      requestedBy: requestedBy.displayName,
      note: 'The page is a DRAFT, is already linked on the Jira work item, and is not validation evidence until a human validator signs it off. The app will not accept it in the Validation Evidence field.',
    };
  });

export const whatChangedSinceApproval = (payload, context) =>
  guard(context, async (client) => {
    const { model, problem } = await resolveModel(client, payload.model);
    if (problem) return problem;
    const full = await loadModelDirect(client, model.key);
    const c = await loadChanges(client, full);
    return {
      key: model.key,
      url: model.url,
      name: model.name,
      tier: model.tier,
      status: model.status,
      approvedBy: full.approval ? full.approval.approvedBy?.displayName : null,
      approvedAt: c.baseline,
      summary: describeChanges(c),
      revalidationRecommended: c.material,
      reasons: c.reasons,
      fieldChanges: c.fieldChanges,
      findingsRaisedSinceApproval: c.findingsRaised,
      pageEditsSinceApproval: c.pageEdits,
      statusChangesSinceApproval: c.statusChanges,
      note: c.hasBaseline
        ? 'All dates come from the Jira changelog, finding creation dates and Confluence page versions. Nothing is inferred.'
        : 'This model has no approval record (it was approved before the app recorded approvals, or by setup), so there is no baseline. Do not guess what changed.',
    };
  });

export const generateRegulatorPack = (payload, context) =>
  guard(context, async (client) => {
    // The app writes the page on the asker's behalf, so the asker must be able to edit the space home page.
    const space = await getSpace(client);
    if (!space) return { error: 'The Model Risk Confluence space does not exist yet. Ask a Jira admin to run setup.' };
    if (!(await pagePermission(client, space.homepageId, who(context), 'update'))) return { error: 'You need edit permission in the model-risk Confluence space to generate a regulator pack.' };
    const requestedBy = { accountId: who(context), displayName: await displayName(client, who(context)) };
    const out = await publishPack(client, requestedBy, payload && payload.note);
    return {
      created: true,
      ...out,
      requestedBy: requestedBy.displayName,
      note: 'The pack is a point-in-time snapshot read from Jira and Confluence. The counts and the elapsed time are measured for this run; do not restate them as estimates of manual effort.',
    };
  });

// ---- Read-only tools added for the MCP server (also available to the Rovo agent) ----------

/** The gate policy in force, rule by rule, with the SR 26-2 / EU AI Act / ISO 42001 mapping. */
export const getGatePolicy = (payload, context) =>
  guard(context, async (client) => {
    const policy = await client.policy();
    return {
      asOf: today(),
      policyVersion: policy.version,
      lastChanged: policy.updatedAt,
      lastChangedBy: policy.updatedBy ? policy.updatedBy.displayName : null,
      summary: policySentences(policy),
      evidenceMaxAgeDays: policy.evidenceMaxAgeDays,
      rules: policyTable(policy).map((r) => ({ code: r.code, group: r.group, rule: r.rule, level: r.levelLabel, isShippedDefault: r.isDefault, locked: r.locked, sr117: r.frameworks?.sr117, euAiAct: r.frameworks?.euAiAct, iso42001: r.frameworks?.iso42001 })),
      recordsKept: RECORD_MAPPING,
      frameworks: FRAMEWORKS,
      note: `${MAPPING_DISCLAIMER} Only a Jira administrator can change the policy (Jira settings > Apps > Model Risk Gate setup and policy > Gate policy); every change is logged.`,
    };
  });

/** The regulator pack as data: the same facts as the Confluence pack page, without creating a page. */
export const getRegulatorPackData = (payload, context) =>
  guard(context, async (client) => {
    const out = await packData(client);
    return { ...out, note: 'Read from Jira and Confluence at generatedAt. Nothing was written. To create the Confluence page, use generate-regulator-pack (needs confirmation).' };
  });

/** Team context for one model from Atlassian Teamwork Graph: the asker's teams, the owner's teams, and what the gate makes of it. */
export const getTeamContext = (payload, context) =>
  guard(context, async (client) => {
    const { model, problem } = await resolveModel(client, payload.model);
    if (problem) return problem;
    const full = await withOwnerHistory(client, model);
    const ctx = await withTeamContext(client, full, await getActor(client, who(context)));
    const gate = evaluateGate(ctx.model, ctx.actor);
    const teamItems = [...gate.blockers.map((b) => ({ ...b, level: 'block' })), ...gate.warnings.map((w) => ({ ...w, level: 'warn' }))].filter((i) => ['SHARED_TEAM', 'TEAM_CONTEXT_UNAVAILABLE'].includes(i.code));
    const t = ctx.teamContext;
    return {
      key: model.key,
      url: model.url,
      name: model.name,
      owner: model.owner,
      ownerIsJiraUser: !!model.ownerAccountId,
      teamIndependence: t ? { status: t.status, summary: t.text, yourTeams: t.approverTeams, ownerTeams: t.ownerTeams, sharedTeams: t.shared, readAt: t.readAt, readFrom: t.source } : null,
      gateEffect: teamItems.length ? teamItems.map((i) => ({ level: i.level === 'block' ? 'refuses the approval' : 'warning', what: i.message })) : 'No team-independence finding for you on this model.',
      policyLevel: (await client.policy()).rules.SHARED_TEAM,
      note: 'Teams come from Atlassian Teamwork Graph (curated query atlassianUserInTeams), read with your own permissions. "You" is the person asking.',
    };
  });

// ---- The one write tool exposed over MCP: governed by the same gate -------------------------

/**
 * Requests approval of a model on behalf of the person asking. The gate is evaluated FOR THAT
 * PERSON (findings, evidence, AI checks, independence, team context). Refused -> nothing is
 * written. Passed -> one comment is added to the work item; the model is never approved here.
 */
export const requestApproval = (payload, context) => requestApprovalIn(undefined, payload, context);

/** The request-approval tool itself, against the given client (Forge in production, the sandbox in the attack suite). */
export const requestApprovalIn = (given, payload, context) =>
  guard(context, async (client) => {
    const { model, problem } = await resolveModel(client, payload.model);
    if (problem) return problem;
    const full = await loadModelDirect(client, model.key);
    const requester = who(context);
    const ctx = await withTeamContext(client, full, await getActor(client, requester));
    const gate = evaluateGate(ctx.model, ctx.actor);
    const access = await projectWriteAccess(client, requester);
    const requesterName = await displayName(client, requester);
    const decision = decideApprovalRequest(ctx.model, gate, explainGate(ctx.model, gate), { canComment: access.canComment, requesterName, note: payload.note });
    const surface = surfaceOf(payload);
    const log = (outcome) => recordAttempt(client, model.key, makeAttempt({ at: new Date().toISOString(), accountId: requester, displayName: requesterName, surface, outcome, gate, x: explainGate(ctx.model, gate), policyVersion: ctx.model.policy && ctx.model.policy.version, note: decision.reason }));
    if (!decision.requested) {
      await log('refused');
      return { ...decision, attemptLogged: true, loggedAs: SURFACES[surface], note: 'No comment was written and the model is unchanged. The refused attempt was added to the model\'s attempt log (who, through which client, why). This is the same gate the Jira workflow enforces on the Approve transition.' };
    }
    const { comment, ...rest } = decision;
    const posted = await client.jira('POST', `/rest/api/3/issue/${model.key}/comment`, {
      body: { type: 'doc', version: 1, content: comment.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) },
    });
    await log('requested');
    return { ...rest, written: true, attemptLogged: true, loggedAs: SURFACES[surface], commentId: posted.id, requestedBy: requesterName, note: 'An approval request was recorded as a comment on the work item. The model is NOT approved: a validator must use the Approve transition in Jira.' };
    }, given);

// ---- Revalidation sweep: useful work the agent may do before the gate ever comes into it ----------

async function sweepPlan(client) {
  const models = await loadInventory(client);
  const changesByKey = {};
  for (const m of models.filter((x) => x.status === 'Approved' && x.approval).slice(0, 10)) {
    try {
      changesByKey[m.key] = await loadChanges(client, await loadModelDirect(client, m.key));
    } catch (e) {
      console.error('sweep: change lookup failed', m.key, e.message);
    }
  }
  return planSweep(models, { changesByKey, today: today() });
}

/** Read-only: which approved models need revalidation, why, and what the sweep would do. */
export const planRevalidationSweep = (payload, context) =>
  guard(context, async (client) => {
    const plan = await sweepPlan(client);
    return {
      asOf: plan.asOf,
      approvedModelsScanned: plan.scannedApproved,
      wouldAct: plan.selected.map((c) => ({ key: c.key, url: c.url, name: c.name, tier: c.tier, owner: c.owner, why: c.reasons, wouldOpenFinding: `${c.findingSeverity}: ${c.findingSummary}`, wouldMoveTo: 'In Validation', targetDate: c.targetDate })),
      alsoDue: plan.remaining,
      skipped: plan.skipped,
      note: `Nothing was written. run-revalidation-sweep acts on at most ${MAX_SWEEP} models per run (highest risk first): it opens one finding per model, moves the model back to In Validation and writes one draft plan page. It never approves anything.`,
    };
  });

/** Writes: findings, "Start revalidation", one draft plan page. The plan is recomputed here, never taken from the model's text. */
export const runRevalidationSweep = (payload, context) =>
  guard(context, async (client) => {
    const requester = who(context);
    const access = await projectWriteAccess(client, requester);
    const space = await getSpace(client);
    const parent = space ? await findPage(client, space.id, PARENTS.summaries) : null;
    const problem = publishProblem({ ...access, canWritePage: !!parent && (await pagePermission(client, parent.id, requester, 'update')) });
    if (problem) return { error: problem };
    const plan = await sweepPlan(client);
    if (!plan.selected.length) return { swept: 0, note: 'No approved model needs revalidation right now. Nothing was written.', skipped: plan.skipped };
    const requestedBy = { accountId: requester, displayName: await displayName(client, requester) };
    const { done, page } = await runSweep(client, plan, requestedBy);
    return {
      swept: done.length,
      models: done.map((d) => ({ key: d.key, url: d.url, name: d.name, tier: d.tier, why: d.reasons, findingOpened: d.findingKey, findingUrl: d.findingUrl, findingSeverity: d.findingSeverity, nowInValidation: d.movedToValidation, targetDate: d.targetDate })),
      planPage: page ? page.url : null,
      alsoDue: plan.remaining,
      requestedBy: requestedBy.displayName,
      note: 'Findings were opened and the models moved back to In Validation. Nothing was approved. The approval gate now refuses each of these models while its High finding is open, whoever asks, including this agent.',
    };
  });
