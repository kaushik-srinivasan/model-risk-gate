// Which published requirement each gate rule supports. Pure data.
//
// This is the app author's reading of public texts, offered as a starting point for a firm's
// own compliance mapping. It is not legal advice and it is not a claim of compliance.
//  - SR 11-7: Federal Reserve / OCC "Supervisory Guidance on Model Risk Management" (2011);
//    cited by its section headings, because the letter has no numbered paragraphs.
//  - EU AI Act: Regulation (EU) 2024/1689, cited by article.
//  - ISO/IEC 42001:2023 (AI management system), cited by clause or Annex A control.
export const FRAMEWORKS = {
  sr117: 'SR 11-7',
  euAiAct: 'EU AI Act (Regulation (EU) 2024/1689)',
  iso42001: 'ISO/IEC 42001:2023',
};

const MAP = {
  OPEN_HIGH_FINDINGS: {
    sr117: 'Model Validation: material deficiencies are reported and acted on before use',
    euAiAct: 'Art. 9 risk management system',
    iso42001: 'Clause 10.2 nonconformity and corrective action',
  },
  OPEN_MEDIUM_FINDINGS: {
    sr117: 'Model Validation: issues are tracked to resolution',
    euAiAct: 'Art. 9 risk management system',
    iso42001: 'Clause 10.2 nonconformity and corrective action',
  },
  MISSING_EVIDENCE: {
    sr117: 'Model Validation: validation before a model goes into use',
    euAiAct: 'Art. 43 conformity assessment (high-risk systems)',
    iso42001: 'Annex A.6.2.4 AI system verification and validation',
  },
  EVIDENCE_IS_DRAFT: {
    sr117: 'Model Validation: effective challenge by informed, independent people',
    euAiAct: 'Art. 14 human oversight',
    iso42001: 'Annex A.6.2.4 AI system verification and validation',
  },
  STALE_EVIDENCE: {
    sr117: 'Model Validation: periodic review, at least annually; Ongoing Monitoring',
    euAiAct: 'Art. 72 post-market monitoring',
    iso42001: 'Annex A.6.2.6 AI system operation and monitoring',
  },
  MISSING_DOCUMENTATION: {
    sr117: 'Governance, Policies, and Controls: Documentation',
    euAiAct: 'Art. 11 technical documentation',
    iso42001: 'Annex A.6.2.7 AI system technical documentation',
  },
  APPROVER_IS_OWNER: {
    sr117: 'Model Validation: independence from model development and use',
    euAiAct: 'Art. 14 human oversight',
    iso42001: 'Annex A.3.2 AI roles and responsibilities',
  },
  NOT_A_VALIDATOR: {
    sr117: 'Governance, Policies, and Controls: Roles and Responsibilities',
    euAiAct: 'Art. 14 human oversight; Art. 26 deployer obligations (competent oversight staff)',
    iso42001: 'Annex A.3.2 AI roles and responsibilities',
  },
  SHARED_TEAM: {
    sr117: 'Model Validation: independence, including separate reporting lines',
    euAiAct: 'Art. 14 human oversight',
    iso42001: 'Annex A.3.2 AI roles and responsibilities',
  },
  UNKNOWN_APPROVER: {
    sr117: 'Governance, Policies, and Controls: Roles and Responsibilities',
    euAiAct: 'Art. 12 record-keeping',
    iso42001: 'Annex A.6.2.8 AI system recording of event logs',
  },
  AI_RISK_UNCLASSIFIED: {
    sr117: 'Governance, Policies, and Controls: Model Inventory',
    euAiAct: 'Art. 6 classification of high-risk AI systems; Annex III',
    iso42001: 'Clause 6.1.2 AI risk assessment',
  },
  AI_PROHIBITED: {
    sr117: 'Model Development, Implementation, and Use: use consistent with purpose',
    euAiAct: 'Art. 5 prohibited AI practices',
    iso42001: 'Clause 6.1.2 AI risk assessment',
  },
  AI_MISSING_IMPACT_ASSESSMENT: {
    sr117: 'Model Development, Implementation, and Use: limitations and assumptions are assessed',
    euAiAct: 'Art. 27 fundamental rights impact assessment',
    iso42001: 'Clause 6.1.4 and Annex A.5.2 AI system impact assessment',
  },
  AI_MISSING_TECH_DOC: {
    sr117: 'Governance, Policies, and Controls: Documentation',
    euAiAct: 'Art. 11 technical documentation; Annex IV',
    iso42001: 'Annex A.6.2.7 AI system technical documentation',
  },
};
// Rules that share another rule's mapping.
const SAME_AS = { APPROVER_WAS_OWNER: 'APPROVER_IS_OWNER', OWNER_CHANGED_BY_APPROVER: 'APPROVER_IS_OWNER', TEAM_CONTEXT_UNAVAILABLE: 'SHARED_TEAM' };

// What the app records, as opposed to what it refuses.
export const RECORD_MAPPING = [
  { feature: 'Model inventory in Jira (tier, owner, type, dates)', sr117: 'Governance, Policies, and Controls: Model Inventory', euAiAct: 'Art. 49 registration (context only: the EU database is separate)', iso42001: 'Annex A.4 resources for AI systems (inventory of AI resources)' },
  { feature: 'Approval record: who, when, what the gate saw', sr117: 'Governance, Policies, and Controls: Documentation', euAiAct: 'Art. 12 record-keeping', iso42001: 'Annex A.6.2.8 AI system recording of event logs' },
  { feature: 'What changed since approval', sr117: 'Model Validation: Ongoing Monitoring', euAiAct: 'Art. 72 post-market monitoring', iso42001: 'Annex A.6.2.6 AI system operation and monitoring' },
  { feature: 'Regulator pack', sr117: 'Governance, Policies, and Controls: reporting to senior management and the board', euAiAct: 'Art. 21 cooperation with competent authorities', iso42001: 'Clause 9.3 management review' },
];

/** Pure: { sr117, euAiAct, iso42001 } for one rule code, or null for an unknown code. */
export function frameworksFor(code) {
  return MAP[SAME_AS[code] || code] || null;
}

export const MAPPING_DISCLAIMER = 'Mapping is the app author\'s reading of the public texts, as a starting point for a firm\'s own compliance mapping. It is not legal advice and not a claim of compliance.';
