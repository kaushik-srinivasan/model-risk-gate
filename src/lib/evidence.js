// Evidence export: every approval attempt, refusal and approval in the inventory as a CSV, with the
// chain status of each model's log and a signed summary. buildEvidenceRows, toCsv, signExport and
// verifyExport are pure; publishEvidence writes one Confluence page with the signed summary and the CSV
// in a code block (the app has no attachment scope, so the file itself is not attached unless a client
// that can attach is used).
import { createHash, createHmac } from 'node:crypto';
import { OUTCOMES, SURFACES } from './attempts.js';
import { PARENTS } from './config.js';
import { ensurePage, esc, getSpace, panel, status, table } from './confluence.js';

export const CSV_COLUMNS = ['record_type', 'model_key', 'model_name', 'tier', 'model_status', 'entry_no', 'at_utc', 'outcome', 'actor', 'surface', 'reason', 'policy_version', 'signed', 'entry_hash', 'chain_status'];

/** Pure: RFC 4180 CSV (quotes doubled, fields with comma/quote/newline quoted, CRLF rows). Cells starting with = + - @ are prefixed so a spreadsheet does not run them. */
export function toCsv(rows, columns = CSV_COLUMNS) {
  const cell = (v) => {
    let t = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@]/.test(t)) t = `'${t}`;
    return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  return [columns.join(','), ...rows.map((r) => columns.map((c) => cell(r[c])).join(','))].join('\r\n') + '\r\n';
}

/**
 * Pure: one row per attempt-log entry, plus one row per approval record that has no "approved"
 * log entry (approvals made before the attempt log existed). `chains` maps model key -> verifyChain result.
 */
export function buildEvidenceRows(models, chains = {}) {
  const rows = [];
  for (const m of [...models].sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }))) {
    const chain = chains[m.key] || { status: 'empty' };
    const entries = (m.attempts && Array.isArray(m.attempts.entries) ? m.attempts.entries : []).slice().reverse();
    const base = { model_key: m.key, model_name: m.name, tier: m.tier, model_status: m.status, chain_status: chain.status === 'broken' ? `broken: ${chain.reason}` : chain.status === 'empty' ? 'no attempt log' : chain.status };
    for (const e of entries) {
      rows.push({
        ...base,
        record_type: 'attempt',
        entry_no: e.n || '',
        at_utc: e.at,
        outcome: OUTCOMES[e.outcome] || e.outcome,
        actor: (e.by && e.by.displayName) || '',
        surface: SURFACES[e.surface] || e.surface,
        reason: e.why || '',
        policy_version: e.policyVersion ?? '',
        signed: e.hash ? 'yes' : 'no',
        entry_hash: e.hash || '',
      });
    }
    const a = m.approval;
    if (a && !entries.some((e) => e.outcome === 'approved' && String(e.at).slice(0, 16) === String(a.at).slice(0, 16))) {
      rows.push({ ...base, record_type: 'approval_record', entry_no: '', at_utc: a.at, outcome: 'Approved', actor: (a.approvedBy && a.approvedBy.displayName) || '', surface: SURFACES['jira-workflow'], reason: '', policy_version: a.policyVersion ?? '', signed: 'no', entry_hash: '' });
    }
  }
  return rows;
}

/** Pure: the summary of an export (counts are counts of rows, nothing estimated). */
export function summariseEvidence(rows, models, chains, generatedAt, requestedBy) {
  const count = (f) => rows.filter(f).length;
  const statuses = Object.values(chains).map((c) => c.status);
  return {
    generatedAt,
    requestedBy: requestedBy ? requestedBy.displayName : null,
    models: models.length,
    modelsWithLog: statuses.filter((s) => s !== 'empty').length,
    rows: rows.length,
    refused: count((r) => r.outcome === OUTCOMES.refused),
    requested: count((r) => r.outcome === OUTCOMES.requested),
    approved: count((r) => r.outcome === 'Approved'),
    chainsVerified: statuses.filter((s) => s === 'verified').length,
    chainsBroken: statuses.filter((s) => s === 'broken').length,
    chainsUnsigned: statuses.filter((s) => s === 'unsigned').length,
    bySurface: Object.fromEntries(Object.values(SURFACES).map((label) => [label, count((r) => r.record_type === 'attempt' && r.surface === label)]).filter(([, n]) => n > 0)),
  };
}

/** Pure: the text that is hashed. Confluence stores a code block with LF line endings and a copy may lose the final newline, so both are normalised away; every other character counts. */
export const canonicalCsv = (csv) => String(csv).replace(/\r\n/g, '\n').replace(/\n+$/, '');

/** Pure: signs the CSV text (canonical line endings) together with the summary, under the app's key. */
export function signExport(csv, summary, key) {
  const csvSha256 = createHash('sha256').update(canonicalCsv(csv)).digest('hex');
  const signature = key ? createHmac('sha256', String(key)).update(`${csvSha256}|${JSON.stringify(summary)}`).digest('hex') : null;
  return { csvSha256, signature, algorithm: 'HMAC-SHA256 over sha256(csv with LF line endings, no trailing newline) | summary JSON' };
}

/** Pure: true only when the CSV and the summary are exactly what was signed. */
export function verifyExport(csv, summary, signed, key) {
  if (!key || !signed || !signed.signature) return false;
  const again = signExport(csv, summary, key);
  return again.csvSha256 === signed.csvSha256 && again.signature === signed.signature;
}

/** Pure: the Confluence body of the export page. */
export function buildEvidenceBody({ csv, summary, signed, chainRows }) {
  const colour = { verified: 'Green', broken: 'Red', unsigned: 'Yellow', empty: 'Grey' };
  return [
    panel('info', `<p><strong>Evidence export</strong>, generated ${esc(String(summary.generatedAt).slice(0, 16).replace('T', ' '))} UTC by Model Risk Gate${summary.requestedBy ? ` at the request of ${esc(summary.requestedBy)}` : ''}. Every row was read from the attempt logs and approval records in Jira at that moment. Nothing was typed by hand or written by a language model.</p>`),
    '<h2>Signed summary</h2>',
    table(['Measure', 'Value'], [
      ['Models in the inventory / with an attempt log', `${summary.models} / ${summary.modelsWithLog}`],
      ['Rows exported', String(summary.rows)],
      ['Refused attempts', String(summary.refused)],
      ['Approval requests recorded', String(summary.requested)],
      ['Approvals', String(summary.approved)],
      ['Attempts by surface', esc(Object.entries(summary.bySurface).map(([k, n]) => `${k}: ${n}`).join('; ') || 'none')],
      ['Attempt-log chains: verified / broken / unsigned', `${summary.chainsVerified} / ${summary.chainsBroken} / ${summary.chainsUnsigned}`],
      ['SHA-256 of the CSV (LF line endings, no trailing newline)', `<code>${esc(signed.csvSha256)}</code>`],
      ['Signature', signed.signature ? `<code>${esc(signed.signature)}</code>` : 'not signed (no signing key configured)'],
      ['Signed with', esc(signed.algorithm)],
    ]),
    '<p>The signature is made with a key only the app holds. If one character of the CSV or one figure above is changed, the signature no longer matches.</p>',
    '<h2>Chain status per model</h2>',
    chainRows.length ? table(['Model', 'Entries', 'Chain'], chainRows.map((c) => [esc(`${c.key} ${c.name}`), String(c.entries), `${status(c.status === 'broken' ? 'Broken' : c.status === 'verified' ? 'Verified' : c.status, colour[c.status] || 'Grey')}${c.reason ? ` ${esc(c.reason)}` : ''}`])) : '<p>No model has an attempt log yet.</p>',
    '<h2>CSV</h2>',
    '<p>Copy the block below into a file named <code>evidence.csv</code>. Its SHA-256 (computed with LF line endings and no trailing newline) is the one in the signed summary.</p>',
    `<ac:structured-macro ac:name="code"><ac:parameter ac:name="language">text</ac:parameter><ac:plain-text-body><![CDATA[${csv.replace(/]]>/g, ']]]]><![CDATA[>')}]]></ac:plain-text-body></ac:structured-macro>`,
  ].join('');
}

/** Builds the export from loaded models and writes the Confluence page. `verify(key, attempts)` returns a verifyChain result. */
export async function publishEvidence(client, models, verify, requestedBy) {
  const space = await getSpace(client);
  if (!space) throw new Error('The Model Risk Confluence space does not exist yet. Ask a Jira admin to run setup.');
  const chains = {};
  // Chains are verified in parallel (one storage read each), not one after another.
  await Promise.all(models.map(async (m) => {
    chains[m.key] = await verify(m.key, m.attempts);
  }));
  const generatedAt = new Date().toISOString();
  const rows = buildEvidenceRows(models, chains);
  const csv = toCsv(rows);
  const summary = summariseEvidence(rows, models, chains, generatedAt, requestedBy);
  const signed = signExport(csv, summary, client.chainKey ? client.chainKey() : null);
  const chainRows = models.filter((m) => chains[m.key].status !== 'empty').map((m) => ({ key: m.key, name: m.name, entries: (m.attempts && m.attempts.entries ? m.attempts.entries.length : 0), status: chains[m.key].status, reason: chains[m.key].reason }));
  const parent = await ensurePage(client, space.id, { title: PARENTS.packs, parentId: space.homepageId, body: '<p>Point-in-time regulator packs generated by Model Risk Gate from the live inventory. Each page is a snapshot.</p>' });
  const title = `Evidence export - ${generatedAt.slice(0, 19).replace('T', ' ')} UTC`;
  const page = await ensurePage(client, space.id, { title, parentId: parent.id, body: buildEvidenceBody({ csv, summary, signed, chainRows }) });
  let attached = false;
  if (client.attach) {
    try {
      await client.attach(page.id, 'evidence.csv', csv, 'text/csv');
      attached = true;
    } catch (e) {
      console.error('evidence: attachment not stored', e.message);
    }
  }
  try {
    await client.conf('POST', `/wiki/api/v2/pages/${page.id}/properties`, { key: 'content-appearance-published', value: 'full-width' });
  } catch (e) {
    /* cosmetic */
  }
  return { url: page.url, title, attached, summary, signature: signed.signature, csvSha256: signed.csvSha256 };
}
