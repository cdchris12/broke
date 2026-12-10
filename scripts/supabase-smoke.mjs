// Self-hosted Supabase integration check. Creates and deletes one throwaway @broke.test user.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { createBrowserClient, createServerClient } from "@supabase/ssr";
import { supabaseCookieOptions } from "../src/utils/supabase/config.ts";

const url = process.env.SUPABASE_PUBLIC_URL;
const publishable = process.env.SUPABASE_PUBLISHABLE_KEY;
const secret = process.env.SUPABASE_SECRET_KEY;
assert.ok(url && publishable && secret, "Run with node --env-file=.env.supabase scripts/supabase-smoke.mjs");
process.env.NEXT_PUBLIC_SUPABASE_URL = url;
// Simulate the public/internal hostname split while keeping both URLs reachable from the test host.
const serverUrl = new URL(url);
serverUrl.hostname = serverUrl.hostname === "localhost" ? "127.0.0.1" : "localhost";
process.env.SUPABASE_SERVER_URL = serverUrl.toString().replace(/\/$/, "");

const admin = createClient(url, secret, { auth: { persistSession: false } });
const email = `self-host-smoke-${randomBytes(8).toString("hex")}@broke.test`;
const password = randomBytes(24).toString("base64url");
let user;
try {
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw created.error;
  user = created.data.user;
  assert.ok(user?.id);

  const jar = new Map();
  const cookies = {
    getAll: async () => [...jar].map(([name, value]) => ({ name, value })),
    setAll: async (items) => items.forEach(({ name, value }) => value ? jar.set(name, value) : jar.delete(name)),
  };
  const browser = createBrowserClient(url, publishable, { cookies, cookieOptions: supabaseCookieOptions(), isSingleton: false });
  const signed = await browser.auth.signInWithPassword({ email, password });
  if (signed.error) throw signed.error;
  const token = signed.data.session?.access_token;
  assert.ok(token, "password sign-in returned a session");
  const header = JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString("utf8"));
  assert.equal(header.alg, "ES256", "Auth signs sessions with the generated asymmetric key");
  const cookieName = supabaseCookieOptions().name;
  assert.ok([...jar.keys()].some((name) => name === cookieName || name.startsWith(`${cookieName}.`)), "the browser writes the shared SSR cookie");

  const server = createServerClient(process.env.SUPABASE_SERVER_URL, publishable, { cookies, cookieOptions: supabaseCookieOptions() });
  const claims = await server.auth.getClaims();
  if (claims.error) throw claims.error;
  assert.equal(claims.data?.claims?.sub, user.id, "the server reads the browser session through the public JWKS");

  const rows = await server.from("categories").select("id").limit(1);
  if (rows.error) throw rows.error;
  assert.ok(Array.isArray(rows.data), "PostgREST and RLS accept the verified user session");
  console.log("self-hosted Supabase smoke: ok");
} finally {
  if (user?.id) {
    const removed = await admin.auth.admin.deleteUser(user.id);
    if (removed.error) console.error("self-hosted Supabase smoke cleanup failed:", removed.error.message);
  }
}
