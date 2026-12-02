/**
 * Signed-in user and session shapes returned by the local SQLite auth bridge
 * (src/integrations/sqlite/client.ts `auth`). They replace the types that were
 * imported from @supabase/supabase-js, which the app no longer uses.
 */
export interface AuthUser {
  id: string;
  email?: string | null;
  [key: string]: any;
}

export interface AuthSession {
  user: AuthUser;
  access_token?: string;
  refresh_token?: string;
  [key: string]: any;
}
