import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { SectionCard, SectionCardBody, SectionCardHeader } from '@/components/ui/section-card';
import { toast } from '@/components/ui/sonner';
import type { LegacyLink, LegacyResolution, PermanentDocument, PermanentFileData, PermanentFileRequest } from './types';

type Props = {
  clientId: string;
  links: LegacyLink[];
  documents: PermanentDocument[];
  engagements: { id: string; name: string; financialYear: string }[];
  request: (payload: PermanentFileRequest) => Promise<PermanentFileData>;
  onChanged: () => Promise<void>;
};

/**
 * Links recorded before version evidence existed name a document, not the version an engagement
 * relied on. Nothing here is linked until a person decides: confirm the one version that was relied
 * on, or record that it cannot be established. The server allows Manager and above only.
 */
export default function LegacyLinks({ clientId, links, documents, engagements, request, onChanged }: Props) {
  const [busy, setBusy] = useState(false);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const open = links.filter((link) => link.status === 'unresolved' && !link.crossClient);
  if (open.length === 0) return null;
  const engagementName = (id: string) => {
    const found = engagements.find((item) => item.id === id);
    return found ? `${found.name} — ${found.financialYear}` : id;
  };
  const key = (link: LegacyLink) => `${link.documentId}:${link.engagementId}`;

  async function resolve(items: LegacyResolution[]) {
    setBusy(true);
    try {
      await request({ action: 'evidence.legacy.resolve', clientId, items });
      toast.success(items.length === 1 ? 'Link recorded.' : `${items.length} links recorded.`);
      await onChanged();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'The links could not be recorded.');
    } finally { setBusy(false); }
  }

  const suggested = open.filter((link) => link.suggestedVersionId);
  return (
    <SectionCard>
      <SectionCardHeader title="Links to resolve" />
      <SectionCardBody className="space-y-3">
        <p className="text-subtle">
          These documents were linked to an engagement before links named an exact version. They are not counted as evidence until someone
          confirms which version the engagement relied on, or records that it cannot be established.
        </p>
        {suggested.length > 1 && <Button type="button" variant="outline" disabled={busy}
          onClick={() => void resolve(suggested.map((link) => ({ documentId: link.documentId, engagementId: link.engagementId, outcome: 'confirmed' as const, acceptSuggestion: true })))}>
          Confirm the {suggested.length} documents that have only one version
        </Button>}
        <ul className="space-y-2">
          {open.map((link) => <li key={key(link)} className="flex flex-wrap items-center gap-2 rounded-lg border p-3">
            <span className="min-w-[16ch] flex-1">{link.documentName} <span className="text-subtle">on {engagementName(link.engagementId)}</span></span>
            {link.suggestedVersionId
              ? <Button type="button" size="sm" disabled={busy}
                onClick={() => void resolve([{ documentId: link.documentId, engagementId: link.engagementId, outcome: 'confirmed', acceptSuggestion: true }])}>
                Confirm its only version
              </Button>
              : <>
                <NativeSelect aria-label={`Version of ${link.documentName} that was relied on`} className="w-44" value={chosen[key(link)] ?? ''}
                  onChange={(event) => setChosen((old) => ({ ...old, [key(link)]: event.target.value }))}>
                  <option value="">Choose the version</option>
                  {documents.filter((row) => row.id === link.documentId).map((row) => <option key={row.versionId} value={row.versionId}>Version {row.version}</option>)}
                </NativeSelect>
                <Button type="button" size="sm" disabled={busy || !chosen[key(link)]}
                  onClick={() => void resolve([{ documentId: link.documentId, engagementId: link.engagementId, outcome: 'confirmed', versionId: chosen[key(link)] }])}>
                  Confirm this version
                </Button>
              </>}
            <Input aria-label={`Reason for ${link.documentName}`} className="w-56" placeholder="Reason (10+ characters)" value={reasons[key(link)] ?? ''}
              onChange={(event) => setReasons((old) => ({ ...old, [key(link)]: event.target.value }))} />
            <Button type="button" size="sm" variant="outline" disabled={busy || (reasons[key(link)] ?? '').trim().length < 10}
              onClick={() => void resolve([{ documentId: link.documentId, engagementId: link.engagementId, outcome: 'not_established', reason: reasons[key(link)].trim() }])}>
              Cannot be established
            </Button>
          </li>)}
        </ul>
      </SectionCardBody>
    </SectionCard>
  );
}
