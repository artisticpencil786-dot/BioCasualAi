import { runPipeline } from "@/lib/pipeline";
import { getRunDetail } from "@/lib/runs";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(request: Request) {
  let body: { query?: unknown; inputMode?: unknown; transcript?: unknown; limit?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const query = typeof body.query === "string" ? body.query.trim() : "";
  if (query.length < 2) {
    return Response.json({ error: "Provide a disease, gene, or pathway query." }, { status: 400 });
  }

  try {
    const { runId } = await runPipeline({
      query,
      inputMode: typeof body.inputMode === "string" ? body.inputMode : "text",
      transcript: typeof body.transcript === "string" ? body.transcript : null,
      limit: typeof body.limit === "number" ? body.limit : undefined,
    });
    const detail = await getRunDetail(runId);
    return Response.json({ ok: true, runId, detail });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Pipeline failed";
    return Response.json({ error: message }, { status: 500 });
  }
}
