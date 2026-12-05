import { useEffect, useState } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { Badge } from '@/components/ui/badge';
import { CalendarIcon, Filter, History, Trash2, UserCheck, UserCog, UserPlus, UserX, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatDisplayDate } from '@/utils/displayDate.js';

const db = getSQLiteClient();

/** System > Activity log: Admin (the main process returns these entries to Admins only). */
export function ActivityLogSection() {
  const [recentAdminLogs, setRecentAdminLogs] = useState<any[]>([]);
  const [actionFilter, setActionFilter] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState<Date | undefined>(undefined);
  const [dateTo, setDateTo] = useState<Date | undefined>(undefined);

  const fetchAdminLogs = async (
    filterAction?: string,
    filterDateFrom?: Date,
    filterDateTo?: Date
  ) => {
    try {
      let query = db
        .from('activity_logs')
        .select('*')
        // Account actions are written by the main process, without an engagement.
        .eq('entity', 'user')
        .is('engagement_id', null)
        .order('created_at', { ascending: false })
        .limit(50);

      // Apply action filter
      const effectiveAction = filterAction ?? actionFilter;
      if (effectiveAction && effectiveAction !== 'all') {
        query = query.eq('action', effectiveAction);
      }

      // Apply date filters
      const effectiveDateFrom = filterDateFrom ?? dateFrom;
      const effectiveDateTo = filterDateTo ?? dateTo;
      
      if (effectiveDateFrom) {
        query = query.gte('created_at', effectiveDateFrom.toISOString());
      }
      if (effectiveDateTo) {
        // Set to end of day
        const endOfDay = new Date(effectiveDateTo);
        endOfDay.setHours(23, 59, 59, 999);
        query = query.lte('created_at', endOfDay.toISOString());
      }

      const { data, error } = await query.execute();

      if (!error && data) {
        setRecentAdminLogs(data);
      }
    } catch (error) {
      console.error('Failed to fetch admin logs:', error);
    }
  };

  const handleActionFilterChange = (value: string) => {
    setActionFilter(value);
    fetchAdminLogs(value, dateFrom, dateTo);
  };

  const handleDateFromChange = (date: Date | undefined) => {
    setDateFrom(date);
    fetchAdminLogs(actionFilter, date, dateTo);
  };

  const handleDateToChange = (date: Date | undefined) => {
    setDateTo(date);
    fetchAdminLogs(actionFilter, dateFrom, date);
  };

  const clearFilters = () => {
    setActionFilter('all');
    setDateFrom(undefined);
    setDateTo(undefined);
    fetchAdminLogs('all', undefined, undefined);
  };

  const hasActiveFilters = actionFilter !== 'all' || dateFrom || dateTo;

  useEffect(() => {
    fetchAdminLogs();
  }, []);

  return (
      <Card>
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <CardTitle className="flex items-center gap-2">
                <History className="h-5 w-5" />
                Activity log
              </CardTitle>
              <CardDescription>
                Latest account actions: accounts created, role changes, activation and deletion.
              </CardDescription>
            </div>
          </div>
          {/* Filters */}
          <div className="flex flex-wrap items-center gap-3 pt-4">
            <div className="flex items-center gap-2">
              <Filter className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm text-muted-foreground">Filters:</span>
            </div>
            <Select value={actionFilter} onValueChange={handleActionFilterChange}>
              <SelectTrigger className="w-[160px] h-9">
                <SelectValue placeholder="Action type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Actions</SelectItem>
                <SelectItem value="user_created">User Created</SelectItem>
                <SelectItem value="role_changed">Role Changed</SelectItem>
                <SelectItem value="user_deactivated">User Deactivated</SelectItem>
                <SelectItem value="permission_changed">Permission Changed</SelectItem>
                <SelectItem value="user_activated">User Activated</SelectItem>
                <SelectItem value="user_deleted">User Deleted</SelectItem>
              </SelectContent>
            </Select>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  className={cn(
                    "w-[140px] h-9 justify-start text-left font-normal",
                    !dateFrom && "text-muted-foreground"
                  )}
                >
                  <CalendarIcon className="mr-2 h-4 w-4" />
                  {dateFrom ? formatDisplayDate(dateFrom) : "From"}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <Calendar
                  mode="single"
                  selected={dateFrom}
                  onSelect={handleDateFromChange}
                  initialFocus
                  className={cn("p-3 pointer-events-auto")}
                />
              </PopoverContent>
            </Popover>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  className={cn(
                    "w-[140px] h-9 justify-start text-left font-normal",
                    !dateTo && "text-muted-foreground"
                  )}
                >
                  <CalendarIcon className="mr-2 h-4 w-4" />
                  {dateTo ? formatDisplayDate(dateTo) : "To"}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <Calendar
                  mode="single"
                  selected={dateTo}
                  onSelect={handleDateToChange}
                  initialFocus
                  className={cn("p-3 pointer-events-auto")}
                />
              </PopoverContent>
            </Popover>
            {hasActiveFilters && (
              <Button variant="ghost" size="sm" onClick={clearFilters} className="h-9 gap-1">
                <X className="h-4 w-4" />
                Clear
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {recentAdminLogs.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">
              {hasActiveFilters ? 'No activity matches your filters' : 'No recent admin activity'}
            </p>
          ) : (
            <div className="space-y-3">
              {recentAdminLogs.map((log) => (
                <div key={log.id} className="flex items-start gap-3 p-3 rounded-lg bg-muted/50">
                  <div className={`h-8 w-8 rounded-full flex items-center justify-center shrink-0 ${
                    log.action === 'role_changed' ? 'bg-primary/10 text-primary' :
                    log.action === 'user_deleted' || log.action === 'user_deactivated' ? 'bg-destructive/10 text-destructive' :
                    'bg-info/10 text-info'
                  }`}>
                    {log.action === 'role_changed' && <UserCog className="h-4 w-4" />}
                    {log.action === 'user_deleted' && <Trash2 className="h-4 w-4" />}
                    {log.action === 'user_created' && <UserPlus className="h-4 w-4" />}
                    {log.action === 'user_activated' && <UserCheck className="h-4 w-4" />}
                    {log.action === 'user_deactivated' && <UserX className="h-4 w-4" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium text-foreground">{log.details}</p>
                      <Badge variant="outline" className="text-xs capitalize">
                        {log.action.replace('_', ' ')}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-xs text-muted-foreground">by {log.user_name}</span>
                      <span className="text-xs text-muted-foreground">•</span>
                      <span className="text-xs text-muted-foreground">
                        {formatDisplayDate(log.created_at, { time: true })}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
  );
}
