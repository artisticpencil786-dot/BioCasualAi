"use client";

export type JourneyCase = {
  notes: string;
  disease: {
    mondo: string;
    name: string;
    score: number;
    genes: string[];
    source: string;
  };
  /** Phenotype labels to highlight on the causal graph. */
  highlights: string[];
  hpoIds: string[];
  savedAt: string;
};

const KEY = "biocausal-journey";

export function saveJourney(c: JourneyCase): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    /* private mode / quota */
  }
}

export function readJourney(): JourneyCase | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    return JSON.parse(raw) as JourneyCase;
  } catch {
    return null;
  }
}

export function clearJourney(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export function journeyHref(c: Pick<JourneyCase, "disease" | "highlights" | "hpoIds">): string {
  const params = new URLSearchParams({
    q: c.disease.name,
    mondo: c.disease.mondo,
    from: "match",
    hpo: c.highlights.slice(0, 12).join("|"),
    genes: c.disease.genes.filter((g) => g && g !== "—").join(","),
  });
  return `/?${params.toString()}`;
}
