// Run: node src/utils/supabase/config.test.ts
import assert from "node:assert/strict";
import { supabaseCookieOptions, supabaseServerUrl } from "./config.ts";

const oldPublic = process.env.NEXT_PUBLIC_SUPABASE_URL;
const oldServer = process.env.SUPABASE_SERVER_URL;
try {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://supabase.example.com";
  delete process.env.SUPABASE_SERVER_URL;
  assert.equal(supabaseServerUrl(), "https://supabase.example.com");
  process.env.SUPABASE_SERVER_URL = "http://supabase-gateway:8000";
  assert.equal(supabaseServerUrl(), "http://supabase-gateway:8000");
  assert.equal(supabaseCookieOptions().name, "sb-supabase-auth-token", "the internal gateway never changes the shared cookie");
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://abc.supabase.co";
  assert.equal(supabaseCookieOptions().name, "sb-abc-auth-token", "the explicit name preserves Supabase's hosted default");
  console.log("supabase config: ok");
} finally {
  if (oldPublic === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  else process.env.NEXT_PUBLIC_SUPABASE_URL = oldPublic;
  if (oldServer === undefined) delete process.env.SUPABASE_SERVER_URL;
  else process.env.SUPABASE_SERVER_URL = oldServer;
}
