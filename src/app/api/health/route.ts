// Container liveness only. Authentication and external services are deliberately not required.
// A healthy response means the Node.js server can answer, not that a bank sync has succeeded.
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(
    { status: "ok" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
