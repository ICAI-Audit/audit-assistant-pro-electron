import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { SectionCard, SectionCardBody, SectionCardHeader } from '@/components/ui/section-card';
import FormDialog, { type FormField, type FormSpec } from './FormDialog';
import type { PermanentDocument } from './types';
import { attempt, paf, words, type Schema } from './paf';

type Review = {
  id: string; subject: string; state: string; policyClass: string; completedOn: string | null; conclusion: string | null; approval: string | null; independent: boolean | null;
  queries: { id: string; status: string; messages: { body: string; recordedAt: string }[] }[];
};
type Retention = {
  note: string; disposalNote: string;
  documents: { documentId: string; name: string; retainUntil: string | null; undetermined: boolean; blockers: string[] }[];
  holds: { id: string; reason: string; imposedOn: string; releasedOn: string | null }[];
};
type Grant = { id: string; userId: string; capability: string; basis: string; revokedAt: string | null };
type Documents = (PermanentDocument & { sensitivity?: string })[];

const CAPABILITIES = ['view', 'create', 'edit', 'upload', 'preview', 'verify', 'review', 'approve', 'reopen', 'link', 'sensitive', 'export', 'legal_hold', 'dispose', 'configure', 'audit_view', 'assemble', 'backup'];
const text = (name: string, label: string): FormField => ({ name, label, kind: 'long', required: true });

export default function ReviewSecurity({ clientId, schema, documents, onChanged }: { clientId: string; schema: Schema; documents: Documents; onChanged: () => void }) {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [retention, setRetention] = useState<Retention | null>(null);
  const [grants, setGrants] = useState<Grant[]>([]);
  const [form, setForm] = useState<FormSpec | null>(null);
  const { rights } = schema;
  // The list repeats a document for each version; keep the latest.
  const latest = [...new Map([...documents].reverse().map((d) => [d.id, d])).values()];

  const load = useCallback(() => {
    paf<{ reviews: Review[] }>({ action: 'review.list', clientId }).then((r) => setReviews(r.reviews)).catch(() => setReviews([]));
    paf<Retention>({ action: 'retention.overview', clientId }).then(setRetention).catch(() => setRetention(null));
    if (rights.configure) paf<{ grants: Grant[] }>({ action: 'grant.list', clientId }).then((r) => setGrants(r.grants)).catch(() => setGrants([]));
  }, [clientId, rights.configure]);
  useEffect(() => { load(); }, [load]);

  const change = async (payload: { action: string } & Record<string, unknown>) => {
    const saved = await attempt(() => paf({ ...payload, clientId }));
    if (saved) { load(); onChanged(); }
    return saved;
  };
  const ask = (title: string, fields: FormField[], payload: (values: Record<string, unknown>) => { action: string } & Record<string, unknown>) =>
    setForm({ title, fields, save: (values) => change(payload(values)) });
  const button = (label: string, onClick: () => void) => <Button type="button" size="sm" variant="outline" onClick={onClick}>{label}</Button>;
  const userName = (id: string) => schema.choices.user?.find((u) => u.id === id)?.label ?? id;

  return <div className="space-y-5">
    <SectionCard>
      <SectionCardHeader title="Reviews" description="You cannot complete a professional review of your own work." />
      <SectionCardBody className="space-y-3">
        {reviews.length === 0 && <p className="text-subtle">Nothing has been submitted for review.</p>}
        {reviews.map((r) => <div key={r.id} className="space-y-1 rounded-lg border p-3">
          <p className="font-medium">{r.subject}</p>
          <p className="text-subtle">{words(r.state)} · {words(r.policyClass)}{r.completedOn && ` · completed ${r.completedOn}`}
            {r.approval && ` · ${words(r.approval)}`}{r.independent === false && ' · completed by the preparer'}</p>
          {r.conclusion && <p>{r.conclusion}</p>}
          {r.queries.map((q) => <div key={q.id} className="border-l-2 pl-3">
            <p className="text-subtle">Query: {words(q.status)}</p>
            {q.messages.map((m, i) => <p key={`${m.recordedAt}-${i}`}>{m.body}</p>)}
            <div className="flex gap-1.5">
              {q.status !== 'resolved' && rights.edit && button('Reply', () => ask('Reply to query', [text('body', 'Reply')], (v) => ({ action: 'query.respond', queryId: q.id, ...v })))}
              {q.status !== 'resolved' && rights.review && button('Resolve', () => void change({ action: 'query.resolve', queryId: q.id }))}
              {q.status === 'resolved' && rights.review && button('Reopen query', () => ask('Reopen query', [text('body', 'Why')], (v) => ({ action: 'query.reopen', queryId: q.id, ...v })))}
            </div>
          </div>)}
          <div className="flex flex-wrap gap-1.5">
            {r.state === 'submitted' && rights.review && button('Start review', () => void change({ action: 'review.start', reviewId: r.id }))}
            {['submitted', 'in_progress', 'changes_requested'].includes(r.state) && rights.review && button('Raise query', () => ask('Raise a query', [text('body', 'Query')], (v) => ({ action: 'query.raise', reviewId: r.id, ...v })))}
            {r.state === 'in_progress' && rights.review && <>
              {button('Request changes', () => ask('Request changes', [text('comments', 'What must change')], (v) => ({ action: 'review.requestChanges', reviewId: r.id, ...v })))}
              {button('Complete', () => ask('Complete the review', [
                { name: 'completedOn', label: 'Completed on', kind: 'date', required: true }, text('extent', 'Extent of review'), text('conclusion', 'Conclusion'),
                { name: 'approval', label: 'Approval', kind: 'enum', options: ['approved', 'not_approved', 'not_required'], required: true }, { name: 'comments', label: 'Comments', kind: 'long' },
              ], (v) => ({ action: 'review.complete', reviewId: r.id, ...v })))}
            </>}
            {['changes_requested', 'reopened'].includes(r.state) && rights.create && button('Resubmit', () => void change({ action: 'review.resubmit', reviewId: r.id }))}
            {r.state === 'reviewed' && rights.reopen && button('Reopen', () => ask('Reopen the review', [text('comments', 'Reason')], (v) => ({ action: 'review.reopen', reviewId: r.id, ...v })))}
          </div>
        </div>)}
      </SectionCardBody>
    </SectionCard>

    <SectionCard>
      <SectionCardHeader title="Document access and verification" description="A restricted document is hidden from people without the sensitive permission." />
      <SectionCardBody className="space-y-2">
        {latest.length === 0 && <p className="text-subtle">No documents yet.</p>}
        {latest.map((d) => <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
          <span>{d.name} <span className="text-subtle">· {words(d.sensitivity ?? 'unclassified')} · {words(d.verificationStatus)}</span></span>
          <span className="flex gap-1.5">
            {rights.sensitive && button('Classify', () => ask(`Classify: ${d.name}`, [
              { name: 'sensitivity', label: 'Classification', kind: 'enum', options: ['unclassified', 'normal', 'restricted'], required: true }, { name: 'reason', label: 'Reason', kind: 'long' },
            ], (v) => ({ action: 'classify.document', documentId: d.id, ...v })))}
            {rights.verify && button('Record verification', () => ask(`Verification: ${d.name}`, [
              { name: 'outcome', label: 'Outcome', kind: 'enum', options: ['verified', 'rejected', 'unverified'], required: true },
              { name: 'verifiedOn', label: 'Date', kind: 'date', required: true }, { name: 'reason', label: 'Reason (needed to reject)', kind: 'long' },
            ], (v) => ({ action: 'verification.record', versionId: d.versionId, ...v })))}
            {rights.create && button('Submit for review', () => void change({ action: 'review.submit', versionId: d.versionId }))}
          </span>
        </div>)}
      </SectionCardBody>
    </SectionCard>

    {retention && <SectionCard>
      <SectionCardHeader title="Retention and legal holds" description={`${retention.note} ${retention.disposalNote}`}
        actions={<div className="flex gap-1.5">
          {rights.legal_hold && button('Impose hold', () => ask('Impose a legal hold', [
            { name: 'documentId', label: 'Document (leave empty for the whole client)', kind: 'ref', choices: latest.map((d) => ({ id: d.id, label: d.name })) }, text('reason', 'Reason'),
          ], ({ documentId, reason }) => ({ action: 'hold.impose', documentIds: documentId ? [documentId] : [], reason })))}
          {rights.approve && button('Extend retention', () => ask('Extend retention', [
            { name: 'documentId', label: 'Document (leave empty for all)', kind: 'ref', choices: latest.map((d) => ({ id: d.id, label: d.name })) },
            { name: 'retainUntil', label: 'Retain until', kind: 'date', required: true }, text('reason', 'Reason'),
          ], (v) => ({ action: 'retention.extend', ...v })))}
        </div>} />
      <SectionCardBody className="space-y-3">
        {retention.holds.map((h) => <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
          <span>Hold from {h.imposedOn}: {h.reason}{h.releasedOn && <span className="text-subtle"> · released {h.releasedOn}</span>}</span>
          {!h.releasedOn && rights.legal_hold && button('Release', () => ask('Release the hold', [text('reason', 'Reason')], (v) => ({ action: 'hold.release', holdId: h.id, ...v })))}
        </div>)}
        <ul className="space-y-1">{retention.documents.map((d) => <li key={d.documentId}>
          {d.name}: <span className="text-subtle">{d.undetermined ? 'retention date cannot be determined' : d.retainUntil ? `retain until ${d.retainUntil}` : 'no engagement relies on it'}</span>
        </li>)}</ul>
      </SectionCardBody>
    </SectionCard>}

    {rights.approve && <SectionCard>
      <SectionCardHeader title="Duplicate PAN exception" description="Needed before another person can save a PAN that a second client already holds."
        actions={button('Record exception', () => ask('Duplicate PAN exception', [{ name: 'value', label: 'PAN', kind: 'text', required: true }, text('reason', 'Reason')],
          (v) => ({ action: 'pan.exception.approve', ...v })))} />
    </SectionCard>}

    {rights.configure && <SectionCard>
      <SectionCardHeader title="Permissions for this client" actions={button('Give permission', () => ask('Give a permission', [
        { name: 'userId', label: 'Person', kind: 'ref', required: true, choices: schema.choices.user },
        { name: 'capability', label: 'Permission', kind: 'enum', options: CAPABILITIES, required: true }, text('basis', 'Basis'),
      ], (v) => ({ action: 'grant.give', ...v })))} />
      <SectionCardBody className="space-y-2">
        {grants.filter((g) => !g.revokedAt).length === 0 && <p className="text-subtle">No individual permissions given.</p>}
        {grants.filter((g) => !g.revokedAt).map((g) => <div key={g.id} className="flex flex-wrap items-center justify-between gap-2">
          <span>{userName(g.userId)}: {words(g.capability)} <span className="text-subtle">{g.basis}</span></span>
          {button('Revoke', () => void change({ action: 'grant.revoke', grantId: g.id }))}
        </div>)}
      </SectionCardBody>
    </SectionCard>}
    <FormDialog spec={form} onClose={() => setForm(null)} />
  </div>;
}
