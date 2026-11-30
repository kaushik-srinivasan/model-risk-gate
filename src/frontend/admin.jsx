// "Model Risk Gate setup and policy" (Jira admin page). Runs the idempotent setup steps one at a
// time so each backend call stays short, and shows progress as it goes.
import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Box, Button, Inline, Label, Link, Lozenge, ProgressBar, SectionMessage, Spinner, Stack, Tab, TabList, TabPanel, Tabs, Text, Textfield, xcss } from '@forge/react';
import { PolicyPage } from './policy.jsx';
import { invoke } from '@forge/bridge';

const fixed = xcss({ flexShrink: '0', width: '76px' });
const keyBox = xcss({ width: '190px', flexShrink: '0' });
const row = xcss({ padding: 'space.100', borderRadius: 'border.radius', backgroundColor: 'elevation.surface.sunken' });
const look = { pending: 'default', running: 'inprogress', done: 'success', failed: 'removed' };
const labels = { pending: 'Pending', running: 'Running', done: 'Done', failed: 'Failed' };

const Setup = () => {
  const [status, setStatus] = useState(null);
  const [progress, setProgress] = useState({}); // step id -> { state, detail }
  const [keys, setKeys] = useState({ projectKey: 'MRM', spaceKey: 'MRM' });
  const [running, setRunning] = useState(false);

  const refresh = () =>
    invoke('getSetupStatus').then((s) => {
      setStatus(s);
      if (s.keys) setKeys(s.keys);
    });
  useEffect(() => {
    refresh();
  }, []);

  const run = async (withDemoData) => {
    setRunning(true);
    const steps = status.steps.filter((s) => withDemoData || !s.id.startsWith('models:'));
    const next = {};
    for (const step of steps) {
      next[step.id] = { state: 'running' };
      setProgress({ ...next });
      let res;
      try {
        res = await invoke('runSetupStep', { step: step.id, keys: step.id === 'jira' ? keys : undefined });
      } catch (e) {
        res = { ok: false, error: `The step did not finish (${String(e.message || e)}). Run setup again; completed items are kept.` };
      }
      next[step.id] = res.ok ? { state: 'done', detail: res.detail } : { state: 'failed', detail: res.error };
      setProgress({ ...next });
      if (!res.ok) break;
    }
    await refresh();
    setRunning(false);
  };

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
