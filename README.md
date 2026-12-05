# Model Risk Gate

A Forge app that keeps a model inventory in Jira, validation evidence in Confluence, and an
approval gate that a Jira workflow validator enforces. The Rovo agent, the MCP tools, the work
item panel and the dashboard all read the same policy module, so none of them can disagree with
the control. All demo data is synthetic.

## What is in the app

| Module | Purpose |
|---|---|
| `jira:workflowValidator` | The gate on the Approve transition. Fails closed. |
| `jira:issueContext` | Gate checklist on each Model, including team context from Teamwork Graph. |
| `jira:globalPage` | Dashboard: posture, heatmap, AI models, regulator pack button. |
| `jira:adminPage` | Setup tab (one click, idempotent) and Gate policy tab (rules as data, preview, change log). |
| `trigger` | Writes the approval record when a Model is approved. |
| `rovo:agent` + 12 `action` | Model Risk Validation Agent, including the revalidation sweep. |
| `rovo:mcp` | MCP server: 8 read-only tools and 1 write tool (`request-approval`) that goes through the gate first. |

## Code map

- `src/lib/gate.js` - the gate. Pure, no I/O.
- `src/lib/policy.js` - the policy as data: rules, levels, validation, preview.
- `src/lib/frameworks.js` - SR 26-2 (formerly SR 11-7) / EU AI Act / ISO 42001 mapping per rule.
- `src/lib/teamgraph.js` - Teamwork Graph team lookup, snapshots, team independence.
- `src/lib/inventory.js`, `confluence.js`, `changes.js`, `pack.js`, `summary.js`, `approval.js` - reading Jira and Confluence, the regulator pack, drafts, approval records.
- `src/lib/report-screen.js` - reads the linked validation report: the sections the policy requires for the tier must be present and written.
- `src/lib/report-facts.js` - reads the report's Key results: back-test period, sample size, metric, threshold and result must be stated, in range for the tier, consistent, and about this work item (model, tier and validation date as in Jira).
- `src/lib/sources.js` - passages from SR 26-2, SR 11-7 and a public report, quoted with links (context, not endorsements).
- `src/lib/evidence.js` - evidence export: every attempt, refusal and approval as CSV with a signed summary.
- `src/lib/attacks.js` - the attack suite: 33 attempts to get a model approved that should not be, run through the validator and the request-approval tool in a sandbox that writes nothing.
- `src/lib/docgaps.js` - keyword screen of model documentation against SR 26-2 elements (used by `scripts/public-docs.mjs`).
- `src/lib/setup.js`, `seed-data.js` - idempotent setup and 20 fictional models.
- `src/validator.js`, `src/approval-record.js`, `src/rovo/actions.js`, `src/index.js` - entry points.
- `src/frontend/*.jsx` - UI Kit screens.
- `skills/model-risk-gate/SKILL.md` - skill file for third-party agents that use the MCP tools.

## Tests

```
npm test                          # 165 unit tests, node --test, no dependencies beyond Node
node scripts/attack-suite.mjs     # 33 attacks against a stand-in site: 30 refused with the rule named, 3 recorded only as a
                                  # request (never approved), plus 3 clean cases that must pass; exit code 1 otherwise
node scripts/replay-london-whale.mjs  # the 2012 CIO VaR model approval rebuilt from public reports, through the gate
node scripts/public-docs.mjs DIR  # documentation screen + gate + sweep planner on saved public model documentation
```

## Deploy

```
forge deploy -e production --non-interactive
forge install --upgrade -e production --site <site> --product jira --confirm-scopes --non-interactive
forge install --upgrade -e production --site <site> --product confluence --confirm-scopes --non-interactive
```

The manifest uses `app.rovo` metadata, which needs Forge CLI 15 or later. The app has no egress
and no remote backend. Installing it needs an organization admin, because it requests the
Teamwork Graph read scopes for users and teams.

## Try the MCP server

A site admin enables the tools: Atlassian Administration > Apps > Sites > the site > Connected
apps > Model Risk Gate > View app details > Tools > Enable tools (for both the Jira and the
Confluence entry of the app). Then, with any MCP client, add
`https://mcp.atlassian.com/forge/<appId>`, or use the dependency-free demo client:

```
node scripts/mcp-demo.mjs login
node scripts/mcp-demo.mjs tools
node scripts/mcp-demo.mjs call check-approval-readiness '{"model":"MRM-1"}'
```

## Scripts

- `scripts/seed.mjs` - runs the same setup steps from a terminal with an API token.
- `scripts/reset.mjs --yes-delete` - removes everything setup created. Development sites only.
- `scripts/mcp-demo.mjs` - minimal MCP client (OAuth 2.1 with PKCE, streamable HTTP).

## Transcripts (docs/transcripts)

Captured on the demo site with the production build; unedited apart from cut tool results.
- `three_way_MRM-1_one_asker.txt` - one model, one person: the Jira refusal, the Rovo answer and an MCP client call give the same blockers.
- `01_tier1_gaps.txt` ... `04_draft_summary.txt` - Rovo agent answers (gaps, approval readiness, stale evidence, a draft that states only gate-verified facts).
- `mcp_client_requests_MRM-1_MRM-15.md`, `mcp_client_tools_team_policy_MRM-36.md` - An MCP client session.
- `attack_suite.txt` - the current attack-suite run. `london_whale_replay.md` - the public-record replay, with sources and caveats.
