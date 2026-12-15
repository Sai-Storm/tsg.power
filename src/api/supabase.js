import { createClient } from '@supabase/supabase-js';

const directUrl = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

// With VITE_SUPABASE_PROXY=true the app talks to Supabase through its own site
// (/supabase/*, forwarded by worker/index.js), for places where internet
// providers block *.supabase.co.
const useProxy = import.meta.env.VITE_SUPABASE_PROXY === 'true' && typeof window !== 'undefined';
const url = useProxy ? `${window.location.origin}/supabase` : directUrl;

export const isSupabaseConfigured = Boolean(directUrl && anonKey);

// Keep the sign-in saved under the project's name, so switching the proxy on or
// off does not sign people out.
function storageKey() {
  try {
    return `sb-${new URL(directUrl).hostname.split('.')[0]}-auth-token`;
  } catch {
    return undefined;
  }
}

export const supabase = isSupabaseConfigured
  ? createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
        storageKey: storageKey(),
      },
    })
  : null;

export function requireSupabase() {
  if (!supabase) {
    throw new Error('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your .env file.');
  }
  return supabase;
}
