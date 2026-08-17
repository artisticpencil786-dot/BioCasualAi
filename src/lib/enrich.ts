import type { DiseaseMatch } from "./phenotype";

type MonarchSearchItem = {
  id: string;
  name: string;
  description?: string | null;
  xref?: string[] | null;
  synonym?: string[] | null;
};

export type EnrichedDetail = {
  mondo: string;
  name: string;
  description: string;
  xrefs: { db: string; id: string; url: string }[];
  synonyms: string[];
  /** Number of recent PubMed publications. */
  pubmedCount: number | null;
  /** PubMed search URL for the disease. */
  pubmedUrl: string;
  enrichedBy: string[];
};

function xrefUrl(db: string, id: string): string | null {
  const clean = id.replace(/^[a-z]+:/i, "");
  switch (db) {
    case "OMIM":
      return `https://omim.org/entry/${clean}`;
    case "Orphanet":
      return `https://www.orpha.net/en/disease/search/?name=${encodeURIComponent(id)}`;
    case "GARD":
      return `https://rarediseases.info.nih.gov/diseases/${clean}/index`;
    case "MEDGEN":
      return `https://www.ncbi.nlm.nih.gov/medgen/${clean}`;
    case "MESH":
      return `https://id.nlm.nih.gov/mesh/${id}`;
    case "DOID":
      return `https://disease-ontology.org/?id=DOID:${clean}`;
    case "SCTID":
      return `https://snomedbrowser.com/SnomedCT?id=${clean}`;
    default:
      return null;
  }
}

async function getJson(url: string, ms = 9000): Promise<unknown | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json", "User-Agent": "BioCausalAI/1.0" },
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as unknown;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Pull description, synonyms and cross-references from the Monarch Initiative. */
export async function enrichDisease(
  disease: Pick<DiseaseMatch, "mondo" | "name" | "description">,
): Promise<EnrichedDetail> {
  const detail: EnrichedDetail = {
    mondo: disease.mondo,
    name: disease.name,
    description: disease.description,
    xrefs: [],
    synonyms: [],
    pubmedCount: null,
    pubmedUrl: `https://pubmed.ncbi.nlm.nih.gov/?term=${encodeURIComponent(disease.name)}`,
    enrichedBy: [],
  };

  const monarch = await getJson(
    `https://api.monarchinitiative.org/v3/api/search?term=${encodeURIComponent(
      disease.name,
    )}&category=biolink%3ADisease&limit=1`,
  );

  const items = (monarch as { items?: MonarchSearchItem[] } | null)?.items ?? [];
  const hit = items.find((i) => i.id === disease.mondo) ?? items[0];
  if (hit) {
    detail.enrichedBy.push("Monarch Initiative");
    if (hit.description && hit.description.length > disease.description.length) {
      detail.description = hit.description.replace(/\s+/g, " ").trim();
    }
    detail.synonyms = (hit.synonym ?? []).slice(0, 8);
    for (const raw of hit.xref ?? []) {
      const [db, ...rest] = raw.split(":");
      const id = rest.join(":") || raw;
      const url = xrefUrl(db.toUpperCase(), raw);
      if (url) detail.xrefs.push({ db: db.toUpperCase(), id, url });
    }
    if (!detail.xrefs.some((x) => x.db === "MEDGEN")) {
      const medgen = await getJson(
        `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=medgen&retmode=json&retmax=1&term=${encodeURIComponent(
          disease.name,
        )}`,
      );
      const ids =
        (medgen as { esearchresult?: { idlist?: string[] } } | null)?.esearchresult?.idlist ?? [];
      if (ids[0]) {
        detail.xrefs.push({
          db: "MEDGEN",
          id: ids[0],
          url: `https://www.ncbi.nlm.nih.gov/medgen/${ids[0]}`,
        });
      }
    }
  }

  // Recent publication count via PubMed — a proxy for research activity.
  const pm = await getJson(
    `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=0&term=${encodeURIComponent(
      disease.name,
    )}`,
  );
  const count = (pm as { esearchresult?: { count?: string } } | null)?.esearchresult?.count;
  if (count) {
    detail.pubmedCount = Number.parseInt(count, 10);
    detail.enrichedBy.push("PubMed");
  }

  return detail;
}
