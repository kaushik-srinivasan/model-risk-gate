// The "regulator pack": one Confluence page a model risk team can hand to an examiner.
// Every row is read from Jira and Confluence at generation time; nothing is typed by a
// person or written by a language model. buildPackBody is pure so it can be unit-tested.
import { PARENTS } from './config.js';
import { ensurePage, esc, getSpace, panel, status, table } from './confluence.js';
import { describeChanges } from './changes.js';
import { explainGate } from './gate.js';
import { getPolicy, loadChanges, loadInventory, loadModelDirect, summarize } from './inventory.js';
import { policySentences, policyTable } from './policy.js';
import { FRAMEWORKS, MAPPING_DISCLAIMER, RECORD_MAPPING } from './frameworks.js';
import { REGULATORY_SOURCES, SOURCES_NOTE } from './sources.js';

const day = (iso) => String(iso || '').slice(0, 10);
const sevColour = { High: 'Red', Medium: 'Yellow', Low: 'Blue' };
const statusColour = { Approved: 'Green', 'In Validation': 'Blue', Draft: 'Grey', Retired: 'Grey' };

/** Pure: what the pack was assembled from. These are counts of records read, not estimates. */
export function packCounts(models, changes) {
  const findings = models.reduce((n, m) => n + m.findings.length, 0);
  const pages = new Set(models.flatMap((m) => [m.evidenceUrl, m.documentationUrl]).filter(Boolean)).size;
  const records = models.filter((m) => m.approval).length;
  const histories = Object.keys(changes || {}).length;
  return { models: models.length, findings, linkedPages: pages, approvalRecords: records, changeHistories: histories, lookups: models.length + findings + pages + records + histories };
}

/** Pure: the storage-format body of the pack. `changes` maps model key -> changesSince() result. */
export function buildPackBody({ models, changes = {}, generatedAt, requestedBy, note, elapsedSeconds, policy }) {
  const link = (m) => `<a href="${esc(m.url)}">${esc(m.key)}</a>`;
  const active = models.filter((m) => m.bucket !== 'retired');
  const s = summarize(models);
  const counts = packCounts(models, changes);
  const evidence = (m) => {
    if (!m.evidenceUrl) return status('Missing', 'Red');
    if (m.evidenceIsDraft) return status('Agent draft, not evidence', 'Red');
    const age = m.evidenceAgeDays === null || m.evidenceAgeDays === undefined ? 'no validation date' : `${m.evidenceAgeDays} days old, limit ${m.evidenceMaxAgeDays}`;
    return `<a href="${esc(m.evidenceUrl)}">Report</a> ${status(m.flags.staleEvidence ? 'Stale' : 'Fresh', m.flags.staleEvidence ? 'Yellow' : 'Green')} ${esc(age)}`;
  };
  const due = (m) => `${esc(m.validationDue || 'Not scheduled')}${m.daysOverdue ? ` ${status(`${m.daysOverdue} days overdue`, 'Red')}` : ''}`;

  const inventory = table(
    ['Model', 'Tier', 'Owner', 'Status', 'Last validated', 'Validation due', 'Evidence', 'Open findings (High)'],
    [...models]
      .sort((a, b) => a.tier.localeCompare(b.tier) || b.riskScore - a.riskScore)
      .map((m) => [`${link(m)} ${esc(m.name)}`, esc(m.tier), esc(m.owner || '-'), status(m.status, statusColour[m.status] || 'Grey'), esc(m.lastValidated || 'Never'), due(m), evidence(m), `${m.openFindings} (${m.openHighFindings})`])
  );

  const open = models.flatMap((m) => m.findings.filter((f) => f.open).map((f) => ({ m, f })));
  const findings = open.length
    ? table(
        ['Finding', 'Model', 'Severity', 'Status', 'Raised', 'Summary'],
        open
          .sort((a, b) => 'HML'.indexOf(a.f.severity[0]) - 'HML'.indexOf(b.f.severity[0]))
          .map(({ m, f }) => [`<a href="${esc(f.url)}">${esc(f.key)}</a>`, `${link(m)} ${esc(m.name)}`, status(f.severity, sevColour[f.severity] || 'Grey'), esc(f.status), esc(day(f.created)), esc(f.summary)])
      )
    : '<p>No findings are open.</p>';

  const queue = models.filter((m) => m.status === 'In Validation');
  const gate = queue.length
    ? table(
        ['Model', 'Gate', 'Reason', 'Sources'],
        queue.map((m) => {
          const x = explainGate(m, m.gate);
          return [`${link(m)} ${esc(m.name)}`, status(m.gate.ok ? 'Pass' : 'Blocked', m.gate.ok ? 'Green' : 'Red'), esc(x.plainEnglish), x.sources.map((src) => `<a href="${esc(src.url)}">${esc(src.label)}</a>`).join('<br/>') || '-'];
        })
      )
    : '<p>No models are in validation.</p>';

  const recorded = models.filter((m) => m.approval);
  const approvals = recorded.length
    ? table(
        ['Model', 'Approved by', 'Approved at (UTC)', 'Independent validator', 'Evidence age at approval', 'Open findings accepted', 'Changed since approval'],
        recorded.map((m) => {
          const a = m.approval;
          const independent = !!a.independence?.inValidatorsRole && !a.independence?.isModelOwner;
          const c = changes[m.key];
          const changed = !c ? 'Not read' : !c.total ? 'No changes' : `${status(c.material ? 'Revalidate' : 'Minor', c.material ? 'Yellow' : 'Grey')} ${esc(describeChanges(c))}`;
          return [
            `${link(m)} ${esc(m.name)}`,
            esc(a.approvedBy?.displayName || 'Unknown'),
            esc(String(a.at || '').slice(0, 16).replace('T', ' ')),
            status(independent ? 'Yes' : 'No', independent ? 'Green' : 'Red'),
            esc(a.evidenceAgeDays === null || a.evidenceAgeDays === undefined ? 'Not recorded' : `${a.evidenceAgeDays} days (limit ${a.evidenceMaxAgeDays})`),
            esc((a.openFindingsAtApproval || []).map((f) => `${f.key} (${f.severity})`).join(', ') || 'None'),
            changed,
          ];
        })
      )
    : '<p>No approvals have been recorded by the app yet.</p>';
  const unrecorded = models.filter((m) => m.status === 'Approved' && !m.approval).length;

  // AI / ML models: the same gate with the AI checks on top.
  const aiModels = models.filter((m) => m.isAi && m.bucket !== 'retired');
  const aiTable = aiModels.length
    ? table(
        ['Model', 'Tier', 'Status', 'AI risk class', 'Impact assessment', 'Technical documentation', 'Gate'],
        aiModels.map((m) => [
          `${link(m)} ${esc(m.name)}`,
          esc(m.tier),
          status(m.status, statusColour[m.status] || 'Grey'),
          m.aiRiskClass ? status(m.aiRiskClass, m.aiRiskClass === 'Prohibited practice' || m.aiRiskClass === 'High-risk' ? 'Red' : 'Blue') : status('Not classified', 'Yellow'),
          m.aiImpactAssessmentUrl ? `<a href="${esc(m.aiImpactAssessmentUrl)}">Assessment</a>` : m.aiRiskClass === 'High-risk' ? status('Missing', 'Red') : 'Not required by policy',
          m.documentationUrl ? `<a href="${esc(m.documentationUrl)}">Documentation</a>` : status('Missing', m.aiRiskClass === 'High-risk' ? 'Red' : 'Yellow'),
          status(m.gate.ok ? 'Pass' : 'Blocked', m.gate.ok ? 'Green' : 'Red'),
        ])
      )
    : '<p>No AI / ML models are in the inventory.</p>';
  const policyRows = policyTable(policy);
  const mapping = table(
    ['Gate rule', 'Level on this site', FRAMEWORKS.sr117, 'EU AI Act', FRAMEWORKS.iso42001],
    policyRows.map((r) => [esc(r.rule), status(r.levelLabel, r.level === 'block' || r.level === 'block-strict' || r.level === 'block-tier1' ? 'Red' : r.level === 'warn' ? 'Yellow' : 'Grey'), esc(r.frameworks?.sr117 || '-'), esc(r.frameworks?.euAiAct || '-'), esc(r.frameworks?.iso42001 || '-')])
  );
  const records = table(['What the app records', FRAMEWORKS.sr117, 'EU AI Act', FRAMEWORKS.iso42001], RECORD_MAPPING.map((r) => [esc(r.feature), esc(r.sr117), esc(r.euAiAct), esc(r.iso42001)]));

  return [
    panel(
      'info',
      `<p><strong>Generated ${esc(String(generatedAt).slice(0, 16).replace('T', ' '))} UTC</strong>${requestedBy ? ` at the request of ${esc(requestedBy.displayName)}` : ''} by Model Risk Gate. Every figure on this page was read from Jira and Confluence at that moment; nothing was typed by hand or written by a language model. The page is a snapshot and is not updated afterwards.</p>${note ? `<p>Cover note: ${esc(note)}</p>` : ''}`
    ),
    '<h2>1. Summary</h2>',
    table(
      ['Measure', 'Value'],
      [
        ['Models in the inventory (active)', `${models.length} (${active.length})`],
        ['By tier (active)', ['Tier 1', 'Tier 2', 'Tier 3'].map((t) => `${t}: ${active.filter((m) => m.tier === t).length}`).join(', ')],
        ['Validations overdue', String(s.overdue)],
        ['Evidence missing / stale', `${s.missingEvidence} / ${s.staleEvidence}`],
        ['Models with open High-severity findings', String(s.openHigh)],
        ['Open findings in total', String(s.openFindings)],
        ['In validation: pass the gate / blocked', `${s.ready} / ${s.blocked}`],
      ]
    ),
    '<h2>2. Model inventory</h2>',
    inventory,
    '<h2>3. Open findings</h2>',
    findings,
    '<h2>4. Approval gate: models in validation</h2>',
    gate,
    '<h2>5. Approval records and changes since approval</h2>',
    approvals,
    unrecorded ? `<p>${unrecorded} approved model(s) have no approval record because they were approved before the app recorded approvals. No baseline is inferred for them.</p>` : '',
    '<h2>6. AI / ML models</h2>',
    aiTable,
    '<h2>7. Policy applied</h2>',
    `<ul>${policySentences(policy).map((t) => `<li>${esc(t)}</li>`).join('')}<li>The same rules module drives the workflow validator, the dashboard, the work item panel, the Rovo agent and the MCP tools.</li></ul>`,
    '<h2>8. Control mapping</h2>',
    mapping,
    records,
    `<p><em>${esc(MAPPING_DISCLAIMER)}</em></p>`,
    '<h3>What supervisors have published</h3>',
    table(['Source', 'Passage, word for word', 'Status'], REGULATORY_SOURCES.map((x) => [`${esc(x.body)}: <a href="${esc(x.url)}">${esc(x.document)}</a>`, `&quot;${esc(x.quote)}&quot;`, esc(x.status)])),
    `<p><em>${esc(SOURCES_NOTE)}</em></p>`,
    '<h2>9. How this page was assembled</h2>',
    `<p>Records read: ${counts.models} model work items, ${counts.findings} finding work items, ${counts.linkedPages} linked Confluence pages, ${counts.approvalRecords} approval record(s) and ${counts.changeHistories} change history record(s). That is ${counts.lookups} lookups a person would otherwise make by hand${elapsedSeconds !== undefined && elapsedSeconds !== null ? `; the app made them in ${Number(elapsedSeconds).toFixed(1)} seconds (measured for this run)` : ''}.</p>`,
  ].join('');
}

/** Reads everything a pack is built from. Shared by the Confluence page and the read-only MCP tool. */
async function gather(client) {
  const started = Date.now();
  const [models, policy] = await Promise.all([loadInventory(client), getPolicy(client)]);
  const changes = {};
  // The inventory model already carries what loadChanges needs (approval baseline, page links, findings), so the
  // histories are read in parallel straight from it; no per-model reload (that made a pack take minutes).
  await Promise.all(models.filter((x) => x.approval).slice(0, 15).map(async (m) => {
    try {
      changes[m.key] = await loadChanges(client, m);
    } catch (e) {
      console.error('pack: change lookup failed', m.key, e);
    }
  }));
  return { models, policy, changes, generatedAt: new Date().toISOString(), elapsedSeconds: (Date.now() - started) / 1000 };
}

/** Pure: the regulator pack as plain data (what the read-only MCP tool returns). */
export function buildPackData({ models, changes = {}, generatedAt, elapsedSeconds, policy }) {
  const s = summarize(models);
  const active = models.filter((m) => m.bucket !== 'retired');
  return {
    generatedAt,
    summary: {
      models: models.length,
      activeModels: active.length,
      byTier: Object.fromEntries(['Tier 1', 'Tier 2', 'Tier 3'].map((t) => [t, active.filter((m) => m.tier === t).length])),
      validationsOverdue: s.overdue,
      evidenceMissing: s.missingEvidence,
      evidenceStale: s.staleEvidence,
      modelsWithOpenHighFindings: s.openHigh,
      openFindings: s.openFindings,
      inValidationPassingGate: s.ready,
      inValidationBlocked: s.blocked,
      aiModels: s.ai,
    },
    inventory: [...models]
      .sort((a, b) => a.tier.localeCompare(b.tier) || b.riskScore - a.riskScore)
      .map((m) => ({
        key: m.key,
        url: m.url,
        name: m.name,
        tier: m.tier,
        type: m.modelType,
        owner: m.owner,
        status: m.status,
        lastValidated: m.lastValidated,
        validationDue: m.validationDue,
        daysOverdue: m.daysOverdue,
        evidence: !m.evidenceUrl ? 'missing' : m.evidenceIsDraft ? 'agent draft, not evidence' : m.flags.staleEvidence ? 'stale' : 'fresh',
        evidenceAgeDays: m.evidenceAgeDays,
        evidenceMaxAgeDays: m.evidenceMaxAgeDays,
        openFindings: m.openFindings,
        openHighFindings: m.openHighFindings,
        ...(m.isAi ? { aiRiskClass: m.aiRiskClass || 'Not classified', aiImpactAssessmentLinked: !!m.aiImpactAssessmentUrl } : {}),
      })),
    openFindings: models.flatMap((m) => m.findings.filter((f) => f.open).map((f) => ({ key: f.key, url: f.url, model: m.key, severity: f.severity, status: f.status, raised: day(f.created), summary: f.summary }))),
    approvalGate: models
      .filter((m) => m.status === 'In Validation')
      .map((m) => {
        const x = explainGate(m, m.gate);
        return { key: m.key, name: m.name, decision: m.gate.ok ? 'pass' : 'blocked', reason: x.plainEnglish, blockers: m.gate.blockers.map((b) => b.message), warnings: m.gate.warnings.map((w) => w.message), sources: x.sources };
      }),
    approvalRecords: models
      .filter((m) => m.approval)
      .map((m) => {
        const a = m.approval;
        const c = changes[m.key];
        return {
          key: m.key,
          name: m.name,
          approvedBy: a.approvedBy?.displayName || 'Unknown',
          approvedAt: a.at,
          independentValidator: !!a.independence?.inValidatorsRole && !a.independence?.isModelOwner,
          teams: a.teams || null,
          evidenceAgeDaysAtApproval: a.evidenceAgeDays ?? null,
          openFindingsAccepted: a.openFindingsAtApproval || [],
          changedSinceApproval: !c ? 'not read' : !c.total ? 'no changes' : describeChanges(c),
          revalidationRecommended: c ? !!c.material : null,
        };
      }),
    policy: { version: policy ? policy.version : 0, summary: policySentences(policy) },
    assembledFrom: { ...packCounts(models, changes), elapsedSeconds: Math.round(Number(elapsedSeconds || 0) * 10) / 10 },
  };
}

export async function packData(client) {
  return buildPackData(await gather(client));
}

/** Reads the inventory, builds the pack and creates the Confluence page. */
export async function publishPack(client, requestedBy, note) {
  const space = await getSpace(client);
  if (!space) throw new Error('The Model Risk Confluence space does not exist yet. Ask a Jira admin to run setup.');
  const { models, policy, changes, generatedAt, elapsedSeconds } = await gather(client);
  const body = buildPackBody({ models, changes, generatedAt, requestedBy, note, elapsedSeconds, policy });
  const parent = await ensurePage(client, space.id, {
    title: PARENTS.packs,
    parentId: space.homepageId,
    body: '<p>Point-in-time regulator packs generated by Model Risk Gate from the live inventory. Each page is a snapshot.</p>',
  });
  const title = `Regulator pack - ${generatedAt.slice(0, 19).replace('T', ' ')} UTC`;
  const page = await ensurePage(client, space.id, { title, parentId: parent.id, body });
  try {
    // Wide tables read better at full width. Cosmetic only, so a failure is ignored.
    await client.conf('POST', `/wiki/api/v2/pages/${page.id}/properties`, { key: 'content-appearance-published', value: 'full-width' });
  } catch (e) {
    console.error('pack: could not set full width', e.message);
  }
  return { url: page.url, title, generatedAt, elapsedSeconds: Math.round(elapsedSeconds * 10) / 10, counts: packCounts(models, changes) };
}
