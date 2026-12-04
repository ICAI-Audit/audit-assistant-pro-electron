import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { DataTable, Td, Th, Tr } from '@/components/ui/data-table';
import { NativeSelect } from '@/components/ui/native-select';
import { SectionCard, SectionCardBody, SectionCardHeader } from '@/components/ui/section-card';
import FormDialog, { type FormSpec } from './FormDialog';
import { attempt, paf, words, type Choice } from './paf';

type Summary = { applicable: number; satisfied: number; missing: number; undetermined: number; percentage: string | null };
type Dashboard = Summary & {
  financialYear: string; asAt: string; tooltip: string; draftNote: string | null; missingItems: string[];
  sections: (Summary & { category: string })[];
  expiries: { expired: number; in7: number; in30: number; in60: number; in90: number };
  changes: { action: string; occurredAt: string }[]; recent: { versionId: string; name: string; version: number }[];
};
type Item = {
  code: string; title: string; category: string; obligation: string; applicability: string; reason: string | null; available: boolean;
  verification: string | null; dateUnknown: boolean; documents: { id: string | null; name: string }[];
};
type Client = { clientId: string; name: string; percentage: string | null; missing: number; expiring: number; lastChange: string | null };

const Stat = ({ label, value }: { label: string; value: string | number }) => (
  <div className="rounded-lg border bg-card p-3"><div className="text-xs text-subtle">{label}</div><div className="text-xl font-semibold">{value}</div></div>
);

export default function Overview({ clientId, financialYear, version }: { clientId: string; financialYear: string; version: number }) {
  const [view, setView] = useState<'client' | 'mine'>('client');
  const [data, setData] = useState<Dashboard | null>(null);
  const [clients, setClients] = useState<Client[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
    const work = view === 'client'
      ? paf<Dashboard>({ action: 'dashboard.client', clientId, financialYear }).then(setData)
      : paf<{ clients: Client[] }>({ action: 'dashboard.portfolio', clientId, financialYear }).then((r) => setClients(r.clients));
    work.catch((cause: Error) => setError(cause.message));
  }, [clientId, financialYear, view, version]);

  return <div className="space-y-5">
    <div className="flex gap-2">
      <Button type="button" size="sm" variant={view === 'client' ? 'default' : 'outline'} onClick={() => setView('client')}>Client</Button>
      <Button type="button" size="sm" variant={view === 'mine' ? 'default' : 'outline'} onClick={() => setView('mine')}>My assigned clients</Button>
    </div>
    {error && <p role="alert" className="text-destructive">{error}</p>}

    {view === 'client' && data && <>
      {data.draftNote && <p role="note" className="rounded-lg border border-warning/40 bg-warning-soft px-4 py-3 text-warning-ink">{data.draftNote}</p>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <div title={data.tooltip}><Stat label="Documents available" value={data.percentage === null ? 'Not applicable' : `${data.percentage}%`} /></div>
        <Stat label="Missing" value={data.missing} />
        <Stat label="Not yet decided" value={data.undetermined} />
        <Stat label="Expired" value={data.expiries.expired} />
        <Stat label="Expiring in 30 days" value={data.expiries.in7 + data.expiries.in30} />
      </div>
      <p className="text-xs text-subtle">{data.tooltip}</p>
      <SectionCard>
        <SectionCardHeader title="What is missing" description={`As at ${data.asAt}`} />
        <SectionCardBody>
          {data.missingItems.length === 0 ? <p className="text-subtle">No applicable item is missing.</p> :
            <ul className="list-disc space-y-1 pl-5">{data.missingItems.map((title) => <li key={title}>{title}</li>)}</ul>}
        </SectionCardBody>
      </SectionCard>
      <SectionCard>
        <SectionCardHeader title="Recently opened by you" />
        <SectionCardBody>
          {data.recent.length === 0 ? <p className="text-subtle">No documents opened yet.</p> :
            <ul className="space-y-1">{data.recent.map((r) => <li key={r.versionId}>{r.name} (version {r.version})</li>)}</ul>}
        </SectionCardBody>
      </SectionCard>
      {data.changes.length > 0 && <SectionCard>
        <SectionCardHeader title="Recent changes" />
        <SectionCardBody><ul className="space-y-1">{data.changes.map((c, i) => <li key={`${c.occurredAt}-${i}`}>{words(c.action)} <span className="text-subtle">{c.occurredAt.slice(0, 10)}</span></li>)}</ul></SectionCardBody>
      </SectionCard>}
    </>}

    {view === 'mine' && <DataTable label="My assigned clients" minWidth={640}>
      <thead><tr><Th>Client</Th><Th>Documents available</Th><Th>Missing</Th><Th>Expired or expiring</Th><Th>Last change</Th></tr></thead>
      <tbody>{clients.map((c) => <Tr key={c.clientId}>
        <Td>{c.name}</Td><Td>{c.percentage === null ? 'Not applicable' : `${c.percentage}%`}</Td><Td>{c.missing}</Td><Td>{c.expiring}</Td><Td>{c.lastChange?.slice(0, 10) ?? '—'}</Td>
      </Tr>)}</tbody>
    </DataTable>}
  </div>;
}

/** Checklist items of the given categories, with the documents linked to each. */
export function Checklist({ clientId, financialYear, categories, documents, canEdit, onChanged }: {
  clientId: string; financialYear: string; categories: string[]; documents: Choice[]; canEdit: boolean; onChanged: () => void;
}) {
  const [items, setItems] = useState<Item[]>([]);
  const [form, setForm] = useState<FormSpec | null>(null);
  const key = categories.join();

  const load = useCallback(() => paf<{ items: Item[] }>({ action: 'requirement.list', clientId, financialYear })
    .then((r) => setItems(r.items.filter((i) => key.split(',').includes(i.category))))
    .catch(() => setItems([])), [clientId, financialYear, key]);
  useEffect(() => { void load(); }, [load]);

  const change = async (payload: { action: string } & Record<string, unknown>) => {
    const saved = await attempt(() => paf({ ...payload, clientId, financialYear }));
    if (saved) { await load(); onChanged(); }
    return saved;
  };
  if (items.length === 0) return null;

  return <SectionCard>
    <SectionCardHeader title="Checklist" description="Draft list, not confirmed by a reviewer. Availability is not verification." />
    <SectionCardBody>
      <DataTable label="Checklist" minWidth={640}>
        <thead><tr><Th>Item</Th><Th>Applies</Th><Th>Available</Th><Th>Documents</Th><Th>Actions</Th></tr></thead>
        <tbody>{items.map((item) => <Tr key={item.code}>
          <Td>{item.title}</Td>
          <Td>{words(item.applicability)}{item.reason && <div className="text-subtle">{item.reason}</div>}</Td>
          <Td>{item.available ? `Yes (${words(item.verification ?? 'unverified')})` : item.dateUnknown ? 'No: effective date not recorded' : 'No'}</Td>
          <Td>{item.documents.map((d, i) => <div key={d.id ?? i}>
            {d.name}
            {canEdit && d.id && <Button type="button" size="sm" variant="ghost" onClick={() => void change({ action: 'requirement.linkDocument', code: item.code, documentId: d.id, remove: true })}>Remove</Button>}
          </div>)}</Td>
          <Td>{canEdit && <div className="flex flex-wrap gap-1.5">
            <Button type="button" size="sm" variant="ghost" onClick={() => setForm({
              title: `Link a document: ${item.title}`, fields: [{ name: 'documentId', label: 'Document', kind: 'ref', required: true, choices: documents }],
              save: (values) => change({ action: 'requirement.linkDocument', code: item.code, ...values }),
            })}>Link</Button>
            {item.obligation !== 'mandatory' && <Button type="button" size="sm" variant="ghost" onClick={() => setForm({
              title: `Does it apply? ${item.title}`,
              fields: [
                { name: 'applicability', label: 'Applicability', kind: 'enum', options: ['applicable', 'not_applicable', 'undetermined'], required: true },
                { name: 'reason', label: 'Reason (needed if it does not apply)', kind: 'long' },
              ],
              save: (values) => change({ action: 'requirement.setApplicability', code: item.code, ...values }),
            })}>Applies?</Button>}
          </div>}</Td>
        </Tr>)}</tbody>
      </DataTable>
    </SectionCardBody>
    <FormDialog spec={form} onClose={() => setForm(null)} />
  </SectionCard>;
}

export const NativeYear = ({ value, years, onChange }: { value: string; years: string[]; onChange: (year: string) => void }) => (
  <NativeSelect aria-label="Financial year" value={value} onChange={(e) => onChange(e.target.value)}>
    <option value="">Current</option>
    {years.map((year) => <option key={year} value={year}>{year}</option>)}
  </NativeSelect>
);
