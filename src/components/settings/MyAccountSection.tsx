import { useEffect, useState } from 'react';
import { useTheme } from 'next-themes';
import { Loader2, Moon, Save, Sun } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ChangePasswordCard } from '@/components/auth/ChangePasswordCard';

const db = getSQLiteClient();

/** Me > My account: every signed-in user. */
export function MyAccountSection() {
  const { user, profile, refreshProfile } = useAuth();
  const { theme, setTheme } = useTheme();
  const [form, setForm] = useState({ full_name: '', membership_number: '' });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const record = profile as (typeof profile & { membership_number?: string | null }) | null;
    if (record) setForm({ full_name: record.full_name || '', membership_number: record.membership_number || '' });
  }, [profile]);

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user) return;
    if (!form.full_name.trim()) {
      toast.error('Name is required');
      return;
    }
    setSaving(true);
    const { error } = await db
      .from('profiles')
      .update({ full_name: form.full_name.trim(), membership_number: form.membership_number.trim() || null })
      .eq('user_id', user.id)
      .execute();
    setSaving(false);
    if (error) {
      toast.error(error.message || 'Could not save your details');
      return;
    }
    await refreshProfile();
    toast.success('Your details are saved');
  };

  return (
    <>
      <div className="audit-card">
        <h2 className="font-semibold text-foreground mb-4">My details</h2>
        <form onSubmit={handleSave} className="grid max-w-md gap-4">
          <div className="space-y-2">
            <Label htmlFor="account-name">Name</Label>
            <Input id="account-name" value={form.full_name} maxLength={100}
              onChange={(e) => setForm((f) => ({ ...f, full_name: e.target.value }))} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="account-membership">ICAI membership number</Label>
            <Input id="account-membership" value={form.membership_number} maxLength={12}
              onChange={(e) => setForm((f) => ({ ...f, membership_number: e.target.value }))} />
          </div>
          <div>
            <Button type="submit" disabled={saving} className="gap-2">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save My Details
            </Button>
          </div>
        </form>
      </div>

      <ChangePasswordCard />

      <div className="audit-card">
        <h2 className="font-semibold text-foreground mb-1">Appearance</h2>
        <p className="text-sm text-muted-foreground mb-4">Remembered on this computer. Exports and printed documents do not change.</p>
        <div className="flex gap-2" role="group" aria-label="Theme">
          {([['light', 'Light', Sun], ['dark', 'Dark', Moon]] as const).map(([value, label, Icon]) => (
            <Button key={value} variant={theme === value ? 'default' : 'outline'} aria-pressed={theme === value}
              onClick={() => setTheme(value)} className="gap-2">
              <Icon className="h-4 w-4" />
              {label}
            </Button>
          ))}
        </div>
      </div>
    </>
  );
}
