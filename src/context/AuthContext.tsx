import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import {
  formatSupabaseError,
  inspectDatabaseSchema,
  isSupabaseConfigured,
  supabase,
} from '../lib/supabase';
import { getIsActive } from '../lib/erpHelpers';
import type { ProfileRecord, SchemaInspectionResult } from '../types/erp';

interface AuthContextValue {
  configured: boolean;
  loading: boolean;
  session: Session | null;
  user: User | null;
  profile: ProfileRecord | null;
  isAuthorizedAdmin: boolean;
  authError: string | null;
  schema: SchemaInspectionResult | null;
  schemaLoading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  refreshSchema: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<ProfileRecord | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [schema, setSchema] = useState<SchemaInspectionResult | null>(null);
  const [schemaLoading, setSchemaLoading] = useState(false);

  const loadProfileAndSchema = useCallback(async (activeSession: Session | null) => {
    if (!supabase || !activeSession?.user) {
      setProfile(null);
      setSchema(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setAuthError(null);

    try {
      let profileRow: ProfileRecord | null = null;
      const { data: byId, error: idErr } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', activeSession.user.id)
        .maybeSingle();

      if (idErr) {
        setAuthError(formatSupabaseError(idErr, 'verify your administrator profile'));
        setProfile(null);
        setLoading(false);
        return;
      }

      if (byId) {
        profileRow = byId as ProfileRecord;
      } else {
        const { data: byUserId } = await supabase
          .from('profiles')
          .select('*')
          .eq('user_id', activeSession.user.id)
          .maybeSingle();
        if (byUserId) profileRow = byUserId as ProfileRecord;
      }

      if (!profileRow) {
        setAuthError(
          'No matching profile record exists in the profiles table for this account. Contact your database administrator.',
        );
        setProfile(null);
        setLoading(false);
        return;
      }

      const role = String(profileRow.role ?? '').toLowerCase().trim();
      const active = getIsActive(profileRow);

      if (role !== 'admin') {
        setAuthError(
          `Access restricted: your profile role is "${profileRow.role || 'unknown'}". Only active "admin" accounts may sign in here.`,
        );
        setProfile(profileRow);
        setLoading(false);
        return;
      }

      if (!active) {
        setAuthError(
          'Access restricted: your administrator profile is currently inactive. Reactivate your account in Supabase before signing in.',
        );
        setProfile(profileRow);
        setLoading(false);
        return;
      }

      setProfile(profileRow);
      setLoading(false);

      // Inspect live Supabase schema in background for schema-aware payloads and diagnostics
      setSchemaLoading(true);
      try {
        const inspected = await inspectDatabaseSchema(activeSession.access_token);
        setSchema(inspected);
      } finally {
        setSchemaLoading(false);
      }
    } catch (err) {
      setAuthError(formatSupabaseError(err, 'verify administrator access'));
      setProfile(null);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;

    supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return;
      if (error) {
        setAuthError(error.message);
        setLoading(false);
        return;
      }
      setSession(data.session);
      setUser(data.session?.user ?? null);
      void loadProfileAndSchema(data.session);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      void loadProfileAndSchema(nextSession);
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [loadProfileAndSchema]);

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) {
      return {
        error:
          'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your environment.',
      };
    }

    setAuthError(null);
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    if (error) {
      return { error: error.message };
    }

    if (!data.session) {
      return { error: 'Authentication succeeded without an active session.' };
    }

    return { error: null };
  }, []);

  const signOut = useCallback(async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
    setSession(null);
    setUser(null);
    setProfile(null);
    setSchema(null);
    setAuthError(null);
  }, []);

  const refreshSchema = useCallback(async () => {
    if (!supabase || !session) return;
    setSchemaLoading(true);
    try {
      const inspected = await inspectDatabaseSchema(session.access_token);
      setSchema(inspected);
    } finally {
      setSchemaLoading(false);
    }
  }, [session]);

  const refreshProfile = useCallback(async () => {
    await loadProfileAndSchema(session);
  }, [loadProfileAndSchema, session]);

  const isAuthorizedAdmin = Boolean(
    session &&
      profile &&
      String(profile.role ?? '').toLowerCase().trim() === 'admin' &&
      getIsActive(profile),
  );

  return (
    <AuthContext.Provider
      value={{
        configured: isSupabaseConfigured,
        loading,
        session,
        user,
        profile,
        isAuthorizedAdmin,
        authError,
        schema,
        schemaLoading,
        signIn,
        signOut,
        refreshSchema,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
