// Which published requirement each gate rule supports. Pure data.
//
// This is the app author's reading of public texts, offered as a starting point for a firm's
// own compliance mapping. It is not legal advice and it is not a claim of compliance.
//  - SR 26-2: Federal Reserve / OCC / FDIC "Supervisory Guidance on Model Risk Management" (17 April 2026),
//    which superseded SR 11-7 (2011); cited by its section headings, because it has no numbered paragraphs.
//    The guidance says of itself that it sets no enforceable standards, and that generative and agentic AI
//    models are outside its scope. The key below is still called sr117 for compatibility.
//  - EU AI Act: Regulation (EU) 2024/1689, cited by article.
//  - ISO/IEC 42001:2023 (AI management system), cited by clause or Annex A control.
export const FRAMEWORKS = {
  sr117: 'SR 26-2 (replaced SR 11-7 in 2026)',
  euAiAct: 'EU AI Act (Regulation (EU) 2024/1689)',
  iso42001: 'ISO/IEC 42001:2023',
};

const MAP = {
  OPEN_HIGH_FINDINGS: {
    sr117: 'Model Validation and Monitoring: validation identifies limitations and errors, and whether corrective action is warranted',
    euAiAct: 'Art. 9 risk management system',
    iso42001: 'Clause 10.2 nonconformity and corrective action',
  },
  OPEN_MEDIUM_FINDINGS: {
    sr117: 'Governance and Controls: Documentation (tracking of recommendations, responses and exceptions)',
    euAiAct: 'Art. 9 risk management system',
    iso42001: 'Clause 10.2 nonconformity and corrective action',
  },
  MISSING_EVIDENCE: {
    sr117: 'Model Validation and Monitoring: validation generally occurs prior to a model\'s first use',
    euAiAct: 'Art. 43 conformity assessment (high-risk systems)',
    iso42001: 'Annex A.6.2.4 AI system verification and validation',
  },
  EVIDENCE_IS_DRAFT: {
    sr117: 'Overview: effective challenge by objective experts with sufficient independence',
    euAiAct: 'Art. 14 human oversight',
    iso42001: 'Annex A.6.2.4 AI system verification and validation',
  },
  INCOMPLETE_REPORT: {
    sr117: 'Components of Model Validation: Conceptual Soundness, Outcomes Analysis, Ongoing Model Monitoring',
    euAiAct: 'Art. 11 technical documentation; Art. 15 accuracy and robustness',
    iso42001: 'Annex A.6.2.4 AI system verification and validation',
  },
  REPORT_RESULTS: {
    sr117: 'Components of Model Validation: Outcomes Analysis (back-testing against stated thresholds); Documentation',
    euAiAct: 'Art. 15 accuracy and robustness (declared accuracy metrics)',
    iso42001: 'Annex A.6.2.4 AI system verification and validation',
  },
  OWNER_UNKNOWN: {
    sr117: 'Overview: effective challenge by objective experts with sufficient independence; Governance: roles and responsibilities (model owners)',
    euAiAct: 'Art. 14 human oversight; Art. 17 quality management (accountability)',
    iso42001: 'Clause 5.3 roles, responsibilities and authorities',
  },
  REVALIDATION_REQUIRED: {
    sr117: 'Model Validation and Monitoring: ongoing monitoring and periodic review; models are revalidated when they change or perform poorly',
    euAiAct: 'Art. 72 post-market monitoring',
    iso42001: 'Annex A.6.2.6 AI system operation and monitoring',
  },
  AGENT_CANNOT_SIGN_OFF: {
    sr117: 'Overview: effective challenge by objective, informed parties with sufficient independence (out-of-scope AI agents are a firm control)',
    euAiAct: 'Art. 14 human oversight',
    iso42001: 'Annex A.9.2 processes for responsible use of AI systems',
  },
  STALE_EVIDENCE: {
    sr117: 'Model Validation and Monitoring: timing and frequency of validation; Ongoing Model Monitoring',
    euAiAct: 'Art. 72 post-market monitoring',
    iso42001: 'Annex A.6.2.6 AI system operation and monitoring',
  },
  MISSING_DOCUMENTATION: {
    sr117: 'Governance and Controls: Documentation',
    euAiAct: 'Art. 11 technical documentation',
    iso42001: 'Annex A.6.2.7 AI system technical documentation',
  },
  APPROVER_IS_OWNER: {
    sr117: 'Overview: effective challenge needs sufficient independence to maintain objectivity',
    euAiAct: 'Art. 14 human oversight',
    iso42001: 'Annex A.3.2 AI roles and responsibilities',
  },
  NOT_A_VALIDATOR: {
    sr117: 'Governance and Controls: Roles and Responsibilities',
    euAiAct: 'Art. 14 human oversight; Art. 26 deployer obligations (competent oversight staff)',
    iso42001: 'Annex A.3.2 AI roles and responsibilities',
  },
  SHARED_TEAM: {
    sr117: 'Governance and Controls: Roles and Responsibilities (conflicts of interest between development and validation groups)',
    euAiAct: 'Art. 14 human oversight',
    iso42001: 'Annex A.3.2 AI roles and responsibilities',
  },
  UNKNOWN_APPROVER: {
    sr117: 'Governance and Controls: Roles and Responsibilities (well-defined accountability)',
    euAiAct: 'Art. 12 record-keeping',
    iso42001: 'Annex A.6.2.8 AI system recording of event logs',
  },
  AI_RISK_UNCLASSIFIED: {
    sr117: 'Governance and Controls: Model Inventory',
    euAiAct: 'Art. 6 classification of high-risk AI systems; Annex III',
    iso42001: 'Clause 6.1.2 AI risk assessment',
  },
  AI_PROHIBITED: {
    sr117: 'Model Use: a model used beyond its intended purpose',
    euAiAct: 'Art. 5 prohibited AI practices',
    iso42001: 'Clause 6.1.2 AI risk assessment',
  },
  AI_MISSING_IMPACT_ASSESSMENT: {
    sr117: 'Model Use: a clear understanding of a model\'s limitations',
    euAiAct: 'Art. 27 fundamental rights impact assessment',
    iso42001: 'Clause 6.1.4 and Annex A.5.2 AI system impact assessment',
  },
  AI_MISSING_TECH_DOC: {
    sr117: 'Governance and Controls: Documentation',
    euAiAct: 'Art. 11 technical documentation; Annex IV',
    iso42001: 'Annex A.6.2.7 AI system technical documentation',
  },
};
// Rules that share another rule's mapping.
const SAME_AS = { APPROVER_WAS_OWNER: 'APPROVER_IS_OWNER', OWNER_CHANGED_BY_APPROVER: 'APPROVER_IS_OWNER', TEAM_CONTEXT_UNAVAILABLE: 'SHARED_TEAM' };

// What the app records, as opposed to what it refuses.
export const RECORD_MAPPING = [
  { feature: 'Model inventory in Jira (tier, owner, type, dates)', sr117: 'Governance and Controls: Model Inventory', euAiAct: 'Art. 49 registration (context only: the EU database is separate)', iso42001: 'Annex A.4 resources for AI systems (inventory of AI resources)' },
  { feature: 'Approval record: who, when, what the gate saw', sr117: 'Governance and Controls: Documentation', euAiAct: 'Art. 12 record-keeping', iso42001: 'Annex A.6.2.8 AI system recording of event logs' },
  { feature: 'What changed since approval', sr117: 'Model Validation and Monitoring: Ongoing Model Monitoring', euAiAct: 'Art. 72 post-market monitoring', iso42001: 'Annex A.6.2.6 AI system operation and monitoring' },
  { feature: 'Regulator pack', sr117: 'Governance and Controls: clear policies and effective controls', euAiAct: 'Art. 21 cooperation with competent authorities', iso42001: 'Clause 9.3 management review' },
];

/** Pure: { sr117, euAiAct, iso42001 } for one rule code, or null for an unknown code. */
export function frameworksFor(code) {
  return MAP[SAME_AS[code] || code] || null;
}

export const MAPPING_DISCLAIMER = 'Mapping is the app author\'s reading of the public texts, as a starting point for a firm\'s own compliance mapping. It is not legal advice and not a claim of compliance.';
