import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ChevronDown, Scale } from 'lucide-react';
import { Chip, Panel, PanelBody, PanelFooter, PanelHeader } from '@/components/vera/layout';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { TAX_AUDIT_DISCLAIMER_SECTIONS } from '@/data/taxAuditDisclaimers';
import {
  buildTaxAuditDisclaimerSetupJson,
  normalizeTaxAuditDisclaimerAcknowledgement,
  TaxAuditDisclaimerAcknowledgement,
} from '@/lib/taxAuditDisclaimer';
import { useToast } from '@/hooks/use-toast';
import { TaxAuditSetup } from '@/types/taxAudit';
import { formatDisplayDate } from '@/utils/displayDate.js';

const parseJson = <T,>(value: string | null | undefined, fallback: T): T => {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
};

const formatAcceptedAt = (value: string) => {
  return formatDisplayDate(value, { time: true });
};

export function ProfessionalResponsibilityPanel({
  setup,
  saving,
  currentUserName,
  onSave,
}: {
  setup: TaxAuditSetup;
  saving: boolean;
  currentUserName?: string | null;
  onSave: (updates: Partial<TaxAuditSetup>) => Promise<unknown>;
}) {
  const { toast } = useToast();
  const setupJson = useMemo(() => parseJson<Record<string, unknown>>(setup.setup_json, {}), [setup.setup_json]);
  const acknowledgement = useMemo(
    () => normalizeTaxAuditDisclaimerAcknowledgement(setupJson.disclaimerAcknowledgement),
    [setupJson]
  );
  const defaultUserName = (currentUserName || '').trim();
  const [accepted, setAccepted] = useState(acknowledgement.accepted);
  const [acceptedBy, setAcceptedBy] = useState(acknowledgement.accepted_by || defaultUserName);

  useEffect(() => {
    setAccepted(acknowledgement.accepted);
    setAcceptedBy(acknowledgement.accepted_by || defaultUserName);
  }, [acknowledgement, defaultUserName]);

  const saveAcknowledgement = async () => {
    const nextAcknowledgement: TaxAuditDisclaimerAcknowledgement = {
      accepted,
      accepted_by: accepted ? acceptedBy.trim() || defaultUserName : '',
      accepted_at: accepted ? acknowledgement.accepted_at || new Date().toISOString() : '',
      version: acknowledgement.version,
    };

    await onSave({
      setup_json: buildTaxAuditDisclaimerSetupJson({
        currentSetupJson: setup.setup_json,
        acknowledgement: nextAcknowledgement,
      }),
    });

    toast({
      title: accepted ? 'Acknowledgement saved' : 'Acknowledgement cleared',
      description: accepted
        ? 'Professional Responsibility and Disclaimer acknowledgement was saved.'
        : 'Professional Responsibility acknowledgement was marked pending.',
    });
  };

  return (
    <Panel className="min-h-0 self-start">
      <PanelHeader
        icon={Scale}
        tone="info"
        title="Professional Responsibility and Disclaimer"
        subtitle={
          <span className="line-clamp-1" title="Assistance Tool notice for Professional Judgment, Auditor Responsibility and Verification Required before report preparation.">
            Assistance Tool notice for Professional Judgment, Auditor Responsibility and Verification Required before report preparation.
          </span>
        }
        actions={<Chip tone={acknowledgement.accepted ? 'success' : 'warning'}>{acknowledgement.accepted ? 'Acknowledged' : 'Acknowledgement Pending'}</Chip>}
        className="py-2.5"
      />

      <PanelBody className="overflow-visible px-5 py-3">
        {acknowledgement.accepted && (
          <p className="mb-2 flex items-center gap-2 rounded-md bg-success-soft px-3 py-1.5 text-xs text-success-ink">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span className="font-medium">Acknowledged</span>
            <span>
              {acknowledgement.accepted_by || 'Auditor'}{acknowledgement.accepted_at ? ` on ${formatAcceptedAt(acknowledgement.accepted_at)}` : ''}
            </span>
          </p>
        )}
        <div className="grid items-start gap-1.5 md:grid-cols-2">
          {TAX_AUDIT_DISCLAIMER_SECTIONS.map((section) => {
            const match = /^([A-Z])\.\s+(.*)$/.exec(section.title);
            return (
              <Collapsible key={section.id}>
                <div className="rounded-xl border border-[#EEF2F8] bg-[#F7F9FC]">
                  <CollapsibleTrigger asChild>
                    <button type="button" className="group flex min-h-8 w-full items-center gap-2 px-2 py-0.5 text-left">
                      {match && (
                        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#E9EEF6] text-xs font-bold text-[#475569]">{match[1]}</span>
                      )}
                      <span className="min-w-0 flex-1 text-[13px] font-medium">{match ? match[2] : section.title}</span>
                      <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
                    </button>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <p className="border-t px-3 py-2 text-[13px] text-muted-foreground">{section.statement}</p>
                  </CollapsibleContent>
                </div>
              </Collapsible>
            );
          })}
        </div>
      </PanelBody>

      <PanelFooter className="block space-y-1.5 px-4 py-2">
        <label className="flex items-start gap-2.5 text-[13px]">
          <Checkbox className="mt-0.5" checked={accepted} onCheckedChange={(checked) => setAccepted(checked === true)} />
          <span>
            I acknowledge that this tool is an assistance tool and does not replace my professional judgment or responsibility as tax auditor.
          </span>
        </label>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
          <div className="flex items-center gap-3">
            <Label className="shrink-0">Acknowledged by</Label>
            <Input
              value={acceptedBy}
              onChange={(event) => setAcceptedBy(event.target.value)}
              placeholder="Name of auditor or reviewer"
              disabled={!accepted}
            />
          </div>
          <Button type="button" size="sm" onClick={saveAcknowledgement} disabled={saving}>
            {saving ? 'Saving...' : 'Save Acknowledgement'}
          </Button>
        </div>
      </PanelFooter>
    </Panel>
  );
}
