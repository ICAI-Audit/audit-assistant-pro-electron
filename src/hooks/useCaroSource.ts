import { useCallback, useEffect, useState } from 'react';
import { CARO_REPORT_PREVIEW_SECTION } from '@/data/auditReportPreviewSections';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { caroResponseFromRow, caroStatus } from '@/lib/caroReport';
import { caroSource, caroToolHasAnswers, caroToolReport, parseCaroToolState, type CaroSource, type CaroToolReport } from '@/lib/caroTool';

const db = getSQLiteClient();

export interface CaroSourceState {
  loading: boolean;
  /** Set when the answers could not be read: nothing is exported from a guess. */
  error: string;
  source: CaroSource;
  toolAnswered: boolean;
  questionnaireStarted: boolean;
  report: CaroToolReport | null;
}
const LOADING: CaroSourceState = { loading: true, error: '', source: 'tool', toolAnswered: false, questionnaireStarted: false, report: null };

/** Which of the two sets of CARO answers the audit report uses, and the Reporting Tool's finished text. */
export function useCaroSource(engagementId: string): CaroSourceState & { reload: () => void } {
  const [state, setState] = useState<CaroSourceState>(LOADING);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    setState(LOADING);
    void (async () => {
      try {
        const [tool, answers, preview] = await Promise.all([
          db.from('caro_tool_workspaces').select('state').eq('engagement_id', engagementId).maybeSingle(),
          db.from('caro_clause_responses').select('*').eq('engagement_id', engagementId).execute(),
          db.from('audit_report_documents').select('*').eq('engagement_id', engagementId).eq('section_name', CARO_REPORT_PREVIEW_SECTION).maybeSingle(),
        ]);
        const failed = tool.error || answers.error || preview.error;
        if (failed) throw failed;
        const saved = parseCaroToolState((tool.data as { state?: unknown } | null)?.state);
        const toolAnswered = caroToolHasAnswers(saved);
        const questionnaireStarted = Boolean((preview.data as { content_html?: string } | null)?.content_html?.trim())
          || ((answers.data || []) as Parameters<typeof caroResponseFromRow>[0][]).some((row) => caroStatus(caroResponseFromRow(row)) !== 'not_started');
        if (current) setState({ loading: false, error: '', source: caroSource(toolAnswered, questionnaireStarted), toolAnswered, questionnaireStarted, report: caroToolReport(saved) });
      } catch (e) {
        const text = e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e);
        if (current) setState({ ...LOADING, loading: false, error: text });
      }
    })();
    return () => { current = false; };
  }, [engagementId, attempt]);
  return { ...state, reload: useCallback(() => setAttempt((n) => n + 1), []) };
}
