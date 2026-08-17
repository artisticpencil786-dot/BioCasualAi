"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";

export type ProgressStep = {
  key: string;
  status: "pending" | "active" | "done" | "warn" | "info";
  title: string;
  detail: string;
  meta?: Record<string, unknown>;
  startedAt?: number;
  finishedAt?: number;
};

export type ProgressPlan = { key: string; label: string; hint: string; icon: string }[];

interface Props {
  open: boolean;
  plan: ProgressPlan;
  steps: ProgressStep[];
  elapsed: number;
  title?: string;
  subtitle?: string;
  onCancel?: () => void;
}

const ACTIVE_HINTS: Record<string, string[]> = {
  query: ["Adding field tags", "Constraining to abstracts", "Filtering for mechanism terms"],
  search: ["Contacting NCBI E-utilities", "Ranking by relevance", "Retrieving PMIDs", "Downloading abstracts"],
  fetch: ["Fetching full text", "Converting HTML → markdown", "Cleaning tables and figures"],
  recognise: ["Scanning sentences", "Matching gene symbols", "Resolving abbreviations", "Classifying entity types"],
  extract: [
    "Reading active voice",
    "Reading passive voice",
    "Weighting hedged claims",
    "Validating JSON schema",
  ],
  reason: [
    "Building directed graph",
    "Computing degree centrality",
    "Traversing multi-hop paths",
    "Scoring by geometric mean",
  ],
  persist: ["Writing papers", "Writing triples", "Writing hypotheses"],
  match: ["Normalising text", "Handling negation", "Scanning HPO synonyms"],
  score: ["Weighting hallmark features", "Computing Tversky similarity", "Ranking differential"],
  enrich: ["Contacting Monarch Initiative", "Fetching cross-references", "Counting PubMed papers"],
};

export default function PipelineProgress({
  open,
  plan,
  steps,
  elapsed,
  title = "Analysing",
  subtitle,
  onCancel,
}: Props) {
  const merged = useMemo<ProgressStep[]>(() => {
    const byKey = new Map(steps.map((s) => [s.key, s] as const));
    let seenActive = false;
    return plan.map((p) => {
      const found = byKey.get(p.key);
      if (found) {
        if (found.status === "active") seenActive = true;
        return found;
      }
      if (!seenActive) {
        seenActive = true;
        return { key: p.key, status: "active" as const, title: p.label, detail: p.hint };
      }
      return { key: p.key, status: "pending" as const, title: p.label, detail: p.hint };
    });
  }, [plan, steps]);

  const doneCount = merged.filter((s) => s.status === "done").length;
  const overall = Math.min(1, doneCount / plan.length + (merged.some((s) => s.status === "active") ? 0.5 / plan.length : 0));

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm"
        >
          <motion.div
            initial={{ scale: 0.96, opacity: 0, y: 12 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.96, opacity: 0 }}
            className="glass-card w-full max-w-lg overflow-hidden rounded-3xl"
          >
            {/* header */}
            <div className="relative px-6 pb-4 pt-6">
              <div className="mb-1 flex items-center gap-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-70" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-accent" />
                </span>
                Live pipeline · <Ticker ms={elapsed} />
              </div>
              <h2 className="text-xl font-bold tracking-tight">{title}</h2>
              {subtitle ? (
                <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
              ) : null}

              {/* overall bar */}
              <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-secondary">
                <motion.div
                  className="h-full rounded-full bg-gradient-to-r from-accent to-[#5e5ce6]"
                  animate={{ width: `${overall * 100}%` }}
                  transition={{ type: "spring", stiffness: 60, damping: 15 }}
                />
              </div>
              <div className="mt-1.5 flex justify-between text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                <span>
                  {doneCount} / {plan.length} steps complete
                </span>
                <span>{Math.round(overall * 100)}%</span>
              </div>
            </div>

            {/* steps */}
            <ol className="space-y-2 px-4 pb-4">
              {merged.map((step, idx) => {
                const p = plan[idx];
                return (
                  <li
                    key={step.key}
                    className={`flex gap-3 rounded-2xl border p-3 transition-colors ${
                      step.status === "active"
                        ? "border-accent/40 bg-accent/[0.06]"
                        : step.status === "done"
                          ? "border-[#30d158]/25 bg-[#30d158]/[0.05]"
                          : step.status === "warn"
                            ? "border-[#ff9f0a]/30 bg-[#ff9f0a]/[0.07]"
                            : "border-border/50 bg-secondary/30"
                    }`}
                  >
                    <StepIndicator status={step.status} icon={p?.icon ?? "•"} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <p
                          className={`text-sm font-semibold ${
                            step.status === "pending" ? "text-muted-foreground" : ""
                          }`}
                        >
                          {step.title}
                        </p>
                        {step.status === "active" ? (
                          <span className="shrink-0 text-[10px] font-mono text-accent">
                            <ActiveHint keyName={step.key} />
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                        {step.status === "pending" ? p?.hint : step.detail}
                      </p>
                      {step.meta ? <MetaPreview meta={step.meta} /> : null}
                    </div>
                  </li>
                );
              })}
            </ol>

            {onCancel ? (
              <div className="flex justify-end border-t border-border/60 px-6 py-3">
                <button
                  onClick={onCancel}
                  className="rounded-full px-3.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                >
                  Cancel
                </button>
              </div>
            ) : null}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

function StepIndicator({
  status,
  icon,
}: {
  status: ProgressStep["status"];
  icon: string;
}) {
  if (status === "done") {
    return (
      <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#30d158]/15 text-[#1e9e43] dark:text-[#30d158]">
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
        </svg>
      </div>
    );
  }
  if (status === "active") {
    return (
      <div className="relative grid h-8 w-8 shrink-0 place-items-center">
        <svg className="absolute h-8 w-8 -rotate-90" viewBox="0 0 32 32">
          <circle cx="16" cy="16" r="13" fill="none" stroke="var(--secondary)" strokeWidth="3" />
          <motion.circle
            cx="16"
            cy="16"
            r="13"
            fill="none"
            stroke="var(--accent)"
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray="81.68"
            initial={{ strokeDashoffset: 82 }}
            animate={{ strokeDashoffset: [82, 20, 82] }}
            transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
          />
        </svg>
        <span className="relative text-xs">{icon}</span>
      </div>
    );
  }
  if (status === "warn") {
    return (
      <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#ff9f0a]/15 text-[#a06200] dark:text-[#ff9f0a]">
        !
      </div>
    );
  }
  return (
    <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-secondary text-sm text-muted-foreground">
      {icon}
    </div>
  );
}

function Ticker({ ms }: { ms: number }) {
  const [display, setDisplay] = useState(ms);
  const active = ms > 0;
  useEffect(() => setDisplay(ms), [ms]);
  useEffect(() => {
    if (!active) return;
    // Extrapolate between real updates so the number keeps ticking.
    const started = Date.now() - ms;
    const id = window.setInterval(() => {
      setDisplay(Date.now() - started);
    }, 100);
    return () => window.clearInterval(id);
  }, [active, ms]);
  const seconds = display / 1000;
  return (
    <span className="font-mono tabular-nums text-foreground/80">
      {seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)}s
    </span>
  );
}

function ActiveHint({ keyName }: { keyName: string }) {
  const hints = ACTIVE_HINTS[keyName] ?? ["Working"];
  const [index, setIndex] = useState(0);
  useEffect(() => {
    setIndex(0);
    const id = window.setInterval(
      () => setIndex((i) => (i + 1) % hints.length),
      1400,
    );
    return () => window.clearInterval(id);
  }, [keyName, hints.length]);
  return (
    <AnimatePresence mode="wait">
      <motion.span
        key={hints[index]}
        initial={{ opacity: 0, y: -3 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 3 }}
        transition={{ duration: 0.25 }}
        className="inline-block"
      >
        {hints[index]}…
      </motion.span>
    </AnimatePresence>
  );
}

function MetaPreview({ meta }: { meta: Record<string, unknown> }) {
  if (Array.isArray(meta.sample) && meta.sample.length > 0) {
    const first = meta.sample[0] as Record<string, unknown>;
    if (typeof first.title === "string") {
      return (
        <p className="mt-1.5 truncate text-[11px] italic text-muted-foreground/80">
          e.g. “{first.title as string}”
        </p>
      );
    }
    if (typeof first.source === "string" && typeof first.target === "string") {
      return (
        <p className="mt-1.5 truncate font-mono text-[11px] text-muted-foreground/80">
          e.g. {String(first.source)} → {String(first.relation ?? "→")} → {String(first.target)}
        </p>
      );
    }
  }
  if (Array.isArray(meta.entities) && meta.entities.length > 0) {
    return (
      <div className="mt-1.5 flex flex-wrap gap-1">
        {(meta.entities as string[]).slice(0, 6).map((e) => (
          <span
            key={e}
            className="rounded bg-secondary/70 px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground"
          >
            {e}
          </span>
        ))}
      </div>
    );
  }
  return null;
}
