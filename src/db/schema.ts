import {
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const runs = pgTable(
  "runs",
  {
    id: serial("id").primaryKey(),
    query: text("query").notNull(),
    /** The literal boolean query sent to PubMed — full method transparency. */
    searchQuery: text("search_query"),
    inputMode: text("input_mode").notNull().default("text"),
    transcript: text("transcript"),
    status: text("status").notNull().default("complete"),
    ingestEngine: text("ingest_engine").notNull().default("pubmed"),
    inferenceEngine: text("inference_engine").notNull().default("heuristic"),
    model: text("model"),
    docCount: integer("doc_count").notNull().default(0),
    tripleCount: integer("triple_count").notNull().default(0),
    hypothesisCount: integer("hypothesis_count").notNull().default(0),
    durationMs: integer("duration_ms").notNull().default(0),
    stages: jsonb("stages").$type<PipelineStage[]>().default([]),
    summary: text("summary"),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("runs_created_at_idx").on(table.createdAt)],
);

export const documents = pgTable(
  "documents",
  {
    id: serial("id").primaryKey(),
    runId: integer("run_id")
      .notNull()
      .references(() => runs.id, { onDelete: "cascade" }),
    pmid: text("pmid"),
    title: text("title").notNull(),
    url: text("url").notNull(),
    journal: text("journal"),
    year: text("year"),
    abstract: text("abstract").notNull(),
    source: text("source").notNull().default("pubmed"),
  },
  (table) => [index("documents_run_idx").on(table.runId)],
);

export const triples = pgTable(
  "triples",
  {
    id: serial("id").primaryKey(),
    runId: integer("run_id")
      .notNull()
      .references(() => runs.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    sourceType: text("source_type").notNull(),
    relation: text("relation").notNull(),
    target: text("target").notNull(),
    targetType: text("target_type").notNull(),
    confidence: doublePrecision("confidence").notNull().default(0.5),
    quote: text("quote").notNull().default(""),
    sourceUrl: text("source_url").notNull().default(""),
    pmid: text("pmid"),
  },
  (table) => [index("triples_run_idx").on(table.runId)],
);

export const hypotheses = pgTable(
  "hypotheses",
  {
    id: serial("id").primaryKey(),
    runId: integer("run_id")
      .notNull()
      .references(() => runs.id, { onDelete: "cascade" }),
    drug: text("drug").notNull(),
    endpoint: text("endpoint").notNull(),
    hops: integer("hops").notNull().default(1),
    chain: text("chain").notNull(),
    rationale: text("rationale").notNull().default(""),
    score: doublePrecision("score").notNull().default(0.5),
  },
  (table) => [index("hypotheses_run_idx").on(table.runId)],
);

export type PipelineStage = {
  key: string;
  label: string;
  detail: string;
  ms: number;
  engine: string;
};

export type RunRow = typeof runs.$inferSelect;
export type DocumentRow = typeof documents.$inferSelect;
export type TripleRow = typeof triples.$inferSelect;
export type HypothesisRow = typeof hypotheses.$inferSelect;
