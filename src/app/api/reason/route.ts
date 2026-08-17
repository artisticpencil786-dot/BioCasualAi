import { reasonAboutSimulation, type SimulationSnapshot } from "@/lib/aiReasoner";
import { featherlessEnabled } from "@/lib/featherless";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

export async function POST(request: Request) {
  if (!featherlessEnabled()) {
    return Response.json({ error: "Featherless API key not configured" }, { status: 503 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  try {
    const reasoning = await reasonAboutSimulation(body as SimulationSnapshot);
    return Response.json({ ok: true, reasoning });
  } catch (err) {
    const message = err instanceof Error ? err.message : "reasoning failed";
    return Response.json({ error: message }, { status: 500 });
  }
}
