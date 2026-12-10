import assert from "node:assert/strict";
import { sameOriginRequest } from "./request-security.ts";

const request = (origin: string | null, headers: Record<string, string> = {}, url = "https://money.example.com/api/plan") =>
  new Request(url, { method: "POST", headers: { host: "money.example.com", ...(origin === null ? {} : { origin }), ...headers } });

assert.equal(sameOriginRequest(request("https://money.example.com")), true);
assert.equal(sameOriginRequest(request("https://money.example.com", { "sec-fetch-site": "same-origin" })), true);
assert.equal(sameOriginRequest(request("https://money.example.com", { "x-forwarded-proto": "https" }, "http://money.example.com/api/plan")), true);
assert.equal(sameOriginRequest(request("http://money.example.com", { "x-forwarded-proto": "https" }, "http://money.example.com/api/plan")), false);
assert.equal(sameOriginRequest(request("https://other.example.com")), false, "another host");
assert.equal(sameOriginRequest(request("https://money.example.com.evil.test")), false, "suffix host");
assert.equal(sameOriginRequest(request(null)), false, "missing Origin");
assert.equal(sameOriginRequest(request("not a URL")), false);
assert.equal(sameOriginRequest(request("https://money.example.com", { "sec-fetch-site": "cross-site" })), false);
assert.equal(sameOriginRequest(request("https://money.example.com", { "x-forwarded-proto": "javascript" })), false);
console.log("request security: ok");
