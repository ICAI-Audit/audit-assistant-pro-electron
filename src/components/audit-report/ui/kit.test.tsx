import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Inbox } from 'lucide-react';
import { StatusChip, CaroChip } from './StatusChip';
import { SettingRow, SwitchAnswer } from './SettingRow';
import { SectionCard } from './SectionCard';
import { ChoiceList } from './ChoiceList';
import { GrowingTextarea } from './GrowingTextarea';
import { EmptyState, LoadFailed, ReportSkeleton } from './StatePanels';
import { SavedTick, UnsavedChip } from './SaveState';
import { UnsavedQuestion, installUnsavedAsker } from './UnsavedQuestion';
import { createUnsavedRegistry } from '@/lib/auditReportUnsaved';

const noop = () => {};

// A raw Tailwind palette colour on a utility prefix. House tokens (bg-neutral-soft, bg-violet-soft) and translate-x-5 do not match.
const RAW_PALETTE = /(?:^|[\s"'`:])(?:bg|text|border|ring|fill|stroke|from|to|via|outline|divide|placeholder|decoration|shadow|accent|caret)-(?:slate|gray|zinc|neutral(?=-\d)|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet(?=-\d)|purple|fuchsia|pink|rose)-\d{2,3}/;

function everything(): string[] {
  return [
    renderToStaticMarkup(<StatusChip status="finalized" locked />),
    renderToStaticMarkup(<StatusChip status="in_progress" locked={false} />),
    renderToStaticMarkup(<CaroChip status="applicable" />),
    renderToStaticMarkup(
      <SettingRow title="Cash flow" description="d" reason="r" control={<SwitchAnswer checked onCheckedChange={noop} label="Cash flow statement" />}>
        <p>Follow-up</p>
      </SettingRow>,
    ),
    renderToStaticMarkup(<SectionCard title="T" subtitle="S" reference="Ref" actions={<button>Go</button>}>body</SectionCard>),
    renderToStaticMarkup(<ChoiceList label="Choice" value="a" onValueChange={noop} options={[{ value: 'a', label: 'First full sentence.' }, { value: 'b', label: 'Second full sentence.' }]} />),
    renderToStaticMarkup(<GrowingTextarea value="hello" onChange={noop} rows={3} />),
    renderToStaticMarkup(<ReportSkeleton shape="page" label="Loading" />),
    renderToStaticMarkup(<ReportSkeleton shape="rows" label="Loading rows" />),
    renderToStaticMarkup(<EmptyState icon={Inbox} title="Nothing" text="t" action={<button>Add one</button>} />),
    renderToStaticMarkup(<LoadFailed text="Could not load" onRetry={noop} />),
    renderToStaticMarkup(<UnsavedChip />),
    renderToStaticMarkup(<SavedTick state="saved" />),
    renderToStaticMarkup(<SavedTick state="saving" />),
    renderToStaticMarkup(<SavedTick state="failed" />),
    renderToStaticMarkup(<UnsavedQuestion />),
  ];
}

describe('audit report kit', () => {
  it('StatusChip uses British spelling', () => {
    const html = renderToStaticMarkup(<StatusChip status="finalized" locked />);
    expect(html).toContain('Finalised');
    expect(html).not.toContain('Finalized');
  });

  it('ReportSkeleton announces itself', () => {
    const html = renderToStaticMarkup(<ReportSkeleton shape="form" label="Loading setup" />);
    expect(html).toContain('role="status"');
    expect(html).toMatch(/class="[^"]*sr-only[^"]*"[^>]*>Loading setup</);
  });

  it('SwitchAnswer shows Yes or No and carries aria-label', () => {
    const yes = renderToStaticMarkup(<SwitchAnswer checked onCheckedChange={noop} label="Cash flow statement" />);
    const no = renderToStaticMarkup(<SwitchAnswer checked={false} onCheckedChange={noop} label="Cash flow statement" />);
    expect(yes).toContain('Yes');
    expect(yes).toContain('aria-label="Cash flow statement"');
    expect(no).toContain('No');
    expect(no).not.toContain('Yes');
  });

  it('ChoiceList renders every full label', () => {
    const html = renderToStaticMarkup(
      <ChoiceList label="Choice" value="a" onValueChange={noop} options={[{ value: 'a', label: 'First full sentence.' }, { value: 'b', label: 'Second full sentence.' }]} />,
    );
    expect(html).toContain('First full sentence.');
    expect(html).toContain('Second full sentence.');
  });

  it('EmptyState renders its action', () => {
    expect(renderToStaticMarkup(<EmptyState icon={Inbox} title="Nothing" action={<button>Add one</button>} />)).toContain('Add one');
  });

  it('LoadFailed is an alert', () => {
    expect(renderToStaticMarkup(<LoadFailed text="Could not load" />)).toContain('role="alert"');
  });

  it('GrowingTextarea renders on the server with its value', () => {
    expect(renderToStaticMarkup(<GrowingTextarea value="hello" onChange={noop} />)).toContain('hello');
  });

  it('token regex can fail: catches raw palette classes, spares house tokens', () => {
    expect(RAW_PALETTE.test('class="bg-red-500"')).toBe(true);
    expect(RAW_PALETTE.test('hover:text-amber-600 p-2')).toBe(true);
    expect(RAW_PALETTE.test('class="border-slate-200"')).toBe(true);
    expect(RAW_PALETTE.test('bg-neutral-100')).toBe(true);
    expect(RAW_PALETTE.test('bg-neutral-soft text-neutral-ink bg-violet-soft translate-x-5')).toBe(false);
  });

  it('uses theme tokens only', () => {
    const joined = everything().join(' ');
    expect(joined).not.toMatch(RAW_PALETTE);
    expect(joined).not.toContain('#');
    // The closed dialog renders nothing, so its classes are checked in the source text.
    const source = readFileSync(new URL('./UnsavedQuestion.tsx', import.meta.url), 'utf8');
    expect(source).not.toMatch(RAW_PALETTE);
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
    expect(/#[0-9a-fA-F]{3,6}\b/.test('color: #fff;')).toBe(true);
  });
});

describe('installUnsavedAsker', () => {
  function setup() {
    const registry = createUnsavedRegistry();
    registry.register({ label: 'Opinion', isDirty: () => true, save: async () => true, discard: () => {}, canSave: () => true });
    registry.register({ label: 'Basis', isDirty: () => true, save: async () => true, discard: () => {}, canSave: () => false });
    const shown: { labels: string[]; canSave: boolean }[] = [];
    let hidden = 0;
    const ctl = installUnsavedAsker(registry, (labels, canSave) => shown.push({ labels, canSave }), () => { hidden += 1; });
    return { registry, shown, ctl, hidden: () => hidden };
  }

  it('installs on mount, lists labels, and removes itself on dispose', async () => {
    const { registry, shown, ctl } = setup();
    const leaving = registry.confirmLeave();
    expect(shown).toEqual([{ labels: ['Opinion', 'Basis'], canSave: false }]);
    ctl.answer('stay');
    expect(await leaving).toBe(false);
    ctl.dispose();
    expect(await registry.confirmLeave()).toBe(true); // no asker installed any more
  });

  it('stay (Stay button, Escape) resolves stay and hides', async () => {
    const { registry, ctl, hidden } = setup();
    const leaving = registry.confirmLeave();
    ctl.answer('stay');
    expect(await leaving).toBe(false);
    expect(hidden()).toBe(1);
  });

  it('discard resolves discard', async () => {
    const { registry, ctl } = setup();
    const leaving = registry.confirmLeave();
    ctl.answer('discard');
    expect(await leaving).toBe(true);
  });

  it('save resolves save; a second answer afterwards is ignored', async () => {
    const registry = createUnsavedRegistry();
    let dirty = true;
    registry.register({ label: 'Opinion', isDirty: () => dirty, save: async () => { dirty = false; return true; }, discard: () => {}, canSave: () => true });
    const shown: boolean[] = [];
    const ctl = installUnsavedAsker(registry, (_l, canSave) => shown.push(canSave), () => {});
    const leaving = registry.confirmLeave();
    expect(shown).toEqual([true]); // Save is offered
    ctl.answer('save');
    ctl.answer('stay'); // Radix fires onOpenChange(false) after an action: harmless
    expect(await leaving).toBe(true);
  });

  it('dispose while a question is open answers stay', async () => {
    const { registry, ctl } = setup();
    const leaving = registry.confirmLeave();
    ctl.dispose();
    expect(await leaving).toBe(false);
  });
});
