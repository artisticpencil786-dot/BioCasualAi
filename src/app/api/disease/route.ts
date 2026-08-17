import { enrichDisease, type EnrichedDetail } from "@/lib/enrich";
import { fetchMonarchEntity } from "@/lib/monarch";
import { DISEASES, findDisease, type Disease } from "@/lib/phenotype";

export const dynamic = "force-dynamic";

/** GET /api/disease?mondo=MONDO:0007514 — curated record + live enrichment. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const mondo = url.searchParams.get("mondo");
  if (!mondo) {
    return Response.json({
      diseases: DISEASES.map((d) => ({
        mondo: d.mondo,
        name: d.name,
        category: d.category,
        genes: d.genes,
      })),
    });
  }

  let disease: Disease | null = findDisease(mondo) ?? null;

  if (!disease) {
    const entity = await fetchMonarchEntity(mondo);
    if (!entity) return Response.json({ error: "Unknown disease" }, { status: 404 });
    disease = {
      mondo: entity.id,
      name: entity.name,
      synonyms: entity.synonyms,
      category: "Monarch / HPOA",
      genes: [],
      inheritance: "See references",
      prevalence: "See Monarch / Orphanet",
      onset: "See references",
      description:
        entity.description ??
        `${entity.name} is indexed by the Monarch Initiative. Open the references for diagnostic criteria and causative genes.`,
      features: {},
      workup: [
        "Review Monarch / OMIM / Orphanet entry",
        "Confirm phenotypes against published criteria",
        "Consider targeted or exome sequencing after specialist review",
      ],
    };
  }

  let enrichment: EnrichedDetail | null = null;
  try {
    enrichment = await enrichDisease(disease);
  } catch {
    enrichment = null;
  }

  return Response.json({
    ok: true,
    disease,
    enrichment,
  });
}
