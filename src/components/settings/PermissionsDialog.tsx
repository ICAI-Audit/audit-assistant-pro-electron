import { useEffect, useState } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PERMISSIONS, roleDefault, type PermissionKey, type PermissionOverrides } from '@/lib/permissions';
import { toast } from 'sonner';

const db = getSQLiteClient();

interface Props {
  member: { user_id: string; full_name: string; role: string | null } | null;
  onClose: () => void;
}

/** Admin: what one person may do beyond, or short of, their role. The main process enforces each choice at once. */
export function PermissionsDialog({ member, onClose }: Props) {
  const [overrides, setOverrides] = useState<PermissionOverrides | null>(null);

  useEffect(() => {
    setOverrides(null);
    if (!member) return;
    void db.adminGetPermissions(member.user_id).then(({ data, error }) => {
      if (error) toast.error(error.message || 'Could not load the permissions');
      else setOverrides((data || {}) as PermissionOverrides);
    });
  }, [member?.user_id]);

  const choose = async (key: PermissionKey, choice: string) => {
    if (!member) return;
    const { data, error } = await db.adminSetPermission(member.user_id, key, choice === 'default' ? null : choice === 'allow');
    if (error) toast.error(error.message || 'Could not change the permission');
    else setOverrides((data || {}) as PermissionOverrides);
  };

  return (
    <Dialog open={!!member} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Permissions of {member?.full_name}</DialogTitle>
          <DialogDescription>
            "Role default" follows the general rule for {member?.role || 'this account'}. Allow or Do not allow overrides it for this person only.
            Screens update when they next sign in.
          </DialogDescription>
        </DialogHeader>
        <ul className="space-y-2">
          {PERMISSIONS.map(({ key, label }) => (
            <li key={key} className="flex items-center justify-between gap-3">
              <span className="text-sm">{label}</span>
              <Select
                disabled={!overrides}
                value={overrides?.[key] === undefined ? 'default' : overrides[key] ? 'allow' : 'deny'}
                onValueChange={(choice) => void choose(key, choice)}
              >
                <SelectTrigger className="h-8 w-56" aria-label={label}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="default">Role default ({roleDefault(member?.role, key) ? 'allowed' : 'not allowed'})</SelectItem>
                  <SelectItem value="allow">Allow</SelectItem>
                  <SelectItem value="deny">Do not allow</SelectItem>
                </SelectContent>
              </Select>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
