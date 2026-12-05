// Reads the model inventory out of Jira. Works with any "client" that exposes
// jira(method, path, body) / conf(method, path, body) / keys(): the Forge runtime client
// (src/lib/forge-client.js) or the plain REST client used by scripts/seed.mjs.
import { screenReport } from './report-screen.js';
import { requiredReportElementsFor, resultMinimumsFor } from './policy.js';
import { checkResults } from './report-facts.js';
import { APPROVAL_PROPERTY, ATTEMPTS_PROPERTY, DRAFTS_PROPERTY, FIELDS, ISSUE_TYPES, LINK_TYPE, MARKER_PROPERTY, REQUIRED_FIELD_COUNT, VALIDATOR_ROLE } from './config.js';
import { DEFAULT_POLICY } from './policy.js';
import { assess, evidenceProblemOf, ownerHistory } from './gate.js';
import { pageIdFromUrl } from './confluence.js';
import { changesSince } from './changes.js';

// IMPORTANT: nothing tenant-specific may live in module scope. Forge can reuse a warm process
// for another site, so every cached value hangs off the per-invocation client (client.cache).
const cacheOf = (client) => {
  if (!client.cache) client.cache = {};
  return client.cache;
};

/** Base URL of the Jira site (for example https://acme.atlassian.net), used to build links. */
export async function siteUrl(client) {
  const c = cacheOf(client);
  if (!c.siteUrl) c.siteUrl = (await client.jira('GET', '/rest/api/3/serverInfo')).baseUrl.replace(/\/$/, '');
  return c.siteUrl;
}

/** Maps our logical field names to this site's custom field ids. */
export async function resolveFields(client, { refresh = false } = {}) {
  const c = cacheOf(client);
  if (c.fields && !refresh) return c.fields;
  const all = await client.jira('GET', '/rest/api/3/field');
  const out = {};
  for (const [logical, def] of Object.entries(FIELDS)) {
    const hit = all.find((f) => f.custom && f.name === def.name);
    if (hit) out[logical] = hit.id;
  }
  // Cache once every REQUIRED field is known (optional AI fields may not exist on an older site).
  if (Object.entries(FIELDS).every(([k, d]) => d.optional || out[k])) c.fields = out;
  return out;
}

/** The gate policy in force on this site (Forge storage), or the shipped default for script clients. */
export async function getPolicy(client) {
  return client.policy ? client.policy() : DEFAULT_POLICY;
}

/** The app's Jira project, or null. Only a project carrying the app's marker property counts. */
export async function getAppProject(client) {
  const { projectKey } = await client.keys();
  try {
    const project = await client.jira('GET', `/rest/api/3/project/${projectKey}`);
    await client.jira('GET', `/rest/api/3/project/${projectKey}/properties/${MARKER_PROPERTY}`);
    return project;
  } catch (e) {
    return null;
  }
}

/** True once the admin has run setup (marked project + fields exist). */
export async function isConfigured(client) {
  try {
    const f = await resolveFields(client, { refresh: true });
    if (Object.entries(FIELDS).filter(([k, d]) => !d.optional && f[k]).length !== REQUIRED_FIELD_COUNT) return false;
    return !!(await getAppProject(client));
  } catch (e) {
    return false;
  }
}

async function searchAll(client, jql, fields, properties) {
  const issues = [];
  let nextPageToken;
  do {
    const page = await client.jira('POST', '/rest/api/3/search/jql', { jql, fields, properties, maxResults: 100, nextPageToken });
    issues.push(...(page.issues || []));
    nextPageToken = page.nextPageToken;
  } while (nextPageToken);
  return issues;
}

const opt = (v) => (v && typeof v === 'object' ? v.value : v) || null;

/** Loads every model with its findings and derived risk attributes. */
export async function loadInventory(client) {
  const [f, base, { projectKey }, policy] = await Promise.all([resolveFields(client), siteUrl(client), client.keys(), getPolicy(client)]);
  const fieldList = ['summary', 'status', 'issuetype', 'issuelinks', 'updated', 'created', 'labels', ...Object.values(f)];
  const jql = `project = "${projectKey}" AND issuetype in ("${ISSUE_TYPES.model.name}", "${ISSUE_TYPES.finding.name}") ORDER BY key ASC`;
  const issues = await searchAll(client, jql, fieldList, [DRAFTS_PROPERTY, APPROVAL_PROPERTY, ATTEMPTS_PROPERTY]);

  const findingsByKey = {};
  for (const i of issues.filter((x) => x.fields.issuetype.name === ISSUE_TYPES.finding.name)) {
    findingsByKey[i.key] = {
      key: i.key,
      url: `${base}/browse/${i.key}`,
      created: i.fields.created,
      summary: i.fields.summary,
      severity: opt(i.fields[f.severity]) || 'Medium',
      status: i.fields.status.name,
      open: i.fields.status.statusCategory.key !== 'done',
    };
  }

  const modelIssues = issues.filter((x) => x.fields.issuetype.name === ISSUE_TYPES.model.name);
  // Pages the agent published as drafts (recorded on the issues) can never be evidence, on any model.
  const draftPageIds = new Set(modelIssues.flatMap((i) => (i.properties?.[DRAFTS_PROPERTY]?.pageIds || []).map(String)));

  const inputs = modelIssues.map((i) => {
    const findings = (i.fields.issuelinks || [])
      .filter((l) => l.type.name === LINK_TYPE.name)
      .map((l) => (l.outwardIssue || l.inwardIssue || {}).key)
      .filter((k) => findingsByKey[k])
      .map((k) => findingsByKey[k]);
    const evidenceUrl = i.fields[f.evidence] || null;
    const ownerUser = i.fields[f.ownerUser] || null;
    return {
      key: i.key,
      url: `${base}/browse/${i.key}`,
      id: i.id,
      name: i.fields.summary,
      status: i.fields.status.name,
      statusCategory: i.fields.status.statusCategory.key,
      tier: opt(i.fields[f.tier]) || 'Unrated',
      modelType: opt(i.fields[f.modelType]),
      owner: i.fields[f.owner] || (ownerUser && ownerUser.displayName) || 'Unassigned',
      ownerAccountId: ownerUser ? ownerUser.accountId : null,
      validationDue: i.fields[f.validationDue] || null,
      lastValidated: i.fields[f.lastValidated] || null,
      evidenceUrl,
      evidenceIsDraft: !!evidenceUrl && (draftPageIds.has(String(pageIdFromUrl(evidenceUrl))) || /draft/i.test(evidenceUrl)),
      evidenceProblem: evidenceProblemOf({ key: i.key, evidenceUrl, documentationUrl: i.fields[f.documentation] || null }),
      documentationUrl: i.fields[f.documentation] || null,
      aiRiskClass: f.aiRiskClass ? opt(i.fields[f.aiRiskClass]) : null,
      aiImpactAssessmentUrl: f.aiImpactAssessment ? i.fields[f.aiImpactAssessment] || null : null,
      approval: i.properties?.[APPROVAL_PROPERTY] || null,
      attempts: i.properties?.[ATTEMPTS_PROPERTY] || null,
      labels: i.fields.labels || [],
      findings,
    };
  });
  // One source of truth: models in validation get the same evidence reading (agent-draft banner, unreadable page,
  // report sections, key results) as the validator, so every surface reports the same gate.
  const read = await Promise.all(inputs.map((m) => (m.status === 'In Validation' && m.evidenceUrl && !m.evidenceIsDraft && !m.evidenceProblem ? withEvidenceChecks(client, base, policy, m) : m)));
  return read.map((m) => assess(m, undefined, policy));
}

/**
 * Reads the page behind a model's evidence link and adds what the gate needs from it: agent draft, unreadable page,
 * the report's sections for the tier and its key results. Used by loadModelDirect and loadInventory alike.
 */
export async function withEvidenceChecks(client, base, policy, m) {
  const seen = await inspectEvidencePage(client, base, m.evidenceUrl);
  const reportScreen = !m.evidenceUrl || seen.unreadable ? null : typeof seen.body === 'string' ? screenReport(seen.body, requiredReportElementsFor(policy, m.tier)) : seen.outage ? null : { checked: false };
  const reportResults = reportScreen && reportScreen.checked ? checkResults(seen.body, { key: m.key, name: m.name, tier: m.tier, lastValidated: m.lastValidated }, resultMinimumsFor(policy)) : null;
  return {
    ...m,
    evidenceIsDraft: !!m.evidenceIsDraft || (!!m.evidenceUrl && !!seen.agentDraft),
    evidenceProblem: m.evidenceProblem || (seen.unreadable ? 'unreadable' : null),
    reportScreen,
    reportResults,
  };
}

/**
 * Loads ONE model straight from the issue API (strongly consistent), not from JQL search.
 * The workflow validator, the approval record and the issue panel use this: search is
 * eventually consistent, so a work item that was just created or edited may not be in the
 * index yet, and a control must never decide on stale or missing data.
 * Returns null when the issue is not a Model in the app's own (marked) project.
 */
export async function loadModelDirect(client, idOrKey) {
  const [f, base, project, policy] = await Promise.all([resolveFields(client), siteUrl(client), getAppProject(client), getPolicy(client)]);
  if (!project) return null;
  const fieldList = ['summary', 'status', 'issuetype', 'issuelinks', 'project', 'labels', ...Object.values(f)].join(',');
  const i = await client.jira('GET', `/rest/api/3/issue/${idOrKey}?fields=${fieldList}&properties=${DRAFTS_PROPERTY},${APPROVAL_PROPERTY},${ATTEMPTS_PROPERTY}`);
  if (i.fields.issuetype.name !== ISSUE_TYPES.model.name || String(i.fields.project.id) !== String(project.id)) return null;
  const linked = (i.fields.issuelinks || [])
    .filter((l) => l.type.name === LINK_TYPE.name)
    .map((l) => (l.outwardIssue || l.inwardIssue || {}).key)
    .filter(Boolean);
  const findings = await Promise.all(
    linked.map(async (key) => {
      const x = await client.jira('GET', `/rest/api/3/issue/${key}?fields=summary,status,created,${f.severity}`);
      return { key, url: `${base}/browse/${key}`, created: x.fields.created, summary: x.fields.summary, severity: opt(x.fields[f.severity]) || 'Medium', status: x.fields.status.name, open: x.fields.status.statusCategory.key !== 'done' };
    })
  );
  // Drafts recorded on other models come from search (best effort); this model's own are exact.
  let otherDrafts = [];
  try {
    const { projectKey } = await client.keys();
    const res = await searchAll(client, `project = "${projectKey}" AND issuetype = "${ISSUE_TYPES.model.name}"`, ['summary'], [DRAFTS_PROPERTY]);
    otherDrafts = res.flatMap((x) => (x.properties?.[DRAFTS_PROPERTY]?.pageIds || []).map(String));
  } catch (e) {
    /* search unavailable: the URL heuristic and this issue's own list still apply */
  }
  const draftPageIds = new Set([...(i.properties?.[DRAFTS_PROPERTY]?.pageIds || []).map(String), ...otherDrafts]);
  const evidenceUrl = i.fields[f.evidence] || null;
  const ownerUser = i.fields[f.ownerUser] || null;
  const input = {
    labels: i.fields.labels || [],
    key: i.key,
    url: `${base}/browse/${i.key}`,
    id: i.id,
    name: i.fields.summary,
    status: i.fields.status.name,
    statusCategory: i.fields.status.statusCategory.key,
    tier: opt(i.fields[f.tier]) || 'Unrated',
    modelType: opt(i.fields[f.modelType]),
    owner: i.fields[f.owner] || (ownerUser && ownerUser.displayName) || 'Unassigned',
    ownerAccountId: ownerUser ? ownerUser.accountId : null,
    validationDue: i.fields[f.validationDue] || null,
    lastValidated: i.fields[f.lastValidated] || null,
    evidenceUrl,
    evidenceIsDraft: !!evidenceUrl && (draftPageIds.has(String(pageIdFromUrl(evidenceUrl))) || /draft/i.test(evidenceUrl)),
    evidenceProblem: evidenceProblemOf({ key: i.key, evidenceUrl, documentationUrl: i.fields[f.documentation] || null }),
    documentationUrl: i.fields[f.documentation] || null,
    aiRiskClass: f.aiRiskClass ? opt(i.fields[f.aiRiskClass]) : null,
    aiImpactAssessmentUrl: f.aiImpactAssessment ? i.fields[f.aiImpactAssessment] || null : null,
    approval: i.properties?.[APPROVAL_PROPERTY] || null,
    attempts: i.properties?.[ATTEMPTS_PROPERTY] || null,
    findings,
  };
  // The page behind the link is read too (the draft list on the work item can be deleted by anyone who can edit it),
  // through the same helper the inventory uses, so every surface sees the same gate.
  const model = assess(await withEvidenceChecks(client, base, policy, input), undefined, policy);
  return withOwnerHistory(client, model);
}

/** The text the agent puts on every draft it publishes (src/lib/summary.js). */
export const AGENT_DRAFT_MARK = 'Drafted by the Model Risk Validation Agent';

/**
 * Looks at the Confluence page behind an evidence link ON THIS SITE: is it an agent draft (by its
 * title or the agent's banner), and can it be opened at all? Links to other sites are not inspected.
 */
export async function inspectEvidencePage(client, base, evidenceUrl) {
  const id = pageIdFromUrl(evidenceUrl);
  if (id && !client.conf) return { agentDraft: false, unreadable: false, outage: true };
  if (!id || !String(evidenceUrl).toLowerCase().startsWith(`${String(base).toLowerCase()}/wiki/`)) return { agentDraft: false, unreadable: false };
  try {
    const page = await client.conf('GET', `/wiki/api/v2/pages/${id}?body-format=storage`);
    const body = String((page.body && page.body.storage && page.body.storage.value) || '');
    return { agentDraft: /^\s*\[?draft\]?/i.test(page.title || '') || body.includes(AGENT_DRAFT_MARK), unreadable: false, body };
  } catch (e) {
    // 404 / 403: the link goes nowhere the app can read. Any other failure (rate limit, outage) is not held against the model.
    const gone = /-> 40[34]\b/.test(String(e.message)) || e.status === 404 || e.status === 403;
    return { agentDraft: false, unreadable: gone, outage: !gone };
  }
}

/** Finds one model by issue key ("MRM-12") or by a fragment of its name. */
export async function findModel(client, ref) {
  const models = await loadInventory(client);
  const q = String(ref || '').trim().toLowerCase();
  if (!q) return { models };
  const byKey = models.find((m) => m.key.toLowerCase() === q);
  if (byKey) return { model: byKey, models };
  const words = q.split(/[^a-z0-9]+/).filter((w) => w.length > 1);
  const scored = models
    .map((m) => ({ m, score: words.filter((w) => m.name.toLowerCase().includes(w)).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  if (scored.length && (scored.length === 1 || scored[0].score > scored[1].score)) return { model: scored[0].m, models };
  return { models, candidates: scored.slice(0, 5).map((x) => x.m) };
}

/**
 * Adds the owner history of the current validation cycle to a model (one changelog read), so
 * the independence rule cannot be sidestepped by changing or clearing the owner before approving.
 */
export async function withOwnerHistory(client, model) {
  const f = await resolveFields(client);
  const histories = [];
  for (let startAt = 0; startAt < 1000; startAt += 100) {
    const page = await client.jira('GET', `/rest/api/3/issue/${model.key}/changelog?startAt=${startAt}&maxResults=100`);
    histories.push(...(page.values || []));
    if (page.isLast || !(page.values || []).length) break;
  }
  return { ...model, ...ownerHistory(histories, f.ownerUser, model.ownerAccountId) };
}

/**
 * Reads what changed on a model since its latest approval record: Jira changelog, findings
 * raised, and Confluence versions of its documentation and validation report. All timestamps
 * are the systems' own. `model` should come from loadModelDirect (findings carry `created`).
 */
export async function loadChanges(client, model) {
  const baseline = model.approval && model.approval.at ? model.approval.at : null;
  if (!baseline) return changesSince(null);
  const histories = [];
  for (let startAt = 0; startAt < 1000; startAt += 100) {
    const page = await client.jira('GET', `/rest/api/3/issue/${model.key}/changelog?startAt=${startAt}&maxResults=100`);
    histories.push(...(page.values || []));
    if (page.isLast || !(page.values || []).length) break;
  }
  const names = {};
  const who = async (accountId) => {
    if (!accountId) return 'unknown';
    if (!names[accountId]) names[accountId] = await displayName(client, accountId);
    return names[accountId];
  };
  const pages = [];
  for (const [kind, url] of [['documentation', model.documentationUrl], ['evidence', model.evidenceIsDraft ? null : model.evidenceUrl]]) {
    const id = pageIdFromUrl(url);
    if (!id) continue;
    try {
      const [page, vers] = await Promise.all([client.conf('GET', `/wiki/api/v2/pages/${id}`), client.conf('GET', `/wiki/api/v2/pages/${id}/versions?limit=50`)]);
      const versions = [];
      for (const v of vers.results || []) versions.push({ number: v.number, createdAt: v.createdAt, by: await who(v.authorId) });
      pages.push({ kind, title: page.title, url, versions });
    } catch (e) {
      /* page not readable: report nothing rather than guess */
    }
  }
  return changesSince(baseline, { histories, findings: model.findings, pages });
}

/** May this user edit and comment on issues in the app project? (needed before the agent writes) */
export async function projectWriteAccess(client, accountId) {
  const project = await getAppProject(client);
  if (!project || !accountId) return { canEdit: false, canComment: false };
  const res = await client.jira('POST', '/rest/api/3/permissions/check', {
    accountId,
    projectPermissions: [{ permissions: ['EDIT_ISSUES', 'ADD_COMMENTS'], projects: [Number(project.id)] }],
  });
  const has = (perm) => (res.projectPermissions || []).some((p) => p.permission === perm && (p.projects || []).map(Number).includes(Number(project.id)));
  return { canEdit: has('EDIT_ISSUES'), canComment: has('ADD_COMMENTS') };
}

// ---- people: who is acting, and may they see / approve? ---------------------

/** Account ids in the project's "Model Validators" role (direct users and members of role groups). */
export async function validatorAccountIds(client) {
  const { projectKey } = await client.keys();
  const roles = await client.jira('GET', `/rest/api/3/project/${projectKey}/role`);
  const url = roles[VALIDATOR_ROLE];
  if (!url) return new Set();
  const role = await client.jira('GET', `/rest/api/3/project/${projectKey}/role/${url.split('/').pop()}`);
  const ids = new Set();
  for (const a of role.actors || []) {
    if (a.actorUser?.accountId) ids.add(a.actorUser.accountId);
    if (a.actorGroup?.groupId) {
      const members = await client.jira('GET', `/rest/api/3/group/member?groupId=${a.actorGroup.groupId}&maxResults=200`);
      for (const u of members.values || []) ids.add(u.accountId);
    }
  }
  return ids;
}

/**
 * Describes the person (or app) attempting an approval, for the independence rule.
 * `appAccountId` is this app's own identity; it is only ever the actor while setup seeds demo data.
 */
export async function getActor(client, accountId) {
  if (!accountId) return { accountId: null, isValidator: false, isApp: false, isAgent: false };
  const [validators, me] = await Promise.all([validatorAccountIds(client), client.appAccountId ? client.appAccountId() : null]);
  const isMe = !!me && me === accountId;
  // The app's own account is exempt only while setup seeds demo data. Any other app or agent account (accountType "app",
  // e.g. an AI agent or a connector acting in Jira) can never sign off.
  const seeding = isMe && client.seedingActive ? await client.seedingActive() : false;
  let accountType = null;
  if (!isMe) {
    try {
      accountType = (await client.jira('GET', `/rest/api/3/user?accountId=${encodeURIComponent(accountId)}`)).accountType || null;
    } catch (e) {
      accountType = null; // unknown: treated as a person; the other independence rules still apply
    }
  }
  return { accountId, isValidator: validators.has(accountId), isApp: isMe && seeding, isAgent: (isMe && !seeding) || accountType === 'app' };
}

/** True when the user may browse the app's project (the app itself reads as an admin, so it must ask). */
export async function canBrowse(client, accountId) {
  if (!accountId) return false;
  const project = await getAppProject(client);
  if (!project) return false;
  const res = await client.jira('POST', '/rest/api/3/permissions/check', {
    accountId,
    projectPermissions: [{ permissions: ['BROWSE_PROJECTS'], projects: [Number(project.id)] }],
  });
  return (res.projectPermissions || []).some((p) => (p.projects || []).map(Number).includes(Number(project.id)));
}

/** True when the user is a Jira administrator. */
export async function isJiraAdmin(client, accountId) {
  if (!accountId) return false;
  const res = await client.jira('POST', '/rest/api/3/permissions/check', { accountId, globalPermissions: ['ADMINISTER'] });
  return (res.globalPermissions || []).includes('ADMINISTER');
}

export async function displayName(client, accountId) {
  try {
    return (await client.jira('GET', `/rest/api/3/user?accountId=${encodeURIComponent(accountId)}`)).displayName;
  } catch (e) {
    return 'Unknown user';
  }
}

export const BUCKETS = ['overdue90', 'overdue', 'dueSoon', 'current', 'unscheduled'];

/** Aggregates for the dashboard header + heatmap. */
export function summarize(models) {
  const active = models.filter((m) => m.bucket !== 'retired');
  const tiers = [...new Set(active.map((m) => m.tier))].sort();
  const heatmap = tiers.map((tier) => ({
    tier,
    cells: BUCKETS.map((bucket) => {
      const hit = active.filter((m) => m.tier === tier && m.bucket === bucket);
      return { bucket, count: hit.length, keys: hit.map((m) => m.key) };
    }),
  }));
  return {
    total: active.length,
    retired: models.length - active.length,
    overdue: active.filter((m) => m.flags.overdue).length,
    missingEvidence: active.filter((m) => m.flags.missingEvidence).length,
    staleEvidence: active.filter((m) => m.flags.staleEvidence).length,
    openHigh: active.filter((m) => m.flags.openHighFindings).length,
    openFindings: active.reduce((n, m) => n + m.openFindings, 0),
    blocked: active.filter((m) => m.status === 'In Validation' && !m.gate.ok).length,
    ready: active.filter((m) => m.status === 'In Validation' && m.gate.ok).length,
    tier1AtRisk: active.filter((m) => m.tier === 'Tier 1' && m.hasGap).length,
    ai: {
      total: active.filter((m) => m.isAi).length,
      highRisk: active.filter((m) => m.isAi && m.aiRiskClass === 'High-risk').length,
      unclassified: active.filter((m) => m.isAi && !m.aiRiskClass).length,
      blocked: active.filter((m) => m.isAi && m.gate.blockers.some((b) => b.code.startsWith('AI_'))).length,
    },
    heatmap,
    byStatus: ['Draft', 'In Validation', 'Approved'].map((s) => ({ status: s, count: active.filter((m) => m.status === s).length })),
  };
}

/** Account ids of the owners of models in validation (for refreshing team snapshots). One search, owner field only. */
export async function ownersInValidation(client) {
  const [f, { projectKey }] = await Promise.all([resolveFields(client), client.keys()]);
  if (!f.ownerUser) return [];
  const res = await searchAll(client, `project = "${projectKey}" AND issuetype = "${ISSUE_TYPES.model.name}" AND status = "In Validation"`, [f.ownerUser]);
  return res.map((i) => (i.fields[f.ownerUser] || {}).accountId).filter(Boolean);
}
