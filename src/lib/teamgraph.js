// Team context from Atlassian Teamwork Graph: which Atlassian teams the approver and the model
// owner belong to. The gate uses it for organisational independence (a validator who sits on the
// owner's team is not independent, whatever role they hold in Jira).
//
// The Teamwork Graph API is read-only and is always called as a person (results are
// permission-filtered by Atlassian for that person). The workflow validator has no browser
// session, so every successful read is also kept as a small snapshot in Forge storage
// ({ teams, at }) that the validator can fall back on. Works with any client exposing
// graph(query, variables, asAccountId) and get/setTeamSnapshot.
import { TEAM_SNAPSHOT_MAX_AGE_DAYS } from './config.js';
import { sharedTeams } from './gate.js';

// Curated query (maintained by Atlassian): teams a user belongs to. Needs the scopes
// read:graph:user:atlassian and read:graph:team:atlassian.
export const USER_TEAMS_QUERY = `query modelRiskGate_userTeams($userId: ID!) {
  atlassianUserInTeams(userId: $userId, first: 25) {
    edges { node { __typename ... on AtlassianTeam { id displayName } } }
  }
}`;

export const userAri = (accountId) => `ari:cloud:identity::user/${accountId}`;

/** Pure: GraphQL response -> [{ id, name }], sorted by name. Throws when the response carries errors and no data. */
export function parseTeams(response) {
  const conn = response && response.data && response.data.atlassianUserInTeams;
  if (!conn) {
    const msg = ((response && response.errors) || []).map((e) => e.message).join('; ');
    throw new Error(msg || 'Teamwork Graph returned no data');
  }
  const seen = new Set();
  return (conn.edges || [])
    .map((e) => e && e.node)
    .filter((n) => n && n.id && !seen.has(n.id) && seen.add(n.id))
    .map((n) => ({ id: n.id, name: n.displayName || 'Unnamed team' }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Pure: is a stored snapshot still fresh enough for the gate to rely on? */
export function snapshotIsFresh(snapshot, nowMs = Date.now(), maxAgeDays = TEAM_SNAPSHOT_MAX_AGE_DAYS) {
  if (!snapshot || !Array.isArray(snapshot.teams) || !snapshot.at) return false;
  const age = nowMs - Date.parse(snapshot.at);
  return Number.isFinite(age) && age >= 0 && age <= maxAgeDays * 86400000;
}

/**
 * Teams of one person. Tries Teamwork Graph live (as the current user, or as `as` when given),
 * stores what it read, and falls back to a fresh snapshot.
 * Returns { teams: [...] | null, source: 'live' | 'snapshot' | 'unavailable', at, error? }.
 */
export async function teamsOf(client, accountId, { as, live = true } = {}) {
  if (!accountId || !client.graph) return { teams: null, source: 'unavailable', at: null };
  let error = null;
  if (live) {
    try {
      const teams = parseTeams(await client.graph(USER_TEAMS_QUERY, { userId: userAri(accountId) }, as));
      const at = new Date().toISOString();
      try {
        await client.setTeamSnapshot(accountId, { teams, at });
      } catch (e) {
        console.error('team snapshot not stored', e.message);
      }
      return { teams, source: 'live', at };
    } catch (e) {
      error = String(e.message || e).slice(0, 200);
    }
  }
  try {
    const snap = await client.getTeamSnapshot(accountId);
    if (snapshotIsFresh(snap)) return { teams: snap.teams, source: 'snapshot', at: snap.at };
  } catch (e) {
    error = error || String(e.message || e).slice(0, 200);
  }
  return { teams: null, source: 'unavailable', at: null, ...(error ? { error } : {}) };
}

/** Pure: the sentence and facts shown to people about team independence. */
export function describeTeamContext(approver, owner, hasOwner, isOwner = false) {
  const names = (x) => (x && Array.isArray(x.teams) ? x.teams.map((t) => t.name) : null);
  const out = { approverTeams: names(approver), ownerTeams: names(owner), shared: [], source: { approver: approver ? approver.source : 'unavailable', owner: owner ? owner.source : 'unavailable' }, readAt: (approver && approver.at) || null };
  const n = (list) => `${list.length} team${list.length === 1 ? '' : 's'}`;
  if (!hasOwner) {
    return { ...out, status: 'no-owner', text: isOwner ? 'The Jira field "Model Owner (User)" names you, so the owner rule applies; there is no second person whose teams Teamwork Graph could compare with yours.' : 'The Jira field "Model Owner (User)" is empty, so there is no owner whose teams could be compared (Teamwork Graph is not consulted).' };
  }
  if (!out.approverTeams || !out.ownerTeams) return { ...out, status: 'unknown', text: 'Team membership could not be read from Teamwork Graph.' };
  out.shared = sharedTeams(approver.teams, owner.teams).map((t) => t.name);
  if (out.shared.length) return { ...out, status: 'shared', text: `You and the model owner are both in ${out.shared.join(', ')} (${out.shared.length} shared; you are in ${n(out.approverTeams)}, the owner in ${n(out.ownerTeams)}).` };
  if (!out.approverTeams.length || !out.ownerTeams.length) {
    return { ...out, status: 'no-teams', text: `Teamwork Graph shows no Atlassian team for ${!out.approverTeams.length && !out.ownerTeams.length ? 'you or the model owner' : !out.approverTeams.length ? 'you' : 'the model owner'}.` };
  }
  return { ...out, status: 'independent', text: `No shared team. You are in ${n(out.approverTeams)}, the model owner in ${n(out.ownerTeams)}, and none is common to both.` };
}

/** Pure: 'read live' when both lookups were live, otherwise the date of the oldest snapshot used. */
export function teamsReadNote(approver, owner) {
  const used = [approver, owner].filter((x) => x && Array.isArray(x.teams));
  if (!used.length) return null;
  if (used.every((x) => x.source === 'live')) return 'read live';
  const oldest = used.filter((x) => x.source !== 'live').map((x) => String(x.at).slice(0, 10)).sort()[0];
  return `as last read on ${oldest}`;
}

/**
 * Adds team context to an approver and a model for the gate: actor.teams and model.ownerTeams.
 * `as` = account id to impersonate (the workflow validator), undefined = the current user.
 */
export async function withTeamContext(client, model, actor, opts = {}) {
  if (!actor || !actor.accountId || actor.isApp) return { model, actor, teamContext: null };
  const hasOwner = !!model.ownerAccountId && model.ownerAccountId !== actor.accountId;
  // The app's own account (the demo data's stand-in owner) cannot be in an Atlassian team: its team list is known to be empty.
  const appId = client.appAccountId ? await client.appAccountId().catch(() => null) : null;
  const ownerIsApp = hasOwner && !!appId && model.ownerAccountId === appId;
  const [approver, owner] = await Promise.all([teamsOf(client, actor.accountId, opts), hasOwner ? (ownerIsApp ? { teams: [], source: 'live', at: new Date().toISOString() } : teamsOf(client, model.ownerAccountId, opts)) : null]);
  return {
    // How fresh the team data is, for the refusal text: live, or the date of the stored snapshot.
    model: { ...model, ownerTeams: owner ? owner.teams : null, teamsReadNote: teamsReadNote(approver, owner) },
    actor: { ...actor, teams: approver.teams },
    teamContext: describeTeamContext(approver, owner, hasOwner, !!model.ownerAccountId && model.ownerAccountId === actor.accountId),
  };
}

/** Snapshots older than this are refreshed whenever someone opens the panel or the dashboard (well inside the 30-day limit). */
export const SNAPSHOT_REFRESH_DAYS = 7;

/**
 * Self-healing team data: the workflow validator cannot read Teamwork Graph (it has no user session) and relies on stored
 * snapshots. Every time a person opens the gate panel or the dashboard, the snapshots of the people the validator will need
 * (owners of models in validation, and the viewer) are refreshed if missing or older than SNAPSHOT_REFRESH_DAYS.
 * Best effort and capped; returns how many were refreshed.
 */
export async function refreshStaleSnapshots(client, accountIds, { nowMs = Date.now(), max = 12 } = {}) {
  if (!client.graph || !client.getTeamSnapshot) return 0;
  const ids = [...new Set((accountIds || []).filter(Boolean))].slice(0, max);
  const stale = [];
  for (const id of ids) {
    try {
      const snap = await client.getTeamSnapshot(id);
      if (!snapshotIsFresh(snap, nowMs, SNAPSHOT_REFRESH_DAYS)) stale.push(id);
    } catch (e) {
      stale.push(id);
    }
  }
  const out = await Promise.all(stale.map((id) => teamsOf(client, id).then((r) => r.source === 'live', () => false)));
  return out.filter(Boolean).length;
}
