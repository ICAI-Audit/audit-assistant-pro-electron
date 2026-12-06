import { useCallback, useEffect, useRef, useState } from 'react';
import type { BatchOptions, BatchResult, SummaryToast } from '../destinations';
import { BatchRunner, type BatchView } from './batchRunner';

export type { BatchProgress } from './batchRunner';

/**
 * Starts a batch from the confirm click and follows it (see BatchRunner). When the dialog goes away
 * mid-batch (the screen is left, or the engagement changes), the batch is aborted: the file being
 * sent is finished and no further file is sent.
 */
export function useBatchRun() {
  const [view, setView] = useState<BatchView>({ phase: 'idle', progress: null, message: null });
  const runner = useRef<BatchRunner | null>(null);
  if (!runner.current) runner.current = new BatchRunner(setView);
  useEffect(() => {
    // A runner disposed by an earlier cleanup (a development remount) is replaced.
    if (!runner.current || runner.current.isDisposed) runner.current = new BatchRunner(setView);
    const active = runner.current;
    return () => active.dispose();
  }, []);

  const start = useCallback(
    (launch: (options: BatchOptions) => Promise<BatchResult> | null, finish: (result: BatchResult) => SummaryToast | null) => {
      runner.current?.start(launch, finish);
    },
    [],
  );
  const stop = useCallback(() => runner.current?.stop(), []);

  return { phase: view.phase, busy: view.phase !== 'idle', progress: view.progress, message: view.message, start, stop };
}

export type BatchRun = ReturnType<typeof useBatchRun>;
