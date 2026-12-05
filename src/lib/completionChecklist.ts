export type CompletionStatus = 'pending' | 'complete' | 'na';

export interface CompletionItem {
  /** Stored as the record key. electron/engagement-locks.cjs limits who may set the two sign-off keys. */
  id: string;
  category: string;
  item: string;
  signOff?: 'manager' | 'partner';
}

/** The standard items shown for every engagement. All start as pending. */
export const COMPLETION_CHECKLIST: CompletionItem[] = [
  { id: 'procedures_done', category: 'Procedures', item: 'All audit procedures completed' },
  { id: 'review_notes_cleared', category: 'Procedures', item: 'All review notes cleared' },
  { id: 'summary_memo', category: 'Documentation', item: 'Audit summary memorandum prepared' },
  { id: 'representation_letter', category: 'Documentation', item: 'Management representation letter obtained' },
  { id: 'going_concern', category: 'Documentation', item: 'Going concern assessment documented' },
  { id: 'subsequent_events', category: 'Documentation', item: 'Subsequent events review completed' },
  { id: 'misstatements_reviewed', category: 'Misstatements', item: 'Misstatement summary reviewed with management' },
  { id: 'unadjusted_below_materiality', category: 'Misstatements', item: 'Unadjusted misstatements below materiality' },
  { id: 'manager_signoff', category: 'Sign-offs', item: 'Manager sign-off obtained', signOff: 'manager' },
  { id: 'partner_signoff', category: 'Sign-offs', item: 'Partner sign-off obtained', signOff: 'partner' },
  { id: 'eqr', category: 'Sign-offs', item: 'EQR review completed (if applicable)' },
];

export function completionProgress(status: (id: string) => CompletionStatus) {
  const applicable = COMPLETION_CHECKLIST.filter((item) => status(item.id) !== 'na');
  const complete = applicable.filter((item) => status(item.id) === 'complete').length;
  return {
    complete,
    pending: applicable.length - complete,
    notApplicable: COMPLETION_CHECKLIST.length - applicable.length,
    percentage: applicable.length ? Math.round((complete / applicable.length) * 100) : 100,
  };
}
