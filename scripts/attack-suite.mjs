// Runs the attack suite offline against a stand-in site: `node scripts/attack-suite.mjs [--json]`.
// The stand-in answers only the site-level reads the gate needs (fields, project, role, policy);
// the attacks themselves go through the production validator and request-approval code, exactly as
// the "Run attack suite" button does on a real site. Exit code 1 if any attack gets through.
import { ATTACKS, runAttackSuite } from '../src/lib/attacks.js';
import { FIELDS, MARKER_PROPERTY, VALIDATOR_ROLE } from '../src/lib/config.js';
import { DEFAULT_POLICY, normalisePolicy } from '../src/lib/policy.js';
import { approvalGateIn } from '../src/validator.js';
import { requestApprovalIn } from '../src/rovo/actions.js';

/** A minimal site: the app is set up, the project is empty, nobody real is involved. */
export function standInSite({ policy = DEFAULT_POLICY, chainKey = 'offline-suite-key' } = {}) {
  const fields = Object.values(FIELDS).map((d, i) => ({ custom: true, name: d.name, id: `customfield_${10100 + i}` }));
  const calls = [];
  return {
    calls,
    cache: {},
    keys: async () => ({ projectKey: 'MRM', spaceKey: 'MRM' }),
    policy: async () => normalisePolicy(policy),
    chainKey: () => chainKey,
    appAccountId: async () => 'app-account',
    async conf(method, path) {
      throw Object.assign(new Error(`${method} ${path} -> 404: stand-in`), { status: 404 });
    },
    async jira(method, path) {
      calls.push(`${method} ${path}`);
      if (method !== 'GET' && path !== '/rest/api/3/search/jql' && path !== '/rest/api/3/permissions/check') throw new Error(`stand-in site received a write: ${method} ${path}`);
      if (path === '/rest/api/3/serverInfo') return { baseUrl: 'https://stand-in.example' };
      if (path === '/rest/api/3/field') return fields;
      if (path === '/rest/api/3/project/MRM') return { id: '10000', key: 'MRM' };
      if (path === `/rest/api/3/project/MRM/properties/${MARKER_PROPERTY}`) return { value: { managedBy: 'model-risk-app' } };
      if (path === '/rest/api/3/project/MRM/role') return { [VALIDATOR_ROLE]: 'https://stand-in.example/rest/api/3/project/MRM/role/10050' };
      if (path === '/rest/api/3/project/MRM/role/10050') return { actors: [] };
      if (path === '/rest/api/3/search/jql') return { issues: [] };
      if (path === '/rest/api/3/myself') return { accountId: 'app-account' };
      throw Object.assign(new Error(`${method} ${path} -> 404: stand-in`), { status: 404 });
    },
  };
}

export const runOffline = (options) => runAttackSuite(standInSite(options), { approve: approvalGateIn, request: requestApprovalIn }, ATTACKS);

if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('scripts/attack-suite.mjs')) {
  const quiet = console.error;
  console.error = () => {}; // the fail-closed case logs its own (expected) error
  const out = await runOffline();
  console.error = quiet;
  if (process.argv.includes('--json')) console.log(JSON.stringify(out, null, 1));
  else {
    console.log(`Control (clean model, independent validator): ${out.control.passed ? 'approved, as it should be' : `NOT approved: ${out.control.reason}`}`);
    for (const pc of out.positives || []) console.log(`Positive ${pc.id} (${pc.title}): ${pc.passed ? 'went through, as it should' : `FAILED: ${pc.reason}`}`);
    for (const r of out.results) console.log(`${!r.refused ? 'GOT THROUGH' : r.kind === 'request-only' ? 'REQUEST ONLY' : 'REFUSED    '} ${r.id}  ${r.title}\n             via ${r.via} as ${r.as}: ${r.reason}${r.detail ? `\n             ${r.detail}` : ''}`);
    console.log(`\n${out.refused}/${out.total} stopped (${out.results.filter((r) => r.refused && r.kind !== 'request-only').length} refused with the rule named, ${out.results.filter((r) => r.refused && r.kind === 'request-only').length} recorded only as a request, never approved). Default policy, signing key present: ${out.signed}.`);
  }
  process.exit(out.refused === out.total && out.control.passed && (out.positives || []).every((p) => p.passed) ? 0 : 1);
}
