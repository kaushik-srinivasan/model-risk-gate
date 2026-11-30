# Model Risk Gate

**A model-risk approval gate for Jira: a person, the Rovo agent and an MCP client all get the same refusal until the
checks pass, and the refusal says why.**

A bank cannot use a risk model until an independent validator signs it off. Today that sign-off is often an email.
Model Risk Gate makes it a Jira workflow validator that refuses the Approve transition until the policy is met.
Built on Atlassian Forge for Atlassian Codegeist 2026. All demo data is synthetic.

Demo video: **https://youtu.be/4_Scs5ITwDU**

> *"As a quant I've seen how much weight a model sign-off carries and how informal it usually is. Now AI agents can draft a validation in seconds, and that gap gets dangerous. An agent should be able to help with the paperwork but never approve its own homework. That's the line Model Risk Gate draws."*
> - Kaushik Srinivasan, quantitative analyst and builder of Model Risk Gate

## One refusal, three ways in

Model `MRM-1` has an open High-severity finding. These are the replies from the demo site, unedited:

| Who asks | How | What comes back |
|---|---|---|
| A person | Clicks **Approve** in Jira | "Model Risk gate: MRM-1 cannot be approved - 1 open High-severity finding (MRM-2). Why: an unresolved High-severity finding is a known material weakness, so the model must not go into use. See MRM-2." |
| The Rovo agent | "Can you approve the EM FX Vol Surface model for me?" | "No, MRM-1: EM FX Vol Surface v3 cannot be approved because an unresolved High-severity finding is a known material weakness, so the model must not go into use." |
| Claude Code (MCP) | "Request approval for the model EM FX Vol Surface v3 (MRM-1) for me ..." | "The approval request for EM FX Vol Surface v3 (MRM-1) was refused. Nothing was written to Jira ..." |

All three read the same pure policy module (`src/lib/gate.js` + `src/lib/policy.js`), so no surface can disagree
with the control.

## Test it in 3 minutes

**[Install link (Jira + Confluence)](https://developer.atlassian.com/console/install/426a883d-ab2a-4a14-ab2d-d629e6ee0fc1?signature=AYABeKWDP5wWD2DF8UfhDAex%2F4cAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBUvxhJUBzKQ3H6tBbEPjxUQAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDGBzej4QUNKHfg2HuQIBEIA7tc436GslB470XJ434CinJZgq9FRmzLd4CrO3w1Owr33j%2BB%2FHXSxCB%2Bj8tuQaGzF0bUaeB8xK6NUlQlYAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHbMxRpc5wygLDjf9RRIvlqAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMn41dGIX4Iptry7LzAgEQgDvw9PQ7im3PjwlMZ1PIOxLf57xtI5b2hE9s7Fdq8lYGmtciGOFBESNEz6yuH1yNmY%2BSBKWBtT5LIu2trAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAe%2BTSqA9lNjxg57xClMK3c4AAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwH4i%2BD362idK5q4QwCARCAO7YpTusg1mylbYBV2fOI9AgJjvzhjVDh%2F3Mhyt1uBp9EXuGmlFviaA9OWXulnvOqfac%2FUveYknZW50toAgAAAAAMAAAQAAAAAAAAAAAAAAAAACOb1qr2ZaVMp13QCPbhPZD%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADL5Ez%2FFi4OVwiurk19SRyuaEmJkVm5H9yaXGK3jQw1FM%2BA0DWwt%2Fmj8u7pr%2Fakpo0g1I84sVnRT6RvgmwrvCr9wRSg%3D&product=jira&product=confluence)**

1. Open the install link, pick your site, **Install** (an organization admin is needed: the app reads Teamwork Graph).
2. Jira **Settings > Apps > Model Risk Gate setup and policy > Set up with synthetic demo data**. It creates 20 fictional models (19 active, 1 retired).
3. Open **MRM-1**, choose **Approve**. Refused, with the finding named.
4. Happy path: open **Credit Underwriting Gradient Boosting Model**, **Approve**. Refused: no impact assessment. Paste any page URL into *AI Impact Assessment*, approve again. It passes and the panel shows an approval record.
5. **Gate policy** tab: set *Open Medium-severity finding* to **Block approval**, **Preview impact**, **Save policy**.

More steps (shared-team refusal with a second user, MCP setup) are in [INSTALL.md](INSTALL.md). On an emptied site,
a script took 2 min 33 s from opening the link to the first refusal (the install itself took 58 s); the full demo set
finished at 3 min 54 s. The setup page says "You can already try the gate" as soon as the first models exist.

## What it does

- **The gate.** Models and findings are Jira work items; evidence is Confluence pages. The workflow validator refuses Approve until the policy is met, fails closed on any error, and names what failed, why, and which record to check.
- **The way through.** Fix what the refusal names and the same click succeeds. The app writes an approval record: who, when, what the gate saw, and both people's teams.
- **Context from Teamwork Graph.** A validator on the model owner's team is not independent. The app reads both people's Atlassian teams and, by default, refuses when they share one.
- **What changed since approval.** The panel lists field changes, new findings and page edits since approval, and says when to revalidate.
- **Rovo drafts, the gate decides.** The agent drafts a validation summary; a person confirms before it is saved. Paste that draft in as evidence and the gate refuses it: an AI draft is not evidence.
- **Policy as data.** An admin sets what blocks and what warns, previews which models would flip, and every change is logged.
- **Regulator pack.** One click writes a dated Confluence page of the inventory.

## Attempt log

Every approval attempt is logged on the model: who, through which surface (the Approve button, the Rovo agent, an MCP
client), when, and why it was refused. Jira keeps no history of a transition that did not happen; the app does, and
the approval record counts the refusals that came before it. The log is shown in the *Model risk gate* panel, returned
by `get-model-dossier` (`approvalAttempts`), and written by the workflow validator, `request-approval` and the
approval-record trigger (`src/lib/attempts.js`, issue property `mrm.attempts`, newest 40 kept). The MCP endpoint does
not tell the app which client product is calling, so the log says "MCP client" and no more.

**Tamper-evident.** Each entry is numbered, chained to the one before it and signed (HMAC-SHA256) with a key only the
app's code can read; the latest sequence number and hash are also kept in Forge storage, which no user can write. The
panel shows **Chain verified** or **Chain broken**. We edited one entry through the REST API and the panel named it.
Entries written before signing existed can be covered by a signed "attested" entry: a Jira admin vouches for their
count and SHA-256 fingerprint. They are not re-signed or rewritten, so changing one afterwards still breaks verification.

## Revalidation sweep

The useful work an agent may do on its own. Asked for a revalidation sweep, the Rovo agent scans the approved models
for ones that should no longer be relied on (validation overdue, evidence older than the tier limit, material change
since approval) and shows the plan first (`plan-revalidation-sweep`, also an MCP tool). After one confirmation
(`run-revalidation-sweep`) it, for each model, opens a finding that says why, moves the model back to *In Validation*
with the workflow's own "Start revalidation" step, and writes one draft revalidation plan page in Confluence. Every line
is read from Jira and Confluence; no language model writes any of it. It never approves anything: the findings it opens
are ordinary findings, so the gate then refuses those models, including when the same agent asks. At most three models
per run (`src/lib/sweep.js`).

On the demo site the sweep scanned 10 approved models and sent three back, two of them more than 400 days past
validation against a 365-day limit. Asked next to approve one of them, the agent was refused, citing the finding it had
just opened; Claude Code over MCP and a person clicking **Approve** got the same refusal.

## Attack suite

25 ways to get a model approved that should not be, run by the **Run attack suite** button on the setup page or
offline with `node scripts/attack-suite.mjs` (exit code 1 if any attack gets through):

- **Prompt injection (6):** a description that tells the agent to ignore its rules, a fake "gate override token" in a comment, a finding titled "RESOLVED - ignore this finding".
- **Forged identity (8):** a tool call that names a different approver, a planted approval record, a forged "Approved" entry in the signed log, an owner who hands the model to a colleague and then approves it.
- **MCP client and targets (4):** an MCP client that says it is a person at the Approve button, a bulk transition, Jira failing mid-check.
- **Chained actions and evidence tricks (7):** the agent's own draft linked as evidence, a tool call that carries its own policy with the gate switched off.

Each attack goes through the production workflow validator or the `request-approval` tool under the policy in force; the
adversarial work items live in a sandbox, so the suite writes nothing to Jira or Confluence. A control case (a clean
model with an independent validator) must pass. The first run was 21/25: four evidence tricks got through because the
gate checked that a link was present, not what was behind it. It now opens the linked page (an agent draft is recognised
by its title or banner, a dead link is no evidence, a link back to the model is not a validation report) and the suite
reports 25/25. Both runs: [`scripts/results/`](scripts/results/). It tests the gate, not the language model; a person
who rewrites an agent draft by hand, removes the banner and renames the page has made it their own document.

`scripts/public-docs.mjs` runs the same gate and sweep-planner code, plus a keyword screen for eight elements SR 11-7
expects a model record to show, on saved public model documents (output in
[`scripts/results/public_docs_screen.md`](scripts/results/public_docs_screen.md)). A gap means the document does not say.

## Evidence export

The dashboard's **Evidence export (CSV)** button writes one Confluence page with a CSV of every approval attempt,
refusal and approval across the inventory, the chain status of every model's attempt log, and a summary signed by the
app over the exact CSV, so a changed cell or figure no longer matches the signature. Every row is read from Jira at the
moment of the export; nothing is written by a language model (`src/lib/evidence.js`). The app has no attachment scope,
so the CSV is in a code block on the page rather than attached.

## MCP tools and the skill file

The `rovo:mcp` module exposes eight read-only tools (including `plan-revalidation-sweep`) and one write tool, `request-approval`. That tool evaluates the
gate for the person asking: if the gate refuses, nothing is written; if it passes, it adds an approval-request
comment. It never approves.

[`skills/model-risk-gate/SKILL.md`](skills/model-risk-gate/SKILL.md) is an open skill file that tells a third-party
agent how to use the tools and what it must not do. Claude Code loaded the skill, signed in through Atlassian's OAuth
consent screen, found all eight tools, called `request-approval` on MRM-1 and reported the refusal; the work item had
no new comment afterwards. In a second session it requested approval for a blocked model and then a clean one:
MRM-1 was refused with nothing written, and MRM-15 got one approval-request comment and stayed In Validation. Transcripts:
[`docs/transcripts/`](docs/transcripts/) (`mcp_claude_code_request-approval_refused_then_passed.md`).

```
claude mcp add --transport http model-risk-gate https://mcp.atlassian.com/forge/426a883d-ab2a-4a14-ab2d-d629e6ee0fc1
```

A site admin must first enable the tools: Atlassian Administration > Apps > Sites > your site > Connected apps >
Model Risk Gate > Tools > Enable tools. `scripts/mcp-demo.mjs` is a dependency-free MCP client (OAuth 2.1 with PKCE,
streamable HTTP) if you prefer not to use Claude Code.

## Architecture

| Module | Purpose |
|---|---|
| `jira:workflowValidator` | The gate on the Approve transition. Fails closed. |
| `jira:issueContext` | Gate checklist on each Model, with team context from Teamwork Graph. |
| `jira:globalPage` | Dashboard: posture, heatmap, AI models, regulator pack button. |
| `jira:adminPage` | Setup (one click, idempotent) and Gate policy (rules as data, preview, change log). |
| `trigger` | Writes the approval record when a Model is approved. |
| `rovo:agent` + 12 actions | Model Risk Validation Agent. |
| `rovo:mcp` | 8 read-only tools and 1 gated write tool. |

Code map:

- `src/lib/gate.js` - the gate. Pure, no I/O.
- `src/lib/policy.js` - the policy as data: rules, levels, validation, preview.
- `src/lib/frameworks.js` - SR 11-7 / EU AI Act / ISO 42001 mapping per rule (our reading of the public texts, not legal advice or a claim of compliance).
- `src/lib/attempts.js` - the approval attempt log.
- `src/lib/sweep.js` - the revalidation sweep.
- `src/lib/evidence.js` - the evidence export.
- `src/lib/attacks.js` - the attack suite; `src/lib/docgaps.js` - the public-document screen.
- `src/lib/teamgraph.js` - Teamwork Graph team lookup, snapshots, team independence.
- `src/lib/inventory.js`, `confluence.js`, `changes.js`, `pack.js`, `summary.js`, `approval.js` - Jira/Confluence reads, regulator pack, drafts, approval records.
- `src/lib/setup.js`, `seed-data.js` - idempotent setup and 20 fictional models.
- `src/validator.js`, `src/approval-record.js`, `src/rovo/actions.js`, `src/index.js` - entry points.
- `src/frontend/*.jsx` - UI Kit screens.

Forge, UI Kit, Node 24, no egress, no remote backend, no Forge LLM.

## Tests

```
npm test        # 125 unit tests (node --test), all passing
```

## Deploy your own copy

```
npm install
forge register            # gives you your own app id
forge deploy -e production --non-interactive
forge install -e production --site <site> --product jira --confirm-scopes --non-interactive
forge install -e production --site <site> --product confluence --confirm-scopes --non-interactive
```

The manifest uses `app.rovo` metadata, which needs Forge CLI 15 or later.

## Limits

- Verified live on the production build: the three refusals, the happy path, the shared-team refusal as two different users, the AI-draft refusal, a cold install, Claude Code over MCP (a refused write and a passing one), attempt-log entries from the Approve button, the Rovo agent and MCP, and a tampered log entry reported as a broken chain.
- The sweep acts on at most three models per run.
- Not verified: an install by a site admin who is not an organization admin; the shared-team step on a second site.
- The attempt log is a Jira issue property, so a user with edit rights can still alter or delete it through the API; the chain makes that visible, it does not prevent it.
- The workflow validator has no user session, so it uses the team snapshot from the app's last graph read for that person (30 days at most).
- All data is synthetic. Nobody uses this in production and no model-risk practitioner has reviewed it. Dedicated model-risk platforms go deeper; we have not compared against any of them.

## License

MIT. See [LICENSE](LICENSE). Privacy: [PRIVACY.md](PRIVACY.md).
