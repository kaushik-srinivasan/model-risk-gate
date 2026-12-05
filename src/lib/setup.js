// One-click, idempotent setup + synthetic demo data.
//
// The same code runs in two places:
//   * inside Forge, step by step from the "Model Risk Gate setup and policy" admin page (each step
//     stays well under the 25 second resolver limit), and
//   * from a terminal via scripts/seed.mjs using plain REST + an API token.
// Every step first checks what already exists, so re-running is always safe.
import { TWO_PERSON_LABEL } from './twoperson.js';
import { keyResultsHtml } from './report-facts.js';
import {
  DEFAULT_KEYS, FIELDS, ISSUE_TYPES, LINK_TYPE, MARKER_PROPERTY, PARENTS, PROJECT_NAME, SPACE_NAME,
  STATUSES, TRANSITIONS, VALIDATOR_MODULE_KEY, VALIDATOR_ROLE, WORKFLOW_NAME, WORKFLOW_SCHEME_NAME,
} from './config.js';
import { MODELS } from './seed-data.js';
import { ensurePage, esc, findPage, getSpace, panel, status as statusMacro } from './confluence.js';
import { resolveFields } from './inventory.js';

const FINDING_WORKFLOW_NAME = 'MRM Finding Workflow';
const FINDING_STATUSES = {
  open: { name: 'Open', category: 'TODO' },
  remediation: { name: 'In Remediation', category: 'IN_PROGRESS' },
  closed: { name: 'Closed', category: 'DONE' },
};
const BATCH = 2; // models seeded per step

export const SETUP_STEPS = [
  { id: 'jira', label: 'Jira project, issue types, custom fields and link type' },
  { id: 'workflow', label: 'Model lifecycle workflow with the approval gate' },
  { id: 'confluence', label: 'Confluence space for documentation and evidence' },
  ...Array.from({ length: Math.ceil(MODELS.length / BATCH) }, (_, i) => ({
    id: `models:${i * BATCH}`,
    label: `Synthetic demo models ${i * BATCH + 1}-${Math.min((i + 1) * BATCH, MODELS.length)} of ${MODELS.length}`,
  })),
];

/** Validates admin-supplied keys: 2-10 characters, upper-case letters and digits, starting with a letter. */
export function normaliseKeys(keys) {
  const out = {};
  for (const k of ['projectKey', 'spaceKey']) {
    const v = String((keys && keys[k]) || DEFAULT_KEYS[k]).trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9]{1,9}$/.test(v)) throw new Error(`"${v}" is not a valid key. Use 2 to 10 letters or digits, starting with a letter.`);
    out[k] = v;
  }
  return out;
}

export async function runSetupStep(client, step, ctx = {}) {
  // Keys travel with the per-invocation client (client.keys()), never in module scope.
  if (step === 'jira' && ctx.keys) {
    // The first step fixes the keys; they are only stored once the collision checks have passed.
    const chosen = normaliseKeys(ctx.keys);
    if (client.setKeys) {
      if (!client.cache) client.cache = {};
      client.cache.keys = chosen; // visible to this invocation only until persisted below
    } else {
      client.keys = async () => chosen; // script client
    }
    await checkKeysAreFree(client);
    if (client.setKeys) await client.setKeys(chosen);
  }
  if (step === 'jira') return setupJira(client, ctx);
  if (step === 'workflow') return setupWorkflow(client);
  if (step === 'confluence') return setupConfluence(client);
  if (step.startsWith('models:')) return seedModels(client, Number(step.split(':')[1]), ctx);
  throw new Error(`Unknown setup step ${step}`);
}

const uuid = () =>
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : (r % 4) + 8).toString(16);
  });

const isoDate = (offsetDays) => new Date(Date.now() + offsetDays * 86400000).toISOString().slice(0, 10);

const adf = (...paras) => ({
  type: 'doc',
  version: 1,
  content: paras.filter(Boolean).map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })),
});

/**
 * Refuses to touch a Jira project or Confluence space that this app did not create.
 * A project is ours if it carries the marker property (or, for installs that pre-date the
 * marker, if it already has the Model issue type). A space is ours if it has our parent pages.
 */
async function checkKeysAreFree(client) {
  const K = await client.keys();
  let project = null;
  try {
    project = await client.jira('GET', `/rest/api/3/project/${K.projectKey}`);
  } catch (e) {
    if (e.status !== 404) throw e;
  }
  if (project) {
    let marked = false;
    try {
      await client.jira('GET', `/rest/api/3/project/${K.projectKey}/properties/${MARKER_PROPERTY}`);
      marked = true;
    } catch (e) {
      marked = (project.issueTypes || []).some((t) => t.name === ISSUE_TYPES.model.name);
    }
    if (!marked) {
      throw new Error(`Project key ${K.projectKey} is already used by another project ("${project.name}"). Nothing was changed. Choose a different project key and run setup again.`);
    }
  }
  const res = await client.conf('GET', `/wiki/api/v2/spaces?keys=${K.spaceKey}`);
  const space = (res.results || [])[0];
  if (space && !(await findPage(client, space.id, PARENTS.reports))) {
    throw new Error(`Confluence space key ${K.spaceKey} is already used by another space ("${space.name}"). Nothing was changed. Choose a different space key and run setup again.`);
  }
}

async function getProject(client) {
  const K = await client.keys();
  try {
    return await client.jira('GET', `/rest/api/3/project/${K.projectKey}`);
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

async function getIssueTypes(client) {
  const all = await client.jira('GET', '/rest/api/3/issuetype');
  const pick = (name) => all.find((t) => t.name === name && !t.scope);
  return { model: pick(ISSUE_TYPES.model.name), finding: pick(ISSUE_TYPES.finding.name) };
}

// ---------------------------------------------------------------------------
// Step 1: project, issue types, fields, screens, link type
// ---------------------------------------------------------------------------
async function setupJira(client, ctx) {
  const K = await client.keys();
  const log = [];

  let project = await getProject(client);
  if (!project) {
    const leadAccountId = ctx.accountId || (await client.jira('GET', '/rest/api/3/myself')).accountId;
    await client.jira('POST', '/rest/api/3/project', {
      key: K.projectKey,
      name: PROJECT_NAME,
      projectTypeKey: 'business',
      projectTemplateKey: 'com.atlassian.jira-core-project-templates:jira-core-simplified-process-control',
      leadAccountId,
      description: 'Model inventory, validation findings and approvals (SR 26-2 style). Synthetic demo data.',
    });
    project = await getProject(client);
    log.push(`created project ${K.projectKey}`);
  }
  // Mark the project as managed by this app (the app ignores any project without the marker).
  // The marker also publishes the keys, so app code running outside the Jira installation's storage can find them.
  await client.jira('PUT', `/rest/api/3/project/${K.projectKey}/properties/${MARKER_PROPERTY}`, { managedBy: 'model-risk-app', projectKey: K.projectKey, spaceKey: K.spaceKey });

  // Independent validators: a project role whose members may approve models. Whoever runs
  // setup is added so the site works out of the box; manage it in Project settings > People.
  const roles = await client.jira('GET', '/rest/api/3/role');
  let role = roles.find((r) => r.name === VALIDATOR_ROLE);
  if (!role) {
    role = await client.jira('POST', '/rest/api/3/role', { name: VALIDATOR_ROLE, description: 'Independent validators who may approve models (managed by the Model Risk app).' });
    log.push(`created project role ${VALIDATOR_ROLE}`);
  }
  const installer = ctx.accountId || (await client.jira('GET', '/rest/api/3/myself')).accountId;
  const members = await client.jira('GET', `/rest/api/3/project/${K.projectKey}/role/${role.id}`);
  if (!(members.actors || []).some((a) => a.actorUser?.accountId === installer)) {
    await client.jira('POST', `/rest/api/3/project/${K.projectKey}/role/${role.id}`, { user: [installer] });
    log.push('added you to the Model Validators role');
  }

  // Issue types (global) + make sure the project's issue type scheme contains them.
  let types = await getIssueTypes(client);
  for (const k of ['model', 'finding']) {
    if (!types[k]) {
      await client.jira('POST', '/rest/api/3/issuetype', { name: ISSUE_TYPES[k].name, description: ISSUE_TYPES[k].description, type: 'standard' });
      log.push(`created issue type ${ISSUE_TYPES[k].name}`);
    }
  }
  types = await getIssueTypes(client);
  const schemeRes = await client.jira('GET', `/rest/api/3/issuetypescheme/project?projectId=${project.id}`);
  const scheme = schemeRes.values?.[0]?.issueTypeScheme;
  if (scheme) {
    const mapping = await client.jira('GET', `/rest/api/3/issuetypescheme/mapping?issueTypeSchemeId=${scheme.id}&maxResults=200`);
    const have = new Set((mapping.values || []).map((m) => m.issueTypeId));
    const missing = [types.model.id, types.finding.id].filter((id) => !have.has(id));
    if (missing.length) {
      await client.jira('PUT', `/rest/api/3/issuetypescheme/${scheme.id}/issuetype`, { issueTypeIds: missing });
      log.push('added Model and Finding to the project issue type scheme');
    }
  }

  // Custom fields (+ select options). Jira no longer allows narrowing a field's
  // global context to one issue type, so the fields are simply left global.
  // Note: GET /field omits custom fields that are not on any screen yet, so look
  // each one up through field search to avoid creating duplicates on a re-run.
  const fieldIds = {};
  for (const [logical, def] of Object.entries(FIELDS)) {
    const found = await client.jira('GET', `/rest/api/3/field/search?type=custom&query=${encodeURIComponent(def.name)}&maxResults=50`);
    let field = (found.values || []).find((x) => x.name === def.name);
    if (!field) {
      field = await client.jira('POST', '/rest/api/3/field', {
        name: def.name,
        type: def.type,
        searcherKey: def.searcherKey,
        description: 'Managed by the Model Risk app.',
      });
      log.push(`created field ${def.name}`);
      const ctxs = await client.jira('GET', `/rest/api/3/field/${field.id}/context`);
      const context = ctxs.values?.[0];
      if (context) {
        if (def.options) {
          await client.jira('POST', `/rest/api/3/field/${field.id}/context/${context.id}/option`, { options: def.options.map((value) => ({ value })) });
        }
      }
    }
    fieldIds[logical] = field.id;
  }

  // Put the fields on every screen the project uses, otherwise REST cannot set them.
  const itss = await client.jira('GET', `/rest/api/3/issuetypescreenscheme/project?projectId=${project.id}`);
  const itssId = itss.values?.[0]?.issueTypeScreenScheme?.id;
  if (itssId) {
    const maps = await client.jira('GET', `/rest/api/3/issuetypescreenscheme/mapping?issueTypeScreenSchemeId=${itssId}`);
    const screenSchemeIds = [...new Set((maps.values || []).map((m) => m.screenSchemeId))];
    const schemes = await client.jira('GET', `/rest/api/3/screenscheme?${screenSchemeIds.map((id) => `id=${id}`).join('&')}`);
    const screenIds = [...new Set((schemes.values || []).flatMap((s) => Object.values(s.screens || {})))];
    let added = 0;
    for (const screenId of screenIds) {
      const tabs = await client.jira('GET', `/rest/api/3/screens/${screenId}/tabs`);
      const tab = tabs[0];
      if (!tab) continue;
      const onTab = await client.jira('GET', `/rest/api/3/screens/${screenId}/tabs/${tab.id}/fields`);
      const have = new Set(onTab.map((f) => f.id));
      for (const fieldId of Object.values(fieldIds)) {
        if (!have.has(fieldId)) {
          await client.jira('POST', `/rest/api/3/screens/${screenId}/tabs/${tab.id}/fields`, { fieldId });
          added += 1;
        }
      }
    }
    if (added) log.push(`added fields to ${screenIds.length} screen(s)`);
  }

  // Link type that ties findings to models.
  const links = await client.jira('GET', '/rest/api/3/issueLinkType');
  if (!(links.issueLinkTypes || []).some((l) => l.name === LINK_TYPE.name)) {
    await client.jira('POST', '/rest/api/3/issueLinkType', LINK_TYPE);
    log.push(`created link type ${LINK_TYPE.name}`);
  }
  await resolveFields(client, { refresh: true });
  return log.length ? log.join('; ') : 'already configured';
}

// ---------------------------------------------------------------------------
// Step 2: workflows + scheme, with the Forge validator on "Approve"
// ---------------------------------------------------------------------------
async function setupWorkflow(client) {
  const log = [];
  const project = await getProject(client);
  if (!project) throw new Error('Run the Jira step first.');
  const types = await getIssueTypes(client);

  const search = async (name) => (await client.jira('GET', `/rest/api/3/workflow/search?workflowName=${encodeURIComponent(name)}`)).values || [];
  const haveModelWf = (await search(WORKFLOW_NAME)).length > 0;
  const haveFindingWf = (await search(FINDING_WORKFLOW_NAME)).length > 0;

  if (!haveModelWf || !haveFindingWf) {
    // Reuse statuses that already exist on the site (matched by name), create the rest.
    const wanted = [...Object.values(STATUSES), ...Object.values(FINDING_STATUSES)];
    const statusDefs = {};
    for (const s of wanted) {
      const res = await client.jira('GET', `/rest/api/3/statuses/search?searchString=${encodeURIComponent(s.name)}&maxResults=50`);
      const hit = (res.values || []).find((x) => x.name === s.name && (!x.scope || x.scope.type === 'GLOBAL'));
      statusDefs[s.name] = hit
        ? { id: hit.id, name: hit.name, statusCategory: hit.statusCategory, statusReference: hit.id, description: hit.description || '' }
        : { name: s.name, statusCategory: s.category, statusReference: uuid(), description: '' };
    }
    const ref = (s) => statusDefs[s.name].statusReference;

    // Find this app's validator in the list of rules Jira offers for workflows.
    const anyWf = (await client.jira('GET', '/rest/api/3/workflow/search?maxResults=50')).values || [];
    const probe = anyWf.find((w) => /^[0-9a-f-]{36}$/.test(w.id.entityId));
    const caps = await client.jira('GET', `/rest/api/3/workflows/capabilities?${probe ? `workflowId=${probe.id.entityId}` : `projectId=${project.id}&issueTypeId=${types.model.id}`}`);
    const rule = (caps.forgeRules || []).find((r) => String(r.id).endsWith(`/${VALIDATOR_MODULE_KEY}`));
    if (!rule) throw new Error('The approval gate validator is not registered with Jira yet. Wait a minute after installing the app and retry.');

    const t = (id, name, to, from, extra = {}) => ({
      id: String(id),
      type: from ? 'DIRECTED' : 'INITIAL',
      name,
      description: '',
      toStatusReference: to,
      links: (from || []).map((f) => ({ fromStatusReference: f })),
      actions: [],
      validators: [],
      triggers: [],
      properties: {},
      ...extra,
    });
    const layout = (list) => list.map((s, i) => ({ statusReference: ref(s), layout: { x: 200 + i * 220, y: 100 }, properties: {} }));

    const S = STATUSES;
    const F = FINDING_STATUSES;
    const workflows = [];
    if (!haveModelWf) {
      workflows.push({
        name: WORKFLOW_NAME,
        description: 'Model lifecycle. The Approve transition is guarded by the Model Risk approval gate.',
        startPointLayout: { x: 0, y: 100 },
        statuses: layout([S.draft, S.inValidation, S.approved, S.retired]),
        transitions: [
          t(1, 'Create', ref(S.draft)),
          t(11, TRANSITIONS.submit, ref(S.inValidation), [ref(S.draft)]),
          t(21, TRANSITIONS.approve, ref(S.approved), [ref(S.inValidation)], {
            validators: [{ ruleKey: rule.ruleKey, parameters: { key: rule.id, config: '{}' } }],
          }),
          t(31, TRANSITIONS.sendBack, ref(S.draft), [ref(S.inValidation)]),
          t(41, TRANSITIONS.revalidate, ref(S.inValidation), [ref(S.approved)]),
          t(51, TRANSITIONS.retire, ref(S.retired), [ref(S.approved), ref(S.draft)]),
        ],
      });
    }
    if (!haveFindingWf) {
      workflows.push({
        name: FINDING_WORKFLOW_NAME,
        description: 'Validation finding lifecycle.',
        startPointLayout: { x: 0, y: 100 },
        statuses: layout([F.open, F.remediation, F.closed]),
        transitions: [
          t(1, 'Create', ref(F.open)),
          t(11, 'Start remediation', ref(F.remediation), [ref(F.open)]),
          t(21, 'Close finding', ref(F.closed), [ref(F.open), ref(F.remediation)]),
          t(31, 'Reopen', ref(F.open), [ref(F.closed)]),
        ],
      });
    }
    const used = new Set(workflows.flatMap((w) => w.statuses.map((s) => s.statusReference)));
    await client.jira('POST', '/rest/api/3/workflows/create', {
      scope: { type: 'GLOBAL' },
      statuses: Object.values(statusDefs).filter((s) => used.has(s.statusReference)),
      workflows,
    });
    log.push(`created workflow(s): ${workflows.map((w) => w.name).join(', ')}`);
  }

  // Workflow scheme: Model -> lifecycle workflow, Finding -> finding workflow.
  const current = await client.jira('GET', `/rest/api/3/workflowscheme/project?projectId=${project.id}`);
  const currentScheme = current.values?.[0]?.workflowScheme;
  if (currentScheme?.name !== WORKFLOW_SCHEME_NAME) {
    let schemeId;
    for (let startAt = 0; !schemeId; startAt += 50) {
      const page = await client.jira('GET', `/rest/api/3/workflowscheme?startAt=${startAt}&maxResults=50`);
      schemeId = (page.values || []).find((s) => s.name === WORKFLOW_SCHEME_NAME)?.id;
      if (page.isLast || !(page.values || []).length) break;
    }
    if (!schemeId) {
      const created = await client.jira('POST', '/rest/api/3/workflowscheme', {
        name: WORKFLOW_SCHEME_NAME,
        description: 'Managed by the Model Risk app.',
        defaultWorkflow: currentScheme?.defaultWorkflow || 'jira',
        issueTypeMappings: { [types.model.id]: WORKFLOW_NAME, [types.finding.id]: FINDING_WORKFLOW_NAME },
      });
      schemeId = created.id;
    }
    await client.jira('PUT', '/rest/api/3/workflowscheme/project', { workflowSchemeId: String(schemeId), projectId: String(project.id) });
    log.push('assigned the Model Risk workflow scheme to the project');
  }
  return log.length ? log.join('; ') : 'already configured';
}

// ---------------------------------------------------------------------------
// Step 3: Confluence space and parent pages
// ---------------------------------------------------------------------------
async function setupConfluence(client) {
  const K = await client.keys();
  const log = [];
  let space = await getSpace(client);
  if (!space) {
    await client.conf('POST', '/wiki/rest/api/space', {
      key: K.spaceKey,
      name: SPACE_NAME,
      description: { plain: { value: 'Model documentation and validation evidence for the model inventory. Synthetic demo data.', representation: 'plain' } },
    });
    space = await getSpace(client);
    log.push(`created space ${K.spaceKey}`);
  }
  const blurbs = {
    docs: 'Model documentation maintained by model owners. Each page is linked from the Model Documentation field of its Jira model.',
    reports: 'Independent validation reports. A report linked from the Validation Evidence field is what the approval gate accepts as evidence.',
    summaries: 'Draft validation summaries produced by the Model Risk Validation Agent. Drafts are not validation evidence until signed off.',
    packs: 'Point-in-time regulator packs generated by Model Risk Gate from the live inventory. Each page is a snapshot.',
    aiAssessments: 'Impact assessments for AI / ML models. A high-risk AI model needs one linked from its AI Impact Assessment field before the approval gate lets it through.',
  };
  for (const [k, title] of Object.entries(PARENTS)) {
    const p = await ensurePage(client, space.id, { title, parentId: space.homepageId, body: `<p>${esc(blurbs[k])}</p>` });
    if (p.created) log.push(`created page "${title}"`);
  }
  return log.length ? log.join('; ') : 'already configured';
}

// ---------------------------------------------------------------------------
// Step 4..n: synthetic models, findings and evidence pages
// ---------------------------------------------------------------------------
const SYNTHETIC = panel('info', '<p>Synthetic demo content. The model, people and numbers on this page are fictional.</p>');

function docBody(m) {
  const sec = (h, text) => (text ? `<h2>${h}</h2><p>${esc(text)}</p>` : '');
  return [
    SYNTHETIC,
    `<p><strong>Tier:</strong> ${esc(m.tier)} &nbsp; <strong>Type:</strong> ${esc(m.type)} &nbsp; <strong>Owner:</strong> ${esc(m.owner)}</p>`,
    sec('Purpose and use', m.purpose),
    sec('Methodology', m.method),
    sec('Assumptions and limitations', m.limits),
    sec('Data', m.data),
    sec('Ongoing monitoring', m.monitoring),
  ].join('');
}

function assessmentBody(m) {
  return [
    SYNTHETIC,
    `<p><strong>AI system:</strong> ${esc(m.name)} &nbsp; <strong>Risk class:</strong> ${statusMacro(m.aiClass, 'Red')} &nbsp; <strong>Owner:</strong> ${esc(m.owner)}</p>`,
    `<h2>Intended purpose</h2><p>${esc(m.purpose)}</p>`,
    '<h2>People affected</h2><p>Individual applicants. A decision informed by this system can change the price or availability of a financial product for them.</p>',
    `<h2>Risks identified</h2><p>${esc(m.limits)}</p>`,
    `<h2>Human oversight</h2><p>Adverse outcomes are reviewed by a person with authority to overturn them. ${esc(m.monitoring)}</p>`,
    '<h2>Outcome</h2><p>Residual risk accepted by the model risk committee, subject to the monitoring above.</p>',
  ].join('');
}

/** The sections of a seeded validation report. `m.reportOmits` leaves some out, to show the gate reading the report. */
export function reportSectionsFor(m) {
  const omit = m.reportOmits || [];
  const sec = (id, heading, text) => (omit.includes(id) ? '' : `<h2>${heading}</h2><p>${esc(text)}</p>`);
  return [
    sec('conceptual', 'Conceptual soundness', `The design was reviewed against the model documentation and published practice. Method reviewed: ${m.method || 'as described in the model documentation.'}`),
    sec('data', 'Data quality', `Inputs were reconciled to source and tested for completeness and relevance. Data reviewed: ${m.data || 'as described in the model documentation.'}`),
    sec('outcomes', 'Outcomes analysis and back-testing', m.validation || 'Results are recorded in the findings below.'),
    sec('monitoring', 'Ongoing monitoring', `The monitoring in place was reviewed and found proportionate to the tier. Monitoring reviewed: ${m.monitoring || 'as described in the model documentation.'}`),
    sec('limitations', 'Limitations and assumptions', `Known limitations were confirmed with the model owner and are reflected in how the model is used. ${m.limits || ''}`),
  ];
}

/** The Key results table of a seeded report (checked by report-facts.js). Dates are relative to the seed day. */
export function keyResultsFor(m) {
  const r = m.results;
  if (!r) return '';
  const ago = m.validatedAgo || 30;
  const to = isoDate(-(ago + 14));
  const from = isoDate(-(ago + 14) - Math.round(r.months * 30.4375) + 1);
  return keyResultsHtml({ model: m.name, tier: m.tier, validationDate: isoDate(-ago), from, to, sample: r.sample, metric: r.metric, threshold: r.threshold, result: r.result });
}

function reportBody(m) {
  const open = m.findings.filter((f) => f.state !== 'closed');
  const date = isoDate(-(m.validatedAgo || 30));
  return [
    SYNTHETIC,
    `<p><strong>Validation date:</strong> ${date} &nbsp; <strong>Validator:</strong> Independent Model Validation &nbsp; <strong>Outcome:</strong> ${statusMacro(open.length ? 'Findings raised' : 'Satisfactory', open.length ? 'Yellow' : 'Green')}</p>`,
    '<h2>Scope</h2><p>Full-scope validation covering conceptual soundness, data, implementation testing, outcomes analysis and ongoing monitoring.</p>',
    keyResultsFor(m),
    ...reportSectionsFor(m),
    '<h2>Findings</h2>',
    m.findings.length
      ? `<ul>${m.findings.map((f) => `<li><strong>${esc(f.severity)}:</strong> ${esc(f.summary)}. ${esc(f.detail || '')}</li>`).join('')}</ul>`
      : '<p>No findings were raised.</p>',
  ].join('');
}

/** Moves an issue along named transitions. Throws with Jira's message if one is refused. */
async function transition(client, key, names) {
  for (const name of names) {
    const res = await client.jira('GET', `/rest/api/3/issue/${key}/transitions`);
    const tr = (res.transitions || []).find((x) => x.name === name);
    if (!tr) throw new Error(`Transition "${name}" is not available on ${key}`);
    await client.jira('POST', `/rest/api/3/issue/${key}/transitions`, { transition: { id: tr.id } });
  }
}

async function seedModels(client, from, ctx = {}) {
  // The demo's Approved models are approved through the real gate by the app's own account. That account is exempt from the
  // independence rules ONLY inside this short seeding window; at any other time an app or agent account cannot sign off.
  if (client.setSeeding) await client.setSeeding(new Date(Date.now() + 10 * 60000).toISOString());
  try {
    return await seedModelsBatch(client, from, ctx);
  } finally {
    if (client.setSeeding) await client.setSeeding(null);
  }
}

async function seedModelsBatch(client, from, ctx = {}) {
  const K = await client.keys();
  const f = await resolveFields(client, { refresh: true });
  const space = await getSpace(client);
  if (!space) throw new Error('Run the Confluence step first.');
  const parents = {};
  for (const k of ['docs', 'reports', 'aiAssessments']) parents[k] = (await ensurePage(client, space.id, { title: PARENTS[k], parentId: space.homepageId, body: '<p></p>' })).id;

  const existing = await client.jira('POST', '/rest/api/3/search/jql', {
    jql: `project = "${K.projectKey}" AND issuetype = "${ISSUE_TYPES.model.name}"`,
    fields: ['summary'],
    maxResults: 200,
  });
  const have = new Set((existing.issues || []).map((i) => i.fields.summary));

  const done = [];
  for (const m of MODELS.slice(from, from + BATCH)) {
    if (have.has(m.name)) {
      done.push(`${m.name} (exists)`);
      continue;
    }
    const doc = m.doc ? await ensurePage(client, space.id, { title: `Model Documentation - ${m.name}`, parentId: parents.docs, body: docBody(m) }) : null;
    const report = m.evidence ? await ensurePage(client, space.id, { title: `Validation Report - ${m.name}`, parentId: parents.reports, body: reportBody(m) }) : null;

    const fields = {
      project: { key: K.projectKey },
      issuetype: { name: ISSUE_TYPES.model.name },
      summary: m.name,
      description: adf(m.purpose, 'Synthetic demo model.'),
      [f.tier]: { value: m.tier },
      [f.modelType]: { value: m.type },
      [f.owner]: m.owner,
      [f.validationDue]: isoDate(m.dueIn),
    };
    if (m.validatedAgo) fields[f.lastValidated] = isoDate(-m.validatedAgo);
    // AI governance fields (only when the site has them: they are created by the first setup step).
    if (m.aiClass && f.aiRiskClass) fields[f.aiRiskClass] = { value: m.aiClass };
    if (m.aiAssessment && f.aiImpactAssessment) {
      const assessment = await ensurePage(client, space.id, { title: `AI Impact Assessment - ${m.name}`, parentId: parents.aiAssessments, body: assessmentBody(m) });
      fields[f.aiImpactAssessment] = assessment.url;
    }
    if (doc) fields[f.documentation] = doc.url;
    if (report) fields[f.evidence] = report.url;
    if (m.ownerIsInstaller) fields[f.ownerUser] = { accountId: ctx.accountId || (await client.jira('GET', '/rest/api/3/myself')).accountId };
    if (m.ownerIsApp && client.appAccountId) fields[f.ownerUser] = { accountId: await client.appAccountId() };
    if (m.ownerIsApp) fields.labels = [TWO_PERSON_LABEL, 'judge-demo'];
    const issue = await client.jira('POST', '/rest/api/3/issue', { fields });

    // Lifecycle. Approvals here pass through the real approval gate, which is why
    // findings are raised afterwards (as ongoing monitoring would do in real life).
    const path = {
      Draft: [],
      'In Validation': [TRANSITIONS.submit],
      Approved: [TRANSITIONS.submit, TRANSITIONS.approve],
      Retired: [TRANSITIONS.submit, TRANSITIONS.approve, TRANSITIONS.retire],
    }[m.status];
    await transition(client, issue.key, path);

    for (const fd of m.findings) {
      const finding = await client.jira('POST', '/rest/api/3/issue', {
        fields: {
          project: { key: K.projectKey },
          issuetype: { name: ISSUE_TYPES.finding.name },
          summary: fd.summary,
          description: adf(fd.detail, `Raised against ${issue.key} ${m.name}. Synthetic demo finding.`),
          [f.severity]: { value: fd.severity },
        },
      });
      await client.jira('POST', '/rest/api/3/issueLink', { type: { name: LINK_TYPE.name }, inwardIssue: { key: issue.key }, outwardIssue: { key: finding.key } });
      if (fd.state === 'remediation') await transition(client, finding.key, ['Start remediation']);
      if (fd.state === 'closed') await transition(client, finding.key, ['Close finding']);
    }

    // "Lost evidence" scenario: the report link was removed after approval.
    if (m.evidence === 'lost') await client.jira('PUT', `/rest/api/3/issue/${issue.key}`, { fields: { [f.evidence]: null } });
    done.push(`${issue.key} ${m.name}`);
  }
  return done.join('; ');
}
