import assert from "node:assert/strict";
import { planPrompt } from "./plan-prompt.ts";
import type { Facts } from "./plan.ts";
import { newNames, planSummary } from "./privacy.ts";

const full: Facts = {
  today: "2026-12-10", country: "US", currency: "USD", state: "CA", monthlySpend: 3000,
  bills: [], priceHikes: [], duplicates: [], idle: null, match: null, room: [], cards: null, rent: null,
  interest90: 0, fees90: 0, topCategories: [], topMerchants: [], bigCharges: [], tax: null,
  allowedUrls: [], goals: ["Trip to Japan with Alice"],
};
const names = newNames();
const summary = planSummary(full, [], names).facts;
const prompt = planPrompt(summary, [], full);
assert.ok(!prompt.includes("Trip to Japan with Alice"), "custom goal is absent from the entire cloud prompt");
assert.ok(prompt.includes("⟨G1⟩"), "its placeholder remains");
assert.ok(planPrompt(summary, [], full).includes("goals"), "the ladder still includes goals");
console.log("plan prompt: ok");
