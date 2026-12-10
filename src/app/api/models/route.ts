import { NextResponse } from "next/server";
import { savedChoice } from "@/lib/llm/gate";
import { providersFor } from "@/lib/llm/providers";
import { createClient } from "@/utils/supabase/server";

// Which AIs this user can pick (OpenRouter, CLIs, local and OpenAI-compatible models): names, readiness, the models each can run, the steps to set up
// the rest, and the signed-in user's saved choice (user_metadata.ai_model). ?fresh=1 re-checks now instead of the 30 s cache.
export async function GET(request: Request) {
  const fresh = new URL(request.url).searchParams.has("fresh");
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return new Response("Not signed in", { status: 401 });
  const providers = await providersFor(user.id, fresh);
  const saved = savedChoice(user);
  // An explicitly configured compatible model is the default when no saved model exists. Older custom-provider
  // choices used the local id; follow the current provider instead of leaving an unavailable selection behind.
  const provider = providers.find((p) => p.id === saved?.provider)
    ?? (saved?.provider === "local" ? providers.find((p) => p.id === "openai") : undefined)
    ?? (!saved ? providers.find((p) => p.ready) : undefined);
  const choice = provider
    ? { provider: provider.id, model: saved?.model ?? ((provider.id === "local" || provider.id === "openai") ? provider.model : null) }
    : saved ?? { provider: "openrouter" as const, model: null };
  return NextResponse.json({
    providers: providers.map(({ id, label, model, models, ready, reason, howTo, found, action, helper }) => ({ id, label, model, models, ready, reason, howTo, found, action, helper })),
    choice,
  });
}
