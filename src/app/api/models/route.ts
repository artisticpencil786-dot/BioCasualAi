import { fetchRegistryModels } from "@/lib/modelRegistry";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** GET /api/models — curated open physiology / systems-biology models. */
export async function GET() {
  try {
    const { models, sources } = await fetchRegistryModels();
    return Response.json({ ok: true, models, sources });
  } catch (err) {
    return Response.json(
      { ok: false, models: [], sources: [], error: err instanceof Error ? err.message : "failed" },
      { status: 200 },
    );
  }
}
