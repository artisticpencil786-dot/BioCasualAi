import { fetchPdbText } from "@/lib/protein";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const pdbCache = new Map<string, { pdb: string; ligands: unknown[]; atomCount: number }>();

/** GET /api/protein/pdb/3MTF — proxy the real PDB / AlphaFold file (CORS-safe). */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const pdbId = id.trim().toUpperCase();

  if (!/^[A-Z0-9]{4}$/.test(pdbId) && !pdbId.startsWith("AF-")) {
    return Response.json({ error: "Invalid PDB id" }, { status: 400 });
  }

  const cached = pdbCache.get(pdbId);
  if (cached) {
    return Response.json({ ok: true, ...cached });
  }

  try {
    const parsed = await fetchPdbText(pdbId);
    if (!parsed) {
      return Response.json({ error: `Could not fetch structure ${pdbId}` }, { status: 404 });
    }
    pdbCache.set(pdbId, parsed);
    return Response.json({ ok: true, ...parsed });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Structure fetch failed";
    return Response.json({ error: message }, { status: 500 });
  }
}
