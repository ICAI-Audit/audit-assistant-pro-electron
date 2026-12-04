import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Modal, ModalCancel, ModalFooter } from '@/components/ui/modal';
import { NativeSelect } from '@/components/ui/native-select';
import { words, type Choice, type FieldSpec } from './paf';

export type FormField = Omit<FieldSpec, 'required'> & { required?: boolean; choices?: Choice[] };
export type FormSpec = { title: string; description?: string; fields: FormField[]; values?: Record<string, unknown>; save: (values: Record<string, unknown>) => Promise<boolean> };

const initialOf = (spec: FormSpec) => Object.fromEntries(spec.fields.map((f) => [f.name, spec.values?.[f.name] ?? f.initial ?? (f.kind === 'bool' ? false : '')]));

/** One dialog for every small form on the Permanent File. The main process validates. */
export default function FormDialog({ spec, onClose }: { spec: FormSpec | null; onClose: () => void }) {
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (spec) setValues(initialOf(spec)); }, [spec]);
  if (!spec) return null;
  const set = (name: string, value: unknown) => setValues((old) => ({ ...old, [name]: value }));

  async function submit() {
    if (!spec || busy) return;
    setBusy(true);
    const saved = await spec.save(values);
    setBusy(false);
    if (saved) onClose();
  }

  return (
    <Modal open onOpenChange={(open) => { if (!open) onClose(); }} title={spec.title} description={spec.description} size="lg" onSubmit={() => void submit()}
      footer={<ModalFooter><ModalCancel>Cancel</ModalCancel><Button type="submit" disabled={busy}>Save</Button></ModalFooter>}>
      <div className="grid gap-4 sm:grid-cols-2">
        {spec.fields.map((f) => (
          <Field key={f.name} label={f.label} required={f.required} className={f.kind === 'long' ? 'sm:col-span-2' : undefined}>
            {(control) => {
              const value = String(values[f.name] ?? '');
              if (f.kind === 'bool') {
                return <input {...control} type="checkbox" className="block h-4 w-4" checked={values[f.name] === true} onChange={(e) => set(f.name, e.target.checked)} />;
              }
              if (f.kind === 'long') {
                return <textarea {...control} rows={3} className="w-full rounded-md border bg-background px-3 py-2" value={value} onChange={(e) => set(f.name, e.target.value)} />;
              }
              if (f.kind === 'enum' || f.kind === 'ref') {
                const options: Choice[] = f.kind === 'enum' ? (f.options ?? []).map((o) => ({ id: o, label: words(o) })) : f.choices ?? [];
                return <NativeSelect {...control} value={value} onChange={(e) => set(f.name, e.target.value)}>
                  <option value="">Select</option>
                  {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                </NativeSelect>;
              }
              return <Input {...control} type={f.kind === 'date' || f.kind === 'pastDate' ? 'date' : 'text'}
                inputMode={f.kind === 'int' ? 'numeric' : f.kind === 'money' ? 'decimal' : undefined} value={value} onChange={(e) => set(f.name, e.target.value)} />;
            }}
          </Field>
        ))}
      </div>
    </Modal>
  );
}
