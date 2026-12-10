import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import { sameOriginRequest } from "@/lib/request-security";
import { supabaseCookieOptions, supabaseServerUrl } from "@/utils/supabase/config";

// Same rule as lib/setup.ts isSet (kept inline: middleware can't import server-only code).
const isSet = (v?: string) => !!v && !/^your[_-]|your-project|YOUR-PASSWORD/.test(v);
const toSetup = (request: NextRequest) => {
  const url = request.nextUrl.clone();
  url.pathname = "/setup";
  url.search = "";
  return NextResponse.redirect(url);
};

export async function updateSession(request: NextRequest) {
  const path = request.nextUrl.pathname;
  // Bearer-only agent/helper routes and OAuth callbacks are outside this middleware. Every cookie-authenticated
  // mutation gets the same CSRF check, including routes that rely on SameSite=Lax today.
  if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method) && (path.startsWith("/api/") || path.startsWith("/auth/")) && !sameOriginRequest(request))
    return NextResponse.json({ error: "Request didn't come from this page." }, { status: 403 });
  const isSetupPath = path.startsWith("/setup") || path.startsWith("/api/setup");
  const supabaseReady =
    isSet(process.env.NEXT_PUBLIC_SUPABASE_URL) && isSet(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) && isSet(process.env.SUPABASE_SERVICE_ROLE_KEY);
  // Without Supabase nobody can sign in, so everything goes to the setup checklist.
  if (!supabaseReady) return isSetupPath ? NextResponse.next({ request }) : toSetup(request);

  // The app layout reads the path (it has no other way to) to let /accounts/add through during onboarding.
  request.headers.set("x-path", path);
  let response = NextResponse.next({ request });
  const supabase = createServerClient(
    supabaseServerUrl(),
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookieOptions: supabaseCookieOptions(),
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  // Refreshes the auth token when it's due; without this call sessions expire. getClaims checks the JWT against
  // the project's ES256 public key locally (cached JWKS), so most requests skip a round trip to Supabase Auth.
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims?.sub ? data.claims : null;
  // The setup page and its API check access themselves (signed in, or localhost in dev).
  if (isSetupPath) return response;
  if (!user && !path.startsWith("/login") && !path.startsWith("/auth")) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    // Keep the cookie changes getClaims made: a sign-in Supabase no longer accepts gets cleared here, not resent forever.
    const to = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => to.cookies.set(c));
    return to;
  }
  return response;
}
