// "Gate policy" tab of the Jira admin page. The gate's rules as data: which checks refuse an
// approval, which only warn, how old evidence may be per tier, and how strict independence is.
// A change can be previewed against the models in validation before it is saved, and every
// saved change is logged with who, when and what.
import React, { useEffect, useState } from 'react';
import { Box, Button, Checkbox, DynamicTable, Heading, Inline, Label, Lozenge, SectionMessage, Select, Spinner, Stack, Tab, TabList, TabPanel, Tabs, Text, Textfield, xcss } from '@forge/react';
import { invoke } from '@forge/bridge';

const card = xcss({ padding: 'space.200', borderRadius: 'border.radius', backgroundColor: 'elevation.surface.raised', boxShadow: 'elevation.shadow.raised' });
const ruleRow = xcss({ padding: 'space.100', borderRadius: 'border.radius', backgroundColor: 'elevation.surface.sunken', width: '100%' });
const grow = xcss({ width: '68%' });
const selectBox = xcss({ width: '250px', flexShrink: '0' });
const tierBox = xcss({ width: '60px', flexShrink: '0' });
const ageBox = xcss({ width: '150px', flexShrink: '0' });
const fixed = xcss({ flexShrink: '0' });
const levelLook = { 'block-strict': 'removed', block: 'removed', 'block-tier1': 'removed', warn: 'moved', off: 'default' };

export const PolicyPage = () => {
  const [data, setData] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState('');
  const [preview, setPreview] = useState(null);
  const [message, setMessage] = useState(null);

  const load = () =>
    invoke('getPolicy').then((d) => {
      setData(d);
      if (d.policy) setDraft({ rules: { ...d.policy.rules }, evidenceMaxAgeDays: { ...d.policy.evidenceMaxAgeDays }, requiredReportElements: Object.fromEntries(Object.entries(d.policy.requiredReportElements || {}).map(([t, ids]) => [t, [...ids]])) });
    });
  useEffect(() => {
    load();
  }, []);

  if (!data) return <Spinner />;
  if (!data.forbidden && !draft) return <Spinner />;
  if (data.forbidden) return <SectionMessage appearance="error" title="Jira administrators only"><Text>Only Jira administrators can view or change the gate policy.</Text></SectionMessage>;

  const saved = data.policy;
  const elementsOf = (p, t) => (p.requiredReportElements && p.requiredReportElements[t]) || [];
  const dirty = data.rules.some((r) => draft.rules[r.code] !== saved.rules[r.code]) || data.tiers.some((t) => String(draft.evidenceMaxAgeDays[t]) !== String(saved.evidenceMaxAgeDays[t])) || data.tiers.some((t) => elementsOf(draft, t).join() !== elementsOf(saved, t).join());
  const payload = () => ({ rules: draft.rules, requiredReportElements: draft.requiredReportElements, evidenceMaxAgeDays: Object.fromEntries(data.tiers.map((t) => [t, draft.evidenceMaxAgeDays[t] === '' ? '' : Number(draft.evidenceMaxAgeDays[t])])) });
  const setRule = (code, value) => {
    setDraft({ ...draft, rules: { ...draft.rules, [code]: value } });
    setPreview(null);
    setMessage(null);
  };
  const toggleElement = (tier, id) => {
    const have = elementsOf(draft, tier);
    const next = (data.reportElements || []).map((e) => e.id).filter((x) => (x === id ? !have.includes(x) : have.includes(x)));
    setDraft({ ...draft, requiredReportElements: { ...draft.requiredReportElements, [tier]: next } });
    setPreview(null);
    setMessage(null);
  };
  const setAge = (tier, value) => {
    setDraft({ ...draft, evidenceMaxAgeDays: { ...draft.evidenceMaxAgeDays, [tier]: value.replace(/[^0-9]/g, '') } });
    setPreview(null);
    setMessage(null);
  };
  const run = async (what) => {
    setBusy(what);
    setMessage(null);
    try {
      if (what === 'preview') {
        const res = await invoke('previewPolicy', { policy: payload() });
        if (res.problems || res.error) setMessage({ appearance: 'error', title: 'The policy cannot be previewed', lines: res.problems || [res.error] });
        else setPreview(res);
      } else {
        const res = await invoke('savePolicy', what === 'reset' ? { reset: true, policy: payload() } : { policy: payload() });
        if (!res.ok) setMessage({ appearance: 'error', title: 'The policy was not saved', lines: res.problems || [res.error] });
        else {
          setMessage(res.unchanged ? { appearance: 'information', title: 'Nothing to save', lines: ['The policy is unchanged.'] } : { appearance: 'success', title: `Policy version ${res.policy.version} is now enforced`, lines: ['The workflow validator, the dashboard, the work item panel, the Rovo agent and the MCP tools all use it from now on.'] });
          setPreview(null);
          await load();
        }
      }
    } catch (e) {
      setMessage({ appearance: 'error', title: 'Something went wrong', lines: [String(e.message || e)] });
    }
    setBusy('');
  };

  const groups = [...new Set(data.rules.map((r) => r.group))];
  const mappingRows = data.table.map((r) => ({
    key: r.code,
    cells: [
      { key: 'rule', content: <Text size="small" weight="medium">{r.rule}</Text> },
      { key: 'level', content: <Lozenge appearance={levelLook[r.level]}>{r.levelLabel}</Lozenge> },
      { key: 'sr', content: <Text size="small">{r.frameworks?.sr117 || '-'}</Text> },
      { key: 'eu', content: <Text size="small">{r.frameworks?.euAiAct || '-'}</Text> },
      { key: 'iso', content: <Text size="small">{r.frameworks?.iso42001 || '-'}</Text> },
    ],
  }));
  const recordRows = data.recordMapping.map((r) => ({
    key: r.feature,
    cells: [
      { key: 'f', content: <Text size="small" weight="medium">{r.feature}</Text> },
      { key: 'sr', content: <Text size="small">{r.sr117}</Text> },
      { key: 'eu', content: <Text size="small">{r.euAiAct}</Text> },
      { key: 'iso', content: <Text size="small">{r.iso42001}</Text> },
    ],
  }));

  return (
    <Stack space="space.200">
      <Text>
        These rules are what the approval gate enforces on the Approve transition of every Model. The same policy drives the work item panel, the dashboard, the Rovo agent and the MCP tools, so none of them can disagree with the control. It applies to quantitative models and to AI / ML models alike.
      </Text>
      <Inline space="space.100" alignBlock="center">
        <Lozenge appearance={saved.version ? 'inprogress' : 'default'}>{saved.version ? `Policy version ${saved.version}` : 'Shipped policy'}</Lozenge>
        <Text size="small" color="color.text.subtle">{saved.version ? `Last changed ${String(saved.updatedAt || '').slice(0, 16).replace('T', ' ')} UTC by ${saved.updatedBy ? saved.updatedBy.displayName : 'an administrator'}` : 'Not edited on this site yet.'}</Text>
      </Inline>
      {message && (
        <SectionMessage appearance={message.appearance} title={message.title}>
          {message.lines.map((l) => (
            <Text key={l}>{l}</Text>
          ))}
        </SectionMessage>
      )}
      <Tabs id="policy-tabs">
        <TabList>
          <Tab>Rules</Tab>
          <Tab>Framework mapping</Tab>
          <Tab>{`Change log (${data.log.length})`}</Tab>
        </TabList>
        <TabPanel>
          <Stack space="space.200">
            <Box />
            {groups.map((group) => (
              <Box key={group} xcss={card}>
                <Stack space="space.050">
                  <Heading size="small">{group}</Heading>
                  {group === 'Independence' && <Text size="small" color="color.text.subtle">Team membership comes from Atlassian Teamwork Graph, read with the approver's own permissions.</Text>}
                  {group === 'AI / ML models' && <Text size="small" color="color.text.subtle">Applies to models of type "AI / ML" and to any model with an AI Risk Class.</Text>}
                  {data.rules
                    .filter((r) => r.group === group)
                    .map((r) => (
                      <Box key={r.code} xcss={ruleRow}>
                        <Inline space="space.200" alignBlock="center">
                          <Box xcss={grow}>
                            <Stack space="space.025">
                              <Inline space="space.100" alignBlock="center">
                                <Text weight="medium">{r.label}</Text>
                                {draft.rules[r.code] !== r.default && <Lozenge appearance="new">Changed from default</Lozenge>}
                                {r.allowed.length === 1 && <Lozenge>Locked</Lozenge>}
                              </Inline>
                              <Text size="small" color="color.text.subtle">{r.help}</Text>
                            </Stack>
                          </Box>
                          <Box xcss={selectBox}>
                            <Select
                              inputId={`rule-${r.code}`}
                              isDisabled={r.allowed.length === 1 || !!busy}
                              options={r.allowed}
                              value={r.allowed.find((o) => o.value === draft.rules[r.code])}
                              onChange={(o) => setRule(r.code, o.value)}
                            />
                          </Box>
                        </Inline>
                      </Box>
                    ))}
                  {group === 'Required evidence' && (
                    <Stack space="space.100">
                      <Box />
                      <Text weight="medium">Maximum age of the last validation, in days</Text>
                      <Inline space="space.200" alignBlock="end">
                        {data.tiers.map((t) => (
                          <Box key={t} xcss={ageBox}>
                            <Label labelFor={`age-${t}`}>{t}</Label>
                            <Textfield id={`age-${t}`} value={String(draft.evidenceMaxAgeDays[t])} isDisabled={!!busy} onChange={(e) => setAge(t, e.target.value)} />
                          </Box>
                        ))}
                        <Text size="small" color="color.text.subtle">More material tiers must be revalidated at least as often as less material ones.</Text>
                      </Inline>
                      <Box />
                      <Text weight="medium">Sections a validation report must contain</Text>
                      <Text size="small" color="color.text.subtle">The gate opens the linked report and looks for a heading for each ticked section, with real text under it. A missing or empty section is named in the refusal. It checks that the work is written up, not whether it is right.</Text>
                      {data.tiers.map((t) => (
                        <Inline key={t} space="space.200" alignBlock="center">
                          <Box xcss={tierBox}><Text weight="medium">{t}</Text></Box>
                          {(data.reportElements || []).map((e) => (
                            <Checkbox key={e.id} label={e.label} isChecked={elementsOf(draft, t).includes(e.id)} isDisabled={!!busy} onChange={() => toggleElement(t, e.id)} />
                          ))}
                        </Inline>
                      ))}
                    </Stack>
                  )}
                </Stack>
              </Box>
            ))}
            {preview && (
              <SectionMessage appearance={preview.preview && preview.preview.newlyBlocked ? 'warning' : 'information'} title="If you save this policy">
                {(preview.changes || []).map((c) => (
                  <Text key={c} size="small">{c}</Text>
                ))}
                {!preview.preview ? (
                  <Text>Run setup first to preview the effect on the inventory.</Text>
                ) : preview.preview.changed.length === 0 ? (
                  <Text>{`None of the ${preview.preview.inValidation} models in validation changes its gate result.`}</Text>
                ) : (
                  <Stack space="space.050">
                    <Text weight="medium">{`${preview.preview.newlyBlocked} model(s) become blocked and ${preview.preview.newlyPassing} become approvable, out of ${preview.preview.inValidation} in validation:`}</Text>
                    {preview.preview.changed.map((c) => (
                      <Inline key={c.key} space="space.100" alignBlock="baseline">
                        <Box xcss={fixed}>
                          <Lozenge appearance={c.after === 'blocked' ? 'removed' : 'success'}>{c.after === 'blocked' ? 'Now blocked' : 'Now passes'}</Lozenge>
                        </Box>
                        <Text size="small">{`${c.key} ${c.name} (${c.tier}): ${c.because.join('; ')}`}</Text>
                      </Inline>
                    ))}
                  </Stack>
                )}
              </SectionMessage>
            )}
            <Inline space="space.100" alignBlock="center">
              <Button onClick={() => run('preview')} isDisabled={!!busy || !dirty}>{busy === 'preview' ? 'Checking the inventory' : 'Preview impact'}</Button>
              <Button appearance="primary" onClick={() => run('save')} isDisabled={!!busy || !dirty}>{busy === 'save' ? 'Saving' : 'Save policy'}</Button>
              <Button appearance="subtle" onClick={() => run('reset')} isDisabled={!!busy || !saved.version}>Reset to shipped policy</Button>
              {!dirty && <Text size="small" color="color.text.subtle">Change a rule to preview or save.</Text>}
            </Inline>
          </Stack>
        </TabPanel>
        <TabPanel>
          <Stack space="space.200">
            <Box />
            <Text size="small" color="color.text.subtle">{data.disclaimer}</Text>
            <DynamicTable
              head={{ cells: [{ key: 'rule', content: 'Gate rule', width: 22 }, { key: 'level', content: 'Level on this site', width: 14 }, { key: 'sr', content: data.frameworks.sr117 }, { key: 'eu', content: 'EU AI Act' }, { key: 'iso', content: data.frameworks.iso42001 }] }}
              rows={mappingRows}
            />
            <DynamicTable
              head={{ cells: [{ key: 'f', content: 'What the app records', width: 26 }, { key: 'sr', content: data.frameworks.sr117 }, { key: 'eu', content: 'EU AI Act' }, { key: 'iso', content: data.frameworks.iso42001 }] }}
              rows={recordRows}
            />
          </Stack>
        </TabPanel>
        <TabPanel>
          <Stack space="space.150">
            <Box />
            {data.log.length === 0 && <Text color="color.text.subtle">No policy changes have been made on this site. The shipped policy is in force.</Text>}
            {data.log.map((e) => (
              <Box key={`${e.version}-${e.at}`} xcss={card}>
                <Stack space="space.050">
                  <Inline space="space.100" alignBlock="center">
                    <Lozenge appearance="inprogress">{`Version ${e.version}`}</Lozenge>
                    <Text size="small" color="color.text.subtle">{`${String(e.at).slice(0, 16).replace('T', ' ')} UTC by ${e.by ? e.by.displayName : 'an administrator'}`}</Text>
                  </Inline>
                  {e.changes.map((c) => (
                    <Text key={c} size="small">{c}</Text>
                  ))}
                </Stack>
              </Box>
            ))}
          </Stack>
        </TabPanel>
      </Tabs>
    </Stack>
  );
};
