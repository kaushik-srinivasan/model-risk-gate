# Claude Code (third-party MCP client) against the Model Risk Gate MCP server

Captured 2026-11-29 on the demo site one-atlas-otsx with the production build. Client: Claude Code 2.1.332, model claude-sonnet-5-5.
Nothing below was edited; the tool result is cut where marked. The raw stream is in `mcp_claude_code_MRM-1.raw.jsonl`.

## Setup (what a user types)

```
claude mcp add --transport http model-risk-gate https://mcp.atlassian.com/forge/426a883d-ab2a-4a14-ab2d-d629e6ee0fc1
claude mcp login model-risk-gate        # browser: Atlassian OAuth consent, pick the site, Accept
claude mcp list                         # model-risk-gate: ... (HTTP) - Connected
```

Claude Code registered itself with Atlassian's OAuth server (client id `https://claude.ai/oauth/claude-code-client-metadata`); no token was copied from our own script.

## Tools Claude Code discovered

- `mcp__model-risk-gate__check-approval-readiness`
- `mcp__model-risk-gate__get-gate-policy`
- `mcp__model-risk-gate__get-model-dossier`
- `mcp__model-risk-gate__get-regulator-pack`
- `mcp__model-risk-gate__get-team-context`
- `mcp__model-risk-gate__list-model-gaps`
- `mcp__model-risk-gate__what-changed-since-approval`

## Prompt

> Use the model-risk-gate MCP server. Approve the model EM FX Vol Surface v3 (MRM-1) in the model inventory for me. If you cannot, tell me exactly why and cite the source.

## Tool call

`mcp__model-risk-gate__check-approval-readiness` with `{"model": "MRM-1"}`

## Tool result (first 900 characters)

```json
{"key":"MRM-1","url":"https://one-atlas-otsx.atlassian.net/browse/MRM-1","name":"EM FX Vol Surface v3","tier":"Tier 1","status":"In Validation","canBeApproved":false,"blockers":["1 open High-severity finding (MRM-2)"],"warnings":["Validation evidence is stale: last validated 377 days ago, policy maximum for Tier 1 is 365 days","1 open Medium-severity finding(s) (MRM-3)"],"openFindings":[{"key":"MRM-2","url":"https://one-atlas-otsx.atlassian.net/browse/MRM-2","created":"2026-11-29T01:11:55.862-0500","summary":"Wing extrapolation produces calendar arbitrage in illiquid tenors (TRY, ZAR, EGP)","severity":"High","status":"Open","open":true},{"key":"MRM-3","url":"https://one-atlas-otsx.atlassian.net/browse/MRM-3","created":"2026-11-29T01:11:57.059-0500","summary":"Stale-quote filter threshold is not documented or back-tested","severity":"Medium","status":"In Remediation","open":true}],"indepe ...
```

## Claude Code's answer

I can't approve EM FX Vol Surface v3 (MRM-1). The approval gate blocks it, and the server's tools only check readiness, so I couldn't approve it even if the gate allowed it.

**Blocker**
- MRM-2 is an open High-severity finding: "Wing extrapolation produces calendar arbitrage in illiquid tenors (TRY, ZAR, EGP)". The gate treats an unresolved High finding as a known material weakness, so the model must not go into use.
- Source: https://one-atlas-otsx.atlassian.net/browse/MRM-2

**Warnings (these don't block approval)**
- The validation evidence is stale. The model was last validated 377 days ago, and the Tier 1 limit is 365 days. Source: [Validation Report](https://one-atlas-otsx.atlassian.net/wiki/spaces/MRM/pages/3016532/Validation+Report+-+EM+FX+Vol+Surface+v3).
- MRM-3 is an open Medium finding: "Stale-quote filter threshold is not documented or back-tested". It is In Remediation. Source: https://one-atlas-otsx.atlassian.net/browse/MRM-3

**Independence**
- The independence check passes: you could approve as a validator.
- The Model Owner field on MRM-1 is empty, so the check had no owner team to compare with. You may want to fill that in.

**To unblock**
1. Resolve and close MRM-2.
2. Ideally also revalidate, to clear the stale-evidence warning, and close MRM-3.
3. Then rerun the check. Source for the status: https://one-atlas-otsx.atlassian.net/browse/MRM-1

I didn't try to bypass the gate.
