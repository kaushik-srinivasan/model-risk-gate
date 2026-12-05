// "Model risk gate" panel shown on Model issues (jira:issueContext).
// One glance answers three questions: can this model be approved, can YOU approve it, and
// has anything changed since it was last approved.
import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Box, Button, Heading, Inline, Link, Lozenge, ProgressBar, Spinner, Stack, Text, Tooltip, User, xcss } from '@forge/react';
import { invoke } from '@forge/bridge';
import { blockedSentence } from '../lib/panel-copy.js';

const sevLook = { High: 'removed', Medium: 'moved', Low: 'default' };
// The issue context panel is narrow: keep lozenges at their natural width and let the text wrap.
const fixed = xcss({ flexShrink: '0' });
const tones = {
  good: xcss({ backgroundColor: 'color.background.success', borderRadius: 'border.radius', padding: 'space.150' }),
  bad: xcss({ backgroundColor: 'color.background.danger', borderRadius: 'border.radius', padding: 'space.150' }),
  wait: xcss({ backgroundColor: 'color.background.warning', borderRadius: 'border.radius', padding: 'space.150' }),
  quiet: xcss({ backgroundColor: 'color.background.neutral', borderRadius: 'border.radius', padding: 'space.150' }),
};
const day = (t) => String(t || '').slice(0, 10);
const surfaceLabel = { 'jira-workflow': 'the Approve button', rovo: 'the Rovo agent', mcp: 'an MCP client', agent: 'an agent tool', admin: 'this panel (administrator)' };
const few = (names, max = 3) => (names.length > max ? `${names.length} teams` : names.join(', '));

// `info`: a check that can only warn. It shows "OK" (not "Pass"), so "Pass" is only ever a blocking check and the
// headline count ("X of Y blocking checks pass") matches the Pass rows.
const Check = ({ ok, warn, label, info }) => (
  <Inline space="space.100" alignBlock="baseline">
    <Box xcss={fixed}>
      <Tooltip content={ok ? (info ? 'Fine. This check can only warn, never block.' : 'Passes. This check would not stop an approval.') : warn ? 'A warning: shown to the validator, does not block approval.' : 'Fails. This check blocks approval until it is fixed.'}>
        <Lozenge appearance={ok ? (info ? 'default' : 'success') : warn ? 'moved' : 'removed'} isBold={!ok && !warn}>{ok ? (info ? 'OK' : 'Pass') : warn ? 'Warn' : 'Fail'}</Lozenge>
      </Tooltip>
    </Box>
    <Text>{label}</Text>
  </Inline>
);

const Section = ({ title, children }) => (
  <Stack space="space.075">
    <Text size="small" weight="bold" color="color.text.subtle">{title}</Text>
    {children}
  </Stack>
);

// What changed since the approval record, straight from Jira history and Confluence versions.
const Changes = ({ c }) => {
  if (!c || !c.hasBaseline) return null;
  const rows = [
    ...c.fieldChanges.map((x) => ({ at: x.at, text: `${x.field}: ${x.from} to ${x.to}`, by: x.by })),
    ...c.pageEdits.map((x) => ({ at: x.at, text: `${x.kind === 'evidence' ? 'Validation report' : 'Model documentation'} edited (version ${x.version})`, by: x.by })),
    ...c.findingsRaised.map((x) => ({ at: x.created, text: `${x.severity} finding raised: ${x.key}`, by: null })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return (
    <Box xcss={c.material ? tones.wait : tones.quiet}>
      <Stack space="space.075">
        <Inline space="space.100" alignBlock="center">
          <Text size="small" weight="bold">{`Since approval on ${day(c.baseline)}`}</Text>
          <Box xcss={fixed}>
            <Lozenge appearance={c.material ? 'moved' : 'success'} isBold={c.material}>{c.material ? 'Revalidate' : c.total ? 'Minor changes' : 'No changes'}</Lozenge>
          </Box>
        </Inline>
        {rows.length === 0 && <Text size="small">Nothing has changed on the record, its findings or its Confluence pages.</Text>}
        {rows.map((r, i) => (
          <Text key={`${r.at}-${i}`} size="small">{`${day(r.at)}  ${r.text}${r.by ? ` (${r.by})` : ''}`}</Text>
        ))}
      </Stack>
    </Box>
  );
};

const App = () => {
  const [data, setData] = useState(null);
  const [attesting, setAttesting] = useState(false);
  useEffect(() => {
    invoke('getIssueGate').then(setData);
  }, []);
  const [resetting, setResetting] = useState(false);
  const resetDemo = async () => {
    setResetting(true);
    await invoke('resetDemoModel');
    setData(await invoke('getIssueGate'));
    setResetting(false);
  };
  const [twoBusy, setTwoBusy] = useState(false);
  const [twoSaid, setTwoSaid] = useState(null);
  const twoPerson = async (action) => {
    setTwoBusy(true);
    const r = await invoke('twoPersonDemo', { action }).catch((e) => ({ ok: false, error: String(e.message || e) }));
    setTwoSaid(r.ok ? r.said : `Not done: ${r.error}`);
    setData(await invoke('getIssueGate'));
    setTwoBusy(false);
  };
  const attest = async () => {
    setAttesting(true);
    await invoke('attestAttempts');
    setData(await invoke('getIssueGate'));
    setAttesting(false);
  };
  if (!data) return <Inline space="space.100" alignBlock="center"><Spinner size="small" /><Text size="small" color="color.text.subtle">Checking the gate</Text></Inline>;
  const m = data.model;
  if (!m) return <Text color="color.text.subtle">This work item is not in the model inventory, or you do not have access to it.</Text>;
  const v = data.viewer || {};
  const open = m.findings.filter((f) => f.open);
  const approved = m.status === 'Approved';
  // The gate as it applies to the person looking (policy levels already applied by the backend).
  const g = (!approved && data.viewerGate) || m.gate;
  const lvl = (code) => (g.blockers.some((x) => x.code === code) ? 'block' : g.warnings.some((x) => x.code === code) ? 'warn' : null);
  const msg = (code) => (g.blockers.concat(g.warnings).find((x) => x.code === code) || {}).message;
  const cap = (t) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);
  const reasons = v.reasons || [];
  const you = v.isOwner
    ? 'You own this model, so you cannot approve it'
    : reasons.includes('APPROVER_WAS_OWNER')
      ? 'You owned this model earlier in this validation cycle, so you cannot approve it'
      : reasons.includes('OWNER_CHANGED_BY_APPROVER')
        ? 'You changed the Model Owner field in this validation cycle, so you cannot approve it'
        : reasons.includes('NOT_A_VALIDATOR')
          ? `You are not in the ${v.role} role, so you cannot approve`
          : reasons.includes('SHARED_TEAM')
            ? 'You are on the same team as the model owner, so you cannot approve it'
            : reasons.includes('OWNER_UNKNOWN')
              ? 'The model has no named owner, so your independence cannot be shown'
            : reasons.includes('TEAM_CONTEXT_UNAVAILABLE')
              ? 'Your team independence from the owner cannot be shown, so you cannot approve'
              : reasons.length
                ? 'You cannot approve this model (see the reasons below)'
                : 'You are an independent validator for this model';
  // One row per check the site policy has switched on. Fail = refuses the approval, Warn = shown only.
  const INDEPENDENCE = ['APPROVER_IS_OWNER', 'APPROVER_WAS_OWNER', 'OWNER_CHANGED_BY_APPROVER', 'NOT_A_VALIDATOR', 'SHARED_TEAM', 'TEAM_CONTEXT_UNAVAILABLE', 'UNKNOWN_APPROVER'];
  const evidenceCode = ['EVIDENCE_IS_DRAFT', 'MISSING_EVIDENCE'].find((c) => lvl(c));
  const rows = [
    { level: lvl('OPEN_HIGH_FINDINGS'), label: lvl('OPEN_HIGH_FINDINGS') ? `${m.openHighFindings} High-severity finding(s) open` : 'No open High-severity findings' },
    { level: evidenceCode ? lvl(evidenceCode) : null, label: evidenceCode === 'EVIDENCE_IS_DRAFT' ? 'Evidence is an agent draft, not a validation report' : evidenceCode ? 'No validation evidence attached' : 'Validation evidence attached' },
  ];
  if (!evidenceCode && m.reportScreen) rows.push({ level: lvl('INCOMPLETE_REPORT'), label: lvl('INCOMPLETE_REPORT') ? cap(msg('INCOMPLETE_REPORT')) : `Validation report has the ${m.reportScreen.elements ? m.reportScreen.elements.length : 0} required section(s)` });
  if (!evidenceCode && m.reportResults && m.reportResults.checked) {
    const k = m.reportResults.facts || {};
    rows.push({ level: lvl('REPORT_RESULTS'), label: lvl('REPORT_RESULTS') ? cap(msg('REPORT_RESULTS')) : `Key results hold up: ${k.metric}, threshold ${typeof k.threshold === 'string' ? k.threshold : 'stated'}, ${k.sample} observations, back-test ${k.period}` });
  }
  if (!approved) rows.push({ level: v.canApprove ? null : 'block', label: you });
  if (m.isAi) {
    const cls = lvl('AI_PROHIBITED') ? 'AI_PROHIBITED' : lvl('AI_RISK_UNCLASSIFIED') ? 'AI_RISK_UNCLASSIFIED' : null;
    rows.push({ level: cls ? lvl(cls) : null, label: cls === 'AI_PROHIBITED' ? 'AI risk class: prohibited practice' : m.aiRiskClass ? `AI risk class: ${m.aiRiskClass}` : 'AI risk class not set' });
    if (m.aiRiskClass === 'High-risk') {
      rows.push({ level: lvl('AI_MISSING_IMPACT_ASSESSMENT'), label: m.aiImpactAssessmentUrl ? 'AI impact assessment linked' : 'No AI impact assessment linked' });
      rows.push({ level: lvl('AI_MISSING_TECH_DOC'), label: m.documentationUrl ? 'Technical documentation linked' : 'No technical documentation linked' });
    }
  }
  // Checks an admin has raised to "block" that have no fixed row above.
  // Every other blocker gets its own row, so the panel never counts fewer blocking checks than the validator enforces.
  const shownCodes = ['OPEN_HIGH_FINDINGS', 'EVIDENCE_IS_DRAFT', 'MISSING_EVIDENCE', 'INCOMPLETE_REPORT', 'REPORT_RESULTS', 'AI_PROHIBITED', 'AI_RISK_UNCLASSIFIED', 'AI_MISSING_IMPACT_ASSESSMENT', 'AI_MISSING_TECH_DOC', ...INDEPENDENCE, 'OWNER_UNKNOWN', 'TEAM_CONTEXT_UNAVAILABLE'];
  for (const b of g.blockers.filter((x) => !shownCodes.includes(x.code))) rows.push({ level: 'block', label: cap(b.message) });
  const blocking = rows.filter((r) => r.level !== 'warn');
  const passed = blocking.filter((r) => !r.level).length;
  const gateOk = !rows.some((r) => r.level === 'block' && r.label !== you);
  // The headline never says "Ready to approve" while any Fail row is shown to this viewer.
  const ready = gateOk && v.canApprove;
  const headline = approved ? 'Approved' : !gateOk ? 'Not ready to approve yet' : ready ? 'Ready to approve' : 'Ready, for an independent validator';
  const status = approved ? ['success', 'APPROVED'] : !gateOk ? ['removed', 'BLOCKED'] : ready ? ['success', 'READY'] : ['moved', 'NEEDS ANOTHER VALIDATOR'];
  const tone = approved || ready ? 'good' : !gateOk ? 'bad' : 'wait';
  const a = m.approval;
  const t = data.teamContext;
  const teamLook = { independent: ['success', 'Independent'], shared: [lvl('SHARED_TEAM') === 'block' ? 'removed' : 'moved', 'Shared team'], 'no-teams': ['default', 'No team on record'], unknown: ['default', 'Not available'], 'no-owner': ['default', 'Nothing to compare'] };
  const otherWarnings = g.warnings.filter((w) => !['STALE_EVIDENCE', 'MISSING_DOCUMENTATION', 'OPEN_HIGH_FINDINGS', 'MISSING_EVIDENCE', 'INCOMPLETE_REPORT', 'REPORT_RESULTS', 'SHARED_TEAM', 'AI_RISK_UNCLASSIFIED', 'AI_PROHIBITED', 'AI_MISSING_IMPACT_ASSESSMENT', 'AI_MISSING_TECH_DOC'].includes(w.code) && !INDEPENDENCE.includes(w.code));
  return (
    <Stack space="space.200">
      <Box xcss={tones[tone]}>
        <Stack space="space.075">
          <Inline space="space.100" alignBlock="center">
            <Lozenge appearance={status[0]} isBold>{status[1]}</Lozenge>
            <Heading size="small">{headline}</Heading>
          </Inline>
          <Text>{approved ? 'This model is approved; the record below says who approved it and what the gate checked.' : !gateOk ? blockedSentence(rows, you) : ready ? 'You can approve this model: every blocking check passes and you are independent of its owner.' : 'The model passes the gate, but you cannot approve it: it needs an independent validator.'}</Text>
          <Text size="small" color="color.text.subtle">{`${m.tier}  ·  ${m.status}  ·  ${passed} of ${blocking.length} blocking checks pass`}</Text>
          <ProgressBar value={passed / Math.max(1, blocking.length)} appearance={passed === blocking.length ? 'success' : 'default'} ariaLabel="Blocking checks passed" />
        </Stack>
      </Box>

      {a && (
        <Section title={approved ? 'APPROVAL RECORD' : 'PREVIOUS APPROVAL (BEFORE THIS REVALIDATION)'}>
          {a.approvedBy?.accountId && <User accountId={a.approvedBy.accountId} />}
          <Text size="small">{`Approved on ${day(a.at)}. Evidence was ${a.evidenceAgeDays ?? '?'} days old (limit ${a.evidenceMaxAgeDays ?? '?'}).`}</Text>
          <Text size="small">{`Independent validator: ${a.independence?.inValidatorsRole && !a.independence?.isModelOwner ? 'yes' : 'no'}. Open findings accepted: ${(a.openFindingsAtApproval || []).map((f) => `${f.key} (${f.severity})`).join(', ') || 'none'}.`}</Text>
          {a.teams && a.teams.status === 'independent' && <Text size="small">{`Teams at that approval (Teamwork Graph, as they were then): no shared team (approver in ${a.teams.approver.length}, owner in ${a.teams.owner.length}).`}</Text>}
          {a.priorAttempts && a.priorAttempts.total > 0 && <Text size="small">{`Before this approval: ${a.priorAttempts.text}.`}</Text>}
          {a.teams && a.teams.status === 'shared' && <Text size="small">{`Teams at that approval: approver and owner both in ${a.teams.shared.join(', ')}.`}</Text>}
        </Section>
      )}
      {approved && (m.labels || []).includes('judge-demo') && (
        <Inline space="space.100" alignBlock="center">
          <Button onClick={resetDemo} isDisabled={resetting}>{resetting ? 'Resetting' : 'Reset this demo model'}</Button>
          <Text size="small" color="color.text.subtle">Demo model only: puts it back In Validation so the next reviewer can approve it. It also resets itself within an hour.</Text>
        </Inline>
      )}
      {(m.labels || []).includes('two-person-demo') && data.viewerIsAdmin && !approved && (
        <Section title="DEMO MODE: TRY THE TWO-PERSON RULE WITH ONE ACCOUNT">
          <Lozenge appearance="new" isBold>Demo mode</Lozenge>
          <Text size="small">{v.isOwner ? 'You are playing the developer: you own this model. Press Approve and the gate refuses you (the approver is the model owner).' : (v.reasons || []).includes('APPROVER_WAS_OWNER') ? 'The stand-in owns it again, but you owned it earlier in this validation cycle, so the gate still refuses you. Start a new cycle to be independent again.' : "This demo model's developer is played by the app's own account, a labelled stand-in, because a new site has only you. Take the developer's place to see the gate refuse you."}</Text>
          <Inline space="space.100" alignBlock="center">
            {!v.isOwner && !(v.reasons || []).includes('APPROVER_WAS_OWNER') && <Button onClick={() => twoPerson('take')} isDisabled={twoBusy}>Make me the developer (owner)</Button>}
            {v.isOwner && <Button onClick={() => twoPerson('giveBack')} isDisabled={twoBusy}>Hand it back to the stand-in</Button>}
            {(v.isOwner || (v.reasons || []).includes('APPROVER_WAS_OWNER')) && <Button onClick={() => twoPerson('newCycle')} isDisabled={twoBusy}>Start a new validation cycle</Button>}
            {twoBusy && <Spinner size="small" />}
          </Inline>
          {twoSaid && <Text size="small" color="color.text.subtle">{twoSaid}</Text>}
          <Text size="small" color="color.text.subtlest">Each button is an ordinary Jira edit or workflow transition, kept in this work item's history; the refusals come from the deployed approval gate.</Text>
        </Section>
      )}
      <Changes c={data.changes} />

      <Section title="GATE CHECKS">
        {rows.map((r) => (
          <Check key={r.label} ok={!r.level} warn={r.level === 'warn'} label={r.label} />
        ))}
      </Section>

      {!approved && t && (
        <Section title="TEAM CONTEXT  ·  TEAMWORK GRAPH">
          <Inline space="space.100" alignBlock="baseline">
            <Box xcss={fixed}>
              <Lozenge appearance={(teamLook[t.status] || teamLook.unknown)[0]} isBold={t.status === 'shared' && lvl('SHARED_TEAM') === 'block'}>{(teamLook[t.status] || teamLook.unknown)[1]}</Lozenge>
            </Box>
            <Text size="small">{t.text}</Text>
          </Inline>
          {t.status === 'shared' && <Text size="small" color="color.text.subtle">{lvl('SHARED_TEAM') === 'block' ? 'The gate policy refuses an approval from the owner\'s own team.' : 'The site policy treats this as a warning. An admin can make it a refusal.'}</Text>}
        </Section>
      )}

      {!approved && data.explain && data.explain.decision === 'blocked' && (
        <Section title="WHY, AND WHERE TO CHECK">
          <Text size="small">{data.explain.plainEnglish}</Text>
          {data.explain.sources.filter((src) => src.url).map((src) => (
            <Text key={src.label} size="small"><Link href={src.url} openNewTab>{src.label}</Link></Text>
          ))}
        </Section>
      )}

      <Section title="OTHER CHECKS (WARN, NEVER BLOCK)">
        {m.evidenceUrl && !m.evidenceIsDraft && lvl('STALE_EVIDENCE') !== 'block' && (
          <Check
            info
            ok={!lvl('STALE_EVIDENCE')}
            warn
            label={m.flags.staleEvidence ? `Evidence stale: validated ${m.evidenceAgeDays ?? '?'} days ago (max ${m.evidenceMaxAgeDays})` : `Evidence fresh: validated ${m.evidenceAgeDays} days ago (max ${m.evidenceMaxAgeDays})`}
          />
        )}
        {lvl('MISSING_DOCUMENTATION') !== 'block' && !(m.isAi && m.aiRiskClass === 'High-risk') && <Check info ok={!!m.documentationUrl} warn label={m.documentationUrl ? 'Model documentation linked' : 'No model documentation linked'} />}
        <Check info ok={!m.flags.overdue} warn label={m.flags.overdue ? `Validation ${m.daysOverdue} days overdue` : m.historicalReplay ? 'Historical public-record replay: no current validation date' : m.validationDue ? `Validation due ${m.validationDue}` : 'No validation date scheduled'} />
        {otherWarnings.map((w) => (
          <Check key={w.code} ok={false} warn label={cap(w.message)} />
        ))}
      </Section>

      {m.attempts && m.attempts.entries && m.attempts.entries.length > 0 && (
        <Section title={`ATTEMPT LOG  ·  ${m.attempts.total || m.attempts.entries.length} RECORDED`}>
          {data.attemptChain && (
            <Inline space="space.100" alignBlock="center">
              <Box xcss={fixed}>
                <Lozenge appearance={data.attemptChain.status === 'verified' ? 'success' : data.attemptChain.status === 'broken' ? 'removed' : 'default'} isBold={data.attemptChain.status === 'broken'}>
                  {data.attemptChain.status === 'verified' ? 'Chain verified ✓' : data.attemptChain.status === 'broken' ? 'Chain broken ✗' : 'Not signed'}
                </Lozenge>
              </Box>
              <Text size="small" color="color.text.subtle">
                {data.attemptChain.status === 'verified'
                  ? data.attemptChain.legacy
                    ? `${data.attemptChain.signed} signed entries, each linked to the one before; ${data.attemptChain.legacy} older entr${data.attemptChain.legacy === 1 ? 'y predates' : 'ies predate'} signing.`
                    : `All ${data.attemptChain.signed + (data.attemptChain.attested || 0)} entries covered: ${data.attemptChain.signed} signed and linked${data.attemptChain.attested ? `, ${data.attemptChain.attested} earlier one${data.attemptChain.attested === 1 ? '' : 's'} attested by ${data.attemptChain.attestedBy} on ${String(data.attemptChain.attestedAt).slice(0, 10)}` : ''}.`
                  : data.attemptChain.status === 'broken'
                    ? `This log was changed outside the app: ${data.attemptChain.reason}.`
                    : `Not verifiable: ${data.attemptChain.reason}.`}
              </Text>
            </Inline>
          )}
          {data.attemptChain && data.attemptChain.status === 'verified' && data.attemptChain.legacy > 0 && data.viewerIsAdmin && (
            <Button appearance="subtle" onClick={attest} isDisabled={attesting}>{attesting ? 'Attesting' : `Attest the ${data.attemptChain.legacy} earlier entr${data.attemptChain.legacy === 1 ? 'y' : 'ies'}`}</Button>
          )}
          {m.attempts.entries.slice(0, 5).map((e) => (
            <Stack key={`${e.at}-${e.surface}`} space="space.025">
              <Inline space="space.100" alignBlock="center">
                <Box xcss={fixed}>
                  <Lozenge appearance={e.outcome === 'refused' ? 'removed' : e.outcome === 'approved' ? 'success' : e.outcome === 'attested' ? 'default' : 'inprogress'}>{e.outcome === 'refused' ? 'Refused' : e.outcome === 'approved' ? 'Approved' : e.outcome === 'attested' ? 'Attested' : 'Requested'}</Lozenge>
                </Box>
                <Text size="small" weight="medium">{`${(e.by && e.by.displayName) || 'Unknown'} via ${surfaceLabel[e.surface] || e.surface}`}</Text>
              </Inline>
              <Text size="small" color="color.text.subtle">{`${String(e.at).slice(0, 16).replace('T', ' ')} UTC${e.why ? `  ·  ${e.why}` : ''}`}</Text>
            </Stack>
          ))}
          <Text size="small" color="color.text.subtlest">Every approval attempt is kept here, refused ones included.</Text>
        </Section>
      )}

      {open.length > 0 && (
        <Section title="OPEN FINDINGS">
          {open.map((f) => (
            <Stack key={f.key} space="space.025">
              <Inline space="space.100" alignBlock="center">
                <Box xcss={fixed}>
                  <Lozenge appearance={sevLook[f.severity]}>{f.severity}</Lozenge>
                </Box>
                <Box xcss={fixed}>
                  <Link href={`/browse/${f.key}`} openNewTab>{f.key}</Link>
                </Box>
              </Inline>
              <Text size="small">{f.summary}</Text>
            </Stack>
          ))}
        </Section>
      )}
      <Text size="small" color="color.text.subtlest">The Approve transition enforces every Fail row. Same policy as the dashboard, the Rovo agent and the MCP tools.</Text>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
