// The screens of the user manual, in sidebar order (T-117). `callouts` are numbered in the order given; each row feeds
// the screen's table (what it does, why it is there, when to use it). `spec` is what the driver looks for on screen.
// Plain language for a chartered accountant. Behaviour of the Tax Audit controls was confirmed by clicking them
// (scripts/manual/walkthrough.cjs); the other screens were described from their labels and a read of each screen.
const c = (spec, name, what, why, when) => ({ spec, name, what, why, when });
const S = (o) => ({ callouts: [], tips: [], intro: '', ...o });

const fillCompliance = async (d) => {
  for (const [label, v] of [['Current Year Turnover', '120000000'], ['Previous Year Turnover', '90000000'], ['Paid-up Capital', '5000000'], ['Previous Year Net Worth', '20000000'], ['Previous Year Borrowings', '3000000'], ['Previous Year Net Profit', '8000000']]) await d.setField({ text: label }, v);
  await d.click('Evaluate Compliance'); await d.settle(1500);
};

module.exports = [
  S({
    id: '01-dashboard', module: 'Dashboard', title: 'Engagement Dashboard', route: '/',
    intro: 'Your starting point for the selected engagement: what is done, what is pending, and what needs attention.',
    callouts: [
      c({ text: 'Engagement', exact: true }, 'Engagement tab', 'Shows this engagement only.', 'Keeps the numbers specific to the client and year you selected.', 'Daily, to see where the file stands.'),
      c({ text: 'Overall', exact: true }, 'Overall tab', 'Shows totals across all your engagements.', 'Gives partners a firm-wide view.', 'When you review workload across clients.'),
      c({ text: 'Readiness Checklist', exact: false }, 'Readiness Checklist', 'Lists ten set-up steps with a tick when each is done.', 'Tells you at a glance what is still missing.', 'At the start, and before sign-off.'),
      c({ text: 'Audit Execution Progress', exact: false }, 'Audit Execution Progress', 'Bar showing completed working-paper sections.', 'Shows how far the field work has moved.', 'During execution.'),
      c({ text: 'Evidence Vault', exact: false, index: 0 }, 'Evidence Vault card', 'Number and size of files uploaded for this engagement.', 'Confirms evidence is being collected.', 'To check evidence is on file.'),
      c({ text: 'Review Notes', exact: false, index: 0 }, 'Review Notes card', 'Counts of open, responded and cleared notes, with priority and age.', 'Keeps reviewer comments visible.', 'Before you finalise the file.'),
    ],
    tips: ['A grey circle means "not done yet", a green tick means done.', 'Click a checklist line to go to that module.'],
  }),
  S({
    id: '02-assignments', module: 'Assignments', title: 'Assignments', route: '/engagements',
    intro: 'All your engagements (assignments) in one place. Open one to make it the current engagement.',
    callouts: [
      c({ text: 'New Engagement', exact: false }, 'New Engagement', 'Creates an engagement for a client and year, and adds team members.', 'Every module works on the selected engagement.', 'When you accept a new assignment.'),
      c({ text: 'Search engagements', exact: false }, 'Search engagements', 'Filters the cards by client or engagement name.', 'Finds a file quickly when you have many.', 'When the list is long.'),
      c({ text: 'Sample Traders Pvt Ltd', exact: false, index: 0 }, 'Engagement card', 'Click to make this engagement current for every module.', 'The top bar then shows the client and year.', 'Whenever you switch client or year.'),
      c({ text: 'Team', exact: true, index: 0 }, 'Team', 'Shows or edits who is assigned to the engagement.', 'Controls who works on the file.', 'When staff change.'),
    ],
    tips: ['Check the year on the card: FY 2024-25 and FY 2026-27 are different files.', 'The top bar always shows the engagement you are working on.'],
  }),
  S({
    id: '03-permanent-file', module: 'Permanent File', title: 'Permanent File', route: '/permanent-file',
    intro: 'Standing facts about the client that carry across years: identity numbers, registered office, ownership and documents.',
    callouts: [
      c({ text: 'Client Details', exact: false, index: 0 }, 'Client Details', 'Shows name, constitution, PAN, CIN or LLPIN, address and state.', 'One source of truth reused by Tax Audit, letters and reports.', 'Check it once at the start.'),
      c({ text: 'Edit client details', exact: false }, 'Edit client details', 'Opens the details for editing. PAN and CIN/LLPIN are format-checked.', 'Fixes wrong or missing identity numbers.', 'When the PAN or address changes or is missing.'),
      c({ text: 'Year-End Comparison Report', exact: false }, 'Year-End Comparison Report', 'Builds a year-on-year comparison of the permanent-file records.', 'Helps you spot what changed.', 'At year end.'),
      c({ text: 'Add record', exact: false, index: 0 }, 'Add record', 'Adds an ownership or management change (director, partner, shareholder).', 'Keeps the history with effective dates.', 'When ownership changes.'),
    ],
    tips: ['Fix the PAN here first: Tax Audit reads it from this page.', 'The notice at the top reminds you this module is in beta: use test data while verifying.'],
  }),
  S({
    id: '04-appointment', module: 'Appointment & Engagement', title: 'Appointment', route: '/appointment', tab: 'Appointment',
    intro: 'Documents that prove your appointment: communication with the previous auditor, the appointment letter and the ADT-1 and challan.',
    callouts: [
      c({ text: 'Generate Communication', exact: false }, 'Generate Communication', 'Prepares the letter to the previous auditor from client and firm data.', 'Saves typing and keeps the wording standard.', 'Before you accept the appointment.'),
      c({ text: 'Upload Communication', exact: false }, 'Upload Communication', 'Stores the signed communication or reply.', 'Keeps evidence of the clearance.', 'After you send or receive the letter.'),
      c({ text: 'Upload appointment letter', exact: false }, 'Upload appointment letter', 'Stores the signed appointment letter.', 'Evidence of appointment.', 'When the client signs it.'),
      c({ text: 'Upload ADT-1', exact: false }, 'Upload ADT-1', 'Stores the ADT-1 filing proof (companies only).', 'Shows the appointment was notified.', 'After filing.'),
      c({ text: 'Upload Challan', exact: false }, 'Upload Challan', 'Stores the filing fee challan.', 'Completes the ADT-1 proof.', 'After payment.'),
    ],
    tips: ['The ADT-1 box is for companies only.', 'Accepted file types: PDF, JPG, PNG.'],
  }),
  S({
    id: '05-eligibility', module: 'Appointment & Engagement', title: 'Eligibility Certificate', route: '/appointment', tab: 'Eligibility Cert',
    intro: 'The certificate that you are eligible to act as auditor of this client.',
    callouts: [
      c({ text: 'Generate Eligibility Certificate', exact: false }, 'Generate Eligibility Certificate', 'Creates the certificate from your firm and client data for you to review and sign.', 'Standard wording without retyping.', 'When you accept the assignment.'),
      c({ text: 'Upload Eligibility Certificate', exact: false }, 'Upload Eligibility Certificate', 'Stores the signed certificate.', 'Keeps the signed copy on the file.', 'After it is signed.'),
    ],
    tips: ['Generate, review, sign outside the tool, then upload the signed copy.'],
  }),
  S({
    id: '06-acceptance', module: 'Appointment & Engagement', title: 'Acceptance / Continuation Checklist', route: '/appointment', tab: 'Acceptance / Continuation Checklist',
    intro: 'The firm\'s decision checklist on whether to accept or continue the engagement.',
    callouts: [
      c({ text: 'Select', exact: true, index: 0 }, 'Response (Select)', 'Choose Yes, No or NA for the question.', 'Records the answer on file.', 'For every row.'),
      c({ text: 'Remarks', exact: false, index: 0 }, 'Remarks', 'Free note to explain the answer.', 'Documents your reasoning.', 'When the answer is No or needs context.'),
      c({ text: 'Add new checklist item', exact: false }, 'Add new checklist item', 'Adds your own question to the list.', 'Covers firm-specific points.', 'When a client needs an extra check.'),
      c({ text: 'Accept', exact: true }, 'Accept / Reject', 'Records the decision.', 'The formal outcome of the checklist.', 'After all rows are answered.'),
      c({ text: 'Save', exact: true }, 'Save', 'Saves the checklist and decision.', 'Nothing is kept until you save.', 'When you finish.'),
      c({ text: 'Export', exact: false }, 'Export', 'Downloads the checklist as Word or PDF.', 'For the working-paper file.', 'After you save.'),
    ],
    tips: ['"Fixed item" rows cannot be deleted; your own rows can.', 'Choose Prepared by and Reviewed by before saving.'],
  }),
  S({
    id: '07-engagement-letter', module: 'Appointment & Engagement', title: 'Engagement Letter', route: '/appointment', tab: 'Engagement Letter',
    intro: 'Prepares the engagement letter for the audit.',
    callouts: [
      c({ text: 'Generate Engagement Letter', exact: false }, 'Generate Engagement Letter', 'Opens a guided form that fills the letter from client and firm data and lets you download it.', 'Standard, editable wording.', 'After you accept the assignment.'),
    ],
    tips: ['Check the client name, period and fee clauses before sending.'],
  }),
  S({
    id: '08-declarations', module: 'Appointment & Engagement', title: 'Other Declarations', route: '/appointment', tab: 'Other Declarations',
    intro: 'Independence and confidentiality declarations for team members.',
    callouts: [
      c({ text: 'Upload signed declaration', exact: false, index: 0 }, 'Upload signed declaration', 'Stores the signed independence declaration.', 'Proof that the team is independent.', 'After signing.'),
      c({ text: 'Preview', exact: false, index: 0 }, 'Preview', 'Shows the declaration as it will print.', 'Lets you check before export.', 'Before export.'),
      c({ text: 'Export Word', exact: false, index: 0 }, 'Export Word', 'Downloads an editable Word copy.', 'For edits or printing.', 'To get a document to sign.'),
      c({ text: 'Export PDF', exact: false, index: 0 }, 'Export PDF', 'Downloads a PDF copy.', 'Fixed copy for the file.', 'To share or print.'),
      c({ text: 'Declaration Type', exact: false }, 'Declaration Type', 'Chooses which kind of independence declaration to prepare.', 'Wording differs by type.', 'Before you fill the form.'),
    ],
    tips: ['Fill name, membership number and designation before you export.'],
  }),
  S({
    id: '09-compliance', module: 'Compliance Applicability', title: 'Compliance Applicability Engine', route: '/compliance-applicability',
    intro: 'Tells you which statutory audits and reports apply to the client, from a few facts about it.', prep: fillCompliance,
    callouts: [
      c({ text: 'Entity Classification', exact: false }, 'Entity Classification', 'Type, constitution, denomination and whether the company is dormant.', 'Applicability depends on these.', 'First, before the figures.'),
      c({ text: 'Current Year Turnover', exact: false }, 'Financial Parameters', 'Turnover, capital, net worth, borrowings and profit.', 'Thresholds are tested on these figures.', 'Enter in the units chosen above.'),
      c({ text: 'Income-tax & Company Law', exact: false }, 'Income-tax & Company Law', 'Assessee type, cash limits and related-party flags.', 'Drives tax-audit and company-law conclusions.', 'Answer each dropdown.'),
      c({ text: 'Save Draft', exact: false }, 'Save Draft', 'Saves what you typed without evaluating.', 'Keeps your work safe.', 'Any time.'),
      c({ text: 'Evaluate Compliance', exact: false }, 'Evaluate Compliance', 'Runs the rules and lists each outcome with its reason.', 'Gives the applicability answers.', 'After the inputs are complete.'),
      c({ text: 'Evaluation Output', exact: false }, 'Evaluation Output', 'Yes or No for each area, with the section it comes from.', 'Your planning checklist.', 'After evaluating.'),
    ],
    tips: ['Figures are in the unit you choose (for example Ones or Lakhs).', 'Re-run Evaluate after changing any figure.'],
  }),
  S({
    id: '10-materiality', module: 'Materiality & Risk Assessment', title: 'Materiality', route: '/materiality', tab: 'Materiality',
    intro: 'Works out overall and performance materiality from a benchmark.',
    callouts: [
      c({ text: 'Prepared By', exact: false }, 'Prepared By / Reviewed By', 'Choose the team members who prepared and reviewed.', 'Accountability on the working paper.', 'Before saving.'),
      c({ text: 'Benchmark', exact: false }, 'Benchmark', 'Pick the base, for example Profit Before Tax.', 'Materiality is a percentage of this base.', 'Choose what suits the client.'),
      c({ text: 'Percentage (%)', exact: false }, 'Percentage', 'The percentage applied to the benchmark.', 'Sets overall materiality.', 'Use your firm\'s policy.'),
      c({ text: 'Calculate', exact: false, index: 0 }, 'Calculate', 'Computes the amount from base and percentage.', 'Shows the rupee figure.', 'After changing the base or percentage.'),
      c({ text: 'Save Draft', exact: false }, 'Save Draft', 'Saves the working paper.', 'Keeps the figures.', 'When done.'),
      c({ text: 'Export to Excel', exact: false }, 'Export to Excel', 'Downloads the working paper as Excel.', 'For the working-paper file.', 'After saving.'),
    ],
    tips: ['Write the reason for the benchmark in the rationale box.', 'Performance materiality is a percentage of overall materiality.'],
  }),
  S({
    id: '11-risk-assessment', module: 'Materiality & Risk Assessment', title: 'Risk Assessment', route: '/materiality', tab: 'Risk Assessment',
    intro: 'A questionnaire that scores the risk of material misstatement.',
    callouts: [
      c({ text: 'N/A', exact: true, index: 0 }, 'Risk Level', 'Choose a level for each risk factor.', 'The scores add up to the overall risk.', 'For every factor that applies.'),
      c({ text: 'Add custom risk factor', exact: false }, 'Add custom risk factor', 'Adds your own factor to the list.', 'Covers client-specific risks.', 'When a risk is not listed.'),
      c({ text: 'Reset All Questions', exact: false }, 'Reset All Questions', 'Clears every answer.', 'Starts again.', 'Rarely: it removes your answers.'),
      c({ text: 'Auditor Override', exact: false }, 'Auditor Override', 'Lets you replace the computed risk with your judgment.', 'The auditor decides, not the tool.', 'When you disagree with the score.'),
      c({ text: 'Finalize Risk Conclusion', exact: false }, 'Finalize Risk Conclusion', 'Locks in the risk conclusion.', 'Needed before materiality is relied on.', 'When the questionnaire is complete.'),
    ],
    tips: ['If you skip this, the tool asks before moving to Materiality.'],
  }),
  S({
    id: '12-risk-register', module: 'Materiality & Risk Assessment', title: 'Risk Register', route: '/materiality', tab: 'Risk Register',
    intro: 'The list of identified risks and how you respond to them.',
    callouts: [
      c({ text: 'Add Risk', exact: false }, 'Add Risk', 'Records a new risk with area, type and ratings.', 'Builds the register.', 'Whenever you identify a risk.'),
      c({ text: 'Import', exact: true }, 'Import', 'Loads risks from a file.', 'Saves retyping.', 'When you already have a list.'),
      c({ text: 'Search risks', exact: false }, 'Search risks', 'Finds a risk by words.', 'Quick lookup.', 'In a long register.'),
      c({ text: 'Filters', exact: false }, 'Filters', 'Narrows the table by level or status.', 'Focus on what matters.', 'To review high risks.'),
    ],
    tips: ['H, M, L in the table mean high, medium, low.'],
  }),
  S({
    id: '13-audit-execution', module: 'Audit Execution', title: 'Audit Execution', route: '/audit-execution',
    intro: 'Working paper sections for each financial statement area.',
    callouts: [
      c({ text: 'New Execution', exact: false }, 'New Execution', 'Starts a new audit execution with its working-paper sections.', 'Organises the field work.', 'When field work begins.'),
      c({ text: 'List view', exact: false }, 'List / Card view', 'Switches how executions are shown.', 'Choose what reads best.', 'As you prefer.'),
    ],
    tips: ['Create an execution first; its sections then appear on the right.'],
  }),
  S({
    id: '14-fsr', module: 'Financial Statement Review', title: 'Financial Statement Review', route: '/financial-statement-review', wait: 6000,
    intro: 'Prepares the trial balance, mapping and financial statements. For a client whose constitution is Company, LLP, Partnership or Proprietorship.',
    callouts: [],
    tips: ['A client set as "Private Limited Company" or "Unlisted Public Company" cannot open this module yet: see the Overnight Report. Choose Company as the constitution to use it.'],
  }),
  S({
    id: '15-audit-report', module: 'Audit Report', title: 'Audit Report', route: '/audit-report',
    intro: 'Set up and draft the audit report, CARO and the internal financial controls report.',
    callouts: [
      c({ text: 'Setup', exact: true }, 'Tabs', 'Setup, Main Report, CARO 2020, IFC Report and Export are the stages in order.', 'Follows the order you work in.', 'Move left to right.'),
      c({ text: 'Company Type', exact: false }, 'Company Type', 'Choose the type of company.', 'Decides which report wording applies.', 'First.'),
      c({ text: 'Standalone Financial Statements', exact: false }, 'Financial statements type', 'Standalone or consolidated.', 'Changes the report wording.', 'Choose the one you audit.'),
      c({ text: 'Next Step', exact: false }, 'Next Step', 'Saves and moves to the next stage.', 'Walks you through the set-up.', 'When the page is complete.'),
    ],
    tips: ['Finish Setup first: the other tabs unlock after it.'],
  }),
  S({
    id: '16-tax-overview', module: 'Tax Audit', title: 'Overview', route: '/tax-audit', tab: 'Overview', wait: 4000,
    intro: 'The first page of Tax Audit (Form 3CA/3CB and 3CD). It shows how far the file has come.',
    callouts: [
      c({ text: 'Refresh Prefill', exact: false }, 'Refresh Prefill', 'Re-reads client and setup data into the draft clauses and shows "Prefill refreshed".', 'Brings in the latest facts without retyping.', 'After you change the client master or setup.'),
      c({ text: 'Review Queue', exact: false }, 'Review Queue', 'Opens a list of clauses that need input, have conflicts, warnings or remarks.', 'Your to-do list in one place.', 'Before you finalise.'),
      c({ text: 'APPLICABILITY', exact: false }, 'Applicability card', 'Shows whether tax audit applies and which form.', 'Starts the conclusion.', 'After Setup is saved.'),
      c({ text: 'NEEDS INPUT', exact: false }, 'Needs input', 'Count of clauses missing data or needing manual entry.', 'Shows the work left.', 'To plan your time.'),
      c({ text: 'Professional Responsibility', exact: false }, 'Professional Responsibility', 'Nine notes on how to use the tool; open each one.', 'Reminds you the judgment is yours.', 'Read once per engagement.'),
      c({ text: 'Save Acknowledgement', exact: false }, 'Save Acknowledgement', 'Records that you read the notes, with your name.', 'Needed for readiness.', 'After reading and ticking the box.'),
    ],
    tips: ['A yellow "AY review required" chip only means the Form 3CD library is tagged for an earlier year: check the Rules before filing.'],
  }),
  S({
    id: '17-tax-setup', module: 'Tax Audit', title: 'Setup and Applicability', route: '/tax-audit', tab: 'Setup and Applicability', wait: 4000,
    intro: 'Tells the tool about the assessee and checks whether section 44AB applies.',
    callouts: [
      c({ text: 'Assessee Profile', exact: false }, 'Assessee Profile', 'Name, PAN, year, status and address, mostly from the client master.', 'The identity printed on the report.', 'Check before anything else.'),
      c({ text: 'Business Turnover', exact: false }, 'Business Turnover', 'Turnover for the year, in rupees.', 'Tested against the section 44AB limit.', 'Always.'),
      c({ text: 'Cash Receipts %', exact: false }, 'Cash Receipts % and Payments %', 'Share of receipts and payments made in cash.', 'Decides the higher limit.', 'Enter the percentages.'),
      c({ text: 'Tax Audit Report', exact: false }, 'Tax Audit Report', 'Chooses Form 3CA or 3CB.', 'Form 3CA if audited under another law, else 3CB.', 'After you know the audit position.'),
      c({ text: 'Recalculate Applicability', exact: false }, 'Recalculate Applicability', 'Re-tests the rules and updates the Applicability Result.', 'Shows whether tax audit is needed.', 'After changing a figure.'),
      c({ text: 'Save Setup', exact: false }, 'Save Setup', 'Saves the setup so it is still there next time.', 'Nothing is kept until you save.', 'When you finish.'),
    ],
    tips: ['"Status" is copied from the client master. If it looks wrong, fix the constitution in Permanent File.', 'A yellow hint appears if Status and the name do not match.'],
  }),
  S({
    id: '18-tax-acceptance', module: 'Tax Audit', title: 'Acceptance and Eligibility', route: '/tax-audit', tab: 'Acceptance and Eligibility', wait: 4000,
    intro: 'Checklist that you may accept the tax audit: eligibility, limits, previous auditor and formalities.',
    callouts: [
      c({ text: 'Sections', exact: false }, 'Sections A to F', 'Six groups with a count of answered questions.', 'Work group by group.', 'Click a letter to switch.'),
      c({ text: 'Yes', exact: true, index: 0 }, 'Response', 'Choose Yes, No or NA.', 'Records each answer.', 'Every row.'),
      c({ text: 'Remarks', exact: false, index: 0 }, 'Remarks', 'A note against the answer.', 'Documents the basis.', 'When the answer needs context.'),
      c({ text: 'Overall status', exact: false }, 'Overall status', 'Not started, In progress or Completed.', 'The conclusion of the checklist.', 'Set when all answers are in.'),
      c({ text: 'Save Checklist', exact: false }, 'Save Checklist', 'Saves answers and status.', 'Nothing is kept until you save.', 'When you finish.'),
    ],
    tips: ['The bar under the title shows reviewed items out of the total.'],
  }),
  S({
    id: '19-tax-tracker', module: 'Tax Audit', title: 'Compliance Tracker', route: '/tax-audit', tab: 'Compliance Tracker', wait: 4000,
    intro: 'Tracks the dates and steps after applicability: due date, filing and UDIN.',
    callouts: [
      c({ text: 'Due date for return', exact: false }, 'Due date for return', 'Statutory due date of the return.', 'Starts the clock.', 'Enter once.'),
      c({ text: 'Specified date for tax audit report', exact: false }, 'Specified date', 'Date by which the report must be filed.', 'Your deadline.', 'Enter once.'),
      c({ text: 'Assigned by client', exact: false }, 'Filing Workflow', 'Pending, Done or Not applicable for each filing step.', 'Tracks who has done what.', 'As each step finishes.'),
      c({ text: 'UDIN required', exact: false }, 'UDIN', 'Whether a UDIN is required and generated, with the number and dates.', 'UDIN is mandatory for the report.', 'After signing the report.'),
      c({ text: 'Save Tracker', exact: false }, 'Save Tracker', 'Saves the dates and statuses.', 'Nothing is kept until you save.', 'When you finish.'),
    ],
    tips: ['Tick "Transfer pricing applicable" only if it applies.'],
  }),
  S({
    id: '20-tax-programme', module: 'Tax Audit', title: 'Audit Programme', route: '/tax-audit', tab: 'Audit Programme', wait: 4000,
    intro: 'A step-by-step programme of the work to be done, grouped A to I.',
    callouts: [
      c({ text: 'Total items', exact: false }, 'Summary tiles', 'Counts: total, not started, in progress, completed, reviewed, not applicable, needs review.', 'Progress at a glance.', 'To check where you are.'),
      c({ text: 'Search checklist item', exact: false }, 'Search', 'Finds an item by title, evidence or area.', 'Quick lookup.', 'In a long list.'),
      c({ text: 'All groups', exact: true }, 'All groups', 'Show one group only.', 'Focus on one area.', 'When working group by group.'),
      c({ text: 'All statuses', exact: true }, 'All statuses', 'Show items with one status only.', 'Find what is left.', 'To list "Not started".'),
      c({ text: 'Not started', exact: true, index: 0 }, 'Status', 'Set an item to Not started, In progress, Completed and so on.', 'Tracks progress.', 'As you work.'),
      c({ text: 'Save Programme', exact: false }, 'Save Programme', 'Saves statuses, responses and notes.', 'Nothing is kept until you save.', 'When you finish.'),
    ],
    tips: ['The arrow link (for example "Setup and Applicability ↗") jumps to the screen where the work is done.'],
  }),
  S({
    id: '21-tax-3ca3cb', module: 'Tax Audit', title: '3CA/3CB', route: '/tax-audit', tab: '3CA/3CB', wait: 4000,
    intro: 'Generates the report form chosen in Setup: Form 3CA or Form 3CB.',
    callouts: [
      c({ text: 'Generate Form 3CA', exact: false }, 'Generate Form 3CA', 'Creates the Form 3CA draft from setup and client data.', 'A starting draft to review.', 'After Setup is saved.'),
      c({ text: 'Upload 3CA File', exact: false }, 'Upload 3CA File', 'Stores your finalised form.', 'Keeps the signed copy.', 'After you sign.'),
    ],
    tips: ['The tab for the other form is greyed out: the form follows your Setup choice.'],
  }),
  S({
    id: '22-tax-clauses', module: 'Tax Audit', title: '3CD Clause Workspace', route: '/tax-audit', tab: '3CD Clause Workspace', wait: 4000,
    intro: 'Where you complete Form 3CD clause by clause, with evidence for each.',
    callouts: [
      c({ text: 'Search clause', exact: false }, 'Search clause', 'Finds a clause by number or words.', 'Quick lookup.', 'In 49 clauses.'),
      c({ text: 'Attention', exact: false }, 'Filter chips', 'All, Attention, Need Evidence, Evidence, Remarks, Reviewed.', 'Shows only what you need.', 'To find unfinished clauses.'),
      c({ text: 'Name of the assessee', exact: false, index: 0 }, 'Clause list', 'Each clause with a coloured dot for its state.', 'Click one to open it.', 'To move between clauses.'),
      c({ text: 'Prepared', exact: true }, 'Prepared, Reviewed, Approve', 'Marks the clause prepared, reviewed or approved.', 'Shows who has finished it.', 'As the clause moves through review.'),
      c({ text: 'Select evidence file', exact: false }, 'Select evidence file', 'Pick a file already in the Evidence Vault.', 'Links proof to the clause.', 'Before pressing Attach.'),
      c({ text: 'Attach', exact: true }, 'Attach', 'Links the chosen file to this clause. Off until a file is chosen.', 'Evidence stays with the clause.', 'After choosing a file.'),
      c({ text: 'Upload and Link', exact: false }, 'Upload and Link', 'Uploads a new file to the Vault and links it here.', 'One step for new evidence.', 'When the file is not yet in the Vault.'),
    ],
    tips: ['"Auto-filled" means the data came from the client master; check it.', 'The yellow band about acceptance only reminds you; clause work stays open.'],
  }),
  S({
    id: '23-tax-summary', module: 'Tax Audit', title: 'Review Summary', route: '/tax-audit', tab: 'Review Summary', wait: 4000,
    intro: 'A one-page readiness view: what is complete and what still needs your review.',
    callouts: [
      c({ text: 'Needs Review', exact: false, index: 0 }, 'Readiness status', 'Headline: Ready, Needs Review, with counts of critical, review required and advisory items.', 'Tells you if you can finalise.', 'Before sign-off.'),
      c({ text: 'Engagement Setup', exact: false }, 'Section cards', 'Each area shows Complete or Needs Review with a reason.', 'Explains what is missing.', 'To decide what to fix.'),
      c({ text: 'Professional Responsibility', exact: false, index: 0 }, 'Professional Responsibility', 'Shows whether the acknowledgement is done.', 'Required for readiness.', 'Complete it on Overview.'),
    ],
    tips: ['Click an item to go to the screen where you can fix it.'],
  }),
  S({
    id: '24-f26-clauses', module: 'Form No. 26', title: 'Form No. 26: Clauses', route: '/tax-audit', engagement: '2026', wait: 6000,
    intro: 'For tax year 2026-27 onwards the report is Form No. 26 under the Income-tax Act, 2025. The page opens by itself for such an engagement.',
    callouts: [
      c({ text: 'What changed', exact: true }, 'Views', 'Clauses, What changed and Review Summary.', 'Three ways to look at the form.', 'Switch as needed.'),
      c({ text: 'Next unfilled', exact: false }, 'Next unfilled', 'Jumps to the next clause with something still to fill.', 'Fastest way through the form.', 'Press repeatedly to finish.'),
      c({ text: 'View', exact: true }, 'View', 'Shows or hides unfilled marks, all schedules and notes from Form 3CD.', 'Tunes the screen to your task.', 'When the page is too busy.'),
      c({ text: 'Search clauses', exact: false }, 'Search clauses', 'Finds a clause by number or words.', 'Quick lookup.', 'In 61 clauses.'),
      c({ text: 'Unfilled', exact: false, index: 0 }, 'Filter chips', 'All, Unfilled, Evidence, Qualified, Reviewed.', 'Shows only what you need.', 'To find gaps.'),
      c({ text: 'Prepared', exact: true }, 'Prepared, Reviewed, Approve', 'Marks the clause prepared, reviewed or approved.', 'Shows progress.', 'As you go.'),
      c({ text: 'Select evidence file', exact: false }, 'Evidence pane', 'Attach or upload proof for the clause.', 'Keeps proof with the clause.', 'When a clause needs evidence.'),
    ],
    tips: ['Form No. 26 uses the same Prepared / Reviewed / Approve steps as Form 3CD.'],
  }),
  S({
    id: '25-f26-changed', module: 'Form No. 26', title: 'Form No. 26: What changed', route: '/tax-audit', engagement: '2026', view: 'What changed', wait: 6000,
    intro: 'Compares Form No. 26 with Form 3CD, clause by clause, so you can see what is new.',
    callouts: [
      c({ text: 'Download briefing', exact: false }, 'Download briefing', 'Saves the comparison as a document.', 'A handout for your team.', 'Before you start work.'),
      c({ text: 'Changed', exact: false, index: 0 }, 'Filter chips', 'All, New, Changed, Same, Not in Form 26.', 'Focus on the differences.', 'To list only new items.'),
      c({ text: 'Next unfilled', exact: false }, 'Next unfilled', 'Jumps to the next clause to fill.', 'Back to work.', 'When you finish reading.'),
    ],
    tips: ['Click a clause number to open that clause.'],
  }),
  S({
    id: '26-f26-summary', module: 'Form No. 26', title: 'Form No. 26: Review Summary', route: '/tax-audit', engagement: '2026', view: 'Review Summary', wait: 6000,
    intro: 'What is left to finish and where to download the form.',
    callouts: [
      c({ text: 'To finish', exact: false }, 'To finish', 'Lists parts with the number of items still to fill; click to jump.', 'Your remaining work.', 'Before download.'),
      c({ text: 'Downloads', exact: false }, 'Downloads', 'Word and PDF of Form No. 26, a working-paper pack, and a save file.', 'Produces the documents.', 'When the form is ready.'),
      c({ text: 'Load a save file', exact: false }, 'Save file', 'Save your work to a file, or load one back.', 'Backup or move to another computer.', 'When you want a backup.'),
    ],
    tips: ['Downloads are drafts for your review. Filing on the portal is outside this tool.'],
  }),
  S({
    id: '27-review-notes', module: 'Review Notes', title: 'Review Notes', route: '/review-notes',
    intro: 'Comments between reviewer and preparer, with status and priority.',
    callouts: [
      c({ text: 'Raise note', exact: false }, 'Raise note', 'Creates a note with title, details, priority and assignee.', 'Records a reviewer point.', 'When you find an issue.'),
      c({ text: 'Open (1)', exact: false }, 'Tabs', 'All, Open, Responded and Cleared.', 'Filter by state.', 'To see what is open.'),
      c({ text: 'Search notes', exact: false }, 'Search notes', 'Finds a note by words.', 'Quick lookup.', 'In a long list.'),
    ],
    tips: ['A note moves from Open to Responded to Cleared.'],
  }),
  S({
    id: '28-evidence', module: 'Evidence Vault', title: 'Evidence Vault', route: '/evidence',
    intro: 'Central store of files for the engagement. Tax Audit clauses link to files here.',
    callouts: [
      c({ text: 'Upload Evidence', exact: false }, 'Upload Evidence', 'Adds a file, with type and working-paper reference.', 'Keeps proof in one place.', 'When you receive a document.'),
      c({ text: 'Search evidence', exact: false }, 'Search evidence', 'Finds files by name.', 'Quick lookup.', 'In a long list.'),
      c({ text: 'Draft', exact: false, index: 0 }, 'Status', 'Shows the approval stage of the file.', 'Controls who can change it.', 'As the file moves to review.'),
    ],
    tips: ['Upload once; link to as many clauses as you need.'],
  }),
  S({
    id: '29-vera-tools', module: 'VERA Tools', title: 'VERA Tools', route: '/audit-tools',
    intro: 'A set of analysis tools: ledger analysis, related parties, CAAT, GST, MCA, income tax, PDF tools and analytics.',
    callouts: [
      c({ text: 'Ledger Analysis', exact: false, index: 0 }, 'Tool tabs', 'One tab per tool.', 'Each tool is separate.', 'Choose the one you need.'),
      c({ text: 'Tally (live)', exact: false }, 'Tally (live) / Excel files', 'Choose where the data comes from.', 'Live from Tally, or from a file.', 'Pick one source.'),
      c({ text: 'Fetch masters + day book from Tally', exact: false }, 'Fetch from Tally', 'Reads masters and the day book from a running Tally.', 'Loads data without typing.', 'When Tally is open.'),
    ],
    tips: ['Tool data stays in memory on this computer and is not saved to the engagement.'],
  }),
  S({
    id: '30-feedback', module: 'Feedback', title: 'Feedback Form', route: '/feedback',
    intro: 'Tell the product team about a bug or an idea.',
    callouts: [
      c({ text: 'Select type', exact: false }, 'Feedback Type, Module, Impact', 'Dropdowns that classify your feedback.', 'Routes it to the right team.', 'Fill all fields marked *.'),
      c({ text: 'Short summary', exact: false }, 'Title and Description', 'A short title and what happened.', 'Makes it easy to act on.', 'Be specific.'),
      c({ text: 'I confirm no client confidential data', exact: false }, 'Confirmation box', 'Confirms attachments hold no client data. Turns on the file chooser.', 'Protects client confidentiality.', 'Before attaching files.'),
      c({ text: 'Save Draft', exact: false }, 'Save Draft', 'Keeps your text so you can finish later.', 'Nothing is lost.', 'If interrupted.'),
      c({ text: 'Submit Feedback', exact: false }, 'Submit Feedback', 'Sends the feedback.', 'Completes the form.', 'When ready.'),
    ],
    tips: ['Never attach real client documents; use masked or dummy data.'],
  }),
  S({
    id: '31-audit-trail', module: 'Audit Trail', title: 'Audit Trail', route: '/audit-trail',
    intro: 'A log of who did what, and when.',
    callouts: [
      c({ text: 'Export Log', exact: false }, 'Export Log', 'Downloads the log.', 'Keeps a record outside the tool.', 'For review or archive.'),
      c({ text: 'Search events', exact: false }, 'Search events', 'Finds log lines.', 'Quick lookup.', 'To trace a change.'),
      c({ text: 'Filters', exact: false }, 'Filters', 'Narrows by user, action or date.', 'Focus.', 'To follow one person or day.'),
    ],
    tips: ['The log is empty until you or your team make changes.'],
  }),
  S({
    id: '32-completion', module: 'Completion', title: 'Completion & Sign-off', route: '/completion',
    intro: 'A final checklist before the file is locked.',
    callouts: [
      c({ text: 'Export Audit File', exact: false }, 'Export Audit File', 'Downloads the audit file.', 'The complete record.', 'After sign-off.'),
      c({ text: 'Lock File', exact: false }, 'Lock File', 'Locks the engagement so nothing changes. Off until all items are complete.', 'Protects the signed file.', 'Last step.'),
      c({ text: 'Completion Progress', exact: false }, 'Completion Progress', 'Percentage of items done.', 'Shows how close you are.', 'Throughout.'),
    ],
    tips: ['Tick items as you complete them.'],
  }),
  S({
    id: '33-admin', module: 'Admin', title: 'Admin Dashboard', route: '/admin',
    intro: 'For partners: users, roles and recent admin activity.',
    callouts: [
      c({ text: 'Invite User', exact: false }, 'Invite User', 'Adds a team member.', 'Gives them access.', 'When someone joins.'),
      c({ text: 'Admin Activity Log', exact: false }, 'Admin Activity Log', 'Recent role changes, deletions and invitations.', 'Accountability.', 'To check who changed access.'),
      c({ text: 'View Audit Trail', exact: false }, 'Quick Actions', 'Refresh Data, View Audit Trail, System Settings.', 'Shortcuts.', 'As needed.'),
    ],
    tips: ['Only partners and managers can open this page.'],
  }),
  S({
    id: '34-admin-settings', module: 'Admin Settings', title: 'Admin Settings', route: '/admin/settings',
    intro: 'Firm details, partners, clients, team, roles, templates, financial years and security.',
    callouts: [
      c({ text: 'Clients', exact: false, index: 0 }, 'Tabs', 'Firm, Partners, Clients, Team, Roles, CARO, Letter Templates, FY, Security.', 'Each area of set-up.', 'Open the one you need.'),
      c({ text: 'Name of Firm', exact: false }, 'Firm details', 'Name, registration numbers, place and address.', 'Printed on letters and reports.', 'Set once.'),
      c({ text: 'Save Firm Settings', exact: false }, 'Save Firm Settings', 'Saves the firm details.', 'Nothing is kept until you save.', 'After editing.'),
    ],
    tips: ['In Clients, Add Client needs a PAN; Bulk Import skips rows without one and tells you why.'],
  }),
];
