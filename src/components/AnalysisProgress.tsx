"use client";

import { motion, AnimatePresence } from "framer-motion";
import { useEffect, useState } from "react";

const STAGES = [
  {
    key: "ingest",
    icon: "📚",
    title: "PubMed Literature Ingestion",
    desc: "Querying NCBI E-Utilities & fetching peer-reviewed biomedical abstracts",
    detail: "Searching MeSH descriptors, clinical trials, and molecular pathways...",
  },
  {
    key: "extract",
    icon: "🧬",
    title: "Causal Triple Extraction",
    desc: "Extracting directional triples: Gene ➔ Inhibits ➔ Protein with quote validation",
    detail: "Resolving biomedical entity abbreviations & dependency syntax relations...",
  },
  {
    key: "topology",
    icon: "🕸️",
    title: "Force-Directed Graph Topology",
    desc: "Computing hub connectivity, betweenness centrality & 2D/3D orbital projection",
    detail: "Building directional adjacency matrix and identifying key hub nodes...",
  },
  {
    key: "reasoning",
    icon: "💊",
    title: "Multi-Hop Therapeutic Reasoning",
    desc: "Traversing simple paths, net inhibition parity & drug repurposing hypotheses",
    detail: "Synthesizing therapeutic intervention candidates & path confidence scores...",
  },
];

const FACTS = [
  "BioCausal AI extracts directional causal relations (activates, inhibits, downregulates) rather than raw correlation.",
  "Every causal edge is bound to an exact verbatim quote and PubMed PMID for provenance transparency.",
  "Multi-hop graph traversal searches for indirect therapeutic chains: Drug ➔ Target ➔ Disease endpoint.",
  "Inhibition parity logic computes whether multi-step negative pathways produce net activation or suppression.",
  "Analyses are saved to Supabase PostgreSQL for instantaneous zero-token future lookups.",
];

export default function AnalysisProgress({
  query,
  onCancel,
}: {
  query: string;
  onCancel?: () => void;
}) {
  const [elapsedMs, setElapsedMs] = useState(0);
  const [factIndex, setFactIndex] = useState(0);

  // Timer
  useEffect(() => {
    const t0 = Date.now();
    const interval = setInterval(() => {
      setElapsedMs(Date.now() - t0);
    }, 100);
    return () => clearInterval(interval);
  }, []);

  // Cycle facts
  useEffect(() => {
    const factInterval = setInterval(() => {
      setFactIndex((prev) => (prev + 1) % FACTS.length);
    }, 3600);
    return () => clearInterval(factInterval);
  }, []);

  // Compute active stage based on elapsed time (approx 0-2.2s, 2.2-4.5s, 4.5-6.5s, 6.5s+)
  const currentStageIndex =
    elapsedMs < 2400 ? 0 : elapsedMs < 4800 ? 1 : elapsedMs < 6800 ? 2 : 3;

  // Approximate percentage progress smoothly
  const progressPercent = Math.min(
    95,
    Math.round(
      currentStageIndex === 0
        ? Math.min(30, (elapsedMs / 2400) * 30)
        : currentStageIndex === 1
          ? 30 + Math.min(30, ((elapsedMs - 2400) / 2400) * 30)
          : currentStageIndex === 2
            ? 60 + Math.min(25, ((elapsedMs - 4800) / 2000) * 25)
            : 85 + Math.min(10, ((elapsedMs - 6800) / 3000) * 10),
    ),
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 12, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -12, scale: 0.98 }}
      className="mx-auto my-6 max-w-2xl overflow-hidden rounded-3xl border border-accent/20 bg-card/90 p-6 shadow-2xl backdrop-blur-xl md:p-8"
    >
      {/* Header with live timer */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="relative grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-accent to-[#5e5ce6] text-2xl text-white shadow-lg shadow-accent/25">
            <span className="animate-pulse">🧬</span>
            <span className="absolute -inset-1 animate-ping rounded-2xl bg-accent/20" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-accent">
                Live Pipeline Active
              </span>
              <span className="inline-flex h-2 w-2 animate-ping rounded-full bg-accent" />
            </div>
            <h3 className="text-lg font-bold text-foreground">
              Analyzing &ldquo;{query}&rdquo;
            </h3>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="rounded-full border border-border/80 bg-secondary/80 px-3 py-1 font-mono text-xs font-medium text-foreground">
            ⏱ {(elapsedMs / 1000).toFixed(1)}s elapsed
          </div>
          {onCancel ? (
            <button
              onClick={onCancel}
              className="rounded-full bg-secondary px-3 py-1 text-xs font-medium text-muted-foreground hover:bg-secondary/80 hover:text-foreground"
            >
              Cancel
            </button>
          ) : null}
        </div>
      </div>

      {/* Dynamic Progress Bar */}
      <div className="mb-6">
        <div className="mb-2 flex items-center justify-between text-xs font-medium text-muted-foreground">
          <span>{STAGES[currentStageIndex].title}</span>
          <span className="font-mono text-accent">{progressPercent}%</span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
          <motion.div
            className="h-full bg-gradient-to-r from-accent via-[#5e5ce6] to-[#30d158]"
            initial={{ width: "5%" }}
            animate={{ width: `${progressPercent}%` }}
            transition={{ ease: "easeOut", duration: 0.3 }}
          />
        </div>
      </div>

      {/* Stepper list */}
      <div className="space-y-3">
        {STAGES.map((stage, idx) => {
          const isDone = idx < currentStageIndex;
          const isCurrent = idx === currentStageIndex;
          const isPending = idx > currentStageIndex;

          return (
            <div
              key={stage.key}
              className={`flex items-start gap-3.5 rounded-2xl border p-3.5 transition-all duration-300 ${
                isCurrent
                  ? "border-accent/40 bg-accent/[0.07] shadow-sm"
                  : isDone
                    ? "border-border/40 bg-secondary/30 opacity-80"
                    : "border-border/20 bg-secondary/10 opacity-40"
              }`}
            >
              <div className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-xl bg-secondary text-sm">
                {isDone ? (
                  <span className="text-[#30d158]">✓</span>
                ) : isCurrent ? (
                  <span className="animate-spin text-accent">◌</span>
                ) : (
                  <span className="text-muted-foreground">{idx + 1}</span>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-sm font-semibold ${
                      isCurrent
                        ? "text-foreground"
                        : isDone
                          ? "text-foreground/90"
                          : "text-muted-foreground"
                    }`}
                  >
                    {stage.icon} {stage.title}
                  </span>
                  {isCurrent ? (
                    <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-accent animate-pulse">
                      In progress
                    </span>
                  ) : isDone ? (
                    <span className="text-[11px] font-medium text-[#30d158]">Completed</span>
                  ) : (
                    <span className="text-[11px] text-muted-foreground">Queued</span>
                  )}
                </div>

                <p className="mt-0.5 text-xs text-muted-foreground leading-relaxed">
                  {isCurrent ? stage.detail : stage.desc}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Rotating Science Insight Ticker */}
      <div className="mt-5 rounded-2xl border border-border/60 bg-secondary/40 p-3.5 text-left">
        <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          <span>💡 Did you know?</span>
        </div>
        <AnimatePresence mode="wait">
          <motion.p
            key={factIndex}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.25 }}
            className="text-xs italic text-foreground/80 leading-relaxed"
          >
            &ldquo;{FACTS[factIndex]}&rdquo;
          </motion.p>
        </AnimatePresence>
      </div>
    </motion.div>
  );
}
