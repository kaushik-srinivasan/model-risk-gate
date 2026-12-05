// The public-record replay of the 2012 CIO VaR model approval: refused, for reasons tied to cited facts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { replay, whaleReport, WHALE_FINDINGS, APPROVED_ON } from '../scripts/replay-london-whale.mjs';

test('the 2012 CIO VaR model approval, replayed from the public record, is refused - and not for being stale or for independence', () => {
  const { gate, model } = replay();
  assert.equal(gate.ok, false);
  assert.deepEqual(gate.blockers.map((b) => b.code), ['OPEN_HIGH_FINDINGS', 'INCOMPLETE_REPORT', 'REPORT_RESULTS']);
  assert.deepEqual(gate.blockers[1].missing, ['Data quality', 'Ongoing monitoring']);
  assert.match(gate.blockers[2].message, /two-month period .* does not give a start and end date/);
  // evaluated as of the approval date: the evidence was current then, and the reviewer was independent of the developer
  assert.equal(model.asOf, APPROVED_ON);
  assert.ok(!gate.blockers.concat(gate.warnings).some((x) => ['STALE_EVIDENCE', 'APPROVER_IS_OWNER', 'SHARED_TEAM', 'OWNER_UNKNOWN'].includes(x.code)));
  // every statement in the record carries a page reference
  assert.ok((whaleReport().match(/\((TF|PSI) pp?\.\d/g) || []).length >= 5);
  for (const f of WHALE_FINDINGS) assert.match(f.summary, /\((TF|PSI|.*TF) pp?\.\d/);
});
