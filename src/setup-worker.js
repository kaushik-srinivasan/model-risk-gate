// Setup that survives the page being closed.
// 1. Background: the setup page queues the steps here (Forge queue), so leaving the page does not stop the demo data loading.
// 2. If the queue is not available on a site, the page runs the steps itself and records each one here ('setup-progress').
// 3. Either way, any step left unfinished (page closed, browser crashed) is resumed: by the setup page the next time it is
//    opened, and by a five-minute scheduled trigger, so setup finishes even if nobody comes back. Every step is idempotent.
import Resolver from '@forge/resolver';
import { kvs } from '@forge/kvs';
import { makeForgeClient } from './lib/forge-client.js';
import { runSetupStep } from './lib/setup.js';

import { PROGRESS_KEY, STALE_MS, pendingSteps, needsResume, withStep } from './lib/setup-progress.js';

export { PROGRESS_KEY, STALE_MS, pendingSteps, needsResume, withStep };

/** Records one finished (or failed) step of any run, page-driven or background. */
export async function recordStep(step, result) {
  const p = withStep(await kvs.get(PROGRESS_KEY), step, result);
  await kvs.set(PROGRESS_KEY, p);
  return p;
}

/** Runs the pending steps of the recorded run until done, a failure, or the deadline. */
export async function runPending(client, { deadlineMs = Infinity, by = 'background' } = {}) {
  let p = (await kvs.get(PROGRESS_KEY)) || null;
  if (!p) return null;
  p = { ...p, running: true, resumedBy: by, lastActivityAt: new Date().toISOString() };
  await kvs.set(PROGRESS_KEY, p);
  for (const step of pendingSteps(p)) {
    if (Date.now() > deadlineMs) break;
    try {
      const detail = await runSetupStep(client, step, { accountId: p.accountId, keys: step === 'jira' ? p.keys : undefined });
      p = await recordStep(step, { state: 'done', detail });
    } catch (e) {
      console.error('setup step failed', step, e);
      p = await recordStep(step, { state: 'failed', detail: e.message });
      break;
    }
  }
  return p;
}

const worker = new Resolver();
worker.define('run-setup', async () => {
  await runPending(makeForgeClient(), { by: 'background queue' });
});
export const setupWorker = worker.getDefinitions();

/** Every five minutes: finish a setup that was left half-way (for example, the setup page was closed). Cheap when done. */
export async function setupResume() {
  try {
    const p = await kvs.get(PROGRESS_KEY);
    if (!needsResume(p)) return;
    const done = await runPending(makeForgeClient(), { deadlineMs: Date.now() + 780 * 1000, by: 'scheduled resume' });
    console.log(`setup resume: ${pendingSteps(done).length} step(s) left`);
  } catch (e) {
    console.error('setup resume failed', e.message);
  }
}
