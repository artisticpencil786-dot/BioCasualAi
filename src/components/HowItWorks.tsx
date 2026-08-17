"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useMemo, useState } from "react";
import type { RunDetail } from "@/lib/runs";
import { buildSearchTermClient } from "@/lib/method";

interface Props {
  detail: RunDetail | null;
  open: boolean;
  onClose: () => void;
}

const STEPS = [
  {
    n: 1,
    title: "You type a disease or gene",
    body: "Your text is turned into a precise boolean query. Free text alone is too noisy for a scientific index, so we constrain it to papers that actually discuss mechanism.",
    tone: "accent",
  },
  {
    n: 2,
    title: "PubMed is searched live",
    body: "The query goes to NCBI E-utilities. esearch returns relevance-ranked PubMed IDs; efetch returns their full XML records. Titles, journals, years and complete structured abstracts are kept — nothing is pre-cached or hard-coded.",
    tone: "accent",
  },
  {
    n: 3,
    title: "Entities are recognised in the text",
    body: "A biomedical dictionary finds gene/protein symbols (ACVR1, HGD, NPC1), pathways (BMP-SMAD signaling), drugs (-tinib/-mab/-statin suffixes and named compounds), metabolites, phenotypes and cell types. Abbreviations defined in-text, like \u201cheterotopic ossification (HO)\u201d, are resolved to their full names so the graph doesn't split one concept into two nodes.",
    tone: "green",
  },
  {
    n: 4,
    title: "Causal triples are extracted",
    body: "Every sentence is scanned for causal language. Active voice (\u201cACVR1 activates BMP signaling\u201d) and passive voice (\u201cossification is driven by ACVR1 mutation\u201d — note the direction flips) each map to a typed relation: activates, inhibits, upregulates, phosphorylates, causes, alleviates. The verbatim sentence is stored as the evidence quote.",
    tone: "green",
  },
  {
    n: 5,
    title: "A directed network is built",
    body: "Triples become nodes and directed edges. Confidence is computed per edge from the specificity of the language — hedge words like \u201cmay\u201d or \u201csuggests\u201d lower it, a named gene or drug acting on a named pathway raises it. Degree centrality finds the hubs.",
    tone: "purple",
  },
  {
    n: 6,
    title: "Multi-hop reasoning finds treatments",
    body: "All simple paths up to 3 hops are traversed from drug or hub nodes toward disease, phenotype or pathway endpoints. Each path gets a geometric-mean confidence and a net effect from inhibition parity — two inhibitions in a chain cancel out into activation.",
    tone: "purple",
  },
];

export default function HowItWorks({ detail, open, onClose }: Props) {
  if (!open) return null;

  const stages = detail?.run.stages ?? [];
  const [copied, setCopied] = useState(false);
  const liveQuery = detail?.run.searchQuery ?? buildSearchTermClient(detail?.run.query ?? "");

  const timings = useMemo(
    () => stages.map((s) => ({ label: s.label, ms: s.ms, engine: s.engine, detail: s.detail })),
    [stages],
  );

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(liveQuery);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard blocked */
    }
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-black/40 p-3 backdrop-blur-sm md:p-8"
      >
        <motion.div
          initial={{ scale: 0.96, opacity: 0, y: 12 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.96, opacity: 0 }}
          onClick={(e) => e.stopPropagation()}
          className="glass-card safe-top my-auto w-full max-w-3xl rounded-3xl p-5 sm:p-7 md:p-9"
        >
          <div className="mb-7 flex items-start justify-between gap-4">
            <div>
              <span className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-accent/10 px-3 py-1 text-xs font-medium text-accent">
                Methodology
              </span>
              <h2 className="text-2xl font-bold tracking-tight">How it finds the disease</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Six steps, run fresh on every query — no cached answers.
              </p>
            </div>
            <button
              onClick={onClose}
              aria-label="Close"
              className="rounded-full p-2 transition-colors hover:bg-secondary"
            >
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* live query */}
          <div className="mb-7 rounded-2xl border border-border bg-secondary/50 p-4">
            <div className="mb-2 flex items-center justify-between gap-3">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Live query for {detail?.run.query ?? "your search"}
              </span>
              <button
                onClick={copy}
                className="rounded-full bg-card px-3 py-1 text-[11px] font-medium shadow-sm transition-opacity hover:opacity-80"
              >
                {copied ? "Copied ✓" : "Copy"}
              </button>
            </div>
            <code className="block break-words font-mono text-[11px] leading-relaxed text-accent">
              {liveQuery}
            </code>
            <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
              <strong className="text-foreground">hasabstract</strong> excludes records with no
              abstract (nothing to extract from). The field tags restrict matches to titles and
              abstracts, and the term list biases toward mechanistic rather than purely clinical
              papers. If that returns nothing, the filters are dropped and the plain query is retried.
            </p>
          </div>

          {/* steps */}
          <ol className="mb-7 space-y-3">
            {STEPS.map((s) => (
              <li key={s.n} className="flex gap-4 rounded-2xl bg-secondary/40 p-4">
                <span
                  className={`grid h-8 w-8 shrink-0 place-items-center rounded-xl text-sm font-bold ${
                    s.tone === "accent"
                      ? "bg-accent/15 text-accent"
                      : s.tone === "green"
                        ? "bg-[#30d158]/15 text-[#30d158]"
                        : "bg-[#5e5ce6]/15 text-[#5e5ce6]"
                  }`}
                >
                  {s.n}
                </span>
                <div>
                  <h3 className="text-sm font-semibold">{s.title}</h3>
                  <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>

          {/* live timings */}
          {timings.length > 0 ? (
            <div className="mb-7">
              <h3 className="mb-3 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                This run, measured
              </h3>
              <div className="space-y-2">
                {timings.map((t) => (
                  <div key={t.label} className="rounded-xl border border-border bg-card/60 p-3">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm font-medium">{t.label}</span>
                      <span className="font-mono text-xs text-muted-foreground">{t.ms} ms</span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{t.detail}</p>
                    <span className="mt-2 inline-block rounded bg-secondary px-2 py-0.5 font-mono text-[10px] text-accent">
                      {t.engine}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* provenance */}
          <div className="rounded-2xl border border-[#ff9f0a]/25 bg-[#ff9f0a]/5 p-4">
            <h3 className="mb-1.5 flex items-center gap-2 text-sm font-semibold">
              <span>⚖️</span> Limits you should know
            </h3>
            <p className="text-[13px] leading-relaxed text-muted-foreground">
              Only abstracts are analysed, so mechanisms described solely in figures or full text
              can be missed. Extraction is linguistic — it reports what authors wrote, weighted by
              how hedged their language is; it does not verify experiments. Hypotheses are
              literature-derived starting points for lab work, never treatment recommendations.
              Every edge in the app links to its PMID so you can check the source yourself.
            </p>
          </div>

          <div className="mt-7 flex justify-center">
            <button onClick={onClose} className="btn-primary">
              Got it
            </button>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
