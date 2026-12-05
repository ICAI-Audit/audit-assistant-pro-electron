import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { useAuth } from '@/contexts/AuthContext';
import { settingsPath, visibleSections } from '@/components/settings/settingsSections';

const db = getSQLiteClient();
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { Users, Briefcase, AlertTriangle, FileCheck, MessageSquare, Shield, Activity, X } from 'lucide-react';
import { toast } from 'sonner';
import { formatDisplayDate } from '@/utils/displayDate.js';

interface UserWithRole {
  user_id: string;
  full_name: string;
  email: string;
  role: string;
  created_at: string;
  is_active: boolean;
}

interface SystemStats {
  totalUsers: number;
  totalEngagements: number;
  totalRisks: number;
  totalEvidence: number;
  openReviewNotes: number;
}

export default function AdminDashboard({ embedded = false }: { embedded?: boolean } = {}) {
  const { role: currentRole } = useAuth();
  const navigate = useNavigate();
  const [users, setUsers] = useState<UserWithRole[]>([]);
  const [stats, setStats] = useState<SystemStats | null>(null);
  const [loading, setLoading] = useState(true);
  // Drilldown state
  type ActiveCardType = 'overview' | 'users' | 'engagements' | 'risks' | 'evidence' | 'notes';
  const [activeCard, setActiveCard] = useState<ActiveCardType>('overview');
  const [drilldownData, setDrilldownData] = useState<any[]>([]);
  const [loadingDrilldown, setLoadingDrilldown] = useState(false);

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    setLoading(true);
    try {
      // Fetch users with roles and is_active status
      const { data: profiles, error: profilesError } = await db
        .from('profiles')
        .select('user_id, full_name, email, created_at, is_active')
        .execute();

      if (profilesError) throw profilesError;

      const { data: roles, error: rolesError } = await db
        .from('user_roles')
        .select('user_id, role')
        .execute();

      if (rolesError) throw rolesError;

      const usersWithRoles = profiles.map(profile => ({
        ...profile,
        is_active: profile.is_active ?? true,
        role: roles.find(r => r.user_id === profile.user_id)?.role || 'pending'
      }));

      setUsers(usersWithRoles);

      // Fetch system stats
      const [
        { count: engagementCount },
        { count: riskCount },
        { count: evidenceCount },
        { count: openNotesCount }
      ] = await Promise.all([
        db.from('engagements').select('id').is('deleted_at', null).execute().then(r => ({ count: r.data?.length || 0 })),
        db.from('risks').select('*').execute().then(r => ({ count: r.data?.length || 0 })),
        db.from('evidence_files').select('*').execute().then(r => ({ count: r.data?.length || 0 })),
        db.from('review_notes').select('*').eq('status', 'open').execute().then(r => ({ count: r.data?.length || 0 }))
      ]);

      setStats({
        totalUsers: profiles.length,
        totalEngagements: engagementCount || 0,
        totalRisks: riskCount || 0,
        totalEvidence: evidenceCount || 0,
        openReviewNotes: openNotesCount || 0
      });
    } catch (error) {
      console.error('Error fetching admin data:', error);
      toast.error('Failed to load admin data');
    } finally {
      setLoading(false);
    }
  };

  // Drilldown fetch function
  const fetchDrilldownData = async (cardType: ActiveCardType) => {
    if (cardType === 'overview') {
      setDrilldownData([]);
      return;
    }

    setLoadingDrilldown(true);
    try {
      let data: any[] = [];
      
      switch (cardType) {
        case 'users':
          // Already have users in state
          data = users;
          break;
        case 'engagements':
          const { data: engagements } = await db
            .from('engagements')
            .select('id, name, client_name, financial_year, status')
            .is('deleted_at', null)
            .order('created_at', { ascending: false })
            .limit(25)
            .execute();
          data = engagements || [];
          break;
        case 'risks':
          const { data: risks } = await db
            .from('risks')
            .select('id, risk_area, description, combined_risk, status')
            .eq('status', 'open')
            .order('created_at', { ascending: false })
            .limit(25)
            .execute();
          data = risks || [];
          break;
        case 'evidence':
          const { data: evidence } = await db
            .from('evidence_files')
            .select('id, name, file_type, file_size, created_at')
            .order('created_at', { ascending: false })
            .limit(25)
            .execute();
          data = evidence || [];
          break;
        case 'notes':
          const { data: notes } = await db
            .from('review_notes')
            .select('id, title, priority, status, created_at')
            .eq('status', 'open')
            .order('created_at', { ascending: false })
            .limit(25)
            .execute();
          data = notes || [];
          break;
      }
      
      setDrilldownData(data);
    } catch (error) {
      console.error('Error fetching drilldown data:', error);
      setDrilldownData([]);
    } finally {
      setLoadingDrilldown(false);
    }
  };

  const handleCardClick = (cardType: ActiveCardType) => {
    setActiveCard(cardType);
    fetchDrilldownData(cardType);
  };

  const statCards = [
    { key: 'users' as ActiveCardType, label: 'Total Users', value: stats?.totalUsers, icon: Users, color: 'text-primary' },
    { key: 'engagements' as ActiveCardType, label: 'Engagements', value: stats?.totalEngagements, icon: Briefcase, color: 'text-info' },
    { key: 'risks' as ActiveCardType, label: 'Risks', value: stats?.totalRisks, icon: AlertTriangle, color: 'text-warning' },
    { key: 'evidence' as ActiveCardType, label: 'Evidence Files', value: stats?.totalEvidence, icon: FileCheck, color: 'text-primary' },
    { key: 'notes' as ActiveCardType, label: 'Open Notes', value: stats?.openReviewNotes, icon: MessageSquare, color: 'text-destructive' },
  ];

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header (hidden when shown as a tab of the Dashboard) */}
      {!embedded && <div className="flex items-center gap-3">
        <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center">
          <Shield className="h-5 w-5 text-primary" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-foreground">Admin Dashboard</h1>
          <p className="text-muted-foreground">System statistics and links into Settings</p>
        </div>
      </div>}

      {/* System Stats - Clickable Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        {statCards.map((stat) => (
          <Card 
            key={stat.key}
            className={cn(
              "cursor-pointer transition-all hover:shadow-md hover:border-primary/50",
              activeCard === stat.key && "ring-2 ring-primary border-primary"
            )}
            onClick={() => handleCardClick(stat.key)}
            tabIndex={0}
            onKeyDown={(e) => e.key === 'Enter' && handleCardClick(stat.key)}
          >
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <stat.icon className={`h-8 w-8 ${stat.color}`} />
                <div>
                  <p className="text-2xl font-bold text-foreground">
                    {loading ? <Skeleton className="h-8 w-12" /> : stat.value}
                  </p>
                  <p className="text-xs text-muted-foreground">{stat.label}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Drilldown Section */}
      {activeCard !== 'overview' && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="capitalize">{activeCard} Details</CardTitle>
            <Button variant="outline" size="sm" onClick={() => setActiveCard('overview')}>
              <X className="h-4 w-4 mr-2" />
              Back to Overview
            </Button>
          </CardHeader>
          <CardContent>
            {loadingDrilldown ? (
              <div className="space-y-2">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton key={i} className="h-10 w-full" />
                ))}
              </div>
            ) : drilldownData.length === 0 ? (
              <p className="text-center py-8 text-muted-foreground">No data found</p>
            ) : (
              <div className="overflow-x-auto">
                {activeCard === 'users' && (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Name</TableHead>
                        <TableHead>Email</TableHead>
                        <TableHead>Role</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {drilldownData.map((user: any) => (
                        <TableRow key={user.user_id}>
                          <TableCell className="font-medium">{user.full_name}</TableCell>
                          <TableCell>{user.email}</TableCell>
                          <TableCell><Badge variant="outline">{user.role === 'pending' ? 'Awaiting role' : user.role}</Badge></TableCell>
                          <TableCell>
                            <Badge variant={user.is_active ? 'default' : 'destructive'}>
                              {user.is_active ? 'Active' : 'Deactivated'}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
                {activeCard === 'engagements' && (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Client</TableHead>
                        <TableHead>Engagement</TableHead>
                        <TableHead>FY</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {drilldownData.map((eng: any) => (
                        <TableRow key={eng.id}>
                          <TableCell className="font-medium">{eng.client_name}</TableCell>
                          <TableCell>{eng.name}</TableCell>
                          <TableCell>{eng.financial_year}</TableCell>
                          <TableCell><Badge variant="outline">{eng.status}</Badge></TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
                {activeCard === 'risks' && (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Risk Area</TableHead>
                        <TableHead>Description</TableHead>
                        <TableHead>Risk Level</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {drilldownData.map((risk: any) => (
                        <TableRow key={risk.id}>
                          <TableCell className="font-medium">{risk.risk_area}</TableCell>
                          <TableCell className="max-w-xs truncate">{risk.description}</TableCell>
                          <TableCell>
                            <Badge variant={risk.combined_risk === 'high' ? 'destructive' : 'outline'}>
                              {risk.combined_risk}
                            </Badge>
                          </TableCell>
                          <TableCell><Badge variant="outline">{risk.status}</Badge></TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
                {activeCard === 'evidence' && (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>File Name</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead>Size</TableHead>
                        <TableHead>Uploaded</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {drilldownData.map((file: any) => (
                        <TableRow key={file.id}>
                          <TableCell className="font-medium">{file.name}</TableCell>
                          <TableCell>{file.file_type}</TableCell>
                          <TableCell>{(file.file_size / 1024).toFixed(1)} KB</TableCell>
                          <TableCell>{formatDisplayDate(file.created_at)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
                {activeCard === 'notes' && (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Title</TableHead>
                        <TableHead>Priority</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Created</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {drilldownData.map((note: any) => (
                        <TableRow key={note.id}>
                          <TableCell className="font-medium">{note.title}</TableCell>
                          <TableCell>
                            <Badge variant={note.priority === 'high' ? 'destructive' : 'outline'}>
                              {note.priority}
                            </Badge>
                          </TableCell>
                          <TableCell><Badge variant="outline">{note.status}</Badge></TableCell>
                          <TableCell>{formatDisplayDate(note.created_at)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Account and firm setup live in Settings */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Users className="h-5 w-5" />
            Setup
          </CardTitle>
          <CardDescription>Firm, people and practice setup are in Settings.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-3">
            {visibleSections(currentRole).filter((section) => section.id !== 'my-account').map((section) => (
              <Button key={section.id} variant="outline" onClick={() => navigate(settingsPath(section.id))}>
                {section.label}
              </Button>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Quick Actions */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Activity className="h-5 w-5" />
            Quick Actions
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-3">
            <Button variant="outline" onClick={() => fetchData()}>
              Refresh Data
            </Button>
            <Button variant="outline" onClick={() => navigate('/audit-trail')}>
              View Audit Trail
            </Button>
            <Button variant="outline" onClick={() => navigate('/settings')}>
              Settings
            </Button>
          </div>
        </CardContent>
      </Card>

    </div>
  );
}
