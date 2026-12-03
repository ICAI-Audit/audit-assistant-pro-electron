import { useDesignations } from '@/hooks/useDesignations';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const NOT_SET = 'none';

/** Optional designation for a new team member, from the active designation master. An empty string means "Not set". */
export function DesignationSelect({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { activeDesignations } = useDesignations();
  return (
    <Select value={value || NOT_SET} onValueChange={(v) => onChange(v === NOT_SET ? '' : v)}>
      <SelectTrigger aria-label="Designation">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NOT_SET}>Not set</SelectItem>
        {activeDesignations.map((d) => (
          <SelectItem key={d.id} value={d.name}>{d.name}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
