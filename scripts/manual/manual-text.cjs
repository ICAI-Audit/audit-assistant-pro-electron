// Fixed text of the user manual (T-117): everything that is not a screen page. Edit here, then run
// `node scripts/manual/build-manual.cjs` to rebuild docs/User_Manual.docx and the PDF.
module.exports = {
  title: 'ICAI VERA',
  subtitle: 'Tax Audit Assistant: User Manual',
  edition: 'Beta v0.9.1',
  date: '2 December 2026',
  coverNote: 'Prepared with a dummy client (Sample Traders Pvt Ltd). All names, numbers and figures in this manual are fictional.',

  disclaimer: [
    'This tool assists the auditor. It does not replace your professional judgment, and it does not give legal or tax advice.',
    'Every figure and every answer, including those the tool fills in for you, must be checked by you before you sign.',
    'Check the current Income-tax Act, Rules, CBDT notifications and ICAI guidance yourself. The Form 3CD library in this version is tagged for AY 2025-26.',
    'You remain responsible for the report, for the evidence behind it and for the filing.',
  ],
  limits: [
    'No portal filing: nothing is sent to the Income-tax portal.',
    'No schema upload: the tool does not produce the portal\'s upload file.',
    'Clause capture is manual: you type and review each clause; the tool pre-fills only what the client master holds.',
    'Form 3CD, Form 3CA/3CB and Form No. 26 downloads are drafts for your review.',
    'GST, TDS and purchase-register imports are outside this beta.',
    'Use dummy or masked data when you test; do not attach confidential client documents to feedback.',
  ],

  steps: [
    ['Sign in', 'Open the app. Create your account on the Sign Up tab the first time, then use Log In. "Remember this email" saves your email only.'],
    ['Add the client', 'Admin Settings, Clients, Add Client. A PAN is required; add CIN (company) or LLPIN (LLP) if you have it.'],
    ['Create the engagement', 'Assignments, New Engagement. Choose the client, type (Tax) and financial year. Open the card to make it current.'],
    ['Fill the set-up', 'Tax Audit, Setup and Applicability: turnover and cash percentages, then Recalculate Applicability and Save Setup. Complete Acceptance and Eligibility.'],
    ['Work the clauses and review', 'Open the 3CD Clause Workspace (or Form No. 26 for tax year 2026-27 on). Fill each clause, attach evidence, mark Prepared, Reviewed, Approve. Check Review Summary, then download.'],
  ],

  workflow: {
    caption: 'How the modules connect: facts flow from the client record into set-up, then into clauses, review and the final documents.',
    boxes: [
      ['Admin Settings', 'Firm and clients (PAN)'],
      ['Assignments', 'Engagement per client and year'],
      ['Permanent File', 'Standing client facts'],
      ['Appointment & Engagement', 'Letters, checklist, declarations'],
      ['Compliance Applicability', 'Which audits apply'],
      ['Materiality & Risk', 'Planning'],
      ['Tax Audit', 'Setup, clauses, review'],
      ['Evidence Vault', 'Proof linked to clauses'],
      ['Review Notes', 'Reviewer comments'],
      ['Completion', 'Sign-off and lock'],
    ],
  },

  faq: [
    ['Which form do I use: 3CD or Form No. 26?', 'The tool chooses by the engagement year. Up to FY 2025-26 you get Form 3CA/3CB with 3CD. From tax year 2026-27 you get Form No. 26.'],
    ['What does the yellow "AY review required" mean?', 'The engagement year is later than the year the Form 3CD library is tagged for. Nothing is broken: confirm that the Rules and notifications have not changed before you rely on a draft.'],
    ['Why is Attach greyed out?', 'Choose an evidence file in the list first. If the list is empty, use Upload and Link or add the file in the Evidence Vault.'],
    ['Why does Status show a code such as private_limited_company?', 'Status is copied from the client\'s constitution. It is only a label for the report; correct the constitution in Permanent File if it is wrong.'],
    ['My changes are gone. Why?', 'Most pages need their Save button (Save Setup, Save Checklist, Save Tracker, Save Programme). Press it before you leave the page.'],
    ['Can I use the tool for client data?', 'Beta users should prefer test or masked data. Do not attach confidential documents to feedback.'],
    ['Can the tool file on the portal?', 'No. It prepares drafts. Filing is done by you on the portal.'],
    ['Financial Statement Review will not open.', 'It opens for clients set as Company, LLP, Partnership or Proprietorship. Clients set as Private Limited or Unlisted Public Company do not open yet: set the constitution to Company until this is fixed.'],
  ],

  glossary: [
    ['3CA / 3CB', 'The audit report forms: 3CA if the accounts are audited under another law, 3CB if not.'],
    ['3CD', 'The statement of particulars that goes with Form 3CA or 3CB. It has 49 clauses.'],
    ['Form No. 26', 'The report form under the Income-tax Act, 2025, used for tax year 2026-27 onwards.'],
    ['Clause', 'One numbered item of Form 3CD or Form No. 26 that you complete.'],
    ['Prefill', 'Data the tool copies in for you from the client master and set-up.'],
    ['Evidence Vault', 'The engagement\'s store of files. Clauses link to files in it.'],
    ['Attach / Upload and Link', 'Attach links a file already in the Vault. Upload and Link adds a new file and links it.'],
    ['Needs Review', 'A reminder that something is missing or needs your judgment.'],
    ['Prepared / Reviewed / Approve', 'The three steps a clause goes through: done by the preparer, checked by the reviewer, approved by the signing partner.'],
    ['AY / Tax year', 'Assessment year under the 1961 Act; tax year under the 2025 Act.'],
    ['Section 44AB', 'The section that sets when a tax audit is needed.'],
    ['UDIN', 'The unique document identification number of the signed report.'],
    ['PAN / CIN / LLPIN', 'Tax number; company identity number; LLP identity number.'],
    ['CARO / IFC', 'Companies (Auditor\'s Report) Order; internal financial controls report.'],
    ['Materiality', 'The amount above which a misstatement matters.'],
    ['Engagement', 'One audit assignment for a client and a year.'],
  ],
};
