// T-143: "Save a copy to the Evidence Vault": the action's words and its one confirmation, the same for every module.
// Pure: no React, no toast. PDF Tools uses it today (src/components/pdf-tools/destinations.ts saveCopySummary).
import { fileCountText } from '@/lib/evidenceLinks';

/** The one action, in the same words everywhere. */
export const SAVE_COPY_LABEL = 'Save a copy to the Evidence Vault';

export interface VaultCopyOutcome {
  saved: { name: string; id: string }[];
  refused: { name: string; message: string }[];
}

export interface VaultCopyMessage {
  tone: 'success' | 'warning' | 'error';
  title: string;
  description?: string;
}

/** A refusal naming its file once ("A.pdf is larger than 50 MB ..." already names it). */
function refusalLine(r: { name: string; message: string }): string {
  return r.message.includes(r.name) ? r.message : `${r.name}: ${r.message}`;
}

/** The one confirmation: names the file, or "n files saved", with every refusal named. Null when nothing was tried. */
export function vaultCopyMessage(outcome: VaultCopyOutcome): VaultCopyMessage | null {
  const ok = outcome.saved.length;
  const bad = outcome.refused.length;
  if (ok + bad === 0) return null;
  const refusals = outcome.refused.map(refusalLine).join(' ');
  if (bad === 0) {
    return ok === 1
      ? { tone: 'success', title: 'Saved a copy to the Evidence Vault', description: outcome.saved[0].name }
      : { tone: 'success', title: `${fileCountText(ok)} saved to the Evidence Vault`, description: outcome.saved.map((s) => s.name).join(', ') };
  }
  if (ok === 0) return { tone: 'error', title: bad === 1 ? 'Not saved to the Evidence Vault' : `${fileCountText(bad)} not saved to the Evidence Vault`, description: refusals };
  return { tone: 'warning', title: `${fileCountText(ok)} saved to the Evidence Vault, ${bad} not saved`, description: refusals };
}
