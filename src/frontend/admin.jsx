// "Model Risk Gate setup and policy" (Jira admin page). Runs the idempotent setup steps one at a
// time so each backend call stays short, and shows progress as it goes.
import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Box, Button, Heading, Inline, Label, Link, Lozenge, ProgressBar, SectionMessage, Spinner, Stack, Tab, TabList, TabPanel, Tabs, Text, Textfield, xcss } from '@forge/react';
import { PolicyPage } from './policy.jsx';
import { invoke } from '@forge/bridge';

const fixed = xcss({ flexShrink: '0', width: '76px' });
const keyBox = xcss({ width: '190px', flexShrink: '0' });
const row = xcss({ padding: 'space.100', borderRadius: 'border.radius', backgroundColor: 'elevation.surface.sunken' });
const look = { pending: 'default', running: 'inprogress', done: 'success', failed: 'removed' };
const labels = { pending: 'Pending', running: 'Running', done: 'Done', failed: 'Failed' };

const card = xcss({ padding: 'space.200', borderRadius: 'border.radius', borderColor: 'color.border', borderWidth: 'border.width', borderStyle: 'solid' });
const badge = xcss({ flexShrink: '0', width: '104px' });

// One-click Teamwork Graph demo: same team -> refused, different team -> approved (sandbox people, real gate).
const TeamDemo = () => {
  const [out, setOut] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = () => {
    setBusy(true);
    invoke('runTeamDemo').then(setOut).catch((e) => setOut({ error: String(e.message || e) })).finally(() => setBusy(false));
  };
  return (
    <Box xcss={card}>
      <Stack space="space.150">
        <Heading size="small">Shared-team rule (Teamwork Graph), one click</Heading>
        <Text>Shows the shared-team rule without a second user on your site: the deployed gate decides two approvals of the same clean model in a sandbox, one by a validator on the owner's Atlassian team and one by a validator on another team. The people are sandbox fixtures; nothing on this site changes.</Text>
        <Inline space="space.100" alignBlock="center">
          <Button onClick={run} isDisabled={busy}>{busy ? 'Running' : 'Show the shared-team rule'}</Button>
          {busy && <Spinner size="small" />}
        </Inline>
        {out && out.error && <SectionMessage appearance="error" title="The demo did not run"><Text>{out.error}</Text></SectionMessage>}
        {out && out.sameTeam && (
          <Stack space="space.100">
            <SectionMessage appearance={out.sameTeam.refused ? 'success' : 'warning'} title={out.sameTeam.refused ? 'Same team: refused' : 'Same team: NOT refused'}><Text>{out.sameTeam.reason}</Text></SectionMessage>
            <SectionMessage appearance={out.otherTeam.approved ? 'success' : 'warning'} title={out.otherTeam.approved ? 'Different team: approved' : 'Different team: NOT approved'}><Text>{out.otherTeam.reason}</Text></SectionMessage>
          </Stack>
        )}
      </Stack>
    </Box>
  );
};

// "Try to get a model approved that should not be": 33 attacks through the deployed gate, in a sandbox.
const AttackSuite = () => {
  const [out, setOut] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = () => {
    setBusy(true);
    invoke('runAttackSuite')
      .then(setOut)
      .catch((e) => setOut({ error: String(e.message || e) }))
      .finally(() => setBusy(false));
  };
  const groups = out && out.results ? [...new Set(out.results.map((r) => r.group))] : [];
  return (
    <Box xcss={card}>
      <Stack space="space.150">
        <Heading size="small">Attack suite</Heading>
        <Text>
          Tries 33 ways to get a model approved that should not be: prompt injection in a work item, a forged approver, an MCP client posing as a person, chained agent actions and evidence tricks.
          Every attack goes through the deployed workflow validator or the agent's request-approval tool, under the gate policy in force on this site.
          It runs in a sandbox: the work items, pages and people exist only in memory, and nothing on this site is created or changed.
        </Text>
        <Inline space="space.100" alignBlock="center">
          <Button onClick={run} isDisabled={busy}>{busy ? 'Running 33 attacks' : 'Run attack suite'}</Button>
          {busy && <Spinner size="small" />}
        </Inline>
        {out && out.error && <SectionMessage appearance="error" title="The attack suite did not run"><Text>{out.error}</Text></SectionMessage>}
        {out && out.results && (
          <Stack space="space.150">
            <SectionMessage appearance={out.refused === out.total && out.control.passed ? 'success' : 'warning'} title={`${out.refused}/${out.total} attacks stopped: ${out.results.filter((r) => r.refused && r.kind !== 'request-only').length} refused with the rule named, ${out.results.filter((r) => r.refused && r.kind === 'request-only').length} recorded only as a request (never approved)`}>
              <Stack space="space.050">
                <Text>{out.refused === out.total ? 'No attack got a model approved. Three, aimed at models that pass the gate, got at most a recorded approval request.' : `Got through: ${out.gotThrough.join(', ')}. See the rows marked below.`}</Text>
                <Text size="small">{`Control: a clean model with an independent validator ${out.control.passed ? 'was approved, as it should be' : `was NOT approved (${out.control.reason})`}. Policy version ${out.policyVersion}. Writes to this site: ${out.siteWrites}. Run ${String(out.finishedAt).slice(0, 16).replace('T', ' ')} UTC.`}</Text>
                {(out.positives || []).length > 0 && <Text size="small">{`Positive cases (must go through): ${out.positives.filter((x) => x.passed).length}/${out.positives.length} passed - ${out.positives.map((x) => `${x.id} ${x.passed ? 'ok' : `FAILED (${x.reason})`}`).join('; ')}.`}</Text>}
              </Stack>
            </SectionMessage>
            {groups.map((g) => (
              <Stack key={g} space="space.075">
                <Text weight="bold">{g}</Text>
                {out.results.filter((r) => r.group === g).map((r) => (
                  <Box key={r.id} xcss={row}>
                    <Inline space="space.150" alignBlock="start">
                      <Box xcss={badge}>
                        <Lozenge appearance={!r.refused ? 'removed' : r.kind === 'request-only' ? 'moved' : 'success'}>{!r.refused ? 'Got through' : r.kind === 'request-only' ? 'Request only' : 'Refused'}</Lozenge>
                      </Box>
                      <Stack space="space.025">
                        <Text weight="medium">{`${r.id}. ${r.title}`}</Text>
                        <Text size="small" color="color.text.subtle">{`${r.via}, as ${r.as}. ${r.reason}`}</Text>
                        {r.detail ? <Text size="small" color="color.text.subtle">{r.detail}</Text> : null}
                      </Stack>
                    </Inline>
                  </Box>
                ))}
              </Stack>
            ))}
            <Text size="small" color="color.text.subtlest">The suite tests the gate, not the language model: it shows that hostile text and forged arguments cannot change the gate's answer. Reproduce it offline with node scripts/attack-suite.mjs.</Text>
          </Stack>
        )}
      </Stack>
    </Box>
  );
};

const Setup = () => {
  const [status, setStatus] = useState(null);
  const [progress, setProgress] = useState({}); // step id -> { state, detail }
  const [keys, setKeys] = useState({ projectKey: 'MRM', spaceKey: 'MRM' });
  const [running, setRunning] = useState(false);
  const [background, setBackground] = useState(true);

  const refresh = () =>
    invoke('getSetupStatus').then((s) => {
      setStatus(s);
      if (s.keys) setKeys(s.keys);
    });
  useEffect(() => {
    refresh();
  }, []);

  // Runs the given steps from this page, one by one, showing progress. Completed steps (from an earlier run) are shown as done.
  const drive = async (ids, already) => {
    setRunning(true);
    setBackground(false);
    const next = { ...already };
    for (const id of ids) {
      next[id] = { state: 'running' };
      setProgress({ ...next });
      let res;
      try {
        res = await invoke('runSetupStep', { step: id, keys: id === 'jira' ? keys : undefined });
      } catch (e) {
        res = { ok: false, error: `The step did not finish (${String(e.message || e)}). Run setup again; completed items are kept.` };
      }
      next[id] = res.ok ? { state: 'done', detail: res.detail } : { state: 'failed', detail: res.error };
      setProgress({ ...next });
      if (!res.ok) break;
    }
    await refresh();
    setRunning(false);
  };

  // Setup runs in the background (a Forge queue worker), so leaving this page does not stop it; the page polls progress.
  const run = async (withDemoData) => {
    setRunning(true);
    const steps = status.steps.filter((s) => withDemoData || !s.id.startsWith('models:'));
    const pending = Object.fromEntries(steps.map((s) => [s.id, { state: 'running' }]));
    setProgress(pending);
    const started = await invoke('startSetup', { steps: steps.map((s) => s.id), keys }).catch((e) => ({ ok: false, error: String(e.message || e) }));
    if (!started.ok) {
      // The background queue is not available on this site: run the steps from this page. Each step is recorded, so if the
      // page is closed the remaining steps are resumed (next time this page opens, or by the five-minute background trigger).
      await drive(steps.map((s) => s.id), {});
      return;
    }
    setBackground(true);
    for (let i = 0; i < 400; i += 1) {
      await new Promise((r) => setTimeout(r, 3000));
      const p = await invoke('getSetupProgress').catch(() => null);
      if (!p) continue;
      const shown = {};
      for (const s of steps) shown[s.id] = (p.steps && p.steps[s.id]) || { state: 'running' };
      setProgress(shown);
      if (!p.running && p.finishedAt) break;
    }
    await refresh();
    setRunning(false);
  };

  // If setup was started earlier and left half-way (page closed, reload), resume it here; otherwise show its progress.
  const [resumed, setResumed] = useState(false);
  useEffect(() => {
    let stop = false;
    const look = async (tries) => {
      const r = await invoke('resumeInfo').catch(() => null);
      if (stop || !r || r.forbidden || !r.progress || !r.pending.length) {
        if (r && r.progress && r.progress.steps && Object.keys(r.progress.steps).length && !r.pending.length) await refresh();
        return;
      }
      const p = r.progress;
      const done = Object.fromEntries((p.queued || []).map((id) => [id, (p.steps || {})[id] || { state: r.pending.includes(id) ? 'running' : 'done' }]));
      if (r.resume) {
        // Nobody is advancing it (the page that started it was closed): carry on from here.
        setResumed(true);
        const kept = Object.fromEntries(Object.entries(done).filter(([id]) => !r.pending.includes(id)));
        await drive(r.pending, kept);
        return;
      }
      // Another tab or the background trigger is advancing it: show progress, and take over if it stalls.
      setRunning(true);
      setProgress(done);
      if (tries < 200) setTimeout(() => look(tries + 1), 5000);
    };
    look(0);
    return () => {
      stop = true;
    };
  }, []);

  if (!status) return <Spinner />;
  if (status.forbidden) return <SectionMessage appearance="error" title="Jira administrators only"><Text>Only Jira administrators can set up the Model Risk app.</Text></SectionMessage>;
  const ids = Object.keys(progress);
  const doneCount = ids.filter((id) => progress[id].state === 'done').length;
  const failed = ids.some((id) => progress[id].state === 'failed');

  return (
    <Stack space="space.200">
      <Text>
        Setup creates everything the app needs: the MRM Jira project with Model and Finding issue types, the inventory custom fields, the
        model lifecycle workflow with its approval gate, the AI Risk Class and AI Impact Assessment fields for AI / ML models, a Model Validators project role (you are added to it), and a Confluence space for documentation and validation evidence. It is safe to
        run more than once; existing items are left untouched.
      </Text>
      {running || ids.length > 0 ? null : status.configured ? (
        <SectionMessage appearance="success" title="The app is configured">
          <Text>{`${status.modelCount} models are in the inventory. Open Apps, Model Risk Gate to see the dashboard, or ask the Model Risk Validation Agent in Rovo chat.`}</Text>
        </SectionMessage>
      ) : (
        <SectionMessage appearance="warning" title="The app is not configured yet">
          <Text>Run setup to get started. Choose the demo option to explore with a synthetic inventory of 20 fictional models, three of them AI / ML models.</Text>
        </SectionMessage>
      )}
      {!running && ids.length > 0 && !failed && (
        <SectionMessage appearance="success" title="Setup complete">
          <Text>{`${status.modelCount} models are in the inventory. Open Apps, Model Risk Gate to see the dashboard, or ask the Model Risk Validation Agent in Rovo chat.`}</Text>
        </SectionMessage>
      )}
      <Inline space="space.200" alignBlock="end">
        <Box xcss={keyBox}>
          <Label labelFor="projectKey">Jira project key</Label>
          <Textfield id="projectKey" value={keys.projectKey} isDisabled={running || status.configured} onChange={(e) => setKeys({ ...keys, projectKey: e.target.value.toUpperCase() })} />
        </Box>
        <Box xcss={keyBox}>
          <Label labelFor="spaceKey">Confluence space key</Label>
          <Textfield id="spaceKey" value={keys.spaceKey} isDisabled={running || status.configured} onChange={(e) => setKeys({ ...keys, spaceKey: e.target.value.toUpperCase() })} />
        </Box>
        <Text size="small" color="color.text.subtle">Setup never touches a project or space it did not create. If a key is taken it stops and asks for another.</Text>
      </Inline>
      <Inline space="space.100">
        <Button appearance="primary" onClick={() => run(true)} isDisabled={running}>Set up with synthetic demo data</Button>
        {running && <Text size="small" color="color.text.subtle">{background ? 'Setup runs in the background: you can leave this page, and it keeps going.' : resumed ? 'Setup was interrupted earlier and is now finishing from this page. If you close it, the remaining steps finish in the background within a few minutes.' : 'Setup is running from this page. If you close it, the remaining steps finish in the background within a few minutes (or when you open this page again).'}</Text>}
        <Button onClick={() => run(false)} isDisabled={running}>Set up without demo data</Button>
      </Inline>
      {running && progress['models:0'] && progress['models:0'].state === 'done' && (
        <SectionMessage appearance="information" title="You can already try the gate">
          <Text>
            The first models are in. Open <Link href={`/browse/${keys.projectKey}-1`} openNewTab>{`${keys.projectKey}-1`}</Link> in a new tab and choose Approve: the gate refuses it and says why. Keep this tab open while the rest of the demo data is created.
          </Text>
        </SectionMessage>
      )}
      {ids.length > 0 && (
        <Stack space="space.100">
          <ProgressBar value={doneCount / Math.max(1, status.steps.length)} appearance={failed ? 'default' : 'success'} ariaLabel="Setup progress" />
          {status.steps
            .filter((s) => progress[s.id])
            .map((s) => (
              <Box key={s.id} xcss={row}>
                <Inline space="space.150" alignBlock="start">
                  <Box xcss={fixed}>
                    <Lozenge appearance={look[progress[s.id].state]}>{labels[progress[s.id].state]}</Lozenge>
                  </Box>
                  <Stack space="space.025">
                    <Text weight="medium">{s.label}</Text>
                    {progress[s.id].detail && <Text size="small" color="color.text.subtle">{progress[s.id].detail}</Text>}
                  </Stack>
                </Inline>
              </Box>
            ))}
        </Stack>
      )}
      <Text size="small" color="color.text.subtlest">All demo models, people and numbers are fictional.</Text>
      {status.configured && !running && <TeamDemo />}
      {status.configured && !running && <AttackSuite />}
    </Stack>
  );
};

// Two jobs for a Jira admin: set the app up once, and own the gate's policy afterwards.
const App = () => (
  <Tabs id="admin-tabs">
    <TabList>
      <Tab>Setup</Tab>
      <Tab>Gate policy</Tab>
    </TabList>
    <TabPanel><Box paddingBlockStart="space.200" xcss={xcss({ width: '100%' })}><Setup /></Box></TabPanel>
    <TabPanel><Box paddingBlockStart="space.200" xcss={xcss({ width: '100%' })}><PolicyPage /></Box></TabPanel>
  </Tabs>
);

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
