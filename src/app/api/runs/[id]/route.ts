import { getRunDetail } from "@/lib/runs";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const runId = Number.parseInt(id, 10);
  if (!Number.isFinite(runId)) {
    return Response.json({ error: "Invalid run id" }, { status: 400 });
  }
  const detail = await getRunDetail(runId);
  if (!detail) return Response.json({ error: "Run not found" }, { status: 404 });
  return Response.json({ detail });
}
