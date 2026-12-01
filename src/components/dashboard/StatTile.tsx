import { ReactNode } from 'react';

export function StatTile({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-[10px] border bg-muted/40 px-3 py-2 text-center">
      <p className="text-[13px] text-muted-foreground">{label}</p>
      <p className="text-xl font-bold text-foreground">{value}</p>
    </div>
  );
}
