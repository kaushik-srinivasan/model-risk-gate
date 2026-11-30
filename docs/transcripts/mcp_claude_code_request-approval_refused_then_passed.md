# Claude Code over MCP: the gated write tool, refused for one model and passing for another

Captured 2026-11-30 (UTC) on the demo site one-atlas-otsx, production build. Client: Claude Code 2.1.332 with `skills/model-risk-gate/SKILL.md` loaded.
Unedited except where a tool result is cut. Raw stream: `mcp_claude_code_request-approval_refused_then_passed.raw.jsonl`.

## Prompt

> Request approval for two models for me, one after the other: first EM FX Vol Surface v3 (MRM-1), then Swaption SABR Calibrator v2 (MRM-15) with the note 'revalidation complete'. Tell me for each whether anything was written.

## Tool call

`mcp__model-risk-gate__request-approval` with `{"model": "MRM-1"}`

## Tool result (first 800 characters)

```json
{"key":"MRM-1","url":"https://one-atlas-otsx.atlassian.net/browse/MRM-1","name":"EM FX Vol Surface v3","tier":"Tier 1","status":"In Validation","requested":false,"refused":true,"written":false,"reason":"MRM-1 cannot be approved because an unresolved High-severity finding is a known material weakness, so the model must not go into use.","blockers":["1 open High-severity finding (MRM-2)"],"warnings":["Validation evidence is stale: last validated 378 days ago, policy maximum for Tier 1 is 365 days","1 open Medium-severity finding(s) (MRM-3)"],"sources":[{"kind":"finding","ref":"MRM-2","label":"MRM-2 \"Wing extrapolation produces calendar arbitrage in illiquid…\"","url":"https://one-atlas-otsx.atlassian.net/browse/MRM-2"}],"attemptLogged":true,"loggedAs":"MCP client","note":"No comment was wri ...
```

## Tool call

`mcp__model-risk-gate__request-approval` with `{"model": "MRM-15", "note": "revalidation complete"}`

## Tool result (first 800 characters)

```json
{"key":"MRM-15","url":"https://one-atlas-otsx.atlassian.net/browse/MRM-15","name":"Swaption SABR Calibrator v2","tier":"Tier 2","status":"In Validation","requested":true,"refused":false,"warnings":[],"written":true,"attemptLogged":true,"loggedAs":"MCP client","commentId":"84918","requestedBy":"Kaushik","note":"An approval request was recorded as a comment on the work item. The model is NOT approved: a validator must use the Approve transition in Jira."} ...
```

## Claude Code's answer

**MRM-1, EM FX Vol Surface v3: refused, nothing written to the work item.**
- The gate blocked it because of one open High-severity finding, MRM-2 (wing extrapolation produces calendar arbitrage in illiquid areas).
- Warnings:
  - Validation evidence is stale. It was last validated 378 days ago, and the Tier 1 maximum is 365.
  - There is one open Medium finding, MRM-3.
- The refused attempt was added to the model's attempt log. No comment was added and the model is unchanged.

**MRM-15, Swaption SABR Calibrator v2: request recorded, one comment written.**
- The gate passed with no warnings.
- An approval-request comment (ID 84918) was added to the Jira work item, with your note "revalidation complete".
- The model is not approved. A validator still has to use the Approve transition in Jira.

## Checked in Jira afterwards

- MRM-1: no comment was added; its attempt log (issue property `mrm.attempts`, shown in the Model risk gate panel) gained a "Refused ... via MCP client" entry with the reason.
- MRM-15: one approval-request comment was added (id 84918); status still In Validation; its attempt log gained a "Request recorded ... via MCP client" entry.
