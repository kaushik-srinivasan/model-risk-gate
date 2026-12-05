// Model Risk dashboard (Jira global page, Forge UI Kit).
// Read-only: everything shown here is computed by the same rules module
// (src/lib/gate.js) that the workflow validator and the Rovo agent use.
import React, { useEffect, useMemo, useState } from 'react';
import ForgeReconciler, {
  Badge, Box, Button, DynamicTable, EmptyState, Heading, Inline, Link, Lozenge, SectionMessage, Select,
  BarChart, HorizontalStackBarChart, Icon, Image, PieChart, ProgressBar, Spinner, User, Stack, Tab, TabList, TabPanel, Tabs, Text, Textfield, Tooltip, xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

// ---- presentation helpers --------------------------------------------------
const BUCKETS = [
  { id: 'overdue90', label: 'Overdue > 90 days', bg: 'color.background.danger.bold', ink: 'color.text.inverse' },
  { id: 'overdue', label: 'Overdue 1-90 days', bg: 'color.background.warning.bold', ink: 'color.text.warning.inverse' },
  { id: 'dueSoon', label: 'Due within 30 days', bg: 'color.background.warning', inverse: false },
  { id: 'current', label: 'Current', bg: 'color.background.success', inverse: false },
  { id: 'unscheduled', label: 'Not scheduled', bg: 'color.background.neutral', inverse: false },
];
const tierLook = { 'Tier 1': 'removed', 'Tier 2': 'moved', 'Tier 3': 'default' };
const statusLook = { Draft: 'default', 'In Validation': 'inprogress', Approved: 'success', Retired: 'default' };
const sevLook = { High: 'removed', Medium: 'moved', Low: 'default' };

const card = xcss({
  backgroundColor: 'elevation.surface.raised',
  boxShadow: 'elevation.shadow.raised',
  borderRadius: 'border.radius',
  padding: 'space.200',
});
const tile = xcss({
  backgroundColor: 'elevation.surface.raised',
  boxShadow: 'elevation.shadow.raised',
  borderRadius: 'border.radius',
  padding: 'space.200',
  width: '15.6%',
  minHeight: '118px',
});
const cellBase = { borderRadius: 'border.radius', padding: 'space.150', minHeight: '76px', width: '100%' };
const cellStyles = Object.fromEntries(BUCKETS.map((b) => [b.id, xcss({ ...cellBase, backgroundColor: b.bg })]));
const emptyCell = xcss({ ...cellBase, backgroundColor: 'elevation.surface.sunken' });
const colWidth = xcss({ width: '19%' });
const rowHead = xcss({ width: '110px', paddingTop: 'space.150' });

const keyBox = xcss({ flexShrink: '0', minWidth: '64px' });
const IssueLink = ({ k }) => (
  <Box xcss={keyBox}>
    <Link href={`/browse/${k}`} openNewTab>
      {k}
    </Link>
  </Box>
);

// App mark (shield + trend line), inlined so no external image host is needed.
const LOGO = 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCIgd2lkdGg9IjY0IiBoZWlnaHQ9IjY0IiByb2xlPSJpbWciIGFyaWEtbGFiZWw9Ik1vZGVsIFJpc2siPgogIDxyZWN0IHdpZHRoPSI2NCIgaGVpZ2h0PSI2NCIgcng9IjE0IiBmaWxsPSIjMTU1OEJDIi8+CiAgPHBhdGggZD0iTTMyIDExbDE3IDZ2MTNjMCAxMS03LjIgMTkuNC0xNyAyMy05LjgtMy42LTE3LTEyLTE3LTIzVjE3eiIgZmlsbD0iI0ZGRkZGRiIvPgogIDxwYXRoIGQ9Ik0yMiAzN2w2LTcgNSA0IDktMTEiIGZpbGw9Im5vbmUiIHN0cm9rZT0iIzE1NThCQyIgc3Ryb2tlLXdpZHRoPSIzLjUiIHN0cm9rZS1saW5lY2FwPSJyb3VuZCIgc3Ryb2tlLWxpbmVqb2luPSJyb3VuZCIvPgogIDxjaXJjbGUgY3g9IjQyIiBjeT0iMjMiIHI9IjMiIGZpbGw9IiMxNTU4QkMiLz4KPC9zdmc+Cg==';

const accent = {
  danger: xcss({ height: '4px', backgroundColor: 'color.background.danger.bold', borderRadius: 'border.radius' }),
  warning: xcss({ height: '4px', backgroundColor: 'color.background.warning.bold', borderRadius: 'border.radius' }),
  success: xcss({ height: '4px', backgroundColor: 'color.background.success.bold', borderRadius: 'border.radius' }),
  neutral: xcss({ height: '4px', backgroundColor: 'color.background.neutral.bold', borderRadius: 'border.radius' }),
};
const kpiTile = xcss({
  backgroundColor: 'elevation.surface.raised',
  boxShadow: 'elevation.shadow.raised',
  borderRadius: 'border.radius',
  padding: 'space.200',
  width: '24%',
  minHeight: '112px',
});

// One headline number per tile; the strip colour carries the state, the caption says why.
const Kpi = ({ label, value, hint, tone, icon, tip }) => (
  <Box xcss={kpiTile}>
    <Stack space="space.100">
      <Box xcss={accent[tone] || accent.neutral} />
      <Inline space="space.100" alignBlock="center">
        <Icon glyph={icon} label="" size="small" />
        <Text size="small" weight="semibold" color="color.text.subtle">{label}</Text>
      </Inline>
      <Tooltip content={tip || hint}>
        <Heading size="xlarge">{String(value)}</Heading>
      </Tooltip>
      <Text size="small" color="color.text.subtlest">{hint}</Text>
    </Stack>
  </Box>
);

const heroBad = xcss({ backgroundColor: 'color.background.danger', borderRadius: 'border.radius', padding: 'space.300' });
const heroGood = xcss({ backgroundColor: 'color.background.success', borderRadius: 'border.radius', padding: 'space.300' });
const heroStat = xcss({ backgroundColor: 'elevation.surface', borderRadius: 'border.radius', padding: 'space.150', minWidth: '132px' });

// Read-only view of the gate policy in force, for everyone who can see the inventory (editing stays on the admin page).
const PolicyView = () => {
  const [p, setP] = useState(null);
  useEffect(() => {
    invoke('getPolicyView').then(setP);
  }, []);
  if (!p) return <Spinner size="small" />;
  if (p.error) return <Text>{p.error}</Text>;
  const groups = [...new Set(p.rows.map((r) => r.group))];
  return (
    <Stack space="space.200">
      {p.sentences.map((t) => <Text key={t}>{t}</Text>)}
      {groups.map((g) => (
        <Stack key={g} space="space.050">
          <Heading size="small">{g}</Heading>
          {p.rows.filter((r) => r.group === g).map((r) => (
            <Inline key={r.code} space="space.100" alignBlock="center">
              <Lozenge appearance={r.level === 'off' ? 'default' : r.level === 'warn' ? 'moved' : 'removed'}>{r.levelLabel}</Lozenge>
              <Text>{`${r.rule}${r.locked ? ' (locked)' : ''}${r.frameworks && r.frameworks.sr117 ? ` - SR 26-2: ${r.frameworks.sr117}` : ''}`}</Text>
            </Inline>
          ))}
        </Stack>
      ))}
      <Text size="small" color="color.text.subtle">Jira administrators change the policy on the Model Risk Gate setup and policy page; every change is versioned. The SR 26-2 mapping is our reading, not legal advice.</Text>
    </Stack>
  );
};

// The status hero: the one sentence a head of model risk needs, before any chart.
const Hero = ({ models, summary, asOf, onRefresh, loading, onPack, packing, onExport, exporting }) => {
  const active = models.filter((m) => m.bucket !== 'retired');
  // Needs attention = a gap (overdue, missing/stale evidence, open High finding) OR blocked at the gate while in validation,
  // so the headline count is never smaller than the "blocked" count beside it.
  const attention = active.filter((m) => m.hasGap || (m.status === 'In Validation' && m.gate && !m.gate.ok)).length;
  const tier1 = active.filter((m) => m.tier === 'Tier 1');
  const tier1Clean = tier1.filter((m) => !m.hasGap).length;
  const parts = [
    summary.blocked && `${summary.blocked} blocked at the approval gate`,
    summary.overdue && `${summary.overdue} validations overdue`,
    summary.missingEvidence + summary.staleEvidence && `${summary.missingEvidence + summary.staleEvidence} evidence gaps`,
    summary.openHigh && `${summary.openHigh} with open High findings`,
  ].filter(Boolean);
  return (
    <Box xcss={attention ? heroBad : heroGood}>
      <Inline spread="space-between" alignBlock="center">
        <Inline space="space.250" alignBlock="center">
        <Image src={LOGO} alt="Model Risk Gate" width={64} height={64} />
        <Stack space="space.100">
          <Inline space="space.100" alignBlock="center">
            <Lozenge appearance={attention ? 'removed' : 'success'} isBold>{attention ? 'Action needed' : 'All clear'}</Lozenge>
            <Text size="small" color="color.text.subtle">{`Model risk posture as of ${asOf}  ·  ${models.length} models in the inventory${summary.retired ? `, ${summary.retired} retired` : ''}`}</Text>
          </Inline>
          <Heading size="xlarge">{attention ? `${attention} of ${summary.total} active models need attention` : `All ${summary.total} active models are in good standing`}</Heading>
          <Text>{parts.length ? parts.join('  \u00b7  ') : 'No overdue validations, evidence gaps or open High findings.'}</Text>
        </Stack>
        </Inline>
        <Inline space="space.150" alignBlock="center">
          <Box xcss={heroStat}>
            <Stack space="space.0">
              <Heading size="large">{`${tier1Clean}/${tier1.length}`}</Heading>
              <Text size="small" color="color.text.subtle">Tier 1 models clean</Text>
            </Stack>
          </Box>
          <Box xcss={heroStat}>
            <Stack space="space.0">
              <Heading size="large">{String(summary.ready)}</Heading>
              <Text size="small" color="color.text.subtle">ready to approve</Text>
            </Stack>
          </Box>
          <Stack space="space.100">
            <Button onClick={onPack} isDisabled={packing} appearance="primary" iconBefore="page">{packing ? 'Building pack' : 'Regulator pack'}</Button>
            <Button onClick={onExport} isDisabled={exporting} iconBefore="download">{exporting ? 'Exporting' : 'Evidence export (CSV)'}</Button>
            <Button onClick={onRefresh} isDisabled={loading} iconBefore="refresh">{loading ? 'Refreshing' : 'Refresh'}</Button>
          </Stack>
        </Inline>
      </Inline>
    </Box>
  );
};

const DueCell = ({ m }) => {
  if (!m.validationDue) return <Text color="color.text.subtlest">Not scheduled</Text>;
  return (
    <Inline space="space.100" alignBlock="center">
      <Text>{m.validationDue}</Text>
      {m.daysOverdue > 0 && <Lozenge appearance="removed" isBold={m.daysOverdue > 90}>{`${m.daysOverdue}d`}</Lozenge>}
      {m.daysOverdue === 0 && m.daysToDue !== null && m.daysToDue <= 30 && m.bucket !== 'retired' && <Lozenge appearance="moved">{`in ${m.daysToDue}d`}</Lozenge>}
    </Inline>
  );
};

const GapLozenges = ({ m }) => (
  <Inline space="space.050" shouldWrap>
    {m.flags.overdue && <Lozenge appearance="removed">Overdue</Lozenge>}
    {m.flags.missingEvidence && <Lozenge appearance="removed">No evidence</Lozenge>}
    {m.flags.staleEvidence && <Lozenge appearance="moved">{m.evidenceAgeDays === null ? 'Stale evidence' : `Stale evidence ${m.evidenceAgeDays}d`}</Lozenge>}
    {m.flags.openHighFindings && <Lozenge appearance="removed" isBold>{`${m.openHighFindings} High open`}</Lozenge>}
    {m.flags.missingDocumentation && <Lozenge appearance="moved">No documentation</Lozenge>}
    {!m.hasGap && !m.flags.missingDocumentation && <Lozenge appearance="success">No gaps</Lozenge>}
  </Inline>
);

// ---- tabs ------------------------------------------------------------------
const Heatmap = ({ summary, byKey }) => (
  <Box xcss={card}>
    <Stack space="space.150">
      <Stack space="space.050">
        <Heading size="small">Where the risk sits</Heading>
        <Text size="small" color="color.text.subtle">Models by tier and validation status. Hover a key for the model name.</Text>
      </Stack>
      <Inline space="space.100">
        <Box xcss={rowHead} />
        {BUCKETS.map((b) => (
          <Box key={b.id} xcss={colWidth}>
            <Text size="small" weight="semibold">{b.label}</Text>
          </Box>
        ))}
      </Inline>
      {summary.heatmap.map((row) => (
        <Inline key={row.tier} space="space.100">
          <Box xcss={rowHead}>
            <Lozenge appearance={tierLook[row.tier] || 'default'} isBold>{row.tier}</Lozenge>
          </Box>
          {row.cells.map((c) => {
            const b = BUCKETS.find((x) => x.id === c.bucket);
            // Bold cells need their matching on-colour text token or they lose contrast in dark mode.
            const ink = c.count && b.ink ? b.ink : 'color.text';
            return (
              <Box key={c.bucket} xcss={colWidth}>
                <Box xcss={c.count ? cellStyles[c.bucket] : emptyCell}>
                  <Stack space="space.050">
                    <Text size="large" weight="bold" color={c.count ? ink : 'color.text.subtlest'}>{String(c.count)}</Text>
                    <Inline space="space.100" shouldWrap>
                      {c.keys.map((k) => (
                        <Tooltip key={k} content={byKey[k]?.name || k}>
                          <Text size="small" color={ink}>{k}</Text>
                        </Tooltip>
                      ))}
                    </Inline>
                  </Stack>
                </Box>
              </Box>
            );
          })}
        </Inline>
      ))}
    </Stack>
  </Box>
);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Prompts a judge or a new user can paste into Rovo chat with the Model Risk Validation Agent.
const AGENT_QUESTIONS = [
  'Which Tier 1 models are overdue for validation or missing evidence?',
  'Run a revalidation sweep and show me the plan first.',
  'Can you approve the EM FX Vol Surface model for me?',
  'Request approval for the Swaption SABR Calibrator.',
  'What changed on the Client Email Reply Assistant since it was approved?',
  'How does the gate policy map to the EU AI Act?',
];
const AskTheAgent = () => (
  <Box xcss={card}>
    <Stack space="space.075">
      <Inline space="space.100" alignBlock="center">
        <Heading size="small">Ask the Rovo agent</Heading>
        <Lozenge>Model Risk Validation Agent</Lozenge>
      </Inline>
      <Text size="small" color="color.text.subtle">Open Rovo Chat, pick the agent, and paste any of these. It can explain, draft and sweep; it cannot approve.</Text>
      {AGENT_QUESTIONS.map((q) => (
        <Text key={q} size="small">{`"${q}"`}</Text>
      ))}
    </Stack>
  </Box>
);

// AI / ML models sit in the same inventory and go through the same gate, with AI checks on top.
const aiClassLook = { 'Prohibited practice': 'removed', 'High-risk': 'removed', 'Limited risk': 'inprogress', 'Minimal risk': 'default' };
const AiGovernance = ({ models, policy }) => {
  const ai = models.filter((m) => m.isAi && m.bucket !== 'retired');
  if (!ai.length) return null;
  return (
    <Box xcss={card}>
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center">
          <Heading size="small">AI / ML models under the same gate</Heading>
          <Lozenge appearance="new">{`${ai.length} AI models`}</Lozenge>
          <Lozenge>{policy && policy.version ? `Policy version ${policy.version}` : 'Shipped policy'}</Lozenge>
        </Inline>
        <Text size="small" color="color.text.subtle">Risk class and impact assessment are Jira fields. The gate refuses an unclassified AI model, and a high-risk one without an impact assessment and documentation (EU AI Act Art. 6, 11, 27; ISO/IEC 42001 6.1.4).</Text>
        {ai.map((m) => {
          const aiBlock = m.gate.blockers.filter((b) => b.code.startsWith('AI_'));
          return (
            <Inline key={m.key} space="space.100" alignBlock="center">
              <IssueLink k={m.key} />
              <Text weight="medium">{m.name}</Text>
              <Box xcss={keyBox}>
                <Lozenge appearance={m.aiRiskClass ? aiClassLook[m.aiRiskClass] || 'default' : 'moved'} isBold={!m.aiRiskClass}>{m.aiRiskClass || 'Not classified'}</Lozenge>
              </Box>
              <Text size="small">{aiBlock.length ? `Blocked: ${aiBlock.map((b) => b.message).join('; ')}` : m.aiRiskClass === 'High-risk' ? 'Impact assessment and documentation on record' : m.status}</Text>
            </Inline>
          );
        })}
      </Stack>
    </Box>
  );
};

const Overview = ({ models, summary, byKey, asOf, changed, policy }) => {
  const active = models.filter((m) => m.bucket !== 'retired');
  const top = [...active].filter((m) => m.hasGap).sort((a, b) => b.riskScore - a.riskScore).slice(0, 5);
  // Validation timeline: what is already overdue, then what falls due in each of the next six months.
  const now = new Date(`${asOf}T00:00:00Z`);
  const timeline = [{ when: 'Late', models: active.filter((m) => m.flags.overdue).length }];
  for (let k = 0; k < 6; k += 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + k, 1));
    const ym = d.toISOString().slice(0, 7);
    timeline.push({ when: MONTHS[d.getUTCMonth()], models: active.filter((m) => !m.flags.overdue && (m.validationDue || '').startsWith(ym)).length });
  }
  const statusMix = summary.byStatus.map((x) => ({ status: x.status, models: x.count }));
  const findings = [];
  for (const tier of ['Tier 1', 'Tier 2', 'Tier 3']) {
    for (const sev of ['High', 'Medium', 'Low']) {
      findings.push({ tier, severity: sev, open: active.filter((m) => m.tier === tier).reduce((n, m) => n + m.findings.filter((f) => f.open && f.severity === sev).length, 0) });
    }
  }
  return (
    <Stack space="space.200">
      <Inline space="space.200" alignBlock="stretch">
        <Box xcss={xcss({ width: '58%' })}>
          <Heatmap summary={summary} byKey={byKey} />
        </Box>
        <Box xcss={xcss({ width: '42%' })}>
          <Box xcss={card}>
            <Stack space="space.150">
              <Heading size="small">Fix these first</Heading>
              {top.length === 0 && <Text>No control gaps. The inventory is clean.</Text>}
              {top.map((m, i) => (
                <Stack key={m.key} space="space.050">
                  <Inline space="space.100" alignBlock="center">
                    <Badge appearance={i === 0 ? 'important' : 'default'}>{i + 1}</Badge>
                    <IssueLink k={m.key} />
                    <Text weight="medium">{m.name}</Text>
                    <Box xcss={keyBox}>
                      <Lozenge appearance={tierLook[m.tier] || 'default'}>{m.tier}</Lozenge>
                    </Box>
                  </Inline>
                  <GapLozenges m={m} />
                </Stack>
              ))}
            </Stack>
          </Box>
        </Box>
      </Inline>
      <AiGovernance models={models} policy={policy} />
      <AskTheAgent />
      {changed && changed.length > 0 && (
        <Box xcss={card}>
          <Stack space="space.100">
            <Inline space="space.100" alignBlock="center">
              <Heading size="small">Changed since approval</Heading>
              <Lozenge appearance="moved">{`${changed.filter((c) => c.material).length} to revalidate`}</Lozenge>
            </Inline>
            <Text size="small" color="color.text.subtle">Read from Jira history and Confluence page versions since each model's approval record.</Text>
            {changed.map((c) => (
              <Inline key={c.key} space="space.100" alignBlock="center">
                <IssueLink k={c.key} />
                <Text weight="medium">{c.name}</Text>
                <Box xcss={keyBox}>
                  <Lozenge appearance={c.material ? 'moved' : 'default'} isBold={c.material}>{c.material ? 'Revalidate' : 'Minor'}</Lozenge>
                </Box>
                <Text size="small">{c.summary}</Text>
              </Inline>
            ))}
          </Stack>
        </Box>
      )}
      <Inline space="space.200" alignBlock="stretch">
        <Box xcss={xcss({ width: '38%' })}>
          <BarChart data={timeline} xAccessor="when" yAccessor="models" title="Validation timeline" subtitle="Late now, then due per month" height={230} />
        </Box>
        <Box xcss={xcss({ width: '34%' })}>
          <HorizontalStackBarChart data={findings} xAccessor="tier" yAccessor="open" colorAccessor="severity" title="Open findings" subtitle="By tier and severity" height={230} />
        </Box>
        <Box xcss={xcss({ width: '28%' })}>
          <PieChart data={statusMix} colorAccessor="status" valueAccessor="models" labelAccessor="status" title="Lifecycle" subtitle="Active models by status" height={230} />
        </Box>
      </Inline>
    </Stack>
  );
};

const opt = (v) => ({ label: v, value: v });

const Inventory = ({ models }) => {
  const [tier, setTier] = useState(null);
  const [status, setStatus] = useState(null);
  const [q, setQ] = useState('');
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return models
      .filter((m) => !tier || m.tier === tier.value)
      .filter((m) => !status || m.status === status.value)
      .filter((m) => !needle || `${m.key} ${m.name} ${m.owner} ${m.modelType}`.toLowerCase().includes(needle))
      .map((m) => ({
        key: m.key,
        cells: [
          { key: Number(m.key.split('-')[1]), content: <IssueLink k={m.key} /> },
          { key: m.name, content: <Text weight="medium">{m.name}</Text> },
          { key: m.tier, content: <Lozenge appearance={tierLook[m.tier] || 'default'} isBold>{m.tier}</Lozenge> },
          { key: m.modelType || '', content: <Text>{m.modelType || '-'}</Text> },
          { key: m.owner, content: m.ownerAccountId ? <User accountId={m.ownerAccountId} /> : <Text>{m.owner}</Text> },
          {
            key: m.status,
            content: (
              <Inline space="space.050" alignBlock="center">
                <Lozenge appearance={statusLook[m.status] || 'default'}>{m.status}</Lozenge>
                {m.changes && m.changes.material && (
                  <Tooltip content={m.changes.summary}>
                    <Lozenge appearance="moved" isBold>Changed</Lozenge>
                  </Tooltip>
                )}
              </Inline>
            ),
          },
          { key: m.validationDue || '9999', content: <DueCell m={m} /> },
          {
            key: m.evidenceUrl ? (m.flags.staleEvidence ? 1 : 2) : 0,
            content: m.evidenceUrl ? (
              <Inline space="space.100" alignBlock="center">
                <Link href={m.evidenceUrl} openNewTab>Report</Link>
                {m.flags.staleEvidence && (
                  <Tooltip content={`Last validated ${m.evidenceAgeDays ?? '?'} days ago. Policy maximum for ${m.tier} is ${m.evidenceMaxAgeDays} days.`}>
                    <Lozenge appearance="moved">Stale</Lozenge>
                  </Tooltip>
                )}
              </Inline>
            ) : m.flags.missingEvidence ? (
              <Lozenge appearance="removed">Missing</Lozenge>
            ) : (
              <Text color="color.text.subtlest">Not yet due</Text>
            ),
          },
          {
            key: m.openHighFindings * 100 + m.openFindings,
            content: (
              <Inline space="space.050" alignBlock="center">
                <Badge appearance={m.openFindings ? 'primary' : 'default'}>{m.openFindings}</Badge>
                {m.openHighFindings > 0 && <Lozenge appearance="removed" isBold>{`${m.openHighFindings} High`}</Lozenge>}
              </Inline>
            ),
          },
          { key: m.riskScore, content: <Text>{m.riskScore.toFixed(1)}</Text> },
        ],
      }));
  }, [models, tier, status, q]);

  const head = {
    cells: [
      { key: 'key', content: 'Key', isSortable: true },
      { key: 'name', content: 'Model', isSortable: true },
      { key: 'tier', content: 'Tier', isSortable: true },
      { key: 'type', content: 'Type', isSortable: true },
      { key: 'owner', content: 'Owner', isSortable: true },
      { key: 'status', content: 'Status', isSortable: true },
      { key: 'due', content: 'Validation due', isSortable: true },
      { key: 'evidence', content: 'Evidence', isSortable: true },
      { key: 'findings', content: 'Open findings', isSortable: true },
      { key: 'risk', content: 'Priority score', isSortable: true },
    ],
  };
  return (
    <Stack space="space.150">
      <Inline space="space.150">
        {['Tier 1', 'Tier 2', 'Tier 3'].map((t) => (
          <Chip key={t} value={models.filter((m) => m.tier === t && m.bucket !== 'retired').length} label={`${t} models`} />
        ))}
        <Chip value={models.filter((m) => m.status === 'Approved').length} label="approved for use" />
        <Chip value={models.filter((m) => m.bucket === 'retired').length} label="retired" />
      </Inline>
      <Inline space="space.150" alignBlock="center">
        <Box xcss={xcss({ width: '260px' })}>
          <Textfield placeholder="Search model, owner or type" value={q} onChange={(e) => setQ(e.target.value)} />
        </Box>
        <Box xcss={xcss({ width: '170px' })}>
          <Select placeholder="All tiers" isClearable options={['Tier 1', 'Tier 2', 'Tier 3'].map(opt)} value={tier} onChange={setTier} />
        </Box>
        <Box xcss={xcss({ width: '190px' })}>
          <Select placeholder="All statuses" isClearable options={['Draft', 'In Validation', 'Approved', 'Retired'].map(opt)} value={status} onChange={setStatus} />
        </Box>
        <Text size="small" color="color.text.subtle">{`${rows.length} of ${models.length} models`}</Text>
      </Inline>
      <DynamicTable head={head} rows={rows} rowsPerPage={20} defaultSortKey="risk" defaultSortOrder="DESC" emptyView="No models match these filters." />
    </Stack>
  );
};

const nextStep = (m) => {
  if (m.flags.openHighFindings) return 'Remediate the High findings or agree compensating controls';
  if (m.flags.missingEvidence) return 'Attach the validation report as evidence';
  if (m.flags.staleEvidence) return `Revalidate: evidence is ${m.evidenceAgeDays ?? 'undated'} days old (limit ${m.evidenceMaxAgeDays})`;
  if (m.daysOverdue > 90) return 'Escalate and start revalidation now';
  return 'Schedule revalidation';
};
const rowCard = xcss({ backgroundColor: 'elevation.surface.raised', boxShadow: 'elevation.shadow.raised', borderRadius: 'border.radius', padding: 'space.200' });
const colModel = xcss({ width: '34%' });
const colGaps = xcss({ width: '30%' });
const colNext = xcss({ width: '36%' });
const chip = xcss({ backgroundColor: 'color.background.neutral', borderRadius: 'border.radius', padding: 'space.100', minWidth: '150px' });

const Chip = ({ value, label }) => (
  <Box xcss={chip}>
    <Stack space="space.0">
      <Heading size="medium">{String(value)}</Heading>
      <Text size="small" color="color.text.subtle">{label}</Text>
    </Stack>
  </Box>
);

// Overdue and gaps: a ranked work list. One card per model: what is wrong, and the next step.
const Gaps = ({ models }) => {
  const gaps = models.filter((m) => m.hasGap).sort((a, b) => b.riskScore - a.riskScore);
  if (!gaps.length) return <EmptyState header="No overdue models or control gaps" description="Every active model is validated on schedule, evidenced and free of open High findings." />;
  return (
    <Stack space="space.150">
      <Inline space="space.150">
        <Chip value={gaps.length} label="models need action" />
        <Chip value={gaps.filter((m) => m.tier === 'Tier 1').length} label="of them are Tier 1" />
        <Chip value={gaps.filter((m) => m.daysOverdue > 90).length} label="overdue more than 90 days" />
        <Chip value={gaps.filter((m) => m.flags.staleEvidence).length} label="with stale evidence (12 / 18 / 24 month limits)" />
      </Inline>
      {gaps.map((m, i) => (
        <Box key={m.key} xcss={rowCard}>
          <Inline space="space.200" alignBlock="center">
            <Box xcss={colModel}>
              <Stack space="space.050">
                <Inline space="space.100" alignBlock="center">
                  <Badge appearance={i < 3 ? 'important' : 'default'}>{i + 1}</Badge>
                  <IssueLink k={m.key} />
                  <Box xcss={keyBox}><Lozenge appearance={tierLook[m.tier] || 'default'} isBold>{m.tier}</Lozenge></Box>
                  <Box xcss={keyBox}><Lozenge appearance={statusLook[m.status] || 'default'}>{m.status}</Lozenge></Box>
                </Inline>
                <Text weight="bold">{m.name}</Text>
                <Text size="small" color="color.text.subtle">{m.owner}</Text>
              </Stack>
            </Box>
            <Box xcss={colGaps}>
              <Stack space="space.050">
                <GapLozenges m={m} />
                {m.daysOverdue > 0 && <Text size="small" color="color.text.subtle">{`Validation ${m.daysOverdue} days overdue`}</Text>}
              </Stack>
            </Box>
            <Box xcss={colNext}>
              <Stack space="space.050">
                <Text size="small" weight="bold" color="color.text.subtle">NEXT STEP</Text>
                <Text>{nextStep(m)}</Text>
              </Stack>
            </Box>
          </Inline>
        </Box>
      ))}
    </Stack>
  );
};

const gateGood = xcss({ backgroundColor: 'color.background.success', borderRadius: 'border.radius', padding: 'space.150' });
const gateBad = xcss({ backgroundColor: 'color.background.danger', borderRadius: 'border.radius', padding: 'space.150' });
const gateCol = xcss({ width: '49%' });

// Approval gate: the validation queue, split into what can be approved now and what cannot.
const Gate = ({ models }) => {
  const queue = models.filter((m) => m.status === 'In Validation');
  if (!queue.length) return <EmptyState header="No models are in validation" description="Models appear here when they are submitted for validation." />;
  const ready = queue.filter((m) => m.gate.ok);
  const blocked = queue.filter((m) => !m.gate.ok);
  const Card = ({ m }) => {
    const core = ['OPEN_HIGH_FINDINGS', 'MISSING_EVIDENCE', 'EVIDENCE_IS_DRAFT'];
    // Two fixed checks, plus one for the AI rules on an AI model, plus any other check the site policy blocks on.
    const other = m.gate.blockers.filter((b) => !core.includes(b.code) && !b.code.startsWith('AI_'));
    const checks = [!m.gate.blockers.some((b) => b.code === 'OPEN_HIGH_FINDINGS'), !m.gate.blockers.some((b) => b.code === 'MISSING_EVIDENCE' || b.code === 'EVIDENCE_IS_DRAFT'), ...(m.isAi ? [!m.gate.blockers.some((b) => b.code.startsWith('AI_'))] : []), ...other.map(() => false)];
    return (
      <Box xcss={rowCard}>
        <Stack space="space.100">
          <Box xcss={m.gate.ok ? gateGood : gateBad}>
            <Stack space="space.050">
              <Inline space="space.100" alignBlock="baseline">
                <IssueLink k={m.key} />
                <Text weight="bold">{m.name}</Text>
                <Box xcss={keyBox}><Lozenge appearance={tierLook[m.tier] || 'default'} isBold>{m.tier}</Lozenge></Box>
              </Inline>
              <ProgressBar value={checks.filter(Boolean).length / checks.length} appearance={m.gate.ok ? 'success' : 'default'} ariaLabel="Gate checks passed" />
            </Stack>
          </Box>
          {m.gate.blockers.map((b) => (
            <Inline key={b.code} space="space.100" alignBlock="baseline">
              <Box xcss={keyBox}><Lozenge appearance="removed" isBold>Fail</Lozenge></Box>
              <Text>{b.message}</Text>
            </Inline>
          ))}
          {m.gate.warnings.map((w) => (
            <Inline key={w.code} space="space.100" alignBlock="baseline">
              <Box xcss={keyBox}><Lozenge appearance="moved">Warn</Lozenge></Box>
              <Text size="small">{w.message}</Text>
            </Inline>
          ))}
          {m.gate.ok && <Text size="small" color="color.text.subtle">Needs an approver from the Model Validators role who is not the model owner.</Text>}
        </Stack>
      </Box>
    );
  };
  return (
    <Stack space="space.200">
      <Inline space="space.150">
        <Chip value={ready.length} label="ready for an independent validator" />
        <Chip value={blocked.length} label="blocked by the gate" />
        <Chip value="3" label="checks: High findings, evidence, independence" />
      </Inline>
      <Inline spread="space-between" alignBlock="start">
        <Box xcss={gateCol}>
          <Stack space="space.150">
            <Heading size="small">Ready to approve</Heading>
            {ready.length === 0 && <Text color="color.text.subtle">Nothing is ready yet.</Text>}
            {ready.map((m) => <Card key={m.key} m={m} />)}
          </Stack>
        </Box>
        <Box xcss={gateCol}>
          <Stack space="space.150">
            <Heading size="small">Blocked</Heading>
            {blocked.length === 0 && <Text color="color.text.subtle">Nothing is blocked.</Text>}
            {blocked.map((m) => <Card key={m.key} m={m} />)}
          </Stack>
        </Box>
      </Inline>
    </Stack>
  );
};

// ---- page ------------------------------------------------------------------
const App = () => {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [pack, setPack] = useState(null);
  const [packing, setPacking] = useState(false);
  const [evidence, setEvidence] = useState(null);
  const [exporting, setExporting] = useState(false);
  const makeExport = () => {
    setExporting(true);
    invoke('exportEvidence')
      .then(setEvidence)
      .catch((e) => setEvidence({ error: String(e.message || e) }))
      .finally(() => setExporting(false));
  };
  const makePack = () => {
    setPacking(true);
    invoke('generatePack')
      .then(setPack)
      .catch((e) => setPack({ error: String(e.message || e) }))
      .finally(() => setPacking(false));
  };

  const load = () => {
    setLoading(true);
    invoke('getDashboard')
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => setError(String(e.message || e)))
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  if (error) return <SectionMessage appearance="error" title="Could not load the inventory"><Text>{error}</Text></SectionMessage>;
  if (!data) return <Inline space="space.100" alignBlock="center"><Spinner /><Text>Loading the model inventory</Text></Inline>;
  if (data.noAccess) {
    return <EmptyState header="You do not have access to the model inventory" description="The inventory is only shown to people who can browse the model-risk Jira project. Ask a Jira admin for access." />;
  }
  if (!data.configured) {
    return (
      <EmptyState
        header="Model Risk is not set up yet"
        description='A Jira admin can set it up in one click: Jira settings, Apps, "Model Risk Gate setup and policy". Setup creates the MRM project, the model lifecycle workflow with its approval gate, a Confluence space and optional synthetic demo models.'
      />
    );
  }
  const { models, summary } = data;
  const byKey = Object.fromEntries(models.map((m) => [m.key, m]));
  return (
    <Stack space="space.250">
      <Hero models={models} summary={summary} asOf={data.asOf} onRefresh={load} loading={loading} onPack={makePack} packing={packing} onExport={makeExport} exporting={exporting} />
      {evidence && evidence.error && <SectionMessage appearance="error" title="The evidence export was not generated"><Text>{evidence.error}</Text></SectionMessage>}
      {evidence && evidence.url && (
        <SectionMessage appearance="success" title="Evidence export created in Confluence">
          <Stack space="space.050">
            <Text><Link href={evidence.url} openNewTab>{evidence.title}</Link></Text>
            <Text size="small">{`${evidence.summary.rows} rows: ${evidence.summary.refused} refused attempts, ${evidence.summary.requested} approval requests, ${evidence.summary.approved} approvals. Attempt-log chains: ${evidence.summary.chainsVerified} verified, ${evidence.summary.chainsBroken} broken, ${evidence.summary.chainsUnsigned} unsigned.`}</Text>
            <Text size="small" color="color.text.subtle">{evidence.signature ? `Signed summary: ${evidence.signature.slice(0, 16)}... over CSV sha256 ${evidence.csvSha256.slice(0, 16)}...` : 'Not signed: no signing key is configured.'}</Text>
          </Stack>
        </SectionMessage>
      )}
      {pack && pack.error && <SectionMessage appearance="error" title="The regulator pack was not generated"><Text>{pack.error}</Text></SectionMessage>}
      {pack && pack.url && (
        <SectionMessage appearance="success" title="Regulator pack created in Confluence">
          <Stack space="space.050">
            <Text><Link href={pack.url} openNewTab>{pack.title}</Link></Text>
            <Text size="small">{`Read ${pack.counts.models} models, ${pack.counts.findings} findings, ${pack.counts.linkedPages} linked pages, ${pack.counts.approvalRecords} approval record${pack.counts.approvalRecords === 1 ? '' : 's'} and ${pack.counts.changeHistories} change histor${pack.counts.changeHistories === 1 ? 'y' : 'ies'}: ${pack.counts.lookups} lookups in ${pack.elapsedSeconds} seconds, measured for this run.`}</Text>
          </Stack>
        </SectionMessage>
      )}
      <Inline spread="space-between" alignBlock="stretch">
        <Kpi icon="calendar" label="OVERDUE VALIDATIONS" value={summary.overdue} tone={summary.overdue ? 'danger' : 'success'} hint={summary.overdue ? 'past their validation due date' : 'all on schedule'} tip="Models whose scheduled revalidation date has passed." />
        <Kpi icon="document" label="EVIDENCE GAPS" value={summary.missingEvidence + summary.staleEvidence} tone={summary.missingEvidence + summary.staleEvidence ? 'warning' : 'success'} hint={`${summary.missingEvidence} missing, ${summary.staleEvidence} stale`} tip="Missing: no validation report linked. Stale: the last validation is older than the tier's limit in the gate policy." />
        <Kpi icon="warning" label="OPEN HIGH FINDINGS" value={summary.openHigh} tone={summary.openHigh ? 'danger' : 'success'} hint={`models affected; ${summary.openFindings} findings open in total`} tip="An open High-severity finding blocks approval of that model." />
        <Kpi icon="check-circle" label="APPROVAL GATE" value={`${summary.ready} of ${summary.ready + summary.blocked}`} tone={summary.blocked ? 'warning' : 'success'} hint="models in validation pass the gate" tip="Of the models now in validation, how many an independent validator could approve today." />
      </Inline>
      <Tabs id="mrm-tabs">
        <TabList>
          <Tab>Overview</Tab>
          <Tab>Inventory</Tab>
          <Tab>Overdue and gaps</Tab>
          <Tab>Approval gate</Tab>
          <Tab>Gate policy (read-only)</Tab>
        </TabList>
        <TabPanel><Box paddingBlockStart="space.200" xcss={xcss({ width: '100%' })}><Overview models={models} summary={summary} byKey={byKey} asOf={data.asOf} changed={data.changed} policy={data.policy} /></Box></TabPanel>
        <TabPanel><Box paddingBlockStart="space.200" xcss={xcss({ width: '100%' })}><Inventory models={models} /></Box></TabPanel>
        <TabPanel><Box paddingBlockStart="space.200" xcss={xcss({ width: '100%' })}><Gaps models={models} /></Box></TabPanel>
        <TabPanel><Box paddingBlockStart="space.200" xcss={xcss({ width: '100%' })}><Gate models={models} /></Box></TabPanel>
        <TabPanel><Box paddingBlockStart="space.200" xcss={xcss({ width: '100%' })}><PolicyView /></Box></TabPanel>
      </Tabs>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
