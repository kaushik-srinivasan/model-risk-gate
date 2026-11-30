// Audit trail of approval ATTEMPTS. Pure (no I/O) except recordAttempt, which takes a client.
//
// Every time someone or something tries to get a model approved, the app appends one entry to the
// issue property `mrm.attempts` on that model: who, through which surface (the Jira workflow, the
// Rovo agent, an external MCP client), when, the outcome, and why it was blocked. Refused attempts
// are the point: an approval that never happened leaves no trace in Jira's own history.
import { ATTEMPTS_PROPERTY } from './config.js';

export const MAX_ATTEMPTS = 40; // newest kept; an issue property is limited to 32 KB
export const SURFACES = {
  'jira-workflow': 'Jira workflow (Approve)',
  rovo: 'Rovo agent',
  mcp: 'MCP client',
  agent: 'Agent tool (Rovo or MCP)',
};
export const OUTCOMES = { refused: 'Refused', requested: 'Request recorded', approved: 'Approved' };

/**
 * Pure: which surface an action call came through. Observed on the platform (2026-11): when a Rovo
 * agent invokes an action, Atlassian adds `agentId` to `payload.context`; a call that arrives
 * through the external MCP endpoint carries `moduleKey` but no `agentId`. The MCP endpoint does not
 * tell the app which client product is on the other end, so the log says "MCP client" and no more.
 */
export function surfaceOf(payload) {
  const p = (payload && payload.context) || {};
  if (p.agentId) return 'rovo';
  if (p.moduleKey) return 'mcp';
  return 'agent';
}

/** Pure: one log entry. `gate` is the gate result for the actor; `x` its explanation (optional). */
export function makeAttempt({ at, accountId, displayName, surface, client, outcome, gate, x, policyVersion, note }) {
  const blockers = (gate && gate.blockers) || [];
  return {
    at,
    by: { accountId: accountId || null, displayName: String(displayName || 'Unknown user').slice(0, 80) },
    surface: SURFACES[surface] ? surface : 'agent',
    ...(client ? { client: String(client).slice(0, 60) } : {}),
    outcome: OUTCOMES[outcome] ? outcome : 'refused',
    codes: blockers.map((b) => b.code),
    why: outcome === 'refused' ? String(blockers.map((b) => b.message).join('; ') || (note || '')).slice(0, 300) : '',
    ...(x && x.sources && x.sources.length ? { sources: x.sources.slice(0, 3).map((s) => s.ref) } : {}),
    policyVersion: policyVersion || 0,
  };
}

/** Pure: newest first, capped. Tolerates a missing or malformed stored value. */
export function appendAttempt(stored, entry, max = MAX_ATTEMPTS) {
  const list = stored && Array.isArray(stored.entries) ? stored.entries : [];
  return { entries: [entry, ...list].slice(0, max), total: ((stored && Number(stored.total)) || list.length) + 1 };
}

/** Pure: counts for the approval record and the panel. `since` (ISO) limits it to one validation cycle. */
export function summariseAttempts(stored, since) {
  const list = (stored && Array.isArray(stored.entries) ? stored.entries : []).filter((e) => !since || String(e.at) >= String(since));
  const refused = list.filter((e) => e.outcome === 'refused');
  const bySurface = {};
  for (const e of refused) bySurface[e.surface] = (bySurface[e.surface] || 0) + 1;
  return {
    total: list.length,
    refused: refused.length,
    requested: list.filter((e) => e.outcome === 'requested').length,
    refusedBySurface: bySurface,
    text: refused.length
      ? `${refused.length} refused attempt${refused.length > 1 ? 's' : ''} (${Object.entries(bySurface).map(([k, n]) => `${n} via ${SURFACES[k] || k}`).join(', ')})`
      : 'no refused attempts',
  };
}

/** Pure: one line a person can read. */
export function describeAttempt(e) {
  const when = String(e.at || '').slice(0, 16).replace('T', ' ');
  const who = (e.by && e.by.displayName) || 'Unknown user';
  const via = `${SURFACES[e.surface] || e.surface}${e.client ? ` (${e.client})` : ''}`;
  return `${when} UTC  ${OUTCOMES[e.outcome] || e.outcome}  ${who} via ${via}${e.why ? `: ${e.why}` : ''}`;
}

/** Appends an attempt to the model's issue property. Never throws: the log must not break the gate. */
export async function recordAttempt(client, key, entry) {
  try {
    let stored = null;
    try {
      stored = (await client.jira('GET', `/rest/api/3/issue/${key}/properties/${ATTEMPTS_PROPERTY}`)).value;
    } catch (e) {
      stored = null; // no log yet
    }
    const next = appendAttempt(stored, entry);
    await client.jira('PUT', `/rest/api/3/issue/${key}/properties/${ATTEMPTS_PROPERTY}`, next);
    return next;
  } catch (e) {
    console.error('attempt not recorded', key, e.message);
    return null;
  }
}
