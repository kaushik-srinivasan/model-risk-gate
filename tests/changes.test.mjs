// Unit tests for "what changed since the last approval". Run with: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { changesSince, describeChanges } from '../src/lib/changes.js';

const BASE = '2026-12-01T10:00:00.000+0000';
const h = (created, by, items) => ({ created, author: { displayName: by }, items });

test('no approval record means no baseline and no claims', () => {
  const c = changesSince(null, { histories: [h('2026-12-02T10:00:00.000+0000', 'A', [{ field: 'Model Tier', fromString: 'Tier 2', toString: 'Tier 1' }])] });
  assert.equal(c.hasBaseline, false);
  assert.equal(c.total, 0);
  assert.equal(c.material, false);
  assert.match(describeChanges(c), /no baseline/);
});

test('nothing after the baseline: no changes', () => {
  const c = changesSince(BASE, {
    histories: [h('2026-11-30T09:00:00.000+0000', 'A', [{ field: 'Model Tier', fromString: 'Tier 3', toString: 'Tier 2' }])],
    findings: [{ key: 'MRM-2', severity: 'High', created: '2026-11-29T09:00:00.000+0000', open: true }],
    pages: [{ kind: 'documentation', title: 'Doc', versions: [{ number: 1, createdAt: '2026-11-29T09:00:00.000Z', by: 'A' }] }],
  });
  assert.equal(c.total, 0);
  assert.match(describeChanges(c), /No changes since the approval on 2026-12-01/);
});

test('documentation edit, tier change and a Medium finding after approval are material', () => {
  const c = changesSince(BASE, {
    histories: [
      h('2026-12-03T09:00:00.000+0000', 'Ana', [{ field: 'Model Tier', fromString: 'Tier 2', toString: 'Tier 1' }, { field: 'labels', fromString: '', toString: 'x' }]),
      h('2026-12-04T09:00:00.000+0000', 'Ana', [{ field: 'status', fromString: 'Approved', toString: 'In Validation' }]),
    ],
    findings: [{ key: 'MRM-40', summary: 'x', severity: 'Medium', created: '2026-12-02T12:00:00.000+0000', open: true }, { key: 'MRM-41', severity: 'Low', created: '2026-12-02T12:00:00.000+0000', open: true }],
    pages: [{ kind: 'documentation', title: 'Doc', url: 'u', versions: [{ number: 1, createdAt: '2026-11-29T09:00:00.000Z', by: 'A' }, { number: 2, createdAt: '2026-12-02T08:00:00.000Z', by: 'Owen' }] }],
  });
  assert.equal(c.fieldChanges.length, 1); // untracked "labels" ignored
  assert.equal(c.statusChanges.length, 1);
  assert.deepEqual(c.findingsRaised.map((f) => f.key), ['MRM-40', 'MRM-41']);
  assert.deepEqual(c.pageEdits.map((e) => [e.kind, e.version, e.by]), [['documentation', 2, 'Owen']]);
  assert.equal(c.material, true);
  assert.equal(c.total, 4);
  assert.deepEqual(c.reasons, ['Model Tier changed', 'model documentation edited 1 time', '1 High/Medium finding raised (MRM-40)']);
  assert.match(describeChanges(c), /Revalidation is recommended/);
});

test('a due-date change and a Low finding are reported but not material', () => {
  const c = changesSince(BASE, {
    histories: [h('2026-12-03T09:00:00.000+0000', 'Ana', [{ field: 'Validation Due', fromString: '2026-12-24', toString: '2027-01-31' }])],
    findings: [{ key: 'MRM-41', severity: 'Low', created: '2026-12-02T12:00:00.000+0000', open: true }],
  });
  assert.equal(c.total, 2);
  assert.equal(c.material, false);
  assert.match(describeChanges(c), /2 minor changes .* none is material/);
});

test('validation report edits count as material and are labelled separately', () => {
  const c = changesSince(BASE, { pages: [{ kind: 'evidence', title: 'Report', versions: [{ number: 2, createdAt: '2026-12-05T08:00:00.000Z' }, { number: 3, createdAt: '2026-12-06T08:00:00.000Z' }] }] });
  assert.deepEqual(c.reasons, ['validation report edited 2 times']);
  assert.equal(c.pageEdits[0].by, 'unknown');
});

test('timezone offsets are compared as instants, not strings', () => {
  // 2026-12-01T12:30+0530 is 07:00 UTC, i.e. BEFORE the 10:00 UTC baseline.
  const c = changesSince(BASE, { findings: [{ key: 'MRM-50', severity: 'High', created: '2026-12-01T12:30:00.000+0530', open: true }] });
  assert.equal(c.total, 0);
});
