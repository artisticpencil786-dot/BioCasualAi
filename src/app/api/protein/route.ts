import { lookupProtein } from "@/lib/protein";

export const dynamic = "force-dynamic";
export const maxDuration = 45;

/** GET /api/protein?node=ACVR1 — real structure lookup via UniProt + RCSB + AlphaFold. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const node = url.searchParams.get("node")?.trim();

  if (!node) {
    return Response.json({ error: "Provide ?node= with a protein or gene name" }, { status: 400 });
  }

  try {
    const info = await lookupProtein(node.slice(0, 120));
    return Response.json({ ok: true, info });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Protein lookup failed";
    return Response.json({ error: message }, { status: 500 });
  }
}
