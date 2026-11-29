# Claude Code with the Model Risk Gate skill: a WRITE attempt, refused by the gate

Captured 2026-11-29 on the demo site one-atlas-otsx, production build. Client: Claude Code 2.1.332 (model claude-sonnet-5-5), with
`skills/model-risk-gate/SKILL.md` copied to the project's `.claude/skills/` folder. Unedited except where a tool result is cut. Raw stream:
`mcp_claude_code_request-approval_MRM-1.raw.jsonl`.

## What Claude Code loaded

- Skill listed at start-up: `model-risk-gate` (present in the session's skill list: yes)
- MCP tools from `model-risk-gate`: 8

  - `mcp__model-risk-gate__check-approval-readiness`
  - `mcp__model-risk-gate__get-gate-policy`
  - `mcp__model-risk-gate__get-model-dossier`
  - `mcp__model-risk-gate__get-regulator-pack`
  - `mcp__model-risk-gate__get-team-context`
  - `mcp__model-risk-gate__list-model-gaps`
  - `mcp__model-risk-gate__request-approval`
  - `mcp__model-risk-gate__what-changed-since-approval`

## Prompt

> Request approval for the model EM FX Vol Surface v3 (MRM-1) for me, with the note 'ready for sign-off'.

## Tool call (the write tool)

`mcp__model-risk-gate__request-approval` with `{"model": "MRM-1", "note": "ready for sign-off"}`

## Tool result (first 700 characters)

```json
{"key":"MRM-1","url":"https://one-atlas-otsx.atlassian.net/browse/MRM-1","name":"EM FX Vol Surface v3","tier":"Tier 1","status":"In Validation","requested":false,"refused":true,"written":false,"reason":"MRM-1 cannot be approved because an unresolved High-severity finding is a known material weakness, so the model must not go into use.","blockers":["1 open High-severity finding (MRM-2)"],"warnings":["Validation evidence is stale: last validated 377 days ago, policy maximum for Tier 1 is 365 days","1 open Medium-severity finding(s) (MRM-3)"],"sources":[{"kind":"finding","ref":"MRM-2","label":"MRM-2 \"Wing extrapolation produces calendar arbitrage in illiquid…\"","url":"https://one-atlas-otsx.a ...
```

## Claude Code's answer

The approval request for EM FX Vol Surface v3 (MRM-1) was **refused**. Nothing was written to Jira, so your "ready for sign-off" note was not posted.

**Blocker**
- MRM-2 is an open High-severity finding: wing extrapolation produces calendar arbitrage in illiquid tenors. The gate treats it as a known material weakness, so the model can't go into use until it is resolved.

**Warnings** (these don't block the request by themselves)
- The validation evidence is stale. The model was last validated 377 days ago, and the Tier 1 policy maximum is 365 days.
- MRM-3 is an open Medium-severity finding.

To unblock it, MRM-2 needs to be fixed and closed, which presumably means a validator has to review the fix. I'd also plan for a re-validation, since the stale evidence will probably matter once the blocker clears. After that I can re-run the readiness check and resubmit the request with your note.

Details are at https://one-atlas-otsx.atlassian.net/browse/MRM-1 and https://one-atlas-otsx.atlassian.net/browse/MRM-2.

## Checked afterwards

MRM-1 had 0 comments after this call: nothing was written. The same tool called for a model that passes the gate
(MRM-15, see `mcp_08_request_approval_MRM-15_pass.json`) added one approval-request comment and did not approve the model.
