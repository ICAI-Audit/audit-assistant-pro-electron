import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { DataTable, Td, Th, Tr } from '@/components/ui/data-table';
import { SectionCard, SectionCardBody, SectionCardHeader } from '@/components/ui/section-card';
import FormDialog, { type FormField, type FormSpec } from './FormDialog';
import { attempt, paf, words, type FieldSpec, type RecordRow, type Schema, type TypeSpec } from './paf';

type Props = { clientId: string; section: string; schema: Schema; onChanged: () => void };

/** Every register of one section, drawn from the field list the main process sends. */
export default function Registers({ section, schema, ...props }: Props) {
  return <div className="space-y-5">
    {schema.types.filter((type) => type.section === section).map((type) => <Register key={type.type} type={type} schema={schema} {...props} />)}
  </div>;
}

function Register({ clientId, type, schema, onChanged }: Omit<Props, 'section'> & { type: TypeSpec }) {
  const [rows, setRows] = useState<RecordRow[] | null>(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState<FormSpec | null>(null);

  const load = useCallback(async () => {
    try {
      setRows((await paf<{ records: RecordRow[] }>({ action: 'record.list', clientId, recordType: type.type })).records);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to load.');
    }
  }, [clientId, type.type]);
  useEffect(() => { void load(); }, [load]);

  const change = async (payload: { action: string } & Record<string, unknown>) => {
    const saved = await attempt(() => paf({ ...payload, clientId }));
    if (saved) { await load(); onChanged(); }
    return saved;
  };

  const withChoices = (f: FieldSpec): FormField => {
    const list = f.to ? schema.choices[f.to] ?? [] : undefined;
    return { ...f, choices: list };
  };

  function edit(row?: RecordRow) {
    const fields = type.fields.map(withChoices);
    if (row) fields.push({ name: 'reason', label: 'Reason for the change (10 characters or more)', kind: 'long', required: true });
    setForm({
      title: `${row ? 'Amend' : 'Add'}: ${type.title}`,
      description: type.notice ?? undefined,
      fields,
      values: row,
      save: ({ reason, ...data }) => change({ action: 'record.save', recordType: type.type, id: row?.id, data, reason, expectedRevision: row?.revisionNo }),
    });
  }

  const ask = (title: string, fields: FormField[], payload: (values: Record<string, unknown>) => { action: string } & Record<string, unknown>) =>
    setForm({ title, fields, save: (values) => change(payload(values)) });

  const show = (f: FieldSpec, value: unknown) => {
    if (value === null || value === undefined || value === '') return '—';
    if (f.kind === 'bool') return value ? 'Yes' : 'No';
    if (f.kind === 'enum') return words(String(value));
    if (f.kind === 'ref') {
      if (f.to?.startsWith('person:')) return null;
      return schema.choices[f.to ?? '']?.find((c) => c.id === value)?.label ?? 'Recorded';
    }
    return String(value);
  };

  const columns = type.fields.filter((f) => f.kind !== 'long' && !f.to?.startsWith('person:')).slice(0, 5);
  const canAdd = schema.rights.create && !(type.singleton && rows && rows.length > 0);

  return (
    <SectionCard>
      <SectionCardHeader title={type.title} description={type.notice ?? undefined}
        actions={canAdd ? <Button type="button" size="sm" variant="outline" onClick={() => edit()}>Add</Button> : undefined} />
      <SectionCardBody>
        {error && <p role="alert" className="text-destructive">{error}</p>}
        {!error && rows?.length === 0 && <p className="text-subtle">Nothing recorded yet.</p>}
        {rows && rows.length > 0 && <DataTable label={type.title} minWidth={720}>
          <thead><tr>
            {type.keyedByPerson && <Th>Name</Th>}
            {columns.map((f) => <Th key={f.name}>{f.label}</Th>)}
            <Th>Status</Th><Th>Actions</Th>
          </tr></thead>
          <tbody>
            {rows.map((row) => <Tr key={row.id}>
              {type.keyedByPerson && <Td>{row.personName ?? '—'}</Td>}
              {columns.map((f) => <Td key={f.name}>{show(f, row[f.name])}</Td>)}
              <Td>
                {row.carryRef && <div className="font-medium">{row.carryRef}</div>}
                {row.status && <div>{words(row.status)}</div>}
                {row.periods?.[0]?.validUntil && <div>Valid until {row.periods[0].validUntil}</div>}
                <div className="text-subtle">{row.reviewState ? `Review: ${words(row.reviewState)}` : 'Not submitted for review'}</div>
                {row.responses?.map((r) => <div key={r.recordedAt} className="text-subtle">Response: {r.response}</div>)}
                {row.engagements?.map((e) => <div key={e.engagementId} className="text-subtle">{e.name} {e.financialYear}: {words(e.consideration)}</div>)}
              </Td>
              <Td>
                <div className="flex flex-wrap gap-1.5">
                  {schema.rights.edit && <Button type="button" size="sm" variant="ghost" onClick={() => edit(row)}>Amend</Button>}
                  {schema.rights.create && !row.reviewState && !['contact', 'location'].includes(type.type) && <Button type="button" size="sm" variant="ghost"
                    onClick={() => void change({ action: 'review.submit', recordType: type.type, recordId: row.id })}>Submit for review</Button>}
                  {type.type === 'registration' && schema.rights.edit && <Button type="button" size="sm" variant="ghost" onClick={() => ask('Record validity or renewal', [
                    { name: 'validFrom', label: 'Valid from', kind: 'date' }, { name: 'validUntil', label: 'Valid until', kind: 'date' },
                    { name: 'renewedOn', label: 'Renewed on', kind: 'date' }, { name: 'lastVerifiedOn', label: 'Last checked on', kind: 'date' },
                    { name: 'versionId', label: 'Supporting document version', kind: 'ref', choices: schema.choices.version },
                  ], (values) => ({ action: 'registration.renew', registrationId: row.id, ...values }))}>Renew</Button>}
                  {type.type === 'observation' && schema.rights.edit && <>
                    <Button type="button" size="sm" variant="ghost" onClick={() => ask('Add a response', [{ name: 'text', label: 'Response', kind: 'long', required: true }],
                      (values) => ({ action: 'observation.respond', observationId: row.id, ...values }))}>Respond</Button>
                    <Button type="button" size="sm" variant="ghost" onClick={() => ask('Change status', [
                      { name: 'status', label: 'Status', kind: 'enum', options: schema.observationStatuses, required: true },
                      { name: 'text', label: 'Reason (needed to close)', kind: 'long' },
                    ], (values) => ({ action: 'observation.setStatus', observationId: row.id, ...values }))}>Status</Button>
                    {row.engagements && row.engagements.length > 0 && <Button type="button" size="sm" variant="ghost" onClick={() => ask('Mark as considered', [
                      { name: 'engagementId', label: 'Engagement', kind: 'ref', required: true, choices: row.engagements?.map((e) => ({ id: e.engagementId, label: `${e.name} ${e.financialYear}` })) },
                      { name: 'text', label: 'Note', kind: 'long' },
                    ], (values) => ({ action: 'observation.considerForEngagement', observationId: row.id, ...values }))}>Considered</Button>}
                  </>}
                </div>
              </Td>
            </Tr>)}
          </tbody>
        </DataTable>}
      </SectionCardBody>
      <FormDialog spec={form} onClose={() => setForm(null)} />
    </SectionCard>
  );
}
