/**
 * Real protein structure lookup: UniProt (identity, function, PDB cross-refs)
 * + RCSB PDB (experimental structures) + AlphaFold (predicted models).
 * All sources are free, open data APIs (no keys).
 */

const UNIPROT = "https://rest.uniprot.org/uniprotkb";
const RCSB_ENTRY = "https://data.rcsb.org/rest/v1/core/entry";
const RCSB_FILE = "https://files.rcsb.org/download";

export type ProteinStructure = {
  pdbId: string;
  title: string;
  method: string;
  resolution: number | null;
  depositionDate: string | null;
  polymerCount: number;
  predicted?: boolean;
};

export type ProteinInfo = {
  gene: string;
  name: string;
  uniprotId: string | null;
  organism: string | null;
  length: number | null;
  function: string | null;
  matchedBy: "gene" | "name" | "none";
  structures: ProteinStructure[];
  uniprotUrl: string | null;
  alphafoldUrl: string | null;
  note: string;
};

const cache = new Map<string, ProteinInfo>();

async function getJson(url: string, ms = 15000): Promise<unknown | null> {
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

type UniProtResult = {
  primaryAccession?: string;
  uniProtkbId?: string;
  proteinDescription?: {
    recommendedName?: { fullName?: { value?: string } };
    submissionNames?: { fullName?: { value?: string } }[];
  };
  organism?: { scientificName?: string };
  sequence?: { length?: number };
  comments?: {
    commentType?: string;
    text?: { value?: string }[];
    texts?: { value?: string }[];
  }[];
  uniProtKBCrossReferences?: {
    database?: string;
    id?: string;
    properties?: { key?: string; value?: string }[];
  }[];
};

async function searchUniProt(query: string, size = 6): Promise<UniProtResult[]> {
  const url = `${UNIPROT}/search?query=${encodeURIComponent(query)}&format=json&size=${size}`;
  const json = (await getJson(url)) as { results?: UniProtResult[] } | null;
  return json?.results ?? [];
}

function uniprotFunction(entry: UniProtResult): string | null {
  const comment = entry.comments?.find((c) => c.commentType === "FUNCTION");
  const items = comment?.texts ?? comment?.text ?? [];
  const value = items.map((t) => t.value).join(" ");
  return value && value.length > 0 ? value.slice(0, 900) : null;
}

function pdbCrossRefs(entry: UniProtResult): { id: string; molecule: string | null; resolution: number | null }[] {
  const out: { id: string; molecule: string | null; resolution: number | null }[] = [];
  for (const ref of entry.uniProtKBCrossReferences ?? []) {
    if (ref.database !== "PDB" || !ref.id) continue;
    let molecule: string | null = null;
    let resolution: number | null = null;
    for (const p of ref.properties ?? []) {
      if (p.key === "Molecule" && p.value) molecule = p.value;
      if (p.key === "Resolution (A)" && p.value) {
        const n = Number.parseFloat(p.value);
        if (Number.isFinite(n)) resolution = n;
      }
    }
    out.push({ id: ref.id, molecule, resolution });
  }
  return out;
}

async function rcsbEntryMeta(pdbId: string): Promise<{
  title: string;
  method: string;
  resolution: number | null;
  depositionDate: string | null;
  polymerCount: number;
} | null> {
  const json = (await getJson(`${RCSB_ENTRY}/${pdbId}`)) as {
    struct?: { title?: string };
    rcsb_entry_info?: {
      experimental_method?: string[] | string;
      resolution_combined?: number[];
      deposit_date?: string;
      polymer_entity_count?: number;
    };
  } | null;
  if (!json) return null;
  const method = json.rcsb_entry_info?.experimental_method;
  return {
    title: json.struct?.title ?? "",
    method: Array.isArray(method) ? method.join(", ") : method || "Unknown",
    resolution: json.rcsb_entry_info?.resolution_combined?.[0] ?? null,
    depositionDate: json.rcsb_entry_info?.deposit_date ?? null,
    polymerCount: json.rcsb_entry_info?.polymer_entity_count ?? 1,
  };
}

/** Resolve the current AlphaFold download URL via their API (model version changes). */
async function alphafoldPdbUrl(uniprotId: string): Promise<string | null> {
  const json = (await getJson(`https://alphafold.ebi.ac.uk/api/prediction/${uniprotId}`, 12000)) as
    | { pdbUrl?: string }[]
    | null;
  const url = json?.[0]?.pdbUrl;
  return typeof url === "string" && url.startsWith("http") ? url : null;
}

/** Extract a clean gene symbol from a graph node label. */
export function extractGeneFromNode(nodeId: string): string | null {
  const match = nodeId.match(/^([A-Z][A-Z0-9]{1,10})(?:[-/][A-Z0-9]{1,4})?/);
  if (!match) return null;
  const candidate = match[0];
  if (/^(BMP|DNA|RNA|PCR|MRI|CT|PET|ICU|ADHD)$/.test(candidate)) return candidate;
  if (/^(signaling|pathway|cascade|signalling|receptor)$/i.test(candidate)) return null;
  return candidate;
}

export async function lookupProtein(nodeId: string): Promise<ProteinInfo> {
  const cached = cache.get(nodeId);
  if (cached) return cached;

  const gene = extractGeneFromNode(nodeId) ?? null;
  const note =
    gene && gene !== nodeId
      ? `Interpreted “${nodeId}” as gene symbol ${gene}`
      : `Searched by name: “${nodeId}”`;

  let entry: UniProtResult | null = null;
  let matchedBy: ProteinInfo["matchedBy"] = "none";

  if (gene) {
    const results = await searchUniProt(`gene_exact:${gene} AND taxonomy_id:9606`, 6);
    entry = results[0] ?? null;
    if (entry) matchedBy = "gene";
  }
  if (!entry) {
    const results = await searchUniProt(
      `(gene:${nodeId.replace(/[^A-Za-z0-9-]+/g, " ").trim().split(/\s+/).slice(0, 3).join(" ")}) AND taxonomy_id:9606`,
      6,
    );
    entry = results.find((r) => pdbCrossRefs(r).length > 0) ?? results[0] ?? null;
    if (entry) matchedBy = "name";
  }

  if (!entry?.primaryAccession) {
    const info: ProteinInfo = {
      gene: gene ?? nodeId,
      name: nodeId,
      uniprotId: null,
      organism: null,
      length: null,
      function: null,
      matchedBy: "none",
      structures: [],
      uniprotUrl: null,
      alphafoldUrl: null,
      note: `No human UniProt entry found for “${nodeId}”. Try a canonical gene symbol such as ACVR1, CFTR or TP53.`,
    };
    cache.set(nodeId, info);
    return info;
  }

  const uniprotId = entry.primaryAccession;
  const name =
    entry.proteinDescription?.recommendedName?.fullName?.value ??
    entry.proteinDescription?.submissionNames?.[0]?.fullName?.value ??
    nodeId;
  const organism = entry.organism?.scientificName ?? null;
  const length = entry.sequence?.length ?? null;
  const functionText = uniprotFunction(entry);

  // Experimental structures via UniProt → PDB cross-references
  const refs = pdbCrossRefs(entry).slice(0, 8);
  const structures: ProteinStructure[] = [];
  for (const ref of refs) {
    const meta = await rcsbEntryMeta(ref.id);
    if (meta) {
      structures.push({
        pdbId: ref.id,
        title: ref.molecule && ref.molecule.length > 3 && ref.molecule !== ref.id ? ref.molecule : meta.title,
        method: meta.method,
        resolution: ref.resolution ?? meta.resolution,
        depositionDate: meta.depositionDate,
        polymerCount: meta.polymerCount,
      });
    } else {
      structures.push({
        pdbId: ref.id,
        title: ref.molecule ?? ref.id,
        method: "PDB",
        resolution: ref.resolution,
        depositionDate: null,
        polymerCount: 1,
      });
    }
  }

  // Cap the list, prefer resolved X-ray/EM structures
  structures.sort((a, b) => {
    const score = (s: ProteinStructure) =>
      s.resolution ? s.resolution : s.predicted ? 9 : 5;
    return score(a) - score(b);
  });

  const info: ProteinInfo = {
    gene: gene ?? nodeId,
    name,
    uniprotId,
    organism,
    length,
    function: functionText,
    matchedBy,
    structures: structures.slice(0, 6),
    uniprotUrl: `https://www.uniprot.org/uniprotkb/${uniprotId}`,
    alphafoldUrl: `https://alphafold.ebi.ac.uk/entry/${uniprotId}`,
    note,
  };
  cache.set(nodeId, info);
  return info;
}

/** Fetch + parse a PDB file; returns text and bound-ligand inventory. */
export type PdbLigand = {
  name: string;
  chain: string;
  resSeq: number;
  count: number;
};

export async function fetchPdbText(
  pdbId: string,
): Promise<{ pdb: string; ligands: PdbLigand[]; atomCount: number } | null> {
  let url: string | null = null;
  if (pdbId.startsWith("AF-")) {
    const uniprotId = pdbId.slice(3);
    url = await alphafoldPdbUrl(uniprotId);
    if (!url) return null;
  } else {
    url = `${RCSB_FILE}/${pdbId}.pdb`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  let text: string;
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "BioCausalAI/1.0" },
      cache: "no-store",
    });
    if (!res.ok) return null;
    text = await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
  if (!text || text.length < 500) return null;

  const ligands = new Map<string, PdbLigand>();
  let atomCount = 0;
  for (const line of text.split("\n")) {
    if (line.startsWith("ATOM  ")) {
      atomCount += 1;
    } else if (line.startsWith("HETATM")) {
      const resName = line.slice(17, 20).trim();
      const chain = line.slice(21, 22).trim() || "A";
      const resSeq = Number.parseInt(line.slice(22, 26).trim(), 10);
      const key = `${resName}-${chain}-${resSeq}`;
      const existing = ligands.get(key);
      if (existing) existing.count += 1;
      else ligands.set(key, { name: resName, chain, resSeq, count: 1 });
    }
  }

  return {
    pdb: text,
    ligands: [...ligands.values()].slice(0, 40),
    atomCount,
  };
}
