import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SectionCard, SectionCardBody, SectionCardHeader } from '@/components/ui/section-card';
import FormDialog, { type FormSpec } from './FormDialog';
import { todayLocal } from './date';
import { attempt, paf, words, type Schema } from './paf';

type ShareClass = { classId: string; className: string; outstanding: string | null; warning: string | null; holders: { subjectId: string; name: string; shares: string; percentage: string | null }[] };
type RatioSet = { id: string; effectiveFrom: string; effectiveUntil: string | null; state: string; lines: { name: string; profit: string | null; loss: string | null }[] };

/** Class-wise holdings on a date, and profit and loss sharing ratios. */
export default function Ownership({ clientId, schema, partnership }: { clientId: string; schema: Schema; partnership: boolean }) {
  const [date, setDate] = useState(todayLocal());
  const [classes, setClasses] = useState<ShareClass[]>([]);
  const [sets, setSets] = useState<RatioSet[]>([]);
  const [form, setForm] = useState<FormSpec | null>(null);

  const load = useCallback(() => {
    if (schema.rights.sensitive && date) {
      paf<{ classes: ShareClass[] }>({ action: 'ownership.asOf', clientId, date }).then((r) => setClasses(r.classes)).catch(() => setClasses([]));
    }
    if (partnership) paf<{ sets: RatioSet[] }>({ action: 'ratio.list', clientId }).then((r) => setSets(r.sets)).catch(() => setSets([]));
  }, [clientId, date, partnership, schema.rights.sensitive]);
  useEffect(() => { load(); }, [load]);

  // One row per partner; the history can hold several periods for the same person.
  const partners = [...new Map((schema.choices['person:partner'] ?? []).map((p) => [p.subjectId ?? p.id, p])).entries()];

  function addRatios() {
    setForm({
      title: 'New profit and loss sharing ratios',
      description: 'Enter each share as a fraction (1/3) or a percentage (25%). A complete set must total exactly 1.',
      fields: [
        { name: 'effectiveFrom', label: 'Effective from', kind: 'date', required: true },
        { name: 'complete', label: 'The set is complete', kind: 'bool' },
        ...partners.flatMap(([id, p]) => [
          { name: `profit:${id}`, label: `${p.label} — profit share`, kind: 'text' as const },
          { name: `loss:${id}`, label: `${p.label} — loss share`, kind: 'text' as const },
        ]),
      ],
      save: async (values) => {
        const lines = partners.map(([subjectId]) => ({ subjectId, profit: values[`profit:${subjectId}`], loss: values[`loss:${subjectId}`] }))
          .filter((line) => line.profit || line.loss);
        const saved = await attempt(() => paf({ action: 'ratio.save', clientId, effectiveFrom: values.effectiveFrom, complete: values.complete, lines }));
        if (saved) load();
        return saved;
      },
    });
  }

  return <div className="space-y-5">
    {schema.rights.sensitive && <SectionCard>
      <SectionCardHeader title="Holdings on a date" actions={<Input type="date" aria-label="As of date" value={date} onChange={(e) => setDate(e.target.value)} />} />
      <SectionCardBody className="space-y-3">
        {classes.length === 0 && <p className="text-subtle">Add share classes, outstanding shares and shareholdings below.</p>}
        {classes.map((c) => <div key={c.classId}>
          <p className="font-medium">{c.className}: {c.outstanding ?? 'outstanding not recorded'}{c.warning && <span className="ml-2 text-warning-ink">{c.warning}</span>}</p>
          <ul className="list-disc pl-5">{c.holders.map((h) => <li key={h.subjectId}>{h.name}: {h.shares}{h.percentage && ` (${h.percentage}%)`}</li>)}</ul>
        </div>)}
      </SectionCardBody>
    </SectionCard>}
    {partnership && <SectionCard>
      <SectionCardHeader title="Profit and loss sharing ratios"
        actions={schema.rights.edit && partners.length > 0 ? <Button type="button" size="sm" variant="outline" onClick={addRatios}>New set</Button> : undefined} />
      <SectionCardBody className="space-y-3">
        {sets.length === 0 && <p className="text-subtle">No ratios recorded. Add partners in the history first.</p>}
        {sets.map((set) => <div key={set.id}>
          <p className="font-medium">From {set.effectiveFrom}{set.effectiveUntil && ` to ${set.effectiveUntil}`} · {words(set.state)}</p>
          <ul className="list-disc pl-5">{set.lines.map((line) => <li key={line.name}>{line.name}: profit {line.profit ?? '—'}, loss {line.loss ?? '—'}</li>)}</ul>
        </div>)}
      </SectionCardBody>
    </SectionCard>}
    <FormDialog spec={form} onClose={() => setForm(null)} />
  </div>;
}
