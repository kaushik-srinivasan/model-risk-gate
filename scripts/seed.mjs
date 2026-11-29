// Seeds the Model Risk app's Jira/Confluence configuration and synthetic demo data
// from a terminal, using the SAME setup code the in-app admin page runs.
//
// Usage (credentials come from the environment, never from this file):
//   set -a && . ../.forge.env && set +a          # FORGE_EMAIL / FORGE_API_TOKEN
//   node scripts/seed.mjs                         # all steps
//   node scripts/seed.mjs jira workflow           # selected steps
//   MRM_SITE=https://other.atlassian.net node scripts/seed.mjs
//
// The app must already be deployed and installed (the workflow step needs the
// app's validator to be registered with Jira).
import { SETUP_STEPS, runSetupStep } from '../src/lib/setup.js';
import { loadInventory, summarize } from '../src/lib/inventory.js';

const site = (process.env.MRM_SITE || 'https://kam-codegeist.atlassian.net').replace(/\/$/, '');
const { FORGE_EMAIL: email, FORGE_API_TOKEN: token } = process.env;
if (!email || !token) {
  console.error('Set FORGE_EMAIL and FORGE_API_TOKEN (see .forge.env).');
  process.exit(1);
}
const auth = 'Basic ' + Buffer.from(`${email}:${token}`).toString('base64');

async function call(method, path, body) {
  const res = await fetch(site + path, {
    method,
    headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const err = new Error(`${method} ${path} -> ${res.status}: ${text.slice(0, 500)}`);
    err.status = res.status;
    throw err;
  }
  return data;
}
// Keys can be overridden: MRM_PROJECT_KEY=RISK MRM_SPACE_KEY=RISK node scripts/seed.mjs
const keys = { projectKey: process.env.MRM_PROJECT_KEY || 'MRM', spaceKey: process.env.MRM_SPACE_KEY || 'MRM' };
const client = { jira: call, conf: call, keys: async () => keys };

const wanted = process.argv.slice(2);
const steps = SETUP_STEPS.filter((s) => !wanted.length || wanted.some((w) => s.id === w || s.id.startsWith(`${w}:`)));
for (const step of steps) {
  process.stdout.write(`- ${step.label} ... `);
  try {
    console.log(await runSetupStep(client, step.id, step.id === 'jira' ? { keys } : {}));
  } catch (e) {
    console.log('FAILED');
    console.error(e.message);
    process.exit(1);
  }
}
const s = summarize(await loadInventory(client));
console.log(`\nInventory: ${s.total} active models, ${s.overdue} overdue, ${s.missingEvidence} missing evidence, ${s.openHigh} with open High findings.`);
