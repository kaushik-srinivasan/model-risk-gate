// Central naming for everything the app creates or looks up in Jira / Confluence.
// Field ids differ per site, so the app always discovers them by NAME at runtime.
// Project / space keys are chosen by the admin at setup (defaults below) so the app never
// collides with an existing project. Runtime code reads them through client.keys().
export const DEFAULT_KEYS = { projectKey: 'MRM', spaceKey: 'MRM' };
export const PROJECT_NAME = 'Model Risk Management';
export const SPACE_NAME = 'Model Risk Management';

// Project property that marks a project as created/managed by this app.
export const MARKER_PROPERTY = 'model-risk-app';
// Issue properties: the approval record, and the ids of draft pages the agent published.
export const APPROVAL_PROPERTY = 'mrm.approval';
export const DRAFTS_PROPERTY = 'mrm.drafts';
// Issue property: the audit trail of approval attempts (refused ones included).
export const ATTEMPTS_PROPERTY = 'mrm.attempts';
// Project role whose members may approve models (independent validators).
export const VALIDATOR_ROLE = 'Model Validators';

export const ISSUE_TYPES = {
  model: { name: 'Model', description: 'A quantitative model in the model risk inventory.' },
  finding: { name: 'Finding', description: 'A validation finding raised against a model.' },
};

export const LINK_TYPE = { name: 'Model Finding', outward: 'has finding', inward: 'is a finding on' };

export const TIERS = ['Tier 1', 'Tier 2', 'Tier 3'];
// The evidence-freshness limits and every other gate rule live in policy.js (admin-configurable).
export const SEVERITIES = ['High', 'Medium', 'Low'];
export const MODEL_TYPES = ['Pricing', 'Market Risk', 'Credit Risk', 'ALM / Liquidity', 'Financial Crime', 'AI / ML'];

export const AI_RISK_CLASSES = ['Prohibited practice', 'High-risk', 'Limited risk', 'Minimal risk'];

const CF = 'com.atlassian.jira.plugin.system.customfieldtypes:';

// logical name -> Jira custom field definition
export const FIELDS = {
  tier: { name: 'Model Tier', type: `${CF}select`, searcherKey: `${CF}multiselectsearcher`, options: TIERS },
  modelType: { name: 'Model Type', type: `${CF}select`, searcherKey: `${CF}multiselectsearcher`, options: MODEL_TYPES },
  owner: { name: 'Model Owner', type: `${CF}textfield`, searcherKey: `${CF}textsearcher` },
  // The owner as a Jira user: this is what the independence rule compares the approver with.
  ownerUser: { name: 'Model Owner (User)', type: `${CF}userpicker`, searcherKey: `${CF}userpickergroupsearcher` },
  validationDue: { name: 'Validation Due', type: `${CF}datepicker`, searcherKey: `${CF}daterange` },
  lastValidated: { name: 'Last Validated', type: `${CF}datepicker`, searcherKey: `${CF}daterange` },
  evidence: { name: 'Validation Evidence', type: `${CF}url`, searcherKey: `${CF}exacttextsearcher` },
  documentation: { name: 'Model Documentation', type: `${CF}url`, searcherKey: `${CF}exacttextsearcher` },
  severity: { name: 'Finding Severity', type: `${CF}select`, searcherKey: `${CF}multiselectsearcher`, options: SEVERITIES },
  // AI governance (EU AI Act / ISO 42001). Optional: a site set up before these existed keeps
  // working, and its AI models simply show as "not classified" until setup is run again.
  aiRiskClass: { name: 'AI Risk Class', type: `${CF}select`, searcherKey: `${CF}multiselectsearcher`, options: AI_RISK_CLASSES, optional: true },
  aiImpactAssessment: { name: 'AI Impact Assessment', type: `${CF}url`, searcherKey: `${CF}exacttextsearcher`, optional: true },
};
export const REQUIRED_FIELD_COUNT = Object.values(FIELDS).filter((f) => !f.optional).length;

// Model lifecycle workflow. Category is only used when the status has to be created.
export const WORKFLOW_NAME = 'MRM Model Lifecycle';
export const WORKFLOW_SCHEME_NAME = 'MRM Model Risk Workflow Scheme';
export const STATUSES = {
  draft: { name: 'Draft', category: 'TODO' },
  inValidation: { name: 'In Validation', category: 'IN_PROGRESS' },
  approved: { name: 'Approved', category: 'DONE' },
  retired: { name: 'Retired', category: 'DONE' },
};
export const TRANSITIONS = {
  submit: 'Submit for validation',
  approve: 'Approve',
  sendBack: 'Return to developer',
  revalidate: 'Start revalidation',
  retire: 'Retire',
};

// Key of the jira:workflowValidator module in manifest.yml
export const VALIDATOR_MODULE_KEY = 'mrm-approval-gate';

// Confluence parent pages
export const PARENTS = {
  docs: 'Model Documentation',
  reports: 'Validation Reports',
  summaries: 'Validation Summaries (agent drafts)',
  packs: 'Regulator Packs',
  aiAssessments: 'AI Impact Assessments',
};
// Forge storage keys (per installation): the gate policy, its change log, and team snapshots
// read from Teamwork Graph (one per person, so the workflow validator can use them).
// Read-only published copy of the policy on the app's Jira project, for contexts that cannot see
// the Jira installation's storage (Rovo / MCP calls routed through the Confluence installation).
export const POLICY_MIRROR_PROPERTY = 'model-risk-policy';
export const POLICY_KEY = 'policy';
export const POLICY_LOG_KEY = 'policy-log';
export const TEAMS_KEY_PREFIX = 'teams-';
// A team snapshot older than this is not trusted by the gate.
export const TEAM_SNAPSHOT_MAX_AGE_DAYS = 30;
