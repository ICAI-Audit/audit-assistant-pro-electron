// T-141: one way to open an Evidence Vault file from anywhere in the kit.
//
// Step 1: a safe type is opened by the main process in the system's own application (evidenceLinks.openFile; the
// path is decided there, never here). Any other type is read through the existing `file-download` channel, which
// the main process limits to registered evidence files the signed-in user may see, and handed over as a download.
// window.open on a disk path (the old eye button, survey defect 3) is not used.
import { toast } from 'sonner';
import { classifyOpenError, OPEN_MESSAGES, type OpenFailure } from '@/lib/evidenceLinks';
import { evidenceLinksApi, isLinkFailure, type EvidenceLinkResult } from './evidenceLinksApi';

/** A link from the service, or a row of `evidence_files`. */
export type OpenableEvidence =
  | { name: string; filePath: string; mimeType?: string | null; missing?: boolean; fileId?: string }
  | { name: string; file_path: string; mime_type?: string | null; id?: string };

interface DownloadBridge {
  downloadFile?: (bucket: string, path: string) => Promise<{ buffer: unknown; mimeType: string | null }>;
}

const downloadBridge = (): DownloadBridge | undefined =>
  (globalThis as unknown as { electronAPI?: DownloadBridge }).electronAPI;

export type ReadEvidenceResult =
  | { ok: true; bytes: Uint8Array; mimeType: string }
  | { ok: false; reason: OpenFailure; message: string };

const fail = (reason: OpenFailure): ReadEvidenceResult => ({ ok: false, reason, message: OPEN_MESSAGES[reason] });

function toBytes(value: unknown): Uint8Array | null {
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return null;
}

/** The bytes of a Vault file, or the reason it cannot be had, in plain words. Never throws. */
export async function readEvidenceFile(target: OpenableEvidence): Promise<ReadEvidenceResult> {
  if ('missing' in target && target.missing) return fail('missing');
  const filePath = 'filePath' in target ? target.filePath : target.file_path;
  if (!filePath) return fail('missing');
  const download = downloadBridge()?.downloadFile;
  if (typeof download !== 'function') return fail('unavailable');
  try {
    const answer = await download('evidence', filePath);
    const bytes = toBytes(answer?.buffer);
    if (!bytes) return fail('failed');
    const recorded = 'filePath' in target ? target.mimeType : target.mime_type;
    return { ok: true, bytes, mimeType: answer?.mimeType || recorded || 'application/octet-stream' };
  } catch (error) {
    const reason = classifyOpenError(error);
    if (reason === 'failed') console.error('Evidence file could not be opened:', error);
    if (reason === 'refused') return fail(await refusedOrGone(target));
    return fail(reason);
  }
}

/**
 * The download channel refuses a file whose Vault row was deleted after the list was read with the same words as
 * a file the user may not see. The service tells the two apart: 'not-found' means the file is gone.
 */
async function refusedOrGone(target: OpenableEvidence): Promise<OpenFailure> {
  const fileId = 'fileId' in target ? target.fileId : 'id' in target ? target.id : undefined;
  if (!fileId || fileId.startsWith('missing:')) return 'refused';
  const usage = await evidenceLinksApi.usageOf(fileId);
  return isLinkFailure(usage) && usage.reason === 'not-found' ? 'missing' : 'refused';
}

/** Toast id: opening twice in a row shows one message, not two. */
export const OPEN_TOAST_ID = 'evidence-file-open';

/** What the kit does with the service's openFile answer. */
export type OpenStep = { kind: 'opened' } | { kind: 'download'; notice?: string } | { kind: 'refused'; message: string };

/** Said once before the download when the system had no program for the file (review M-1). */
export const NO_PROGRAM_TEXT = 'No program on this computer opens this file, so it has been downloaded.';

/**
 * opened: the system application has it. download: a type that is not opened (or no service, or the system could
 * not open it): the user still gets the file, as the Download button gives it. Gone or not allowed: the message only.
 */
export function openStepOf(answer: EvidenceLinkResult<{ opened: true }>): OpenStep {
  if (!isLinkFailure(answer)) return { kind: 'opened' };
  if (answer.reason === 'open-failed') return { kind: 'download', notice: NO_PROGRAM_TEXT };
  if (answer.reason === 'not-openable' || answer.reason === 'unavailable' || answer.reason === 'failed') return { kind: 'download' };
  if (answer.reason === 'not-found') return { kind: 'refused', message: OPEN_MESSAGES.missing };
  if (answer.reason === 'no-access') return { kind: 'refused', message: OPEN_MESSAGES.refused };
  return { kind: 'refused', message: answer.message || OPEN_MESSAGES.failed };
}

const fileIdOf = (target: OpenableEvidence) => ('fileId' in target ? target.fileId : 'id' in target ? target.id : undefined);

/**
 * Opens a Vault file for the user: a safe type (PDF, images, Office, text, CSV) in the system's own application
 * through the service; any other type is handed over as a download. Tells the user in plain words when the file is
 * no longer in the Vault, when they may not open it, or when anything else went wrong. Resolves true when the file
 * was opened or handed over. `api` is for tests.
 */
export async function openEvidenceFile(
  target: OpenableEvidence,
  api: Pick<typeof evidenceLinksApi, 'openFile' | 'usageOf'> = evidenceLinksApi,
): Promise<boolean> {
  if ('missing' in target && target.missing) {
    toast.error(OPEN_MESSAGES.missing, { id: OPEN_TOAST_ID });
    return false;
  }
  const fileId = fileIdOf(target);
  if (fileId && !fileId.startsWith('missing:')) {
    const step = openStepOf(await api.openFile(fileId));
    if (step.kind === 'opened') return true;
    if (step.kind === 'refused') {
      toast.error(step.message, { id: OPEN_TOAST_ID });
      return false;
    }
    if (step.notice) {
      const handed = await downloadEvidenceFile(target);
      if (handed) toast.info(step.notice, { id: OPEN_TOAST_ID });
      return handed;
    }
  }
  return downloadEvidenceFile(target);
}

/** Hands a Vault file over as a download (the Vault's Download button and the fallback of openEvidenceFile). */
export async function downloadEvidenceFile(target: OpenableEvidence): Promise<boolean> {
  const result = await readEvidenceFile(target);
  if ('message' in result) {
    toast.error(result.message, { id: OPEN_TOAST_ID });
    return false;
  }
  const blob = new Blob([result.bytes as BlobPart], { type: result.mimeType });
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = target.name;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } finally {
    // Revoked after the click has been handled, so the download has its bytes.
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }
  return true;
}
