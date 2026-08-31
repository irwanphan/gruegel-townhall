// Supabase browser client for the user's own project (rrdxwgkevwrnywlfddcp).
// The publishable key is safe to ship in client code; RLS enforces access.
import { createClient } from "@supabase/supabase-js";

const FALLBACK_URL = "https://rrdxwgkevwrnywlfddcp.supabase.co";
const FALLBACK_PUBLISHABLE_KEY = "sb_publishable_p9yWMBROEVdRwhRv_40KFw_RFi6gH-c";

const SUPABASE_URL =
  (import.meta.env['VITE_SUPABASE_URL'] as string | undefined) || FALLBACK_URL;

const SUPABASE_PUBLISHABLE_KEY =
  (import.meta.env['VITE_SUPABASE_PUBLISHABLE_KEY'] as string | undefined) ||
  (import.meta.env['VITE_SUPABASE_ANON_KEY'] as string | undefined) ||
  FALLBACK_PUBLISHABLE_KEY;

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
