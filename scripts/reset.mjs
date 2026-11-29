// DEV TOOL - DESTRUCTIVE. Removes everything the Model Risk app's setup created on a
// site (the MRM project and its issues, workflows, scheme, issue types, custom
// fields, link type, statuses and the MRM Confluence space) so that the in-app
// setup can be tested from a truly empty state.
//
//   MRM_SITE=https://<site>.atlassian.net node scripts/reset.mjs --yes-delete
//
// It only touches objects whose names match src/lib/config.js exactly.
import { FIELDS, ISSUE_TYPES, LINK_TYPE, STATUSES, VALIDATOR_ROLE, WORKFLOW_NAME, WORKFLOW_SCHEME_NAME } from '../src/lib/config.js';

const PROJECT_KEY = process.env.MRM_PROJECT_KEY || 'MRM';
const SPACE_KEY = process.env.MRM_SPACE_KEY || 'MRM';

const site = (process.env.MRM_SITE || '').replace(/\/$/, '');
if (!site || !process.argv.includes('--yes-delete')) {
  console.error('Refusing to run: set MRM_SITE and pass --yes-delete.');
  process.exit(1);
}
const auth = 'Basic ' + Buffer.from(`${process.env.FORGE_EMAIL}:${process.env.FORGE_API_TOKEN}`).toString('base64');
async function call(method, path, body) {
  const res = await fetch(site + path, {
    method,
    headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { ok: res.ok, status: res.status, data, text };
}
const step = async (label, fn) => {
  try {
    console.log(`- ${label}: ${await fn()}`);
  } catch (e) {
    console.log(`- ${label}: ERROR ${e.message}`);
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

await step(`project ${PROJECT_KEY}`, async () => (await call('DELETE', `/rest/api/3/project/${PROJECT_KEY}?enableUndo=false`)).status);

await step('workflow scheme', async () => {
  const page = await call('GET', '/rest/api/3/workflowscheme?maxResults=50');
  const hit = (page.data.values || []).filter((s) => s.name === WORKFLOW_SCHEME_NAME);
  const out = [];
  for (const s of hit) out.push((await call('DELETE', `/rest/api/3/workflowscheme/${s.id}`)).status);
  return out.join(',') || 'none';
});

await step('workflows', async () => {
  const out = [];
  for (const name of [WORKFLOW_NAME, 'MRM Finding Workflow']) {
    const res = await call('GET', `/rest/api/3/workflow/search?workflowName=${encodeURIComponent(name)}`);
    for (const w of res.data.values || []) out.push((await call('DELETE', `/rest/api/3/workflow/${w.id.entityId}`)).status);
  }
  return out.join(',') || 'none';
});

await step('issue types', async () => {
  const all = (await call('GET', '/rest/api/3/issuetype')).data;
  const out = [];
  for (const t of all.filter((x) => !x.scope && [ISSUE_TYPES.model.name, ISSUE_TYPES.finding.name].includes(x.name))) {
    out.push((await call('DELETE', `/rest/api/3/issuetype/${t.id}`)).status);
  }
  return out.join(',') || 'none';
});

await step('custom fields', async () => {
  const names = Object.values(FIELDS).map((f) => f.name);
  const out = [];
  for (const name of names) {
    const res = await call('GET', `/rest/api/3/field/search?type=custom&query=${encodeURIComponent(name)}&maxResults=50`);
    for (const f of (res.data.values || []).filter((x) => x.name === name)) out.push((await call('DELETE', `/rest/api/3/field/${f.id}`)).status);
  }
  return out.join(',') || 'none';
});

await step('validators role', async () => {
  const roles = (await call('GET', '/rest/api/3/role')).data || [];
  const out = [];
  for (const r of roles.filter((x) => x.name === VALIDATOR_ROLE)) out.push((await call('DELETE', `/rest/api/3/role/${r.id}`)).status);
  return out.join(',') || 'none';
});

await step('link type', async () => {
  const all = (await call('GET', '/rest/api/3/issueLinkType')).data.issueLinkTypes || [];
  const out = [];
  for (const l of all.filter((x) => x.name === LINK_TYPE.name)) out.push((await call('DELETE', `/rest/api/3/issueLinkType/${l.id}`)).status);
  return out.join(',') || 'none';
});

await step('statuses created by setup', async () => {
  // "Approved", "Open" and "Closed" may pre-date the app, so only the app-specific names are removed.
  const names = [STATUSES.draft.name, STATUSES.inValidation.name, STATUSES.retired.name, 'In Remediation'];
  const out = [];
  for (const n of names) {
    const res = await call('GET', `/rest/api/3/statuses/search?searchString=${encodeURIComponent(n)}`);
    for (const s of (res.data.values || []).filter((x) => x.name === n)) out.push(`${n}:${(await call('DELETE', `/rest/api/3/statuses?id=${s.id}`)).status}`);
  }
  return out.join(',') || 'none';
});

await step(`Confluence space ${SPACE_KEY}`, async () => {
  const del = await call('DELETE', `/wiki/rest/api/space/${SPACE_KEY}`);
  if (!del.ok) return del.status;
  for (let i = 0; i < 40; i += 1) {
    await sleep(3000);
    const res = await call('GET', `/wiki/api/v2/spaces?keys=${SPACE_KEY}`);
    if (!(res.data.results || []).length) return `deleted (${del.status})`;
  }
  return 'delete still running';
});
