import { BackupPanel } from '@/components/admin/BackupPanel';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

const FACTS: [string, string][] = [
  ['Where the data is', 'The database and uploaded files are kept on this computer.'],
  ['Encryption', 'The database and the files are not encrypted by this application. To protect them if the computer is lost, turn on Windows device encryption (Windows Settings > Privacy & security > Device encryption, where the computer supports it).'],
  ['Passwords', 'Passwords are stored hashed, not as readable text.'],
  ['Sign-in', 'Sign-in is asked each time the application opens.'],
  ['Not available', 'Two-factor authentication, password expiry and IP address limits are not available.'],
];

/** System > Data and security: Admin. States only what the application does. */
export function DataSecuritySection() {
  return (
    <div className="space-y-6">
    <BackupPanel />
    <Card>
      <CardHeader>
        <CardTitle>Data and security</CardTitle>
        <CardDescription>How this application protects your data, and what it does not do.</CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="max-w-2xl space-y-3">
          {FACTS.map(([term, text]) => (
            <div key={term}>
              <dt className="font-medium text-foreground">{term}</dt>
              <dd className="text-sm text-muted-foreground">{text}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
    </div>
  );
}
