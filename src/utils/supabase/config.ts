// Browsers use NEXT_PUBLIC_SUPABASE_URL. Server-side clients can use a private Compose-network address instead.
export const supabaseServerUrl = () => process.env.SUPABASE_SERVER_URL || process.env.NEXT_PUBLIC_SUPABASE_URL!;

// Supabase normally derives this name from the public URL. Make it explicit so an internal gateway hostname cannot
// change the browser/server cookie and PKCE storage keys. The naming rule matches Supabase's existing default.
export const supabaseCookieOptions = () => ({
  name: `sb-${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname.split(".")[0]}-auth-token`,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
});
