import { toast } from '@/components/ui/sonner';

// Requests for the register, review, retention and dashboard actions.
export async function paf<T>(payload: { action: string; clientId: string } & Record<string, unknown>): Promise<T> {
  const result = await window.electronAPI.permanentFile.request(payload as never);
  if ('error' in result) throw new Error(result.error);
  return result.data as T;
}

/** Runs one change and reports the outcome. Returns true when it was saved. */
export async function attempt(work: () => Promise<unknown>, done = 'Saved.'): Promise<boolean> {
  try {
    await work();
    toast.success(done);
    return true;
  } catch (cause) {
    toast.error(cause instanceof Error ? cause.message : 'The change was not saved.');
    return false;
  }
}

export type Choice = { id: string; label: string; subjectId?: string };
export type FieldSpec = {
  name: string; label: string; kind: 'text' | 'long' | 'date' | 'pastDate' | 'int' | 'money' | 'bool' | 'enum' | 'ref';
  options?: string[]; required: boolean; to?: string; initial?: unknown;
};
export type TypeSpec = {
  type: string; section: string; title: string; notice: string | null; singleton: boolean; keyedByPerson: boolean; sensitive: boolean; fields: FieldSpec[];
};
export type Schema = { types: TypeSpec[]; choices: Record<string, Choice[]>; observationStatuses: string[]; rights: Record<string, boolean> };
export type RecordRow = Record<string, unknown> & {
  id: string; revisionNo: number; reviewState: string | null; status?: string; carryRef?: string; personName?: string;
  periods?: { id: string; validFrom: string | null; validUntil: string | null }[];
  responses?: { response: string; recordedAt: string }[];
  engagements?: { engagementId: string; name: string; financialYear: string; consideration: string }[];
};

export const words = (value: string) => value.replace(/[_.]/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
