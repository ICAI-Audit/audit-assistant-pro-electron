import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { DesignationMasterDialog } from '@/components/admin/DesignationMasterDialog';
import { useDesignations } from '@/hooks/useDesignations';

/** People > Designations: Admin. */
export function DesignationsSection() {
  const { designations, refetch } = useDesignations();
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <div>
          <CardTitle>Designations</CardTitle>
          <CardDescription>The titles offered for team members. A switched-off title stays on people who hold it.</CardDescription>
        </div>
        <DesignationMasterDialog onChanged={refetch} />
      </CardHeader>
      <CardContent>
        <ul className="flex flex-wrap gap-2">
          {designations.map((d) => (
            <li key={d.id}>
              <Badge variant={d.is_active === 1 ? 'outline' : 'secondary'}>
                {d.name}{d.is_active === 1 ? '' : ' (not offered)'}
              </Badge>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
