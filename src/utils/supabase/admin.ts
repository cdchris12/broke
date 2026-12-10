import "server-only";
import { createClient } from "@supabase/supabase-js";
import { supabaseServerUrl } from "@/utils/supabase/config";

// Secret key: bypasses RLS. Server routes only (Plaid tokens, sync writes).
export const createAdminClient = () =>
  createClient(supabaseServerUrl(), process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });
