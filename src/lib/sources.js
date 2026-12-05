// What supervisors and a public review have said about model sign-off, quoted word for word with a link.
// These passages are context for why the gate's rules exist. They are NOT endorsements of this app, and
// none of the bodies quoted has reviewed it. Each quote was checked against the text of the linked document.
export const SOURCES_NOTE = 'Quoted for context only. None of these bodies has reviewed or endorsed Model Risk Gate, and quoting them is not a claim of compliance.';

export const REGULATORY_SOURCES = [
  {
    id: 'sr26-2-effective-challenge',
    body: 'Federal Reserve, OCC and FDIC',
    document: 'SR 26-2, Supervisory Guidance on Model Risk Management (17 April 2026), Section III',
    status: 'In force. It superseded SR 11-7.',
    url: 'https://www.federalreserve.gov/supervisionreg/srletters/SR2602a1.pdf',
    quote: 'Effective challenge is performed by individuals with the appropriate expertise to conduct a critical and objective challenge, sufficient independence to maintain objectivity, as well as the organizational standing and influence to effect any change.',
    rules: ['APPROVER_IS_OWNER', 'NOT_A_VALIDATOR', 'SHARED_TEAM'],
  },
  {
    id: 'sr26-2-before-first-use',
    body: 'Federal Reserve, OCC and FDIC',
    document: 'SR 26-2, Supervisory Guidance on Model Risk Management (17 April 2026), Section V',
    status: 'In force.',
    url: 'https://www.federalreserve.gov/supervisionreg/srletters/SR2602a1.pdf',
    quote: 'Validation generally occurs prior to a model\'s first use.',
    rules: ['MISSING_EVIDENCE', 'INCOMPLETE_REPORT'],
  },
  {
    id: 'sr26-2-genai-scope',
    body: 'Federal Reserve, OCC and FDIC',
    document: 'SR 26-2, Supervisory Guidance on Model Risk Management (17 April 2026), footnote 3',
    status: 'In force.',
    url: 'https://www.federalreserve.gov/supervisionreg/srletters/SR2602a1.pdf',
    quote: 'Generative AI and agentic AI models are novel and rapidly evolving. As such, they are not within the scope of this guidance. Nonetheless, a banking organization\'s risk management and governance practices should guide the determination of appropriate governance and controls for any tools, processes, or systems not covered in this document.',
    rules: ['EVIDENCE_IS_DRAFT'],
  },
  {
    id: 'sr11-7-no-stake',
    body: 'Federal Reserve and OCC',
    document: 'SR 11-7 / OCC Bulletin 2011-12, Supervisory Guidance on Model Risk Management (4 April 2011), Section V',
    status: 'Superseded by SR 26-2 on 17 April 2026. Quoted as the guidance most bank policies were written against.',
    url: 'https://www.federalreserve.gov/boarddocs/srletters/2011/sr1107a1.pdf',
    quote: 'Generally, validation should be done by people who are not responsible for development or use and do not have a stake in whether a model is determined to be valid.',
    rules: ['APPROVER_IS_OWNER'],
  },
  {
    id: 'jpm-task-force-2013',
    body: 'JPMorgan Chase & Co. Management Task Force (the firm\'s own published review, not a regulator)',
    document: 'Report Regarding 2012 CIO Losses (16 January 2013), pages 13-14',
    status: 'Public report.',
    url: 'https://web.archive.org/web/20131231135201/http://files.shareholder.com/downloads/ONE/2272984969x0x628656/4cb574a0-0bf5-4728-9582-625e4519b5ab/Task_Force_Report.pdf',
    quote: 'the model suffered from significant operational shortcomings that received inadequate scrutiny by CIO Market Risk, the Model Review Group, and the model\'s developer in the model approval process. Moreover, although the model produced significantly different results from its predecessor, the personnel involved in reviewing and approving the new model required only limited back-testing.',
    rules: ['INCOMPLETE_REPORT'],
  },
];
