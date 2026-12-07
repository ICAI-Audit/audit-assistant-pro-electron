import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import type { AuthUser as User, AuthSession as Session } from '@/integrations/sqlite/authTypes';
import { getSQLiteClient, auth as sqliteAuth } from '@/integrations/sqlite/client';
import { loadPrimaryRole, type RoleLookupClient } from './primaryRole';
import { toast } from 'sonner';
import type { PermissionOverrides } from '@/lib/permissions';

const db = getSQLiteClient();

interface Profile {
  id: string;
  user_id: string;
  full_name: string;
  email: string;
  avatar_url: string | null;
  is_active: boolean;
  /** Loaded with the profile (select *); typed in My Account. Used to fill the declarations (T-146). */
  membership_number?: string | null;
  designation?: string | null;
}

interface AuthContextType {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  role: string | null;
  /** What an Admin has allowed or refused for this person (src/lib/permissions.ts). */
  permissionOverrides: PermissionOverrides;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  /** Hidden super-admin ("support") login; proceeds exactly like signIn. */
  signInSupport: (password: string) => Promise<{ error: Error | null }>;
  signUp: (email: string, password: string, fullName: string) => Promise<{ error: Error | null; awaitingRole?: boolean }>;
  signOut: () => Promise<void>;
  /** Read the signed-in user's profile and role again, after they changed their details. */
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const clearUserScopedClientState = () => {
  localStorage.removeItem('auditpro_current_engagement');
  window.dispatchEvent(new CustomEvent('auditpro:session-reset'));
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [permissionOverrides, setPermissionOverrides] = useState<PermissionOverrides>({});
  const [loading, setLoading] = useState(true);

  const fetchUserData = async (userId: string) => {
    try {
      console.log('📊 Fetching user data for:', userId);

      // Fetch profile
      const { data: profileData, error: profileError } = await db
        .from('profiles')
        .select('*')
        .eq('user_id', userId)
        .single()
        .execute();

      if (profileError) {
        console.error('❌ Error fetching profile:', profileError);
      } else if (profileData) {
        console.log('✅ Profile loaded:', profileData.full_name);
        setProfile(profileData);
      }

      const permissions = await (db as { myPermissions?: () => Promise<{ data: unknown }> }).myPermissions?.();
      setPermissionOverrides((permissions?.data || {}) as PermissionOverrides);

      // Fetch role: every row of the user, then the highest-ranking one (a user can hold more than one row).
      const { role: primaryRole, error: roleError } = await loadPrimaryRole(db as unknown as RoleLookupClient, userId);

      if (roleError) {
        console.error('❌ Error fetching role:', roleError);
      } else if (primaryRole) {
        console.log('✅ Role loaded:', primaryRole);
        setRole(primaryRole);
      } else {
        console.error('❌ Error fetching role:', { message: 'No rows returned' });
      }
    } catch (error) {
      console.error('❌ Error fetching user data:', error);
    }
  };

  useEffect(() => {
    console.log('🚀 AuthContext: Initializing...');
    let subscription: any = null;

    const initAuth = async () => {
      try {
        // Always start in signed-out state so login/signup shows on app load.
        // This disables any implicit session restoration.
        console.log('🔓 Clearing any existing session on startup...');
        await sqliteAuth.signOut();
        console.log('✅ Session cleared');

        // Set up auth state listener AFTER signOut completes
        const { data: { subscription: sub } } = sqliteAuth.onAuthStateChange(
          (event, session) => {
            console.log('🔐 Auth state changed:', event, !!session);
            setSession(session as any);
            setUser(session?.user ?? null);

            // Defer data fetching to avoid deadlock
            if (session?.user) {
              setTimeout(() => {
                fetchUserData(session.user.id);
              }, 0);
            } else {
              setProfile(null);
              setRole(null);
            }

            setLoading(false);
          }
        );

        subscription = sub;

        // Check for existing session (should be null after signOut)
        const { data: { session }, error } = await sqliteAuth.getSession();
        console.log('📦 Initial session check:', !!session, error);
        setSession(session as any);
        setUser(session?.user ?? null);

        if (session?.user) {
          fetchUserData(session.user.id);
        }

        setLoading(false);
      } catch (error) {
        console.error('❌ Failed to initialize auth:', error);
        setLoading(false);
      }
    };

    initAuth();

    return () => subscription?.unsubscribe();
  }, []);

  useEffect(() => {
    if (!user) return;
    const checkStillActive = async () => {
      const api = (window as unknown as { electronAPI?: { sqliteGetCurrentUser?: () => Promise<unknown> } }).electronAPI;
      if (!api?.sqliteGetCurrentUser || await api.sqliteGetCurrentUser()) return;
      toast.error('Your account has been deactivated. Ask an Admin to reactivate it.');
      await signOut();
    };
    window.addEventListener('focus', checkStillActive);
    return () => window.removeEventListener('focus', checkStillActive);
  }, [user]);

  const signIn = async (email: string, password: string) => {
    const result = await sqliteAuth.signInWithPassword({
      email,
      password,
    });
    return completeSignIn(result);
  };

  const signInSupport = async (password: string) => {
    const result = await sqliteAuth.signInSupport(password);
    const outcome = await completeSignIn(result as any);
    if (!outcome.error && result.data.user) {
      // The support profile is hidden from listings; the main process grants the session admin rights.
      setRole((current) => current || 'admin');
      setProfile((current) => current || {
        id: result.data.user.id,
        user_id: result.data.user.user_id || result.data.user.id,
        full_name: result.data.user.full_name || 'Support',
        email: result.data.user.email || '',
        avatar_url: null,
        is_active: true,
      });
    }
    return outcome;
  };

  const completeSignIn = async ({ data, error }: { data: { user: any; session: any }; error: any }) => {
    // Update state immediately on successful login
    if (!error && data.user && data.session) {
      console.log('✅ Login successful, updating auth state...');
      setUser(data.user);
      setSession(data.session);

      // Fetch user data
      await fetchUserData(data.user.id);

      // Log successful login
      setTimeout(async () => {
        const { data: profileData } = await db
          .from('profiles')
          .select('full_name')
          .eq('user_id', data.user.id)
          .single()
          .execute();

        if (profileData) {
          await db.from('activity_logs').insert({
            user_id: data.user.id,
            user_name: profileData.full_name,
            action: 'Signed In',
            entity: 'Auth',
            engagement_id: null,
            details: `User logged in`,
          }).execute();
        }
      }, 0);
    }

    return { error };
  };

  const signUp = async (email: string, password: string, fullName: string) => {
    const { data, error, awaitingRole } = await sqliteAuth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
        },
      },
    });

    // Update state immediately on successful signup and auto-login
    if (!error && data.user && data.session) {
      console.log('✅ Signup successful, updating auth state...');
      setUser(data.user);
      setSession(data.session);

      // Fetch user data
      await fetchUserData(data.user.id);
    }

    return { error, awaitingRole };
  };

  const signOut = async () => {
    console.log('🔓 Signing out...');
    await sqliteAuth.signOut();
    clearUserScopedClientState();
    setUser(null);
    setSession(null);
    setProfile(null);
    setRole(null);
    setPermissionOverrides({});
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        profile,
        role,
        permissionOverrides,
        loading,
        signIn,
        signInSupport,
        signUp,
        signOut,
        refreshProfile: async () => {
          if (user) await fetchUserData(user.id);
        },
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
