// Cookie-authenticated mutations must come from this site's page, not a cross-site form or fetch.
// Kept free of server-only imports so Next middleware and plain Node tests can share it.
export function sameOriginRequest(request: Request) {
  const host = request.headers.get("host") ?? "";
  const origin = request.headers.get("origin");
  if (!host || !origin) return false;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.host !== host) return false;

  // Behind TLS termination, compare the public scheme too. Direct requests use Request.url's scheme.
  const forwarded = request.headers.get("x-forwarded-proto")?.split(",")[0].trim();
  if (forwarded && forwarded !== "http" && forwarded !== "https") return false;
  const protocol = forwarded ? `${forwarded}:` : new URL(request.url).protocol;
  if (url.protocol !== protocol) return false;

  const site = request.headers.get("sec-fetch-site");
  return !site || site === "same-origin";
}
