import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { KeyRound, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { getSQLiteClient } from '@/integrations/sqlite/client';

const MIN_PASSWORD_LENGTH = 6;

/**
 * S-08: the signed-in user changes their own password (sqlite-auth 'change_password'). New accounts keep the
 * temporary password until the user changes it here; a change is not forced.
 */
export function ChangePasswordCard() {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setMessage(null);
    if (!currentPassword) {
      setMessage('Enter your current password.');
      return;
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setMessage(`The new password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (newPassword !== confirmPassword) {
      setMessage("The new passwords don't match.");
      return;
    }
    if (newPassword === currentPassword) {
      setMessage('The new password must be different from the current one.');
      return;
    }
    setSaving(true);
    try {
      const { data, error } = await getSQLiteClient().changePassword(currentPassword, newPassword);
      if (error || !data?.ok) {
        setMessage(error?.message || 'Password could not be changed.');
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success('Password changed');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Password could not be changed.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="audit-card">
      <h2 className="font-semibold text-foreground mb-1">Change Password</h2>
      <p className="text-sm text-muted-foreground mb-4">
        Change the password you use to sign in. A new account keeps the temporary password you were given until you change it here.
      </p>
      <form onSubmit={handleSubmit} className="grid max-w-md gap-4">
        <div className="space-y-2">
          <Label htmlFor="current-password">Current password</Label>
          <Input id="current-password" type="password" autoComplete="current-password" value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="new-password">New password</Label>
          <Input id="new-password" type="password" autoComplete="new-password" value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)} />
          <p className="text-xs text-muted-foreground">At least {MIN_PASSWORD_LENGTH} characters.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="confirm-new-password">Confirm new password</Label>
          <Input id="confirm-new-password" type="password" autoComplete="new-password" value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)} />
        </div>
        {message && <p role="alert" className="text-sm text-destructive">{message}</p>}
        <div>
          <Button type="submit" disabled={saving} className="gap-2">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
            {saving ? 'Changing...' : 'Change Password'}
          </Button>
        </div>
      </form>
    </div>
  );
}
