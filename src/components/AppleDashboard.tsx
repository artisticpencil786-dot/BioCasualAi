"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import DiseaseSimulationStudio from "@/components/DiseaseSimulationStudio";
import GraphVisualization, {
  nodeMatchesHighlights,
  type ExportHandle,
} from "@/components/GraphVisualization";
import HowItWorks from "@/components/HowItWorks";
import GuidedTour from "@/components/GuidedTour";
import HumanBodySimulationLab from "@/components/HumanBodySimulationLab";
import JourneyBar from "@/components/JourneyBar";
import PipelineProgress, { type ProgressPlan } from "@/components/PipelineProgress";
import ProteinViewer from "@/components/ProteinViewer";
import SimpleExplanation from "@/components/SimpleExplanation";
import ThemeToggle from "@/components/ThemeToggle";
import type { RunRow } from "@/db/schema";
import { useStreamedPipeline } from "@/lib/useStreamedPipeline";
import type { RunDetail } from "@/lib/runs";
import { INHIBITORY_RELATIONS } from "@/lib/types";
import {
  exportGraphJson,
  exportGraphPng,
  exportReportPdf,
  exportTriplesCsv,
  isBookmarked,
  readBookmarks,
  removeBookmark,
  toggleBookmark,
  type Bookmark,
} from "@/lib/export";

interface Props {
  initialDetail: RunDetail | null;
  initialRuns: RunRow[];
  sharedMode?: boolean;
  sharedRunId?: number;
  /** Deep-link query, e.g. from the phenotype matcher. */
  initialQuery?: string;
  /** Automatically run the pipeline on mount (used with initialQuery). */
  autoRun?: boolean;
  journey?: {
    mondo?: string;
    diseaseName?: string;
    highlights: string[];
    genes: string[];
    fromMatch?: boolean;
  };
}

const PRESETS = [
  "Fibrodysplasia Ossificans Progressiva",
  "Alkaptonuria HGD",
  "Niemann-Pick type C NPC1",
  "Duchenne muscular dystrophy",
  "Cystic fibrosis CFTR",
  "Huntington disease HTT",
];

export default function AppleDashboard({
  initialDetail,
  initialRuns,
  sharedMode = false,
  sharedRunId,
  initialQuery,
  autoRun = false,
  journey,
}: Props) {
  const [query, setQuery] = useState(
    initialQuery ?? initialDetail?.run.query ?? PRESETS[0],
  );
  const [detail, setDetail] = useState<RunDetail | null>(initialDetail);
  const [runs, setRuns] = useState<RunRow[]>(initialRuns);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [simpleMode, setSimpleMode] = useState(false);
  const [showExplain, setShowExplain] = useState(false);
  const [showMethod, setShowMethod] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [showBookmarks, setShowBookmarks] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [saved, setSaved] = useState(false);

  const [selectedNode, setSelectedNode] = useState<string | null>(null);
  const [proteinNode, setProteinNode] = useState<string | null>(null);
  const [showSimulation, setShowSimulation] = useState(false);
  const [showHumanLab, setShowHumanLab] = useState(false);
  const [tab, setTab] = useState<"graph" | "evidence" | "papers">("graph");
  const [focusSearch, setFocusSearch] = useState(false);
  const highlightTerms = useMemo(() => {
    const terms = [
      ...(journey?.highlights ?? []),
      ...(journey?.genes ?? []),
      journey?.diseaseName ?? "",
    ].filter(Boolean);
    return [...new Set(terms)];
  }, [journey]);

  const exportRef = useRef<ExportHandle>({ svg: null, label: "causal-graph" });
  const onExportRef = useCallback((handle: ExportHandle) => {
    exportRef.current = handle;
  }, []);

  useEffect(() => {
    if (autoRun && initialQuery) void analyse(initialQuery);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!detail || highlightTerms.length === 0) return;
    const hit = detail.graph.nodes.find((n) => nodeMatchesHighlights(n.id, highlightTerms));
    if (hit) setSelectedNode(hit.id);
  }, [detail?.run.id, highlightTerms]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setBookmarks(readBookmarks());
    const sync = () => setBookmarks(readBookmarks());
    window.addEventListener("biocausal-bookmarks", sync);
    return () => window.removeEventListener("biocausal-bookmarks", sync);
  }, []);

  useEffect(() => {
    if (detail) setSaved(isBookmarked(detail.run.id));
  }, [detail]);

  const flash = useCallback((message: string) => {
    setToast(message);
    setTimeout(() => setToast(null), 2400);
  }, []);

  /* ---------------- data ---------------- */

  const stream = useStreamedPipeline();

  const analyse = useCallback(
    async (q: string) => {
      if (!q.trim() || loading) return;
      setLoading(true);
      setError(null);
      setSelectedNode(null);
      setQuery(q);
      try {
        const { detail: newDetail } = await stream.start(q);
        if (!newDetail) {
          if (stream.error) setError(stream.error);
          return;
        }
        setDetail(newDetail);
        setQuery(newDetail.run.query);
        if (newDetail.run.status !== "complete") {
          setError(newDetail.run.error ?? "No indexed literature matched that query.");
        }
        const list = await fetch("/api/runs");
        if (list.ok) setRuns(((await list.json()) as { runs: RunRow[] }).runs);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Analysis failed");
      } finally {
        setLoading(false);
      }
    },
    [loading, stream],
  );

  const PIPELINE_PLAN: ProgressPlan = useMemo(
    () => [
      { key: "query", label: "Building PubMed query", hint: "Turning your text into a boolean search…", icon: "🔎" },
      { key: "search", label: "Searching PubMed", hint: "Ranking papers by relevance…", icon: "📚" },
      { key: "recognise", label: "Recognising entities", hint: "Finding genes, proteins, drugs, pathways…", icon: "🧬" },
      { key: "extract", label: "Extracting causal links", hint: "Reading each sentence for cause and effect…", icon: "🧠" },
      { key: "reason", label: "Reasoning across network", hint: "Traversing multi-hop paths to endpoints…", icon: "🕸" },
      { key: "persist", label: "Saving analysis", hint: "Storing to PostgreSQL for replay & sharing…", icon: "💾" },
    ],
    [],
  );

  const loadRun = useCallback(async (id: number) => {
    const res = await fetch(`/api/runs/${id}`);
    if (!res.ok) return;
    const json = (await res.json()) as { detail: RunDetail };
    setDetail(json.detail);
    setQuery(json.detail.run.query);
    setSelectedNode(null);
    setShowHistory(false);
    setShowBookmarks(false);
  }, []);

  /* ---------------- exports ---------------- */

  const runExport = useCallback(
    async (kind: "png" | "pdf" | "csv" | "json") => {
      if (!detail) return;
      setExporting(kind);
      setShowExport(false);
      try {
        if (kind === "png") {
          await exportGraphPng(exportRef.current.svg, `${slug(detail.run.query)}-graph`);
          flash("Graph downloaded as PNG");
        } else if (kind === "pdf") {
          await exportReportPdf(detail, exportRef.current.svg);
          flash("PDF report downloaded");
        } else if (kind === "csv") {
          exportTriplesCsv(detail);
          flash("Evidence table downloaded as CSV");
        } else {
          exportGraphJson(detail);
          flash("Graph + provenance downloaded as JSON");
        }
      } catch (err) {
        flash(err instanceof Error ? err.message : "Export failed");
      } finally {
        setExporting(null);
      }
    },
    [detail, flash],
  );

  const shareUrl = useMemo(() => {
    if (!detail) return "";
    if (typeof window === "undefined") return `/r/${detail.run.id}`;
    return `${window.location.origin}/r/${detail.run.id}`;
  }, [detail]);

  const copyShare = useCallback(async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      flash("Share link copied to clipboard");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      flash(`Copy failed — link is ${shareUrl}`);
    }
  }, [shareUrl, flash]);

  const bookmark = useCallback(() => {
    if (!detail) return;
    const result = toggleBookmark(detail);
    setBookmarks(result.bookmarks);
    setSaved(result.saved);
    flash(result.saved ? "Saved to bookmarks" : "Removed from bookmarks");
  }, [detail, flash]);

  /* ---------------- derived ---------------- */

  const stats = useMemo(() => {
    if (!detail) return null;
    const byType = new Map<string, number>();
    for (const n of detail.graph.nodes) byType.set(n.type, (byType.get(n.type) ?? 0) + 1);
    return {
      papers: detail.documents.length,
      links: detail.triples.length,
      drugs: detail.hypotheses.length,
      entities: detail.graph.nodes.length,
      byType,
    };
  }, [detail]);

  const filteredTriples = useMemo(() => {
    if (!detail) return [];
    if (!selectedNode) return detail.triples;
    return detail.triples.filter(
      (t) => t.source === selectedNode || t.target === selectedNode,
    );
  }, [detail, selectedNode]);

  return (
    <div className="min-h-screen bg-background">
      {/* nav */}
      {journey?.fromMatch ? (
        <JourneyBar step={3} diseaseName={journey.diseaseName ?? query} />
      ) : null}

      <nav className="safe-top sticky top-0 z-40 glass border-b border-border/60">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 sm:h-16 sm:px-6">
          <button
            onClick={() => setShowMethod(true)}
            className="flex items-center gap-2 text-left sm:gap-3"
          >
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-accent to-[#5e5ce6] text-lg text-white sm:h-10 sm:w-10">
              🧬
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold leading-tight sm:text-base">
                BioCausal AI
              </span>
              <span className="hidden text-[10px] text-muted-foreground sm:block">
                Causal discovery platform
              </span>
            </span>
          </button>

          <div className="flex items-center gap-1 sm:gap-2">
            <a
              href="/match"
              className="hidden items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground sm:flex"
              aria-label="Find a disease"
            >
              🔍 Find a disease
            </a>
            <a
              href="/match"
              className="rounded-full p-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary sm:hidden"
              aria-label="Find a disease"
            >
              🔍
            </a>
            <button
              onClick={() => setShowMethod(true)}
              className="hidden rounded-full px-3.5 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground sm:block"
            >
              How it works
            </button>
            <button
              onClick={() => setShowBookmarks((v) => !v)}
              className="relative rounded-full p-2 text-sm font-medium transition-colors hover:bg-secondary sm:px-3.5"
              aria-label="Bookmarks"
            >
              🔖
              {bookmarks.length > 0 ? (
                <span className="absolute -right-0.5 -top-0.5 grid h-4 w-4 place-items-center rounded-full bg-accent text-[9px] font-bold text-white">
                  {bookmarks.length}
                </span>
              ) : null}
            </button>
            <ThemeToggle />
          </div>
        </div>
      </nav>

      {/* hero */}
      <section className="relative overflow-hidden px-4 pb-10 pt-10 sm:px-6 sm:pb-14 sm:pt-16">
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-accent/[0.07] via-transparent to-transparent" />
        <div className="relative mx-auto max-w-3xl text-center">
          <motion.h1
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-4 text-3xl font-bold tracking-tight sm:mb-5 sm:text-4xl md:text-5xl"
          >
            Discover <span className="text-gradient">causal biology</span>
          </motion.h1>
          <motion.p
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.08 }}
            className="mx-auto mb-7 max-w-xl text-base text-muted-foreground sm:mb-9 sm:text-lg"
          >
            Search live PubMed literature and map how genes, proteins and drugs actually
            influence each other.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.16 }}
            className={`relative mx-auto max-w-2xl transition-transform duration-300 ${
              focusSearch ? "scale-[1.02]" : ""
            }`}
          >
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onFocus={() => setFocusSearch(true)}
              onBlur={() => setFocusSearch(false)}
              onKeyDown={(e) => e.key === "Enter" && void analyse(query)}
              placeholder="Disease, gene or pathway…"
              className="h-12 w-full rounded-2xl border border-border bg-card pl-4 pr-28 text-foreground shadow-lg outline-none transition-all placeholder:text-muted-foreground focus:ring-2 focus:ring-accent/50 sm:h-14 sm:pl-6 sm:pr-36"
            />
            <button
              onClick={() => void analyse(query)}
              disabled={loading}
              className="absolute right-1.5 top-1.5 flex h-9 items-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-medium text-accent-foreground transition-opacity hover:opacity-90 disabled:opacity-50 sm:right-2 sm:top-2 sm:h-10 sm:gap-2 sm:px-5 sm:text-sm"
            >
              {loading ? (
                <>
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                  <span className="hidden sm:inline">Analysing</span>
                </>
              ) : (
                <>🔍 <span className="hidden sm:inline">Analyse</span></>
              )}
            </button>
          </motion.div>

          <div className="mt-5 -mx-4 flex snap-x snap-mandatory gap-2 overflow-x-auto px-4 pb-1 scrollbar-hidden sm:mx-0 sm:flex-wrap sm:justify-center sm:overflow-visible sm:px-0">
            {PRESETS.map((p) => (
              <button
                key={p}
                onClick={() => {
                  setQuery(p);
                  void analyse(p);
                }}
                disabled={loading}
                className="shrink-0 snap-start whitespace-nowrap rounded-full border border-border/60 bg-secondary/50 px-3.5 py-1.5 text-xs font-medium text-muted-foreground transition-all hover:bg-secondary hover:text-foreground disabled:opacity-40"
              >
                {p}
              </button>
            ))}
          </div>

          {error ? (
            <p className="mx-auto mt-5 max-w-xl rounded-xl border border-destructive/25 bg-destructive/10 px-4 py-2.5 text-sm text-destructive">
              {error}
            </p>
          ) : null}
        </div>
      </section>

      {/* results */}
      {detail ? (
        <section className="px-3 pb-16 sm:px-6 sm:pb-20">
          {journey?.fromMatch && highlightTerms.length > 0 ? (
            <div className="mx-auto mb-4 max-w-7xl rounded-2xl border border-[#ff9f0a]/30 bg-[#ff9f0a]/8 px-4 py-3 sm:mb-5 sm:px-5">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#a06200] dark:text-[#ff9f0a]">
                From this patient’s notes — highlighted on the graph
              </p>
              <div className="flex flex-wrap gap-1.5">
                {highlightTerms.slice(0, 14).map((t) => (
                  <span
                    key={t}
                    className="rounded-full bg-[#ff9f0a]/15 px-2.5 py-1 text-xs font-medium text-[#a06200] dark:text-[#ff9f0a]"
                  >
                    {t}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
          <div className="mx-auto max-w-7xl">
            <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
              <Stat icon="📄" value={stats?.papers ?? 0} label="Papers analysed" />
              <Stat icon="🧬" value={stats?.entities ?? 0} label="Entities mapped" />
              <Stat icon="🔗" value={stats?.links ?? 0} label="Causal links" />
              <Stat icon="💊" value={stats?.drugs ?? 0} label="Drug hypotheses" />
            </div>

            {/* action row */}
            <div className="mb-4 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <div className="-mx-3 flex snap-x snap-mandatory gap-1 overflow-x-auto rounded-full bg-secondary/60 p-1 sm:mx-0 sm:overflow-visible">
                {(["graph", "evidence", "papers"] as const).map((t) => (
                  <button
                    key={t}
                    onClick={() => setTab(t)}
                    className={`shrink-0 snap-start whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition-all sm:px-4 sm:py-2 sm:text-sm ${
                      tab === t
                        ? "bg-card text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {t === "graph"
                      ? "Network"
                      : t === "evidence"
                        ? `Evidence (${detail.triples.length})`
                        : `Papers (${detail.documents.length})`}
                  </button>
                ))}
              </div>

              <div className="-mx-3 flex snap-x snap-mandatory items-center gap-2 overflow-x-auto px-3 pb-1 scrollbar-hidden sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
                <button
                  onClick={() => setShowSimulation(true)}
                  className="flex shrink-0 snap-start items-center gap-1.5 whitespace-nowrap rounded-full bg-gradient-to-r from-cyan-500 to-violet-500 px-3 py-2 text-xs font-semibold text-white shadow-lg shadow-cyan-500/15 transition hover:brightness-110 sm:px-4 sm:text-sm"
                >
                  ◉ <span className="sm:inline">Pathway</span><span className="hidden sm:inline"> simulation</span>
                </button>
                <button
                  onClick={() => setShowHumanLab(true)}
                  className="flex shrink-0 snap-start items-center gap-1.5 whitespace-nowrap rounded-full bg-gradient-to-r from-rose-500 to-amber-500 px-3 py-2 text-xs font-semibold text-white shadow-lg shadow-rose-500/15 transition hover:brightness-110 sm:px-4 sm:text-sm"
                >
                  🧍 <span>Human</span><span className="hidden sm:inline"> simulation</span>
                </button>
                <button
                  onClick={() => setShowExplain(true)}
                  className="flex shrink-0 snap-start items-center gap-1.5 whitespace-nowrap rounded-full bg-accent/10 px-3 py-2 text-xs font-medium text-accent transition-colors hover:bg-accent/20 sm:px-4 sm:text-sm"
                >
                  ✨ <span className="hidden xs:inline sm:inline">Explain simply</span>
                </button>
                <button
                  onClick={bookmark}
                  className={`shrink-0 snap-start whitespace-nowrap rounded-full px-3 py-2 text-xs font-medium transition-colors sm:px-4 sm:text-sm ${
                    saved
                      ? "bg-[#ff9f0a]/15 text-[#c77700] dark:text-[#ff9f0a]"
                      : "bg-secondary text-secondary-foreground hover:bg-secondary/70"
                  }`}
                >
                  {saved ? "🔖 Saved" : "🔖 Save"}
                </button>
                <button
                  onClick={copyShare}
                  className="shrink-0 snap-start whitespace-nowrap rounded-full bg-secondary px-3 py-2 text-xs font-medium text-secondary-foreground transition-colors hover:bg-secondary/70 sm:px-4 sm:text-sm"
                >
                  {copied ? "✓ Copied" : "📤 Share"}
                </button>
                <div className="relative shrink-0 snap-start">
                  <button
                    onClick={() => setShowExport((v) => !v)}
                    disabled={exporting !== null}
                    className="whitespace-nowrap rounded-full bg-secondary px-3 py-2 text-xs font-medium text-secondary-foreground transition-colors hover:bg-secondary/70 disabled:opacity-50 sm:px-4 sm:text-sm"
                  >
                    {exporting ? `Preparing ${exporting.toUpperCase()}…` : "⬇︎ Export"}
                  </button>
                  <AnimatePresence>
                    {showExport ? (
                      <motion.div
                        initial={{ opacity: 0, y: -6, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -6, scale: 0.97 }}
                        className="glass-card absolute right-0 top-full z-30 mt-2 w-60 rounded-2xl p-2"
                      >
                        <ExportItem
                          icon="🖼"
                          title="Graph as PNG"
                          hint="2× retina network image"
                          onClick={() => void runExport("png")}
                        />
                        <ExportItem
                          icon="📄"
                          title="PDF report"
                          hint="Method, graph, hypotheses, sources"
                          onClick={() => void runExport("pdf")}
                        />
                        <ExportItem
                          icon="📊"
                          title="Evidence CSV"
                          hint="One row per causal triple"
                          onClick={() => void runExport("csv")}
                        />
                        <ExportItem
                          icon="🧾"
                          title="Graph JSON"
                          hint="Nodes, edges + provenance"
                          onClick={() => void runExport("json")}
                        />
                      </motion.div>
                    ) : null}
                  </AnimatePresence>
                </div>
                <button
                  onClick={() => setShowHistory((v) => !v)}
                  className="shrink-0 snap-start whitespace-nowrap rounded-full bg-secondary px-3 py-2 text-xs font-medium text-secondary-foreground transition-colors hover:bg-secondary/70 sm:px-4 sm:text-sm"
                >
                  🕘 History
                </button>
              </div>
            </div>

            {selectedNode ? (
              <button
                onClick={() => setSelectedNode(null)}
                className="mb-4 inline-flex items-center gap-2 rounded-full border border-accent/40 bg-accent/10 px-3.5 py-1.5 text-xs font-medium text-accent"
              >
                Filtered by {selectedNode} · clear ✕
              </button>
            ) : null}

            <AnimatePresence mode="wait">
              {tab === "graph" ? (
                <motion.div
                  key="graph"
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -14 }}
                >
                  <GraphVisualization
                    graph={detail.graph}
                    onSelect={setSelectedNode}
                    selectedNode={selectedNode}
                    simpleMode={simpleMode}
                    onExportRef={onExportRef}
                    highlightTerms={highlightTerms}
                    onView3D={setProteinNode}
                  />
                </motion.div>
              ) : tab === "evidence" ? (
                <motion.div
                  key="evidence"
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -14 }}
                  className="glass-card rounded-3xl p-6"
                >
                  <h3 className="mb-1 text-lg font-semibold">Causal evidence</h3>
                  <p className="mb-5 text-sm text-muted-foreground">
                    Every link below is a sentence taken from a PubMed abstract. Click a PMID to
                    read the source.
                  </p>
                  <div className="max-h-[620px] space-y-3 overflow-auto pr-1">
                    {filteredTriples.length === 0 ? (
                      <Empty text="No causal relationships found." />
                    ) : (
                      filteredTriples.map((t) => (
                        <div
                          key={t.id}
                          className="rounded-2xl border border-border/60 bg-secondary/30 p-4 transition-colors hover:bg-secondary/50"
                        >
                          <div className="mb-2 flex flex-wrap items-center gap-2">
                            <button
                              onClick={() => setSelectedNode(t.source === selectedNode ? null : t.source)}
                              className="font-semibold hover:text-accent"
                            >
                              {t.source}
                            </button>
                            <span
                              className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] ${
                                INHIBITORY_RELATIONS.has(t.relation)
                                  ? "bg-destructive/10 text-destructive"
                                  : t.relation === "associated_with"
                                    ? "bg-secondary text-muted-foreground"
                                    : "bg-[#30d158]/10 text-[#1e9e43] dark:text-[#30d158]"
                              }`}
                            >
                              {t.relation} →
                            </span>
                            <button
                              onClick={() => setSelectedNode(t.target === selectedNode ? null : t.target)}
                              className="font-semibold hover:text-accent"
                            >
                              {t.target}
                            </button>
                            <span className="ml-auto flex items-center gap-2 text-[11px] text-muted-foreground">
                              <span className="rounded bg-secondary px-1.5 py-0.5">{t.sourceType}</span>
                              <span className="rounded bg-secondary px-1.5 py-0.5">{t.targetType}</span>
                            </span>
                          </div>
                          <p className="border-l-2 border-accent/30 pl-3 text-sm italic leading-relaxed text-muted-foreground">
                            “{t.quote}”
                          </p>
                          <div className="mt-2.5 flex flex-wrap items-center gap-4 text-[11px] text-muted-foreground">
                            <span>Confidence {Math.round(t.confidence * 100)}%</span>
                            {t.pmid ? (
                              <a
                                href={t.sourceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-accent hover:underline"
                              >
                                PMID {t.pmid} ↗
                              </a>
                            ) : null}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </motion.div>
              ) : (
                <motion.div
                  key="papers"
                  initial={{ opacity: 0, y: 14 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -14 }}
                  className="glass-card rounded-3xl p-6"
                >
                  <h3 className="mb-1 text-lg font-semibold">Source literature</h3>
                  <p className="mb-5 text-sm text-muted-foreground">
                    Retrieved live from PubMed for this query.
                  </p>
                  <div className="max-h-[620px] space-y-3 overflow-auto pr-1">
                    {detail.documents.length === 0 ? (
                      <Empty text="No papers retrieved." />
                    ) : (
                      detail.documents.map((d) => (
                        <a
                          key={d.id}
                          href={d.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block rounded-2xl border border-border/60 bg-secondary/30 p-4 transition-colors hover:bg-secondary/50"
                        >
                          <h4 className="mb-1 font-medium text-accent hover:underline">{d.title}</h4>
                          <p className="mb-2 text-[11px] uppercase tracking-wide text-muted-foreground">
                            {[d.journal, d.year, d.pmid ? `PMID ${d.pmid}` : null]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                          <p className="line-clamp-2 text-sm text-muted-foreground">{d.abstract}</p>
                        </a>
                      ))
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* hypotheses */}
            {detail.hypotheses.length > 0 ? (
              <div className="mt-8">
                <div className="mb-4 flex items-end justify-between gap-4">
                  <div>
                    <h3 className="text-lg font-semibold">Drug repurposing hypotheses</h3>
                    <p className="text-sm text-muted-foreground">
                      Multi-step routes through the network, ranked by path confidence.
                    </p>
                  </div>
                </div>
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {detail.hypotheses.slice(0, 6).map((h) => (
                    <div key={h.id} className="glass-card card-hover rounded-2xl p-5">
                      <div className="mb-3 flex items-start justify-between gap-3">
                        <span className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-accent/20 to-[#5e5ce6]/20 text-lg">
                          💊
                        </span>
                        <span className="rounded-full bg-secondary px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                          {h.hops} hops · {h.score.toFixed(2)}
                        </span>
                      </div>
                      <h4 className="mb-1 font-semibold">{h.drug}</h4>
                      <p className="mb-3 text-sm text-muted-foreground">
                        may influence{" "}
                        <span className="font-medium text-foreground">{h.endpoint}</span>
                      </p>
                      <p className="break-words rounded-lg bg-secondary/60 p-2 font-mono text-[11px] leading-relaxed text-muted-foreground">
                        {h.chain}
                      </p>
                      {h.rationale ? (
                        <p className="mt-2.5 text-[12px] leading-relaxed text-muted-foreground">
                          {h.rationale}
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </section>
      ) : (
        <section className="px-6 pb-20">
          <div className="glass-card mx-auto max-w-3xl rounded-3xl p-12 text-center">
            <div className="mx-auto mb-6 grid h-20 w-20 place-items-center rounded-3xl bg-gradient-to-br from-accent/20 to-[#5e5ce6]/20 text-3xl">
              🧬
            </div>
            <h3 className="mb-2 text-xl font-semibold">Ready to explore</h3>
            <p className="mx-auto max-w-md text-muted-foreground">
              Enter a disease or gene above, and BioCausal AI will retrieve live literature and
              map the causal machinery around it.
            </p>
            <button onClick={() => setShowMethod(true)} className="btn-primary mt-7">
              See how it works
            </button>
          </div>
        </section>
      )}

      {/* history drawer */}
      <AnimatePresence>
        {showHistory ? (
          <Drawer title="Analysis history" onClose={() => setShowHistory(false)}>
            {runs.length === 0 ? (
              <Empty text="No analyses yet." />
            ) : (
              runs.map((r) => (
                <button
                  key={r.id}
                  onClick={() => void loadRun(r.id)}
                  className={`w-full rounded-2xl border p-3 text-left transition-colors ${
                    detail?.run.id === r.id
                      ? "border-accent/40 bg-accent/10"
                      : "border-border/60 bg-secondary/30 hover:bg-secondary/60"
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="truncate text-sm font-medium">{r.query}</span>
                    <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                      {r.tripleCount} links
                    </span>
                  </div>
                  <span className="text-[11px] text-muted-foreground">
                    {new Date(r.createdAt).toLocaleString()}
                  </span>
                </button>
              ))
            )}
          </Drawer>
        ) : null}
      </AnimatePresence>

      {/* bookmarks drawer */}
      <AnimatePresence>
        {showBookmarks ? (
          <Drawer title={`Bookmarks (${bookmarks.length})`} onClose={() => setShowBookmarks(false)}>
            {bookmarks.length === 0 ? (
              <div className="py-8 text-center">
                <p className="mb-3 text-sm text-muted-foreground">
                  Bookmark an analysis to keep it here — stored on this device.
                </p>
                <button
                  onClick={() => {
                    setShowBookmarks(false);
                    void analyse(PRESETS[0]);
                  }}
                  className="btn-primary"
                >
                  Try an example
                </button>
              </div>
            ) : (
              bookmarks.map((b) => (
                <div
                  key={b.id}
                  className="rounded-2xl border border-border/60 bg-secondary/30 p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      onClick={() => void loadRun(b.id)}
                      className="flex-1 text-left text-sm font-medium hover:text-accent"
                    >
                      {b.query}
                    </button>
                    <button
                      onClick={() => {
                        setBookmarks(removeBookmark(b.id));
                        if (detail?.run.id === b.id) setSaved(false);
                      }}
                      aria-label="Remove bookmark"
                      className="text-muted-foreground transition-colors hover:text-destructive"
                    >
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                    <span>{b.docCount} papers</span>
                    <span>· {b.tripleCount} links</span>
                    <span>· {b.hypothesisCount} hypotheses</span>
                    <span>· {new Date(b.savedAt).toLocaleDateString()}</span>
                  </div>
                </div>
              ))
            )}
          </Drawer>
        ) : null}
      </AnimatePresence>

      <SimpleExplanation
        detail={detail}
        isOpen={showExplain}
        onClose={() => setShowExplain(false)}
      />
      <HowItWorks detail={detail} open={showMethod} onClose={() => setShowMethod(false)} />
      <GuidedTour />

      {/* live pipeline progress */}
      <PipelineProgress
        open={stream.running}
        plan={PIPELINE_PLAN}
        steps={stream.steps}
        elapsed={stream.elapsed}
        title={`Analysing ${query}`}
        subtitle="You'll see each step as it happens — search, extraction, reasoning, save."
        onCancel={() => stream.cancel()}
      />

      {/* real 3D protein simulation */}
      {proteinNode && detail ? (
        <ProteinViewer
          protein={proteinNode}
          interactions={detail.triples.map((t) => ({
            source: t.source,
            relation: t.relation,
            target: t.target,
            confidence: t.confidence,
          }))}
          onClose={() => setProteinNode(null)}
        />
      ) : null}

      {/* fullscreen multi-scale disease simulation */}
      {showSimulation && detail ? (
        <DiseaseSimulationStudio
          detail={detail}
          patientHighlights={journey?.highlights ?? []}
          onClose={() => setShowSimulation(false)}
        />
      ) : null}

      {/* separate fullscreen human body simulation */}
      {showHumanLab && detail ? (
        <HumanBodySimulationLab
          detail={detail}
          patientHighlights={journey?.highlights ?? []}
          onClose={() => setShowHumanLab(false)}
        />
      ) : null}

      {/* toast */}
      <AnimatePresence>
        {toast ? (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            className="glass fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full px-5 py-2.5 text-sm font-medium shadow-lg"
          >
            {toast}
          </motion.div>
        ) : null}
      </AnimatePresence>

      <footer className="border-t border-border/60 px-6 py-8">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 text-sm text-muted-foreground md:flex-row">
          <span>
            Literature retrieved live from PubMed · {sharedMode ? `shared run #${sharedRunId}` : "BioCausal AI"}
          </span>
          <span className="text-xs">Research prototype — not medical advice.</span>
        </div>
      </footer>
    </div>
  );
}

function slug(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "biocausal"
  );
}

function Stat({ icon, value, label }: { icon: string; value: number; label: string }) {
  return (
    <div className="glass-card card-hover rounded-2xl p-3 text-center sm:p-5">
      <div className="mb-1 text-lg sm:mb-1.5 sm:text-2xl">{icon}</div>
      <div className="text-xl font-bold text-gradient tabular-nums sm:text-3xl">{value}</div>
      <div className="mt-0.5 text-[10px] leading-tight text-muted-foreground sm:mt-1 sm:text-[11px]">
        {label}
      </div>
    </div>
  );
}

function ExportItem({
  icon,
  title,
  hint,
  onClick,
}: {
  icon: string;
  title: string;
  hint: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="flex w-full items-start gap-3 rounded-xl p-2.5 text-left transition-colors hover:bg-secondary/70"
    >
      <span className="text-base leading-none">{icon}</span>
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-[11px] text-muted-foreground">{hint}</span>
      </span>
    </button>
  );
}

function Drawer({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
      className="fixed inset-0 z-50 flex justify-end bg-black/30 backdrop-blur-sm"
    >
      <motion.aside
        initial={{ x: 340 }}
        animate={{ x: 0 }}
        exit={{ x: 340 }}
        transition={{ type: "spring", stiffness: 320, damping: 32 }}
        onClick={(e) => e.stopPropagation()}
        className="glass safe-top flex h-full w-full max-w-[92vw] flex-col border-l border-border/60 p-4 sm:w-[330px] sm:p-5"
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-semibold">{title}</h3>
          <button
            onClick={onClose}
            aria-label="Close"
            className="rounded-full p-1.5 transition-colors hover:bg-secondary"
          >
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="flex-1 space-y-2 overflow-auto pr-1">{children}</div>
      </motion.aside>
    </motion.div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="py-8 text-center text-sm text-muted-foreground">{text}</p>;
}
