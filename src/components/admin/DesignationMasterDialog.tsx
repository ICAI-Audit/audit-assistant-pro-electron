import { useState } from 'react';
import { Settings2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { useDesignations } from '@/hooks/useDesignations';

/** Add, rename and switch off designations. A switched-off designation stays on people who hold it but is not offered for new choices. */
export function DesignationMasterDialog({ onChanged }: { onChanged?: () => void }) {
  const { designations, addDesignation, renameDesignation, setActive } = useDesignations();
  const [newName, setNewName] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" data-tip="Customise the list of designations offered for team members">
          <Settings2 className="mr-2 h-4 w-4" />
          Designations
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Designation master</DialogTitle>
          <DialogDescription>
            Defaults are Partner, Manager, Audit Executive, Associate and Articled Assistant. Add your own, rename them, or switch one off.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-80 space-y-2 overflow-auto py-2">
          {designations.map((d) => (
            <div key={d.id} className="flex items-center gap-2">
              <Input
                value={drafts[d.id] ?? d.name}
                onChange={(e) => setDrafts((p) => ({ ...p, [d.id]: e.target.value }))}
                onBlur={async () => {
                  const value = drafts[d.id];
                  if (value === undefined) return;
                  const ok = await renameDesignation(d, value);
                  setDrafts((p) => { const { [d.id]: _omit, ...rest } = p; return ok ? rest : { ...rest, [d.id]: d.name }; });
                  if (ok) onChanged?.();
                }}
                data-tip="Rename this designation. Team members who hold it are updated too."
              />
              <Switch
                checked={d.is_active === 1}
                onCheckedChange={async (v) => { if (await setActive(d, v)) onChanged?.(); }}
                aria-label={`${d.name} is offered`}
                data-tip="Switch off to stop offering this designation"
              />
            </div>
          ))}
        </div>
        <form
          className="flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await addDesignation(newName)) { setNewName(''); onChanged?.(); }
          }}
        >
          <Input placeholder="New designation, for example Senior Associate" value={newName} onChange={(e) => setNewName(e.target.value)} />
          <Button type="submit" disabled={!newName.trim()}>Add</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
