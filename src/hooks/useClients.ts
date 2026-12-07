import { useState, useEffect } from 'react';
import { getSQLiteClient } from '@/integrations/sqlite/client';

const db = getSQLiteClient();

export interface Client {
  id: string;
  name: string;
  industry: string | null;
  constitution: string | null;
  contact_person: string | null;
  contact_email: string | null;
  status: string;
}

/**
 * The clients list, sorted by name. Active clients only, unless includeInactive is set (T-146: the New Engagement
 * picker shows inactive clients greyed out, so nobody adds them again).
 */
export function useClients(options: { includeInactive?: boolean } = {}) {
  const { includeInactive = false } = options;
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchClients = async () => {
    setLoading(true);
    try {
      let query = db
        .from('clients')
        .select('id, name, industry, constitution, contact_person, contact_email, status');
      if (!includeInactive) query = query.eq('status', 'active');
      const { data, error } = await query.order('name', { ascending: true }).execute();

      if (error) throw error;
      setClients(data || []);
    } catch (error) {
      console.error('Error fetching clients:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchClients();
  }, []);

  return { clients, loading, refetch: fetchClients };
}
