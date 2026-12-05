# Replay: the 2012 "London Whale" VaR model approval, through Model Risk Gate

Captured 2026-12-01. Built ONLY from two public reports; page numbers are the printed ones.
- **TF**: JPMorgan Chase & Co., *Report of JPMorgan Chase & Co. Management Task Force Regarding 2012 CIO Losses*, 16 January 2013.
  Public copy: https://web.archive.org/web/20131231135201/http://files.shareholder.com/downloads/ONE/2272984969x0x628656/4cb574a0-0bf5-4728-9582-625e4519b5ab/Task_Force_Report.pdf
- **PSI**: U.S. Senate Permanent Subcommittee on Investigations, *JPMorgan Chase Whale Trades: A Case History of Derivatives Risks and Abuses*, 15 March 2013.

This is an illustration of what the public record shows, run through the production gate code. It is not a claim about what
would have happened, and nobody at JPMorgan or the Senate reviewed it. The approval memo itself is not public, so the validation
record contains only what the reports say the review did. **The tier (Tier 1) and the finding severities are our assumptions;
the reports give none.**

## What the record says (and how it is entered)
| Fact (quoted) | Source | Entered as |
|---|---|---|
| "On January 30, the Model Review Group authorized CIO Market Risk to use the new model" | TF p.126 | Validation date 2012-01-30, result "Approved" |
| The Model Review Group "performed only limited back-testing of the model ... over a subset of trading days during a two-month period" | TF p.123 | Back-test period as stated; outcomes section |
| The review "focused primarily on methodology and CIO-submitted test results" and did not compare results under the existing and new models | TF pp.104-105 | Conceptual soundness section; metric "not stated" |
| The reviewers "found a number of operational and mathematical problems and asked the developers to provide action plans"; "No dates were set for completion" | PSI p.180 | Limitations section; open findings |
| Action plans: automate the VaR model by 31 January 2012, and illiquid-tranche monitoring / risk mapping - never completed | TF pp.126-127 | Findings F1 (High*), F3 (Medium*) |
| "The Model Review Group had never reviewed or approved West End"; found 26 January, review deferred until after approval | TF p.125 | Finding F2 (High*) |
| Policy did not require anyone "to test and monitor the approved model's implementation" | TF p.104 | No ongoing-monitoring section |
| "CIO relied on the model creator, who reported to the front office, to operate the model" | TF p.105 | Owner: the developer (front office) |
| The new model cut reported VaR from $132 million to $66 million | PSI pp.180, 182 | Context only |
\* severity is our assumption.

## The gate's answer, as of the approval date (offline replay, production gate code: `node scripts/replay-london-whale.mjs`)
```
Replay as of 2012-01-30: CIO Synthetic Credit VaR model (2012 public-record replay)
REFUSED by the gate
  BLOCK OPEN_HIGH_FINDINGS: 2 open High-severity findings (REPLAY-F1, REPLAY-F2)
  BLOCK INCOMPLETE_REPORT: the validation report does not cover what the policy requires for Tier 1: no section on Data quality, Ongoing monitoring
  BLOCK REPORT_RESULTS: the validation report's key results do not hold up: the back-test period "a subset of trading days during a two-month period (TF p.123)" does not give a start and end date (YYYY-MM-DD to YYYY-MM-DD); the sample size "not stated in the public record" is not a number; the threshold "none stated" has no comparison (for example ">= 0.55"); the result "Approved by the Model Review Group on 30 January 2012 (TF p.126)" is neither Pass nor Fail
  warn  OPEN_MEDIUM_FINDINGS: 1 open Medium-severity finding(s) (REPLAY-F3)

REPLAY-1 cannot be approved because an unresolved High-severity finding is a known material weakness, so the model must not go into use; and a linked page is only validation evidence if it shows the work: the sections the policy requires must be there and written; and a validation is only as good as its numbers: the report must state them, they must meet its own threshold and the tier minimums, and it must be about this model.
```

## The same record, live on the demo site today (MRM-42 on one-atlas-otsx, read through the app's own loader)
```
BLOCK OPEN_HIGH_FINDINGS - 2 open High-severity findings (MRM-43, MRM-44)
BLOCK INCOMPLETE_REPORT - the validation report does not cover what the policy requires for Tier 1: no section on Data quality, Ongoing monitoring
BLOCK REPORT_RESULTS - the validation report's key results do not hold up: the back-test period "a subset of trading days during a two-month period (TF p.123)" does not give a start and end date (YYYY-MM-DD to YYYY-MM-DD); the sample size "not stated in the public record" is not a number; the threshold "none stated" has no comparison (for example ">= 0.55"); the result "Approved by the Model Review Group on 30 January 2012 (TF p.126)" is neither Pass nor Fail
BLOCK STALE_EVIDENCE - validation evidence is stale: last validated 5419 days ago, policy maximum for Tier 1 is 365 days
warn  MISSING_DOCUMENTATION - No model documentation page is linked
warn  OPEN_MEDIUM_FINDINGS - 1 open Medium-severity finding(s) (MRM-45)
```
Read today, the gate also flags the 2012 evidence as stale, the missing documentation link and (for anyone who opens the panel)
the empty Model Owner (User) field, because the record names the developer only by role; those are artefacts of entering the
replay in Jira in 2026, not findings about 2012.

## What the gate would NOT have caught
- **Pressure on the reviewers.** A trader wrote "keep the pressure on our friends in Model Validation" (PSI p.176). The approver
  (the Model Review Group, in the risk division, PSI p.180) was independent in role and team, so the independence checks pass.
  The gate stops self-approval; it cannot stop a hurried independent reviewer. It can only refuse a thin record.
- **The calculation error found later** (dividing by a sum instead of an average). The Task Force says it is unclear when it was
  introduced. The gate checks what the record states, not whether the spreadsheet is right.
