/**
 * Live clients for open systems-biology / physiology model repositories.
 *
 *  - BioSimulations  (https://api.biosimulations.org)  — curated COMBINE/SED-ML projects
 *  - Physiome Model Repository (https://models.physiomeproject.org) — CellML exposures
 *
 * Both are free, open, key-less APIs. Results are used for provenance: showing
 * the user which published, curated models exist for the system being simulated.
 */

export type RegistryModel = {
  id: string;
  title: string;
  source: "BioSimulations" | "Physiome (CellML)";
  url: string;
  description?: string | null;
};

async function getJson(url: string, ms = 12000): Promise<unknown | null> {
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

type BioSimProject = {
  id?: string;
  simulationRun?: string;
  metadata?: { title?: string; abstract?: string; description?: string }[];
};

export async function fetchBioSimulationsProjects(limit = 6): Promise<RegistryModel[]> {
  const json = (await getJson("https://api.biosimulations.org/projects")) as
    | BioSimProject[]
    | null;
  if (!Array.isArray(json)) return [];
  return json.slice(0, limit).map((p) => {
    const meta = p.metadata?.[0];
    return {
      id: p.id ?? p.simulationRun ?? "project",
      title: meta?.title ?? p.id ?? "BioSimulations project",
      source: "BioSimulations" as const,
      url: `https://biosimulations.org/projects/${p.id ?? ""}`,
      description: meta?.abstract ?? meta?.description ?? null,
    };
  });
}

type PmrLink = { href?: string; prompt?: string | null };

export async function fetchPhysiomeExposures(limit = 6): Promise<RegistryModel[]> {
  const json = (await getJson(
    "https://models.physiomeproject.org/exposure?format=json",
  )) as { collection?: { links?: PmrLink[] } } | null;
  const links = json?.collection?.links ?? [];
  const models: RegistryModel[] = [];
  for (const link of links) {
    const prompt = (link.prompt ?? "").replace(/\s+/g, " ").trim();
    if (!link.href || !prompt) continue;
    models.push({
      id: link.href.split("/").pop() ?? link.href,
      title: prompt.slice(0, 120),
      source: "Physiome (CellML)",
      url: link.href,
    });
    if (models.length >= limit) break;
  }
  return models;
}

export async function fetchRegistryModels(): Promise<{
  models: RegistryModel[];
  sources: string[];
}> {
  const [bio, pmr] = await Promise.allSettled([
    fetchBioSimulationsProjects(5),
    fetchPhysiomeExposures(5),
  ]);
  const models: RegistryModel[] = [];
  const sources: string[] = [];
  if (bio.status === "fulfilled" && bio.value.length > 0) {
    models.push(...bio.value);
    sources.push("BioSimulations");
  }
  if (pmr.status === "fulfilled" && pmr.value.length > 0) {
    models.push(...pmr.value);
    sources.push("Physiome Model Repository");
  }
  return { models, sources };
}
