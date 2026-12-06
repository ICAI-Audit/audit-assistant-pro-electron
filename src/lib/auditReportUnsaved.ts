export interface UnsavedSource {
  label: string;
  isDirty(): boolean;
  save(): Promise<boolean>;
  discard(): void;
  canSave(): boolean;
}
export type UnsavedAnswer = 'save' | 'discard' | 'stay';
export type Asker = (labels: string[], canSave: boolean) => Promise<UnsavedAnswer>;
export interface UnsavedRegistry {
  register(source: UnsavedSource): () => void;
  setAsker(asker: Asker | null): void;
  hasUnsaved(): boolean;
  confirmLeave(): Promise<boolean>;
}

export function createUnsavedRegistry(): UnsavedRegistry {
  const sources = new Set<UnsavedSource>();
  let asker: Asker | null = null;
  let pending: Promise<boolean> | null = null;

  const dirty = () => Array.from(sources).filter((s) => s.isDirty());

  async function ask(): Promise<boolean> {
    const list = dirty();
    if (list.length === 0) return true;
    if (!asker) return true;
    let answer: UnsavedAnswer;
    try {
      answer = await asker(list.map((s) => s.label), list.every((s) => s.canSave()));
    } catch {
      return false;
    }
    if (answer === 'stay') return false;
    if (answer === 'discard') {
      try {
        list.forEach((s) => s.discard());
      } catch {
        return false;
      }
      return true;
    }
    for (const source of list) {
      let saved = false;
      try {
        saved = await source.save();
      } catch {
        saved = false;
      }
      if (!saved) return false;
    }
    // A screen's "unsaved" flag follows its next render, which has not happened yet when save()
    // resolves. Give the screens a moment to settle before the final check.
    for (let tries = 0; tries < 3 && dirty().length > 0; tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    // Text typed while a save was awaited is still unsaved: the user stays.
    return dirty().length === 0;
  }

  return {
    register(source) {
      sources.add(source);
      return () => {
        sources.delete(source);
      };
    },
    setAsker(next) {
      asker = next;
    },
    hasUnsaved: () => dirty().length > 0,
    confirmLeave() {
      if (pending) return pending;
      const run = ask().catch(() => false).finally(() => {
        pending = null;
      });
      pending = run;
      return run;
    },
  };
}

export const auditReportUnsaved: UnsavedRegistry = createUnsavedRegistry();

export function sameHtml(a: string, b: string): boolean {
  return (a ?? '').trim() === (b ?? '').trim();
}
