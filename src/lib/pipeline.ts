import { db } from "@/db";
import {
  documents,
  hypotheses as hypothesesTable,
  runs,
  triples as triplesTable,
  type PipelineStage,
} from "@/db/schema";
import { extractCausalGraph } from "./extract";
import { DEFAULT_MODEL, featherlessEnabled } from "./featherless";
import { buildGraph, reasonRepurposing } from "./graph";
import {
  buildSearchTerm,
  firecrawlEnabled,
  firecrawlSearch,
  searchPubmed,
} from "./pubmed";
import type { LiteratureDoc } from "./types";

/* ------------------------------------------------------------------ */
/* Progress-event contract                                             */
/* ------------------------------------------------------------------ */

export type ProgressEvent =
  | {
      type: "step";
      /** Stable machine key: query | search | fetch | recognise | extract | reason | persist */
      key: string;
      status: "start" | "done" | "warn" | "info";
      title: string;
      /** Short human sentence — safe to render as-is. */
      detail: string;
      /** Optional structured payload for richer UI (e.g. sample titles). */
      meta?: Record<string, unknown>;
      /** Elapsed ms since pipeline start, for the animated ticker. */
      elapsed: number;
    }
  | { type: "complete"; runId: number; elapsed: number }
  | { type: "error"; message: string; elapsed: number };

export type ProgressCallback = (event: ProgressEvent) => void;

const noop: ProgressCallback = () => {};

export type PipelineResult = {
  runId: number;
  stages: PipelineStage[];
};

/* ------------------------------------------------------------------ */
/* Main pipeline                                                        */
/* ------------------------------------------------------------------ */

export async function runPipeline(
  input: {
    query: string;
    inputMode?: string;
    transcript?: string | null;
    limit?: number;
  },
  onProgress: ProgressCallback = noop,
): Promise<PipelineResult> {
  const query = input.query.trim().slice(0, 200);
  const limit = Math.min(12, Math.max(3, input.limit ?? 8));
  const stages: PipelineStage[] = [];
  const t0 = Date.now();
  const searchQuery = buildSearchTerm(query);

  const emit = (event: Omit<ProgressEvent & { type: "step" }, "elapsed">) =>
    onProgress({ ...event, elapsed: Date.now() - t0 });

  /* ---------- Stage 0: build the search query --------------------- */
  emit({
    type: "step",
    key: "query",
    status: "start",
    title: "Building PubMed query",
    detail: `Turning "${query}" into a precise boolean query…`,
  });
  emit({
    type: "step",
    key: "query",
    status: "done",
    title: "PubMed query ready",
    detail:
      "Restricted to abstracts mentioning mechanism, signalling, mutation, inhibitor, expression or therapeutic terms.",
    meta: { query: searchQuery },
  });

  /* ---------- Stage 1: literature ingestion ----------------------- */
  emit({
    type: "step",
    key: "search",
    status: "start",
    title: "Searching PubMed",
    detail: "Asking NCBI E-utilities for the most relevant abstracts…",
  });

  const ingestStart = Date.now();
  let docs: LiteratureDoc[] = await searchPubmed(query, limit);
  let ingestEngine = "pubmed-eutils";

  emit({
    type: "step",
    key: "search",
    status: docs.length > 0 ? "done" : "warn",
    title: docs.length > 0 ? `Found ${docs.length} papers` : "No PubMed matches",
    detail:
      docs.length > 0
        ? `Retrieved ${docs.length} peer-reviewed records via NCBI esearch + efetch.`
        : "Try a gene symbol, disease name or a more specific term.",
    meta: {
      count: docs.length,
      sample: docs.slice(0, 3).map((d) => ({
        title: d.title,
        journal: d.journal,
        year: d.year,
        pmid: d.pmid,
      })),
    },
  });

  if (firecrawlEnabled() && docs.length > 0) {
    emit({
      type: "step",
      key: "fetch",
      status: "start",
      title: "Deep-crawling PMC & ClinicalTrials",
      detail: "Firecrawl is extracting full-text markdown from linked sources…",
    });
    const crawled = await firecrawlSearch(query, 3);
    if (crawled.length > 0) {
      docs = [...docs, ...crawled];
      ingestEngine = "firecrawl + pubmed-eutils";
      emit({
        type: "step",
        key: "fetch",
        status: "done",
        title: `Added ${crawled.length} full-text sources`,
        detail: `${docs.length} documents now feeding the extractor.`,
      });
    } else {
      emit({
        type: "step",
        key: "fetch",
        status: "info",
        title: "No extra full text",
        detail: "PubMed abstracts alone will be used.",
      });
    }
  }

  const ingestDetail =
    docs.length > 0
      ? `Retrieved ${docs.length} peer-reviewed records · ${docs.reduce((a, d) => a + d.abstract.length, 0).toLocaleString()} characters of abstract text`
      : "No records retrieved — PubMed returned an empty set";
  stages.push({
    key: "ingest",
    label: "Literature ingestion",
    detail: ingestDetail,
    ms: Date.now() - ingestStart,
    engine: ingestEngine,
  });

  if (docs.length === 0) {
    const [run] = await db
      .insert(runs)
      .values({
        query,
        searchQuery,
        inputMode: input.inputMode ?? "text",
        transcript: input.transcript ?? null,
        status: "empty",
        ingestEngine,
        inferenceEngine: "none",
        durationMs: Date.now() - t0,
        stages,
        error: "No indexed literature matched this query. Try a gene symbol or disease name.",
      })
      .returning({ id: runs.id });
    onProgress({ type: "complete", runId: run.id, elapsed: Date.now() - t0 });
    return { runId: run.id, stages };
  }

  /* ---------- Stage 2: entity recognition (fast heuristic pre-pass) */
  emit({
    type: "step",
    key: "recognise",
    status: "start",
    title: "Recognising biomedical entities",
    detail: `Scanning ${docs.length} abstracts for genes, proteins, drugs, pathways and phenotypes…`,
  });

  /* ---------- Stage 3: causal triple extraction ------------------- */
  const extractStart = Date.now();
  const { triples, engine: inferenceEngine, note } = await extractCausalGraph(query, docs);

  const entities = new Set<string>();
  for (const t of triples) {
    entities.add(t.source);
    entities.add(t.target);
  }
  emit({
    type: "step",
    key: "recognise",
    status: entities.size > 0 ? "done" : "warn",
    title:
      entities.size > 0
        ? `Recognised ${entities.size} entities`
        : "Few recognisable entities",
    detail:
      entities.size > 0
        ? "Gene/protein symbol rules, dictionary lookup and abbreviation resolution."
        : "The abstracts didn't contain many standard biomedical entity names.",
    meta: { entities: [...entities].slice(0, 8) },
  });

  emit({
    type: "step",
    key: "extract",
    status: "start",
    title: "Extracting cause-and-effect relationships",
    detail: featherlessEnabled()
      ? `Calling ${DEFAULT_MODEL.split("/").pop()} for schema-validated triples…`
      : "Applying active + passive voice patterns over every sentence…",
  });

  stages.push({
    key: "extract",
    label: "Causal triple extraction",
    detail: `${triples.length} directed triples · ${note}`,
    ms: Date.now() - extractStart,
    engine:
      inferenceEngine === "featherless" ? `featherless:${DEFAULT_MODEL}` : "deterministic-nlp",
  });
  emit({
    type: "step",
    key: "extract",
    status: triples.length > 0 ? "done" : "warn",
    title:
      triples.length > 0
        ? `Extracted ${triples.length} causal triples`
        : "No causal triples extracted",
    detail:
      triples.length > 0
        ? `Every triple carries a verbatim supporting quote from the source paper.`
        : "The retrieved abstracts didn't yield clean causal sentences.",
    meta: {
      count: triples.length,
      sample: triples.slice(0, 3).map((t) => ({
        source: t.source,
        relation: t.relation,
        target: t.target,
        confidence: t.confidence,
      })),
    },
  });

  /* ---------- Stage 4: multi-hop reasoning ------------------------ */
  const reasonStart = Date.now();
  emit({
    type: "step",
    key: "reason",
    status: "start",
    title: "Reasoning across the network",
    detail: "Traversing multi-hop paths from candidate drugs to disease endpoints…",
  });
  const { hypotheses, engine: reasoningEngine } = await reasonRepurposing(query, triples);
  const graph = buildGraph(triples);
  stages.push({
    key: "reason",
    label: "Multi-hop therapeutic reasoning",
    detail: `${hypotheses.length} intervention hypotheses across ${graph.nodes.length} nodes / ${graph.edges.length} edges`,
    ms: Date.now() - reasonStart,
    engine: reasoningEngine,
  });
  emit({
    type: "step",
    key: "reason",
    status: hypotheses.length > 0 ? "done" : "info",
    title:
      hypotheses.length > 0
        ? `Generated ${hypotheses.length} drug-repurposing hypotheses`
        : "No multi-hop drug routes found",
    detail: `Network built with ${graph.nodes.length} entities and ${graph.edges.length} directed edges.`,
    meta: { nodes: graph.nodes.length, edges: graph.edges.length },
  });

  /* ---------- Stage 5: persistence -------------------------------- */
  emit({
    type: "step",
    key: "persist",
    status: "start",
    title: "Saving your analysis",
    detail: "Storing papers, triples and hypotheses in PostgreSQL…",
  });

  const topHubs = [...graph.nodes]
    .sort((a, b) => b.degree - a.degree)
    .slice(0, 3)
    .map((n) => `${n.id} (${n.type}, degree ${n.degree})`)
    .join(", ");
  const summary =
    graph.nodes.length > 0
      ? `Synthesised ${graph.edges.length} causal edges over ${graph.nodes.length} biomedical entities from ${docs.length} papers. Highest-connectivity hubs: ${topHubs}.`
      : "No causal structure could be recovered from the retrieved abstracts.";

  let run: { id: number };
  try {
    const inserted = await db
      .insert(runs)
      .values({
        query,
        searchQuery,
        inputMode: input.inputMode ?? "text",
        transcript: input.transcript ?? null,
        status: triples.length > 0 ? "complete" : "empty",
        ingestEngine,
        inferenceEngine,
        model: featherlessEnabled() ? DEFAULT_MODEL : "deterministic-nlp-v1",
        docCount: docs.length,
        tripleCount: triples.length,
        hypothesisCount: hypotheses.length,
        durationMs: Date.now() - t0,
        stages,
        summary,
      })
      .returning({ id: runs.id });
    run = inserted[0];
  } catch (err: unknown) {
    const pgErr = err as Record<string, unknown>;
    console.error("CRITICAL DB INSERT RUNS ERROR:", err);
    console.error("PG Error Details:", {
      message: pgErr?.message,
      code: pgErr?.code,
      detail: pgErr?.detail,
      hint: pgErr?.hint,
      schema: pgErr?.schema,
      table: pgErr?.table,
      column: pgErr?.column,
    });
    throw err;
  }

  if (docs.length > 0) {
    await db.insert(documents).values(
      docs.map((d) => ({
        runId: run.id,
        pmid: d.pmid,
        title: d.title.slice(0, 500),
        url: d.url,
        journal: d.journal?.slice(0, 200) ?? null,
        year: d.year,
        abstract: d.abstract.slice(0, 8000),
        source: d.source,
      })),
    );
  }

  if (triples.length > 0) {
    await db.insert(triplesTable).values(
      triples.map((t) => ({
        runId: run.id,
        source: t.source,
        sourceType: t.sourceType,
        relation: t.relation,
        target: t.target,
        targetType: t.targetType,
        confidence: t.confidence,
        quote: t.quote,
        sourceUrl: t.sourceUrl,
        pmid: t.pmid ?? null,
      })),
    );
  }

  if (hypotheses.length > 0) {
    await db.insert(hypothesesTable).values(
      hypotheses.map((h) => ({
        runId: run.id,
        drug: h.drug,
        endpoint: h.endpoint,
        hops: h.hops,
        chain: h.chain,
        rationale: h.rationale,
        score: h.score,
      })),
    );
  }

  emit({
    type: "step",
    key: "persist",
    status: "done",
    title: "Analysis saved",
    detail: `Run #${run.id} · ${(Date.now() - t0) / 1000 < 10 ? ((Date.now() - t0) / 1000).toFixed(1) : Math.round((Date.now() - t0) / 1000)}s total.`,
  });
  onProgress({ type: "complete", runId: run.id, elapsed: Date.now() - t0 });

  return { runId: run.id, stages };
}
