export type SearchSource = 'evidence' | 'programme' | 'caat' | 'permanent-file' | 'trial-balance' | 'review-note' | 'risk' | 'working-paper' | 'tax-remark';

export type SearchHit = {
  kind: 'file' | 'assignment' | 'note';
  id: string;
  name: string;
  source: SearchSource | null;
  clientId: string | null;
  clientName: string;
  engagementId: string | null;
  engagementName: string | null;
  financialYear: string | null;
  snippet: string;
  programId: string | null;
  clauseKey: string | null;
};

export type SearchData = {
  files: SearchHit[];
  filesMore: boolean;
  notes: SearchHit[];
  notesMore: boolean;
  assignments: SearchHit[];
  assignmentsMore: boolean;
};

export type SearchResponse = { success: true; data: SearchData } | { success: false; error: string };
