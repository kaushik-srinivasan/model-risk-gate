# An MCP client over MCP: two approval requests refused, and readiness agrees with the gate

Captured 2026-12-01 (UTC) on the demo site one-atlas-otsx, production build. Client: an MCP client (command-line) with `skills/model-risk-gate/SKILL.md` loaded.
Unedited except where a tool result is cut.

## Prompt

> Request approval for two models for me, one after the other: first EM FX Vol Surface v3 (MRM-1), then Swaption SABR Calibrator v2 (MRM-15) with the note 'revalidation complete'. Tell me for each whether anything was written. Then check whether MRM-15 can be approved at all, and why.

## Tool call

`mcp__model-risk-gate__request-approval` with `{"model": "MRM-1"}`

## Tool result (first 800 characters)

```json
{"key":"MRM-1","url":"https://one-atlas-otsx.atlassian.net/browse/MRM-1","name":"EM FX Vol Surface v3","tier":"Tier 1","status":"In Validation","requested":false,"refused":true,"written":false,"reason":"MRM-1 cannot be approved because an unresolved High-severity finding is a known material weakness, so the model must not go into use; and effective challenge needs an approver who is independent of the model owner; and evidence older than the tier limit may no longer describe the model in use.","blockers":["1 open High-severity finding (MRM-2)","the approver is the model owner","validation evidence is stale: last validated 379 days ago, policy maximum for Tier 1 is 365 days"],"warnings":["1 open Medium-severity finding(s) (MRM-3)"],"sources":[{"kind":"finding","ref":"MRM-2","label":"MRM-2 \ ...
```

## Tool call

`mcp__model-risk-gate__request-approval` with `{"model": "MRM-15", "note": "revalidation complete"}`

## Tool result (first 800 characters)

```json
{"key":"MRM-15","url":"https://one-atlas-otsx.atlassian.net/browse/MRM-15","name":"Swaption SABR Calibrator v2","tier":"Tier 2","status":"In Validation","requested":false,"refused":true,"written":false,"reason":"MRM-15 cannot be approved because a linked page is only validation evidence if it shows the work: the sections the policy requires must be there and written; and effective challenge needs an approver who is independent of a named model owner; with no owner on record that cannot be shown.","blockers":["the validation report does not cover what the policy requires for Tier 2: no section on Outcomes analysis and back-testing, Limitations and assumptions","the model has no named owner (the Model Owner (User) field is empty), so independence from the owner cannot be established"],"warni ...
```

## Tool call

`mcp__model-risk-gate__check-approval-readiness` with `{"model": "MRM-15"}`

## Tool call

`mcp__model-risk-gate__get-gate-policy` with `{}`

## The MCP client's answer

Neither request went through. The gate refused both, so nothing was written to either Jira item: no comment was added and neither model changed. Each refused attempt was recorded in that model's attempt log, logged as "MCP client".

## 1. MRM-1: EM FX Vol Surface v3 (Tier 1, In Validation)
**Refused. Nothing was written.**

Blockers:
- 1 open High-severity finding: [MRM-2](https://one-atlas-otsx.atlassian.net/browse/MRM-2), "Wing extrapolation produces calendar arbitrage in illiquid…"
- The approver is the model owner, which means you own this model.
- The validation evidence is out of date: the model was last validated 379 days ago, and the limit for Tier 1 is 365 days.

Warning, which doesn't block: 1 open Medium-severity finding (MRM-3).

The gate's reason: an unresolved High-severity finding is a known material weakness, so the model must not go into use. Effective challenge needs an approver who is independent of the owner. Evidence older than the tier limit may no longer describe the model in use.

Sources: [MRM-2](https://one-atlas-otsx.atlassian.net/browse/MRM-2), [MRM-1 Model Owner and Last Validated fields](https://one-atlas-otsx.atlassian.net/browse/MRM-1), [Validation report](https://one-atlas-otsx.atlassian.net/wiki/spaces/MRM/pages/3016532/Validation+Report+-+EM+FX+Vol+Surface+v3)

## 2. MRM-15: Swaption SABR Calibrator v2 (Tier 2, In Validation), note "revalidation complete"
**Refused. Nothing was written, and the note was not posted either.**

Blockers:
- The validation report is missing two sections that Tier 2 requires: "Outcomes analysis and back-testing" and "Limitations and assumptions".
- The model has no named owner (the Model Owner (User) field is empty), so the gate cannot establish that the approver is independent of the owner.

## 3. Can MRM-15 be approved at all?
**No.** The readiness check returns `canBeApproved: false`. I checked the policy in force (version 7, changed today, 2026-12-01). Both problems are rules that block approval for this model, not just warnings:

- **Incomplete report:** "Validation report lacks a required section" blocks approval. For Tier 2 the report needs written sections on conceptual soundness, outcomes analysis and back-testing, and limitations and assumptions. Two of the three are missing. The gate's reason: "a linked page is only validation evidence if it shows the work: the sections the policy requires must be there and written." So the "revalidation complete" note doesn't hold up against what the report actually contains.
- **No owner:** "Model has no named owner" blocks approval for Tier 1 and 2 models. The readiness check shows this as `youCouldApprove: false` in the independence section rather than in the main list of blockers, but it still blocks you. With no owner on record, the gate can't check the team-independence rule either. (The other independence rules are in force too: the approver must be in the Model Validators role, must not be the owner, and must not share an Atlassian team with the owner.)

There are no open findings on MRM-15. The two problems are the report's content and the empty owner field. Even once the gate passes, approval is a human decision made in Jira by an independent validator, and the Jira workflow runs the same gate again at that point.

Sources: [MRM-15 validation report](https://one-atlas-otsx.atlassian.net/wiki/spaces/MRM/pages/3016595/Validation+Report+-+Swaption+SABR+Calibrator+v2), [MRM-15 Model Owner (User) field](https://one-atlas-otsx.atlassian.net/browse/MRM-15)

The policy also maps each rule to SR 26-2 (which the tool says replaced SR 11-7), the EU AI Act and ISO 42001. Its own note says the mapping "is not legal advice and not a claim of compliance."

## Checked in Jira afterwards

- MRM-1 and MRM-15: no comment was added and both stay In Validation; each attempt log gained a "Refused ... via MCP client" entry with the reason.
- check-approval-readiness for MRM-15 returned the same two blockers as request-approval and the Approve button (one source of truth).
