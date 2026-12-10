import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { databaseSsl } from "./migrate.ts";

const url = "postgresql://postgres:secret@db.example.com:5432/postgres";
assert.deepEqual(await databaseSsl(url, {}), { rejectUnauthorized: true }, "verified TLS is the default");
assert.deepEqual(await databaseSsl(`${url}?sslmode=verify-full`, {}), { rejectUnauthorized: true });
assert.deepEqual(await databaseSsl(`${url}?sslmode=require`, {}), { rejectUnauthorized: false }, "explicit compatibility mode");
assert.equal(await databaseSsl(`${url}?sslmode=disable`, {}), false);
const ca = await readFile(new URL("../../docker/supabase-ca.crt", import.meta.url), "utf8");
assert.deepEqual(await databaseSsl(url, { SUPABASE_DB_CA_CERT: ca.replace(/\n/g, "\\n") }), { ca, rejectUnauthorized: true });
const dir = await mkdtemp(join(tmpdir(), "broke-tls-"));
try {
  await writeFile(join(dir, "ca.crt"), ca);
  assert.deepEqual(await databaseSsl(url, { SUPABASE_DB_CA_FILE: join(dir, "ca.crt") }), { ca, rejectUnauthorized: true });
  assert.deepEqual(await databaseSsl(`${url}?sslrootcert=${encodeURIComponent(join(dir, "ca.crt"))}`, {}), { ca, rejectUnauthorized: true });
} finally {
  await rm(dir, { recursive: true, force: true });
}
console.log("migrate TLS: ok");
