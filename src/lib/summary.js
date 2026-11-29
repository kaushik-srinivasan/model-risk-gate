// Builds and publishes the DRAFT validation summary page. The facts (dates,
// findings, gate result) come from Jira via the app - never from the LLM - and the
// agent only contributes the narrative sections. That split keeps the page auditable.
import { DRAFTS_PROPERTY, PARENTS } from './config.js';
import { today } from './gate.js';
import { ensurePage, esc, getSpace, paragraphs, panel, status, table } from './confluence.js';

const sevColour = { High: 'Red', Medium: 'Yellow', Low: 'Blue' };

/**
 * Maps the agent's free-text recommendation onto the three allowed values.
 * Negations are matched as phrases ("do not approve", "not approved", "reject", "decline"),
 * never as the bare substring "not" (which also occurs in "nothing" or "noted").
 * Anything that is not clearly an approval is treated as "Do not approve".
 */
export const normaliseRecommendation = (r) => {
  const s = String(r || '').toLowerCase().replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const negative =
    /\b(not|cannot|can't|don't|dont|never)\b(\s+\w+){0,3}\s+approv/.test(s) || // "do not approve", "not recommended for approval"
    /\bapprov\w* (is |was |be |should be )?(not|cannot|withheld|denied)\b/.test(s) || // "approval not recommended"
    /\b(reject|rejected|decline|declined|refuse|refused|withhold)\b/.test(s);
  if (negative) return 'Do not approve';
  if (/\bcondition(s|al|ally)?\b/.test(s) && /\bapprov/.test(s)) return 'Approve with conditions';
  if (/\bapprov(e|ed|al)\b/.test(s)) return 'Approve';
  return 'Do not approve';
};

export function buildSummaryBody(model, input, siteUrl, requestedBy) {
  // Policy guard: the recommendation on the page can never contradict the gate.
  let recommendation = normaliseRecommendation(input.recommendation);
  let overridden = false;
  if (!model.gate.ok && recommendation !== 'Do not approve') {
    recommendation = 'Do not approve';
    overridden = true;
  }
  const recColour = { Approve: 'Green', 'Approve with conditions': 'Yellow', 'Do not approve': 'Red' }[recommendation];
  const issueLink = (key) => `<a href="${esc(siteUrl)}/browse/${esc(key)}">${esc(key)}</a>`;

  const facts = table(
    ['Attribute', 'Value'],
    [
      ['Model', `${issueLink(model.key)} ${esc(model.name)}`],
      ['Tier', esc(model.tier)],
      ['Model type', esc(model.modelType || '-')],
      ['Owner', esc(model.owner)],
      ['Lifecycle status', esc(model.status)],
      ['Last validated', esc(model.lastValidated || 'Never')],
      ['Validation due', `${esc(model.validationDue || 'Not scheduled')}${model.daysOverdue ? ` ${status(`${model.daysOverdue} days overdue`, 'Red')}` : ''}`],
      ['Validation evidence', model.evidenceUrl ? `<a href="${esc(model.evidenceUrl)}">Validation report</a>` : status('Missing', 'Red')],
      ['Model documentation', model.documentationUrl ? `<a href="${esc(model.documentationUrl)}">Documentation</a>` : status('Missing', 'Yellow')],
    ]
  );

  const findings = model.findings.length
    ? table(
        ['Finding', 'Severity', 'Status', 'Summary'],
        model.findings.map((f) => [issueLink(f.key), status(f.severity, sevColour[f.severity] || 'Grey'), status(f.status, f.open ? 'Yellow' : 'Green'), esc(f.summary)])
      )
    : '<p>No findings are recorded against this model.</p>';

  const gate = model.gate.ok
    ? panel('tip', '<p><strong>Approval gate: PASS.</strong> No open High-severity findings and validation evidence is attached.</p>')
    : panel('warning', `<p><strong>Approval gate: BLOCKED.</strong></p><ul>${model.gate.blockers.map((b) => `<li>${esc(b.message)}</li>`).join('')}</ul>`);
  const warnings = model.gate.warnings.length ? `<p>Warnings:</p><ul>${model.gate.warnings.map((w) => `<li>${esc(w.message)}</li>`).join('')}</ul>` : '';

  const conditions = String(input.conditions || '')
    .split('\n')
    .map((l) => l.replace(/^[-*\d.\s]+/, '').trim())
    .filter(Boolean);

  const body = [
    panel(
      'note',
      `<p>${status('DRAFT', 'Yellow')} Drafted by the Model Risk Validation Agent on ${today()}${requestedBy ? `, requested and confirmed by ${esc(requestedBy.displayName)}` : ''}. Narrative sections are AI-generated and must be reviewed by an independent validator before this page is used as validation evidence. Facts, findings and the gate result were read directly from Jira.</p>`
    ),
    `<h2>Recommendation</h2><p>${status(recommendation, recColour)}</p>`,
    overridden ? '<p><em>The drafted recommendation was changed to "Do not approve" because the approval gate is blocked.</em></p>' : '',
    '<h2>Executive summary</h2>',
    paragraphs(input.executiveSummary),
    '<h2>Model facts (from Jira)</h2>',
    facts,
    '<h2>Approval gate</h2>',
    gate,
    warnings,
    '<h2>Findings (from Jira)</h2>',
    findings,
    '<h2>Assessment</h2>',
    paragraphs(input.assessment),
    conditions.length ? `<h2>Conditions and follow-ups</h2><ul>${conditions.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : '',
    '<h2>Sign-off</h2>',
    table(['Role', 'Name', 'Date', 'Decision'], [['Independent validator', '', '', ''], ['Head of Model Risk', '', '', '']]),
  ].join('');
  return { body, recommendation, overridden };
}

/** Creates the page, links it on the Jira issue and leaves an audit comment. */
export async function publishSummary(client, model, input, requestedBy) {
  const space = await getSpace(client);
  if (!space) throw new Error('The Model Risk Confluence space does not exist yet. Ask a Jira admin to run setup.');
  const parent = await ensurePage(client, space.id, {
    title: PARENTS.summaries,
    parentId: space.homepageId,
    body: '<p>Draft validation summaries produced by the Model Risk Validation Agent. Drafts are not validation evidence until signed off.</p>',
  });
  const siteUrl = parent.url.split('/wiki')[0];
  const { body, recommendation, overridden } = buildSummaryBody(model, input, siteUrl, requestedBy);
  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
  const title = `[DRAFT] Validation Summary - ${model.name} (${model.key}) - ${stamp} UTC`;
  const page = await ensurePage(client, space.id, { title, parentId: parent.id, body });

  // Web link on the issue so the draft is visible from Jira.
  await client.jira('POST', `/rest/api/3/issue/${model.key}/remotelink`, {
    object: { url: page.url, title, icon: { title: 'Confluence' } },
    relationship: 'Validation summary draft',
  });
  await client.jira('POST', `/rest/api/3/issue/${model.key}/comment`, {
    body: {
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: `Model Risk Validation Agent drafted a validation summary (recommendation: ${recommendation})${requestedBy ? `, requested and confirmed by ${requestedBy.displayName}` : ''}. ` },
            { type: 'text', text: 'Open draft', marks: [{ type: 'link', attrs: { href: page.url } }] },
            { type: 'text', text: '. Review required before it counts as evidence.' },
          ],
        },
      ],
    },
  });
  // Remember the draft on the issue: a page the agent published can never be used as evidence.
  let drafts = [];
  try {
    drafts = (await client.jira('GET', `/rest/api/3/issue/${model.key}/properties/${DRAFTS_PROPERTY}`)).value?.pageIds || [];
  } catch (e) {
    /* no drafts recorded yet */
  }
  await client.jira('PUT', `/rest/api/3/issue/${model.key}/properties/${DRAFTS_PROPERTY}`, { pageIds: [...new Set([...drafts, String(page.id)])] });
  return { url: page.url, title, recommendation, recommendationOverriddenByGate: overridden };
}

/** Pure: why this person may not publish a draft, or null if they may. */
export function publishProblem({ canEdit, canComment, canWritePage }) {
  if (!canEdit || !canComment) return 'You need permission to edit and comment on work items in the model-risk project to publish a draft.';
  if (!canWritePage) return 'You need edit permission on the "Validation Summaries" page in the model-risk Confluence space to publish a draft.';
  return null;
}
