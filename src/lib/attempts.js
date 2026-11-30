// Audit trail of approval ATTEMPTS. Pure (no I/O) except recordAttempt, which takes a client.
//
// Every time someone or something tries to get a model approved, the app appends one entry to the
// issue property `mrm.attempts` on that model: who, through which surface (the Jira workflow, the
// Rovo agent, an external MCP client), when, the outcome, and why it was blocked. Refused attempts
// are the point: an approval that never happened leaves no trace in Jira's own history.
import { createHash, createHmac } from 'node:crypto';
import { ATTEMPTS_PROPERTY } from './config.js';

export const MAX_ATTEMPTS = 40; // newest kept; an issue property is limited to 32 KB
export const SURFACES = {
  'jira-workflow': 'Jira workflow (Approve)',
  rovo: 'Rovo agent',
  mcp: 'MCP client',
  admin: 'Administrator (panel)',
  agent: 'Agent tool (Rovo or MCP)',
};
export const OUTCOMES = { refused: 'Refused', requested: 'Request recorded', approved: 'Approved', attested: 'Earlier entries attested' };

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

// ---- tamper evidence ------------------------------------------------------------------------
// The log is kept in an issue property so every surface can read it, but a user with edit rights
// can write issue properties through the REST API. So each entry is SIGNED and CHAINED:
//   entry.n    = its sequence number (1, 2, 3 ...)
//   entry.prev = the hash of the entry before it ('' for the first signed entry)
//   entry.hash = HMAC-SHA256(key, prev + canonical JSON of the entry)
// The key is a Forge environment variable that only the app's code can read, so nobody can alter
// an entry, drop one from the middle or write a fake one without breaking the chain. Dropping the
// NEWEST entries would leave a valid shorter chain, so the app also keeps the latest (n, hash) per
// model in Forge storage (the "anchor"), which no user can write: fewer entries than the anchor
// says is reported as broken.
const FIELDS_SIGNED = ['n', 'at', 'by', 'surface', 'client', 'outcome', 'codes', 'why', 'sources', 'policyVersion'];
// `attests` is only part of the signed text when present, so entries signed before it existed still verify.
const canonical = (e) => JSON.stringify([...FIELDS_SIGNED.map((k) => (e[k] === undefined ? null : e[k])), ...(e.attests ? [e.attests] : [])]);

/** Pure: fingerprint of the entries that were written before signing existed (order and content). */
export const legacyDigest = (entries) => createHash('sha256').update(JSON.stringify(entries)).digest('hex');

/**
 * Pure: a signed ATTESTATION for the unsigned entries in a log. It does not pretend they were
 * signed when they were written: it records, under the app's key, that on this date this
 * administrator vouched for exactly these entries (count + fingerprint). From then on, changing or
 * removing any of them breaks verification. Returns null when there is nothing to attest.
 */
export function makeAttestation(stored, { at, accountId, displayName }) {
  const list = stored && Array.isArray(stored.entries) ? stored.entries : [];
  const legacy = list.filter((e) => !(e && e.hash));
  if (!legacy.length) return null;
  return {
    at,
    by: { accountId: accountId || null, displayName: String(displayName || 'Unknown user').slice(0, 80) },
    surface: 'admin',
    outcome: 'attested',
    codes: [],
    why: `${legacy.length} entr${legacy.length === 1 ? 'y' : 'ies'} recorded before log signing was introduced (${String(legacy[legacy.length - 1].at).slice(0, 10)} to ${String(legacy[0].at).slice(0, 10)}) attested as recorded by the app`,
    policyVersion: 0,
    attests: { count: legacy.length, digest: legacyDigest(legacy) },
  };
}

/** Pure: the HMAC that links `entry` to the entry before it. */
export function signAttempt(entry, prev, key) {
  return createHmac('sha256', String(key)).update(`${prev || ''}|${canonical(entry)}`).digest('hex');
}

/** Pure: newest first, capped. With a key, the new entry is numbered, chained and signed. */
export function appendAttempt(stored, entry, max = MAX_ATTEMPTS, key = null) {
  const list = stored && Array.isArray(stored.entries) ? stored.entries : [];
  const total = ((stored && Number(stored.total)) || list.length) + 1;
  let next = entry;
  if (key) {
    const last = list.find((e) => e && e.hash);
    const n = last ? last.n + 1 : 1;
    const prev = last ? last.hash : '';
    next = { ...entry, n, prev };
    next.hash = signAttempt(next, prev, key);
  }
  return { entries: [next, ...list].slice(0, max), total };
}

/**
 * Pure: checks the chain. `anchor` = { n, hash } from Forge storage (may be null).
 * Returns { status: 'verified' | 'broken' | 'unsigned' | 'empty', signed, legacy, head, reason }.
 */
export function verifyChain(stored, key, anchor = null) {
  const list = stored && Array.isArray(stored.entries) ? stored.entries : [];
  const signed = list.filter((e) => e && e.hash);
  const legacy = list.length - signed.length;
  if (!list.length && !(anchor && anchor.n)) return { status: 'empty', signed: 0, legacy: 0, head: null, reason: '' };
  if (!key) return { status: 'unsigned', signed: signed.length, legacy, head: null, reason: 'the signing key is not configured' };
  const broken = (reason) => ({ status: 'broken', signed: signed.length, legacy, head: signed[0] ? { n: signed[0].n, hash: signed[0].hash } : null, reason });
  // An unsigned entry may only be older than every signed one (it predates signing).
  const firstUnsigned = list.findIndex((e) => !(e && e.hash));
  if (firstUnsigned >= 0 && list.slice(firstUnsigned).some((e) => e && e.hash)) return broken('an unsigned entry sits inside the signed chain');
  for (let i = 0; i < signed.length; i += 1) {
    const e = signed[i];
    if (signAttempt(e, e.prev, key) !== e.hash) return broken(`entry ${e.n} was altered (now reads: ${OUTCOMES[e.outcome] || e.outcome}, ${(e.by && e.by.displayName) || 'unknown'}, ${String(e.at || '').slice(0, 16).replace('T', ' ')} UTC)`);
    const older = signed[i + 1];
    if (older && (e.prev !== older.hash || e.n !== older.n + 1)) return broken(`an entry is missing or out of order before entry ${e.n}`);
  }
  if (anchor && anchor.n) {
    const head = signed[0];
    if (!head || head.n < anchor.n) return broken(`the newest entries are missing (the app recorded ${anchor.n}, the log ends at ${head ? head.n : 0})`);
    const at = signed.find((e) => e.n === anchor.n);
    if (at && at.hash !== anchor.hash) return broken(`entry ${anchor.n} does not match what the app recorded`);
  }
  if (!signed.length) return { status: 'unsigned', signed: 0, legacy, head: null, reason: 'these entries predate signing' };
  // Entries older than signing: covered only if a signed attestation matches them exactly.
  const attestation = signed.find((e) => e.outcome === 'attested' && e.attests);
  let attested = 0;
  if (attestation) {
    const old = list.filter((e) => !(e && e.hash));
    if (old.length !== attestation.attests.count || legacyDigest(old) !== attestation.attests.digest) return broken('an entry covered by the attestation was changed or removed');
    attested = old.length;
  }
  return { status: 'verified', signed: signed.length, legacy: legacy - attested, attested, attestedAt: attestation ? attestation.at : null, attestedBy: attestation ? attestation.by.displayName : null, head: { n: signed[0].n, hash: signed[0].hash }, reason: '' };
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

/**
 * Appends a signed attempt to the model's issue property and moves the anchor in Forge storage.
 * Never throws: the log must not break the gate. `client.chainKey` / `client.getAnchor` /
 * `client.setAnchor` are optional (script clients have none, and then entries are unsigned).
 */
export async function recordAttempt(client, key, entry) {
  try {
    let stored = null;
    try {
      stored = (await client.jira('GET', `/rest/api/3/issue/${key}/properties/${ATTEMPTS_PROPERTY}`)).value;
    } catch (e) {
      stored = null; // no log yet
    }
    const secret = client.chainKey ? client.chainKey() : null;
    const next = appendAttempt(stored, entry, MAX_ATTEMPTS, secret);
    await client.jira('PUT', `/rest/api/3/issue/${key}/properties/${ATTEMPTS_PROPERTY}`, next);
    if (secret && client.setAnchor) {
      try {
        await client.setAnchor(key, { n: next.entries[0].n, hash: next.entries[0].hash });
      } catch (e) {
        console.error('attempt anchor not stored', key, e.message);
      }
    }
    return next;
  } catch (e) {
    console.error('attempt not recorded', key, e.message);
    return null;
  }
}

/**
 * Verifies a model's attempt log for display. Agent tools run in a different storage context
 * from the Jira modules, so the anchor this context holds may be older than the log: a valid
 * chain that is LONGER than the anchor simply moves the anchor forward.
 */
export async function checkAttempts(client, key, stored) {
  const secret = client.chainKey ? client.chainKey() : null;
  let anchor = null;
  try {
    anchor = client.getAnchor ? await client.getAnchor(key) : null;
  } catch (e) {
    anchor = null;
  }
  const result = verifyChain(stored, secret, anchor);
  if (result.status === 'verified' && client.setAnchor && (!anchor || result.head.n > anchor.n)) {
    try {
      await client.setAnchor(key, result.head);
    } catch (e) {
      /* display only */
    }
  }
  return result;
}
