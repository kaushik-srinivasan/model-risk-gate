// Pure helpers for the setup progress record (resumable setup). Kept free of Forge imports so they can be unit-tested.
export const PROGRESS_KEY = 'setup-progress';
// A run that has made no progress for this long is treated as abandoned and resumed in the background.
export const STALE_MS = 150 * 1000;

/** Steps queued but not done yet (in order). */
export const pendingSteps = (p) => (p && Array.isArray(p.queued) ? p.queued.filter((s) => !(p.steps && p.steps[s] && p.steps[s].state === 'done')) : []);

const hasFailed = (p) => Object.values((p && p.steps) || {}).some((s) => s && s.state === 'failed');

/** True when a run was started, is not finished, has no failed step, and nobody has advanced it for STALE_MS. */
export function needsResume(p, nowMs = Date.now()) {
  if (!p || !pendingSteps(p).length || hasFailed(p)) return false;
  const last = Date.parse(p.lastActivityAt || p.startedAt || 0) || 0;
  return nowMs - last > STALE_MS;
}

/** Pure: the progress record after one step finished (or failed). */
export function withStep(p, step, result, at = new Date().toISOString()) {
  const next = { ...(p || { queued: [] }), steps: { ...((p && p.steps) || {}), [step]: result }, lastActivityAt: at };
  if (!pendingSteps(next).length || result.state === 'failed') {
    next.running = false;
    next.finishedAt = at;
  }
  return next;
}

