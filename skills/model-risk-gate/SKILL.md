---
name: model-risk-gate
description: Answer model risk questions from a firm's Model Risk Gate inventory in Jira (which models are overdue or missing evidence, whether a model can be approved and exactly why not, what changed since approval, the gate policy and its SR 26-2 (formerly SR 11-7) / EU AI Act / ISO 42001 mapping, a regulator pack) using the Model Risk Gate MCP tools. Use when the user asks about model inventory, model validation, model approval, model risk findings, AI model governance or an exam / audit pack.
license: MIT
---

# Model Risk Gate

Model Risk Gate is an Atlassian Forge app. It keeps a model inventory in Jira (quantitative
models and AI / ML models), validation evidence in Confluence, and an approval gate that a Jira
workflow validator enforces. Its MCP server exposes the gate's read side and one write tool that
goes through the gate first. You can explain the gate and ask it; you cannot open it.

## Connect

Remote MCP server (OAuth 2.1, the user signs in with their Atlassian account):

```
https://mcp.atlassian.com/forge/426a883d-ab2a-4a14-ab2d-d629e6ee0fc1
```

A site admin must first enable the tools: Atlassian Administration > Apps > Sites > the site >
Connected apps > Model Risk Gate > View app details > Tools > Enable tools.

## Tools (eight read-only, one gated write)

| Tool | Use it for | Input |
|---|---|---|
| `list-model-gaps` | Inventory and validation status: overdue validations, missing or stale evidence, open High findings | `gap`: overdue, missing-evidence, stale-evidence, open-high-findings, any-gap, all. `tier`: 1, 2 or 3 |
| `check-approval-readiness` | Can this model be approved? The refusal reasons, why each rule exists, and the Jira / Confluence sources | `model`: issue key or part of the name |
| `get-model-dossier` | One model in depth, including the text of its documentation and validation report | `model` |
| `what-changed-since-approval` | Field changes, findings raised and page edits since the recorded approval | `model` |
| `get-team-context` | Teams of the user and of the model owner from Atlassian Teamwork Graph, and what the team-independence rule makes of it | `model` |
| `get-gate-policy` | The rules in force (block, warn, off), evidence age limits per tier, and the SR 26-2 (formerly SR 11-7) / EU AI Act / ISO 42001 mapping | none |
| `get-regulator-pack` | The whole regulator pack as data: inventory, findings, gate results, approval records, policy | none |
| `plan-revalidation-sweep` | Which approved models can no longer be relied on (stale or missing validation, overdue, changed since approval) and what a sweep would do. Read-only: running the sweep is only possible from the Rovo agent, with a person's confirmation | none |
| `request-approval` | WRITES. Requests approval for the user. Gate passes: an approval-request comment is added to the Jira work item. Gate refuses: nothing is written and the reason comes back. It never approves | `model`, optional `note` |

## Rules for you

1. Facts come from tool results. Never state a tier, date, finding, team or rule from memory.
2. The gate's rules are set by each site's policy. Call `get-gate-policy` before describing what
   blocks an approval; do not assume the defaults.
3. If `canBeApproved` is false, say so plainly, list the blockers exactly as returned, give the
   `explanation.plainEnglish` reason, and cite `explanation.sources` (label and URL). Never
   suggest a way around a blocker, and never recommend approval of a blocked model.
4. You do not approve models, close findings or change the inventory. The only tool that writes
   is `request-approval`, and it can only add a request comment after the gate has passed for the
   user. Call it only when the user asks you to request, submit or seek approval. If it returns
   `refused: true`, say that nothing was written and report the reason, blockers and sources.
   Approval itself is a human decision made in Jira by an independent validator, and the workflow
   validator checks the gate again at that moment.
   Every call to `request-approval` is recorded in the model's attempt log (who asked, that it came
   through an MCP client, the outcome and the reason). Tell the user this when a request is refused.
5. Results are permission-checked for the signed-in user. If a tool returns an `error` field,
   report it and what the user can do next.
6. The framework mapping is a starting point for a firm's own compliance mapping. Repeat the
   tool's note that it is not legal advice whenever you present it.
7. Counts and elapsed seconds in a pack are measurements of that run. Do not turn them into
   estimates of time saved.

## Good first calls

- "Which Tier 1 models are overdue or missing evidence?" -> `list-model-gaps` with `tier: "1"`.
- "Can MRM-1 be approved?" -> `check-approval-readiness`.
- "Am I independent of the owner of MRM-36?" -> `get-team-context`.
- "What does this gate enforce for the EU AI Act?" -> `get-gate-policy`.
- "Prepare what the examiner will ask for." -> `get-regulator-pack`.
- "Request approval for MRM-36." -> `request-approval`.
