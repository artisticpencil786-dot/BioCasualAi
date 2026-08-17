/**
 * Live phenotype → disease lookup via the Monarch Initiative.
 *
 * For each extracted HPO term we ask for DiseaseToPhenotypicFeatureAssociation
 * edges (HPOA). Frequency qualifiers become hallmark / typical / occasional
 * weights so the same Tversky scorer can rank curated and live diseases together.
 */

import type { Weight } from "./phenotype";

export type LiveAssociation = {
  mondo: string;
  name: string;
  hpoId: string;
  hpoLabel: string;
  weight: Weight;
  frequency: string | null;
};

export type LiveDisease = {
  mondo: string;
  name: string;
  /** HPO id → weight gathered from Monarch */
  features: Record<string, Weight>;
  featureLabels: Record<string, string>;
};

const FREQ_WEIGHT: Record<string, Weight> = {
  "HP:0040280": 3, // very frequent
  "HP:0040281": 2, // frequent
  "HP:0040282": 1, // occasional
  "HP:0040283": 1, // very rare — still a documented association
};

const cache = new Map<string, LiveAssociation[]>();

async function getJson(url: string, ms = 8000): Promise<unknown | null> {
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

type AssocItem = {
  subject?: string;
  subject_label?: string;
  object?: string;
  object_label?: string;
  frequency_qualifier?: string | null;
  negated?: boolean;
};

async function associationsForPhenotype(hpoId: string): Promise<LiveAssociation[]> {
  const cached = cache.get(hpoId);
  if (cached) return cached;

  const url =
    `https://api.monarchinitiative.org/v3/api/association` +
    `?category=biolink%3ADiseaseToPhenotypicFeatureAssociation` +
    `&object=${encodeURIComponent(hpoId)}` +
    `&direct=true&limit=50`;

  const json = (await getJson(url)) as { items?: AssocItem[] } | null;
  const items = json?.items ?? [];
  const out: LiveAssociation[] = [];

  for (const it of items) {
    if (it.negated) continue;
    if (!it.subject?.startsWith("MONDO:")) continue;
    if (!it.subject_label) continue;
    out.push({
      mondo: it.subject,
      name: it.subject_label,
      hpoId: it.object ?? hpoId,
      hpoLabel: it.object_label ?? hpoId,
      weight: FREQ_WEIGHT[it.frequency_qualifier ?? ""] ?? 2,
      frequency: it.frequency_qualifier ?? null,
    });
  }

  cache.set(hpoId, out);
  return out;
}

/** Fan out over the patient's HPO terms and collapse into per-disease feature sets. */
export async function liveDiseasesForPhenotypes(
  hpoIds: string[],
): Promise<{ diseases: LiveDisease[]; queried: number; associations: number }> {
  const unique = [...new Set(hpoIds)].slice(0, 8);
  const batches = await Promise.allSettled(unique.map((id) => associationsForPhenotype(id)));

  const byMondo = new Map<string, LiveDisease>();
  let associations = 0;

  for (const batch of batches) {
    if (batch.status !== "fulfilled") continue;
    for (const a of batch.value) {
      associations += 1;
      const existing = byMondo.get(a.mondo);
      if (existing) {
        const prev = existing.features[a.hpoId] ?? 0;
        if (a.weight > prev) existing.features[a.hpoId] = a.weight;
        existing.featureLabels[a.hpoId] = a.hpoLabel;
      } else {
        byMondo.set(a.mondo, {
          mondo: a.mondo,
          name: a.name,
          features: { [a.hpoId]: a.weight },
          featureLabels: { [a.hpoId]: a.hpoLabel },
        });
      }
    }
  }

  return { diseases: [...byMondo.values()], queried: unique.length, associations };
}

export type MonarchEntity = {
  id: string;
  name: string;
  description: string | null;
  synonyms: string[];
  xrefs: string[];
};

export async function fetchMonarchEntity(mondo: string): Promise<MonarchEntity | null> {
  const json = (await getJson(
    `https://api.monarchinitiative.org/v3/api/search?term=${encodeURIComponent(
      mondo,
    )}&category=biolink%3ADisease&limit=3`,
  )) as { items?: { id?: string; name?: string; description?: string | null; synonym?: string[]; xref?: string[] }[] } | null;

  const hit = json?.items?.find((i) => i.id === mondo) ?? json?.items?.[0];
  if (!hit?.id || !hit.name) return null;
  return {
    id: hit.id,
    name: hit.name,
    description: hit.description ?? null,
    synonyms: hit.synonym ?? [],
    xrefs: hit.xref ?? [],
  };
}
