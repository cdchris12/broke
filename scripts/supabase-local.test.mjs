// Run: node scripts/supabase-local.test.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac, createPublicKey, verify } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = mkdtempSync(join("/tmp/opencode/", "broke-supabase-"));
const script = fileURLToPath(new URL("./supabase-local.mjs", import.meta.url));
try {
  execFileSync(process.execPath, [script], { cwd: dir, stdio: "pipe" });
  const path = join(dir, ".env.supabase");
  const text = readFileSync(path, "utf8");
  assert.equal(statSync(path).mode & 0o777, 0o600, "generated secrets are owner-only");
  const env = Object.fromEntries(text.split(/\r?\n/).flatMap((line) => /^[A-Z][A-Z0-9_]*=/.test(line) ? [line.split(/=(.*)/s).slice(0, 2)] : []));
  assert.match(env.SUPABASE_PUBLISHABLE_KEY, /^sb_publishable_[\w-]{22}_[\w-]{8}$/);
  assert.match(env.SUPABASE_SECRET_KEY, /^sb_secret_[\w-]{22}_[\w-]{8}$/);

  const [header, payload, signature] = env.ANON_KEY.split(".");
  assert.deepEqual(JSON.parse(Buffer.from(header, "base64url").toString()), { alg: "HS256", typ: "JWT" });
  assert.equal(JSON.parse(Buffer.from(payload, "base64url").toString()).role, "anon");
  assert.equal(createHmac("sha256", env.JWT_SECRET).update(`${header}.${payload}`).digest("base64url"), signature);

  const signing = JSON.parse(env.JWT_KEYS);
  const verification = JSON.parse(env.JWT_JWKS);
  assert.equal(signing[0].alg, "ES256");
  assert.ok(signing[0].d, "Auth receives the private signing key");
  assert.equal(verification.keys[0].d, undefined, "verifiers receive only the public EC key");
  assert.equal(verification.keys[0].kid, signing[0].kid);
  assert.equal(JSON.parse(Buffer.from(env.ANON_KEY_ASYMMETRIC.split(".")[1], "base64url").toString()).role, "anon");
  const [asymHeader, asymPayload, asymSignature] = env.ANON_KEY_ASYMMETRIC.split(".");
  const publicKey = createPublicKey({ key: verification.keys[0], format: "jwk" });
  assert.ok(verify("sha256", Buffer.from(`${asymHeader}.${asymPayload}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(asymSignature, "base64url")), "the ES256 API token verifies with the exported public JWK");

  execFileSync(process.execPath, [script], { cwd: dir, stdio: "pipe" });
  assert.equal(readFileSync(path, "utf8"), text, "rerunning never rotates keys");
  console.log("supabase-local: ok");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
