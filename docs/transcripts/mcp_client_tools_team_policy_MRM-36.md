# An MCP client over MCP: the tool list, independence on MRM-36 (Teamwork Graph) and the gate policy

Captured 2026-12-01 (UTC) on the demo site one-atlas-otsx, production build, as Kaushik. Client: an MCP client (command-line) with `skills/model-risk-gate/SKILL.md` loaded.
Unedited except where a tool result is cut.

## Prompt

> Using the model-risk-gate tools only: list the tools you have, then tell me whether I could approve the Client Email Reply Assistant (MRM-36), which Atlassian teams I share with its owner, and which version of the gate policy is in force.

## Tool result (first 800 characters)

```json
[{"type": "tool_reference", "tool_name": "mcp__model-risk-gate__check-approval-readiness"}, {"type": "tool_reference", "tool_name": "mcp__model-risk-gate__get-gate-policy"}, {"type": "tool_reference", "tool_name": "mcp__model-risk-gate__get-team-context"}, {"type": "tool_reference", "tool_name": "mcp__model-risk-gate__get-model-dossier"}, {"type": "tool_reference", "tool_name": "mcp__model-risk-gate__get-regulator-pack"}, {"type": "tool_reference", "tool_name": "mcp__model-risk-gate__list-model-gaps"}, {"type": "tool_reference", "tool_name": "mcp__model-risk-gate__plan-revalidation-sweep"}, {"type": "tool_reference", "tool_name": "mcp__model-risk-gate__request-approval"}, {"type": "tool_reference", "tool_name": "mcp__model-risk-gate__what-changed-since-approval"}] ...
```

## Tool call

`mcp__model-risk-gate__check-approval-readiness` with `{"model": "MRM-36"}`

## Tool call

`mcp__model-risk-gate__get-team-context` with `{"model": "MRM-36"}`

## Tool call

`mcp__model-risk-gate__get-gate-policy` with `{}`

## Tool result (first 800 characters)

```json
{"asOf":"2026-12-01","policyVersion":7,"lastChanged":"2026-12-01T17:31:30.712Z","lastChangedBy":"Kaushik","summary":["Approval is refused for: open high-severity finding; no validation report linked; evidence is an agent draft; validation report lacks a required section; validation report's key results do not hold up; open \"revalidation required\" finding; approver owns the model; approver is not in the model validators role; approver cannot be identified; ai model has no risk class; ai model is classed as a prohibited practice; high-risk ai model without an impact assessment; high-risk ai model without technical documentation; approver shares an atlassian team with the owner (also when team membership is unknown).","Refused for Tier 1 models and a warning for other tiers: validation olde ...
```

## Tool result (first 800 characters)

```json
{"key":"MRM-36","url":"https://one-atlas-otsx.atlassian.net/browse/MRM-36","name":"Client Email Reply Assistant (GenAI)","owner":"Kaushik","ownerIsJiraUser":true,"teamIndependence":{"status":"no-owner","summary":"You are the model owner, so the owner rule applies; there is no second person to compare teams with.","yourTeams":["AWS Support","Front End Wizards","Legal","Marketing","Mobile Backend","Mobile Dev","Model Validation","Network Support","People Services","Platform Dev","Platform Engineering","Platform Support","Product Team","Retail Credit Modelling","Sales","Systems Engineering","Team Atlas","Team Echo","Team Nova","Team Orbit","Team Pulse","Team Vault"],"ownerTeams":null,"sharedTeams":[],"readAt":"2026-12-01T17:37:48.747Z","readFrom":{"approver":"live","owner":"unavailable"}},"ga ...
```

## Tool result (first 800 characters)

```json
{"key":"MRM-36","url":"https://one-atlas-otsx.atlassian.net/browse/MRM-36","name":"Client Email Reply Assistant (GenAI)","tier":"Tier 3","status":"In Validation","canBeApproved":true,"blockers":[],"warnings":[],"openFindings":[{"key":"MRM-37","url":"https://one-atlas-otsx.atlassian.net/browse/MRM-37","created":"2026-11-29T15:18:38.023-0500","summary":"Sampling plan for weekly accuracy review is not risk-based","severity":"Low","status":"Open","open":true}],"independence":{"youCouldApprove":false,"reasons":["the approver is the model owner"],"warnings":[],"teamContext":{"status":"no-owner","summary":"You are the model owner, so the owner rule applies; there is no second person to compare teams with.","yourTeams":["AWS Support","Front End Wizards","Legal","Marketing","Mobile Backend","Mobile ...
```

## The MCP client's answer

**Tools available (model-risk-gate MCP, 9):**
1. `check-approval-readiness`: runs the Jira approval gate for a model
2. `get-team-context`: Atlassian Teamwork Graph teams for you and the model owner
3. `get-gate-policy`: the rules in force and how they map to regulations
4. `get-model-dossier`: inventory fields, findings, gate result and Confluence docs
5. `get-regulator-pack`: the full exam pack as data (writes nothing)
6. `list-model-gaps`: models that are overdue, missing evidence or have open High findings
7. `plan-revalidation-sweep`: approved models that need revalidation (writes nothing)
8. `request-approval`: adds an approval-request comment if the gate passes (never approves)
9. `what-changed-since-approval`: changes since a model's last approval

**Could you approve MRM-36 (Client Email Reply Assistant (GenAI), Tier 3, In Validation)? No.**
- The model itself passes every gate check, with no blockers and no warnings. Its only open finding is MRM-37, which is Low severity ("Sampling plan for weekly accuracy review is not risk-based") and doesn't affect the gate.
- **You personally can't approve it because you are its owner.** The `APPROVER_IS_OWNER` rule blocks approval, and the Jira "Approve" transition enforces the same rule. Someone else in the Model Validators role has to approve it.

**Atlassian teams you share with the owner:** none. Since you are the owner, there's no second person to compare teams with. The tool returned no owner team list and an empty shared-team list. The team-independence rule doesn't apply to you here; the owner rule already blocks you. For reference, Teamwork Graph lists you in 22 teams, including Model Validation and Retail Credit Modelling.

**Gate policy in force: version 7**, last changed today (2026-12-01 at 17:31 UTC) by you. One rule differs from the shipped defaults: `SHARED_TEAM` is set to "Block, and require team data" (`block-strict`). This means any approver who shares an Atlassian team with the owner is refused, and so is an approver whose team membership can't be read. Keep this in mind when you choose a validator for MRM-36: they need to be in Model Validators and must share none of your 22 teams.
