import { extractJson, featherlessChat, featherlessEnabled } from "./featherless";
import {
  INHIBITORY_RELATIONS,
  type CausalTriple,
  type Hypothesis,
} from "./types";

export type GraphNode = {
  id: string;
  type: string;
  degree: number;
  inDegree: number;
  outDegree: number;
  centrality: number;
};

export type GraphEdge = {
  source: string;
  target: string;
  relation: string;
  confidence: number;
  quote: string;
  url: string;
};

export type CausalGraph = { nodes: GraphNode[]; edges: GraphEdge[] };

export function buildGraph(triples: CausalTriple[]): CausalGraph {
  const nodes = new Map<string, GraphNode>();
  const edges: GraphEdge[] = [];

  const touch = (id: string, type: string) => {
    const existing = nodes.get(id);
    if (existing) {
      // Prefer more specific types over the generic default.
      if (existing.type === "Protein" && type !== "Protein") existing.type = type;
      return existing;
    }
    const node: GraphNode = {
      id,
      type,
      degree: 0,
      inDegree: 0,
      outDegree: 0,
      centrality: 0,
    };
    nodes.set(id, node);
    return node;
  };

  for (const t of triples) {
    const s = touch(t.source, t.sourceType);
    const d = touch(t.target, t.targetType);
    s.outDegree += 1;
    s.degree += 1;
    d.inDegree += 1;
    d.degree += 1;
    edges.push({
      source: t.source,
      target: t.target,
      relation: t.relation,
      confidence: t.confidence,
      quote: t.quote,
      url: t.sourceUrl,
    });
  }

  const maxDegree = Math.max(1, ...[...nodes.values()].map((n) => n.degree));
  for (const node of nodes.values()) {
    node.centrality = Number((node.degree / maxDegree).toFixed(3));
  }

  return { nodes: [...nodes.values()], edges };
}

function adjacency(triples: CausalTriple[]) {
  const map = new Map<string, { target: string; relation: string; confidence: number }[]>();
  for (const t of triples) {
    const list = map.get(t.source) ?? [];
    list.push({ target: t.target, relation: t.relation, confidence: t.confidence });
    map.set(t.source, list);
  }
  return map;
}

export type MultiHopPath = {
  nodes: string[];
  relations: string[];
  confidence: number;
  netEffect: "suppressive" | "activating";
};

/** All simple directed paths from `start` up to `cutoff` hops. */
export function simplePaths(
  triples: CausalTriple[],
  start: string,
  cutoff = 3,
): MultiHopPath[] {
  const adj = adjacency(triples);
  const results: MultiHopPath[] = [];

  const walk = (
    current: string,
    path: string[],
    relations: string[],
    confidences: number[],
  ) => {
    if (path.length - 1 >= cutoff) return;
    for (const edge of adj.get(current) ?? []) {
      if (path.includes(edge.target)) continue;
      const nextPath = [...path, edge.target];
      const nextRelations = [...relations, edge.relation];
      const nextConf = [...confidences, edge.confidence];
      const inhibitions = nextRelations.filter((r) => INHIBITORY_RELATIONS.has(r)).length;
      results.push({
        nodes: nextPath,
        relations: nextRelations,
        confidence: Number(
          (nextConf.reduce((a, b) => a * b, 1) ** (1 / nextConf.length)).toFixed(3),
        ),
        netEffect: inhibitions % 2 === 1 ? "suppressive" : "activating",
      });
      walk(edge.target, nextPath, nextRelations, nextConf);
    }
  };

  walk(start, [start], [], []);
  return results;
}

export function formatChain(path: MultiHopPath): string {
  return path.nodes
    .map((n, i) => (i === 0 ? n : `—[${path.relations[i - 1]}]→ ${n}`))
    .join(" ");
}

/** Stage 2 fallback: pure graph-theoretic drug repurposing search. */
export function graphRepurposing(triples: CausalTriple[]): Hypothesis[] {
  const drugs = [
    ...new Set(triples.filter((t) => t.sourceType === "Drug").map((t) => t.source)),
  ];
  const endpoints = new Set(
    triples
      .filter((t) => ["Phenotype", "Disease", "Pathway"].includes(t.targetType))
      .map((t) => t.target),
  );

  // If literature yielded no actionable drug nodes, treat the highest-degree
  // upstream molecular hubs as candidate intervention points.
  const hubs = buildGraph(triples)
    .nodes.filter(
      (n) => n.outDegree >= 1 && ["Gene", "Protein", "Pathway", "Metabolite"].includes(n.type),
    )
    .sort((a, b) => b.degree - a.degree)
    .slice(0, 5)
    .map((n) => n.id);

  const search = (seeds: string[]): Hypothesis[] => {
    const out: Hypothesis[] = [];
    for (const seed of seeds) {
      const all = simplePaths(triples, seed, 3).filter((p) =>
        endpoints.has(p.nodes[p.nodes.length - 1]),
      );
      const multiHop = all.filter((p) => p.nodes.length > 2);
      const paths = (multiHop.length > 0 ? multiHop : all)
        .sort((a, b) => b.confidence - a.confidence)
        .slice(0, 3);
      for (const p of paths) {
        const endpoint = p.nodes[p.nodes.length - 1];
        out.push({
          drug: seed,
          endpoint,
          hops: p.nodes.length - 1,
          chain: formatChain(p),
          rationale: `Multi-hop traversal finds a ${p.nodes.length - 1}-step ${p.netEffect} route from ${seed} to ${endpoint}; geometric-mean edge confidence ${p.confidence}.`,
          score: p.confidence,
        });
      }
    }
    return out;
  };

  const fromDrugs = search(drugs);
  const results = fromDrugs.length > 0 ? fromDrugs : search(hubs);
  return results.sort((a, b) => b.score - a.score).slice(0, 8);
}

const hypothesisSchema = {
  parse(value: unknown): Hypothesis[] {
    const root = value as { hypotheses?: unknown } | unknown[];
    const list = Array.isArray(root)
      ? root
      : Array.isArray((root as { hypotheses?: unknown }).hypotheses)
        ? ((root as { hypotheses: unknown[] }).hypotheses)
        : [];
    const out: Hypothesis[] = [];
    for (const raw of list) {
      const r = raw as Record<string, unknown>;
      const drug = typeof r.drug === "string" ? r.drug : "";
      const endpoint = typeof r.endpoint === "string" ? r.endpoint : "";
      if (!drug || !endpoint) continue;
      out.push({
        drug: drug.slice(0, 80),
        endpoint: endpoint.slice(0, 80),
        hops: Number(r.hops) > 0 ? Math.min(6, Math.round(Number(r.hops))) : 2,
        chain: typeof r.chain === "string" ? r.chain.slice(0, 400) : `${drug} → ${endpoint}`,
        rationale: typeof r.rationale === "string" ? r.rationale.slice(0, 600) : "",
        score:
          typeof r.score === "number" && r.score >= 0 && r.score <= 1
            ? r.score
            : 0.6,
      });
    }
    return out.slice(0, 8);
  },
};

/** Stage 2: multi-hop therapeutic reasoning on the extracted graph. */
export async function reasonRepurposing(
  query: string,
  triples: CausalTriple[],
): Promise<{ hypotheses: Hypothesis[]; engine: string }> {
  const graphPaths = graphRepurposing(triples);
  if (!featherlessEnabled() || triples.length === 0) {
    return { hypotheses: graphPaths, engine: "networkx-style graph traversal" };
  }

  const edgeList = triples
    .slice(0, 45)
    .map(
      (t) =>
        `${t.source} (${t.sourceType}) --${t.relation}--> ${t.target} (${t.targetType}) [conf ${t.confidence}]`,
    )
    .join("\n");

  const candidatePaths = graphPaths
    .slice(0, 6)
    .map((p) => `- ${p.chain}`)
    .join("\n");

  try {
    const raw = await featherlessChat(
      [
        {
          role: "system",
          content:
            "You are a translational pharmacologist. You reason over causal knowledge graphs and return only valid JSON.",
        },
        {
          role: "user",
          content: `Causal knowledge graph extracted from literature about "${query}":
${edgeList}

Graph-derived candidate multi-hop routes:
${candidatePaths || "(none)"}

Propose up to 6 drug-repurposing or therapeutic-intervention hypotheses that are supported by multi-hop reasoning over this graph. Return strict JSON:
{"hypotheses":[{"drug":"...","endpoint":"...","hops":2,"chain":"A —[inhibits]→ B —[causes]→ C","rationale":"mechanistic explanation grounded in the graph","score":0.82}]}
Return ONLY JSON.`,
        },
      ],
      { temperature: 0.25, maxTokens: 1400 },
    );
    const parsed = hypothesisSchema.parse(extractJson(raw));
    if (parsed.length > 0) {
      return { hypotheses: parsed, engine: "featherless multi-hop reasoning" };
    }
  } catch {
    /* fall through to graph traversal */
  }
  return { hypotheses: graphPaths, engine: "networkx-style graph traversal" };
}
