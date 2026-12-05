// Replays the 2012 JPMorgan CIO "London Whale" VaR model approval through the gate, using ONLY facts from two public
// reports, and prints which checks refuse it and why. Offline, writes nothing. The gate code is the production code.
//
//   node scripts/replay-london-whale.mjs            (text)     node scripts/replay-london-whale.mjs --json
//
// Sources (printed page numbers):
//   TF  = JPMorgan Chase & Co., Report of JPMorgan Chase & Co. Management Task Force Regarding 2012 CIO Losses, 16 Jan 2013.
//   PSI = U.S. Senate Permanent Subcommittee on Investigations, JPMorgan Chase Whale Trades: A Case History of Derivatives
//         Risks and Abuses, 15 Mar 2013.
// This is an illustration of what the record shows, not a claim about what would have happened. The approval memo itself is
// not public: the validation record below contains only what the reports say the review did. Severities and the tier are
// OUR assumptions (the reports give none) and are labelled as such.
import { screenReport } from '../src/lib/report-screen.js';
import { checkResults, keyResultsHtml } from '../src/lib/report-facts.js';
import { assess, evaluateGate, explainGate } from '../src/lib/gate.js';
import { DEFAULT_POLICY, requiredReportElementsFor, resultMinimumsFor } from '../src/lib/policy.js';

export const APPROVED_ON = '2012-01-30'; // TF p.126; PSI p.180
export const NAME = 'CIO Synthetic Credit VaR model (2012 public-record replay)';

/** The validation record, built only from cited facts. Sections the reports say were not done are absent. */
export function whaleReport() {
  const sec = (h, t) => `<h2>${h}</h2><p>${t}</p>`;
  return [
    '<p>Public-record replay. Every statement below is quoted or summarised from the Task Force (TF) or Senate (PSI) report, with the page.</p>',
    keyResultsHtml({
      model: NAME,
      tier: 'Tier 1 (our assumption: the model set VaR for limits and capital)',
      validationDate: APPROVED_ON,
      from: 'a subset of trading days during a two-month period (TF p.123)',
      to: '',
      sample: 'not stated in the public record',
      metric: 'not stated: the review "did not compare the results under the existing" and new models (TF p.104)',
      threshold: 'none stated',
      result: 'Approved by the Model Review Group on 30 January 2012 (TF p.126)',
    }).replace(' to </td>', '</td>'),
    sec('Conceptual soundness', 'The review "focused primarily on methodology and CIO-submitted test results" (TF pp.104-105).'),
    sec('Outcomes analysis and back-testing', 'The Model Review Group "performed only limited back-testing of the model ... over a subset of trading days during a two-month period" (TF p.123).'),
    sec('Limitations and assumptions', 'The reviewers "found a number of operational and mathematical problems and asked the developers to provide action plans" (PSI p.180).'),
    // No data-quality section and no ongoing-monitoring section: the reports record none (TF p.104: policy did not require anyone
    // "to test and monitor the approved model's implementation").
  ].join('');
}

/** Open items at approval (TF pp.125-127; PSI p.180). Severities are ours. */
export const WHALE_FINDINGS = [
  { key: 'REPLAY-F1', severity: 'High', open: true, summary: 'Action plan: automate the spreadsheet-based VaR model by 31 Jan 2012 - never completed (TF pp.126-127; PSI p.180: "No dates were set for completion")' },
  { key: 'REPLAY-F2', severity: 'High', open: true, summary: 'Pricing step "West End" never reviewed or approved; found 26 Jan 2012, review deferred until after approval (TF p.125)' },
  { key: 'REPLAY-F3', severity: 'Medium', open: true, summary: 'Action plan: illiquid-tranche monitoring and a risk-mapping method - never completed (TF pp.126-127)' },
];

/** The replay: the record as of the approval date, through the production gate, for an independent Model Review Group approver. */
export function replay(policy = DEFAULT_POLICY) {
  const html = whaleReport();
  const tier = 'Tier 1';
  const base = {
    key: 'REPLAY-1',
    name: NAME,
    tier,
    status: 'In Validation',
    modelType: 'Market Risk',
    // TF p.105: "CIO relied on the model creator, who reported to the front office, to operate the model." Named here as a role.
    owner: 'Model developer (reported to the CIO front office)',
    ownerAccountId: 'developer',
    ownerTeams: [{ id: 'cio-front-office', name: 'CIO front office' }],
    evidenceUrl: 'https://example.invalid/validation-record',
    documentationUrl: 'https://example.invalid/model-documentation',
    lastValidated: APPROVED_ON,
    asOf: APPROVED_ON,
    findings: WHALE_FINDINGS,
    reportScreen: screenReport(html, requiredReportElementsFor(policy, tier)),
    reportResults: checkResults(html, { key: 'REPLAY-1', name: NAME, tier, lastValidated: APPROVED_ON }, resultMinimumsFor(policy), Date.parse(`${APPROVED_ON}T12:00:00Z`)),
  };
  const model = assess(base, APPROVED_ON, policy);
  // The approver: the Model Review Group sat in the firm's risk division (PSI p.180) - independent in role and team.
  const approver = { accountId: 'mrg-reviewer', isValidator: true, teams: [{ id: 'mrg', name: 'Model Review Group (risk)' }] };
  const gate = evaluateGate(model, approver, policy);
  return { model, gate, explanation: explainGate(model, gate) };
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isMain) {
  const { gate, explanation } = replay();
  if (process.argv.includes('--json')) console.log(JSON.stringify({ ok: gate.ok, blockers: gate.blockers, warnings: gate.warnings, plainEnglish: explanation.plainEnglish }, null, 1));
  else {
    console.log(`Replay as of ${APPROVED_ON}: ${NAME}`);
    console.log(gate.ok ? 'PASSED the gate' : 'REFUSED by the gate');
    for (const b of gate.blockers) console.log(`  BLOCK ${b.code}: ${b.message}`);
    for (const w of gate.warnings) console.log(`  warn  ${w.code}: ${w.message}`);
    console.log(`\n${explanation.plainEnglish}`);
  }
}
