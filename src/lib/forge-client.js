// Forge runtime implementation of the tiny "client" interface used by src/lib/*.
//
// Tenant isolation: Forge may reuse a warm process for a different site, so NOTHING that
// belongs to a site is kept in module scope. Every handler creates its own client with
// makeForgeClient(); the client carries a per-invocation cache (field ids, site URL, keys,
// app account id) that dies with the invocation.
//
// Permission model: the app reads and writes as itself (asApp), because a control must be
// able to see every model. Wherever a person is asking (dashboard, issue panel, Rovo
// actions) the entry point first checks THAT person's Jira/Confluence permissions, so nobody
// sees or writes through the app what they could not see or write themselves.
import api, { assumeTrustedRoute } from '@forge/api';
import { kvs } from '@forge/kvs';
import { DEFAULT_KEYS, MARKER_PROPERTY, POLICY_KEY, POLICY_LOG_KEY, POLICY_MIRROR_PROPERTY, TEAMS_KEY_PREFIX } from './config.js';
import { normalisePolicy } from './policy.js';

async function call(requester, method, path, body) {
  const res = await requester(assumeTrustedRoute(path), {
    method,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch (e) {
    data = text;
  }
  if (!res.ok) {
    const err = new Error(`${method} ${path} -> ${res.status}: ${String(text).slice(0, 400)}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

/** A fresh client for ONE invocation. Never share it between invocations. */
export function makeForgeClient() {
  const client = {
    cache: {},
    jira: (method, path, body) => call((r, o) => api.asApp().requestJira(r, o), method, path, body),
    conf: (method, path, body) => call((r, o) => api.asApp().requestConfluence(r, o), method, path, body),

    /** Project and space keys chosen at setup (the only thing the app keeps in Forge storage, which is per installation). */
    async keys() {
      if (!client.cache.keys) client.cache.keys = { ...DEFAULT_KEYS, ...((await kvs.get('keys')) || {}) };
      return client.cache.keys;
    },
    async setKeys(keys) {
      client.cache.keys = { ...DEFAULT_KEYS, ...keys };
      await kvs.set('keys', client.cache.keys);
    },

    /**
     * The gate policy (shipped defaults until an admin saves one). The AUTHORITATIVE copy is in
     * the Jira installation's Forge storage, which only this app's admin resolver can write; the
     * workflow validator, the panel, the dashboard and the admin page (all Jira modules) read that.
     */
    async policy() {
      if (!client.cache.policy) client.cache.policy = normalisePolicy(await kvs.get(POLICY_KEY));
      return client.cache.policy;
    },
    /**
     * For REPORTING entry points only (Rovo actions and MCP tools). Forge storage is per product
     * installation, and Atlassian may route an action through the Confluence installation, which
     * has its own, empty storage. There the app falls back to what the Jira side published on the
     * Jira project: the project/space keys (marker property) and a read-only copy of the policy.
     * Nothing that ENFORCES the gate ever reads these published copies.
     */
    async useReportingContext() {
      const [keys, policy] = await Promise.all([kvs.get('keys'), kvs.get(POLICY_KEY)]);
      if (keys || policy) return 'jira-storage'; // this context owns the configuration
      try {
        const found = await client.jira('GET', `/rest/api/3/project/search?propertyQuery=${encodeURIComponent(`[${MARKER_PROPERTY}].managedBy=model-risk-app`)}&properties=${MARKER_PROPERTY}&maxResults=5`);
        const project = (found.values || [])[0];
        if (!project) return 'defaults';
        const marker = (project.properties && project.properties[MARKER_PROPERTY]) || {};
        client.cache.keys = { ...DEFAULT_KEYS, projectKey: project.key, ...(marker.spaceKey ? { spaceKey: marker.spaceKey } : {}) };
        try {
          const mirror = await client.jira('GET', `/rest/api/3/project/${project.key}/properties/${POLICY_MIRROR_PROPERTY}`);
          client.cache.policy = normalisePolicy(mirror.value);
        } catch (e) {
          /* no published policy: the shipped policy is in force */
        }
        return 'published-copy';
      } catch (e) {
        console.error('reporting context lookup failed', e.message);
        return 'defaults';
      }
    },
    /** Publishes the read-only copy of the policy on the Jira project (best effort). */
    async publishPolicy() {
      try {
        const [{ projectKey }, policy] = await Promise.all([client.keys(), client.policy()]);
        await client.jira('PUT', `/rest/api/3/project/${projectKey}/properties/${POLICY_MIRROR_PROPERTY}`, policy);
        return true;
      } catch (e) {
        console.error('policy copy not published', e.message);
        return false;
      }
    },
    async setPolicy(policy, logEntry) {
      client.cache.policy = normalisePolicy(policy);
      await kvs.set(POLICY_KEY, client.cache.policy);
      await client.publishPolicy();
      if (logEntry) {
        const log = (await kvs.get(POLICY_LOG_KEY)) || [];
        await kvs.set(POLICY_LOG_KEY, [logEntry, ...log].slice(0, 25));
      }
      return client.cache.policy;
    },
    policyLog: async () => (await kvs.get(POLICY_LOG_KEY)) || [],

    /**
     * Teamwork Graph, always as a PERSON (the graph API has no app-level access): `accountId`
     * undefined = the user of this invocation; a string = that user through offline impersonation.
     * Results are permission-filtered by Atlassian for that person.
     */
    async graph(query, variables, accountId) {
      const res = await (accountId ? api.asUser(accountId) : api.asUser()).requestTeamworkGraph(query, variables);
      const text = await res.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch (e) {
        data = null;
      }
      if (!res.ok || !data) throw new Error(`Teamwork Graph -> ${res.status}: ${String(text).slice(0, 300)}`);
      return data;
    },
    /** Team snapshots (who is in which Atlassian team, as last read from Teamwork Graph). */
    getTeamSnapshot: (accountId) => kvs.get(`${TEAMS_KEY_PREFIX}${String(accountId).replace(/[^a-zA-Z0-9_-]/g, '_')}`),
    setTeamSnapshot: (accountId, snapshot) => kvs.set(`${TEAMS_KEY_PREFIX}${String(accountId).replace(/[^a-zA-Z0-9_-]/g, '_')}`, snapshot),

    /** Secret for signing the attempt log: a Forge environment variable, readable only by the app's code. */
    chainKey: () => process.env.ATTEMPT_CHAIN_KEY || null,
    /** Latest (n, hash) of a model's attempt log, in Forge storage where no user can write. */
    getAnchor: (issueKey) => kvs.get(`attempt-head-${String(issueKey).replace(/[^a-zA-Z0-9_-]/g, '_')}`),
    setAnchor: (issueKey, head) => kvs.set(`attempt-head-${String(issueKey).replace(/[^a-zA-Z0-9_-]/g, '_')}`, head),

    /** Setup's seeding window: only while it is open may the app's own account replay the demo's historical approvals. */
    setSeeding: (untilIso) => (untilIso ? kvs.set('seeding-until', untilIso) : kvs.delete('seeding-until')),
    async seedingActive() {
      const until = await kvs.get('seeding-until');
      return !!until && Date.parse(until) > Date.now();
    },

    /** The app's own Jira account id on this site (the actor while setup seeds demo data). */
    async appAccountId() {
      if (!client.cache.appAccountId) client.cache.appAccountId = (await client.jira('GET', '/rest/api/3/myself')).accountId;
      return client.cache.appAccountId;
    },
  };
  return client;
}
