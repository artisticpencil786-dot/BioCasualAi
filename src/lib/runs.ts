import { db } from "@/db";
import {
  documents,
  hypotheses as hypothesesTable,
  runs,
  triples as triplesTable,
  type DocumentRow,
  type HypothesisRow,
  type RunRow,
  type TripleRow,
} from "@/db/schema";
import { desc, eq } from "drizzle-orm";
import { buildGraph, type CausalGraph } from "./graph";
import type { CausalTriple, EntityType, Relation } from "./types";

export type RunDetail = {
  run: RunRow;
  documents: DocumentRow[];
  triples: TripleRow[];
  hypotheses: HypothesisRow[];
  graph: CausalGraph;
};

export async function listRuns(limit = 12): Promise<RunRow[]> {
  return db.select().from(runs).orderBy(desc(runs.id)).limit(limit);
}

export async function getRunDetail(id: number): Promise<RunDetail | null> {
  const [run] = await db.select().from(runs).where(eq(runs.id, id)).limit(1);
  if (!run) return null;
  const [docs, tripleRows, hypoRows] = await Promise.all([
    db.select().from(documents).where(eq(documents.runId, id)),
    db.select().from(triplesTable).where(eq(triplesTable.runId, id)),
    db.select().from(hypothesesTable).where(eq(hypothesesTable.runId, id)),
  ]);
  const asTriples: CausalTriple[] = tripleRows.map((t) => ({
    source: t.source,
    sourceType: t.sourceType as EntityType,
    relation: t.relation as Relation,
    target: t.target,
    targetType: t.targetType as EntityType,
    confidence: t.confidence,
    quote: t.quote,
    sourceUrl: t.sourceUrl,
    pmid: t.pmid,
  }));
  return {
    run,
    documents: docs,
    triples: tripleRows.sort((a, b) => b.confidence - a.confidence),
    hypotheses: hypoRows.sort((a, b) => b.score - a.score),
    graph: buildGraph(asTriples),
  };
}

export async function getLatestRunDetail(): Promise<RunDetail | null> {
  const [run] = await db
    .select({ id: runs.id })
    .from(runs)
    .where(eq(runs.status, "complete"))
    .orderBy(desc(runs.id))
    .limit(1);
  if (!run) return null;
  return getRunDetail(run.id);
}
