// Revalidation sweep: the useful work an agent may do on its own.
//
// It scans the inventory for APPROVED models that should not be relied on as they stand (validation
// overdue, evidence older than the tier limit, material change since approval), and for each one:
//   1. opens a Finding work item that says why, linked to the model,
//   2. moves the model back to "In Validation" with the workflow's own "Start revalidation" step,
//   3. writes ONE draft revalidation plan page in Confluence.
// Everything it writes is built from Jira and Confluence facts; no language model writes any of it.
// It never approves anything: the findings it opens are ordinary findings, so the approval gate
// then refuses those models like any other, including when the same agent asks.
//
// planSweep and buildPlanBody are pure. runSweep does the writes through the usual client.
import { ISSUE_TYPES, LINK_TYPE, PARENTS, TRANSITIONS } from './config.js';
import { ensurePage, esc, findPage, getSpace, panel, status, table } from './confluence.js';
import { resolveFields } from './inventory.js';

export const SWEEP_MARKER = 'Revalidation required:';
export const MAX_SWEEP = 3; // models per run: keeps one run inside the action time limit and reviewable

const DUE_DAYS = { 'Tier 1': 30, 'Tier 2': 60, 'Tier 3': 90 };
const addDays = (iso, n) => new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);

/** Pure: why one approved model needs revalidation ([] = it does not). `changes` = changesSince() result or null. */
export function sweepReasons(model, changes) {
  const out = [];
  if (model.flags && model.flags.staleEvidence) {
    out.push({
      code: 'STALE_EVIDENCE',
      text: model.evidenceAgeDays === null || model.evidenceAgeDays === undefined ? 'validation evidence has no validation date' : `last validated ${model.evidenceAgeDays} days ago; the limit for ${model.tier} is ${model.evidenceMaxAgeDays} days`,
    });
  }
  if (model.daysOverdue > 0) out.push({ code: 'OVERDUE', text: `validation was due ${model.validationDue}, ${model.daysOverdue} days ago` });
  if (model.flags && model.flags.missingEvidence) out.push({ code: 'MISSING_EVIDENCE', text: 'approved, but no validation report is linked' });
  if (changes && changes.material) out.push({ code: 'CHANGED_SINCE_APPROVAL', text: `changed since approval: ${(changes.reasons || []).join('; ') || 'material change recorded'}` });
  return out;
}

/** Pure: High when the evidence can no longer be relied on, Medium otherwise. */
export function sweepSeverity(model, reasons) {
  const codes = reasons.map((r) => r.code);
  if (codes.includes('MISSING_EVIDENCE') || codes.includes('STALE_EVIDENCE') || model.daysOverdue > 90) return 'High';
  return 'Medium';
}

/**
 * Pure: the sweep plan. Only APPROVED models are candidates (a model already in validation is
 * already being looked at); a model that already carries an open sweep finding is skipped.
 */
export function planSweep(models, { changesByKey = {}, today, max = MAX_SWEEP } = {}) {
  const candidates = [];
  const skipped = [];
  for (const m of models) {
    if (m.status !== 'Approved') continue;
    const reasons = sweepReasons(m, changesByKey[m.key]);
    if (!reasons.length) continue;
    const existing = (m.findings || []).find((f) => f.open && String(f.summary || '').startsWith(SWEEP_MARKER));
    if (existing) {
      skipped.push({ key: m.key, name: m.name, because: `already has an open revalidation finding (${existing.key})` });
      continue;
    }
    const severity = sweepSeverity(m, reasons);
    candidates.push({
      key: m.key,
      url: m.url,
      name: m.name,
      tier: m.tier,
      owner: m.owner,
      riskScore: m.riskScore,
      reasons: reasons.map((r) => r.text),
      reasonCodes: reasons.map((r) => r.code),
      findingSeverity: severity,
      findingSummary: `${SWEEP_MARKER} ${reasons[0].text}`.slice(0, 240),
      targetDate: today ? addDays(today, DUE_DAYS[m.tier] || 90) : null,
      steps: planSteps(reasons.map((r) => r.code)),
    });
  }
  candidates.sort((a, b) => b.riskScore - a.riskScore || a.key.localeCompare(b.key));
  return { asOf: today || null, selected: candidates.slice(0, max), remaining: candidates.slice(max).map((c) => ({ key: c.key, name: c.name, tier: c.tier, reasons: c.reasons })), skipped, scannedApproved: models.filter((m) => m.status === 'Approved').length };
}

/** Pure: the standard steps for a revalidation, chosen from the reasons. */
export function planSteps(codes) {
  const steps = ['Model owner confirms the model is still used as documented, or updates the documentation page.'];
  if (codes.includes('CHANGED_SINCE_APPROVAL')) steps.push('Validator reviews every change recorded since the approval and re-tests the affected parts.');
  if (codes.includes('STALE_EVIDENCE') || codes.includes('OVERDUE') || codes.includes('MISSING_EVIDENCE')) steps.push('Independent validator re-performs outcomes analysis and benchmarking on current data and writes a new validation report.');
  steps.push('Validator links the new report in the Validation Evidence field and sets Last Validated and Validation Due.');
  steps.push('The revalidation finding is closed, then an independent validator approves the model through the gate.');
  return steps;
}

/** Pure: the Confluence body of the draft plan. `items` = selected plan entries with `findingKey`/`findingUrl` added. */
export function buildPlanBody({ items, remaining = [], generatedAt, requestedBy }) {
  const sev = { High: 'Red', Medium: 'Yellow' };
  return [
    panel('note', `<p><strong>DRAFT revalidation plan</strong>, assembled ${esc(String(generatedAt).slice(0, 16).replace('T', ' '))} UTC by Model Risk Gate${requestedBy ? ` at the request of ${esc(requestedBy.displayName)}` : ''}. Every line below was read from Jira and Confluence; no language model wrote it. It is a plan, not validation evidence, and the app will not accept this page in a Validation Evidence field.</p>`),
    '<h2>Models moved back to validation</h2>',
    table(
      ['Model', 'Tier', 'Owner', 'Why', 'Finding opened', 'Target date'],
      items.map((i) => [`<a href="${esc(i.url)}">${esc(i.key)}</a> ${esc(i.name)}`, esc(i.tier), esc(i.owner || '-'), esc(i.reasons.join('; ')), `<a href="${esc(i.findingUrl || '#')}">${esc(i.findingKey || '-')}</a> ${status(i.findingSeverity, sev[i.findingSeverity] || 'Grey')}`, esc(i.targetDate || '-')])
    ),
    ...items.map((i) => `<h3>${esc(i.key)} ${esc(i.name)}</h3><ol>${i.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>`),
    remaining.length ? `<h2>Also due, not included in this run</h2><ul>${remaining.map((r) => `<li>${esc(r.key)} ${esc(r.name)} (${esc(r.tier)}): ${esc(r.reasons.join('; '))}</li>`).join('')}</ul>` : '',
    '<p>Approval of each model stays with an independent validator in Jira. The approval gate refuses a model while its revalidation finding is open and High.</p>',
  ].join('');
}

const adf = (...paras) => ({ type: 'doc', version: 1, content: paras.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] })) });

async function transitionByName(client, key, name) {
  const { transitions } = await client.jira('GET', `/rest/api/3/issue/${key}/transitions`);
  const t = (transitions || []).find((x) => x.name === name);
  if (!t) return false;
  await client.jira('POST', `/rest/api/3/issue/${key}/transitions`, { transition: { id: t.id } });
  return true;
}

/**
 * Carries out a plan: findings, "Start revalidation", one draft plan page. Returns what was done.
 * `plan` comes from planSweep on data loaded in THIS invocation, so nothing the model said is trusted.
 */
export async function runSweep(client, plan, requestedBy) {
  const { projectKey } = await client.keys();
  const f = await resolveFields(client);
  const base = (await client.jira('GET', '/rest/api/3/serverInfo')).baseUrl.replace(/\/$/, '');
  const done = [];
  for (const item of plan.selected) {
    const finding = await client.jira('POST', '/rest/api/3/issue', {
      fields: {
        project: { key: projectKey },
        issuetype: { name: ISSUE_TYPES.finding.name },
        summary: item.findingSummary,
        description: adf(
          `Raised by the Model Risk Gate revalidation sweep at the request of ${requestedBy.displayName}, against ${item.key} ${item.name}.`,
          `Why: ${item.reasons.join('; ')}.`,
          'Close this finding when the model has been revalidated and a new validation report is linked.'
        ),
        [f.severity]: { value: item.findingSeverity },
      },
    });
    await client.jira('POST', '/rest/api/3/issueLink', { type: { name: LINK_TYPE.name }, inwardIssue: { key: item.key }, outwardIssue: { key: finding.key } });
    const moved = await transitionByName(client, item.key, TRANSITIONS.revalidate);
    await client.jira('POST', `/rest/api/3/issue/${item.key}/comment`, {
      body: adf(`Revalidation sweep (requested by ${requestedBy.displayName}): ${item.reasons.join('; ')}. Finding ${finding.key} (${item.findingSeverity}) opened${moved ? ' and the model moved back to In Validation' : ''}.`),
    });
    done.push({ ...item, findingKey: finding.key, findingUrl: `${base}/browse/${finding.key}`, movedToValidation: moved });
  }
  let page = null;
  if (done.length) {
    const space = await getSpace(client);
    const parent = space ? await findPage(client, space.id, PARENTS.summaries) : null;
    if (space && parent) {
      const generatedAt = new Date().toISOString();
      const p = await ensurePage(client, space.id, {
        title: `DRAFT Revalidation plan - ${generatedAt.slice(0, 19).replace('T', ' ').replace(/:/g, ' ')} UTC`,
        parentId: parent.id,
        body: buildPlanBody({ items: done, remaining: plan.remaining, generatedAt, requestedBy }),
      });
      page = { url: p.url };
    }
  }
  return { done, page };
}
