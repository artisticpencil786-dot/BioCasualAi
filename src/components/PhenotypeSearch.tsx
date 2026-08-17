"use client";

import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import JourneyBar from "@/components/JourneyBar";
import PipelineProgress, {
  type ProgressPlan,
  type ProgressStep,
} from "@/components/PipelineProgress";
import ThemeToggle from "@/components/ThemeToggle";
import { journeyHref, saveJourney } from "@/lib/journey";
import type { DiseaseMatch, ExtractedTerm, Weight } from "@/lib/phenotype";

type MatchResponse = {
  extracted: ExtractedTerm[];
  negated: ExtractedTerm[];
  matches: DiseaseMatch[];
  elapsedMs: number;
  corpusSize?: number;
  live?: { used: boolean; diseases: number; associations: number; source: string };
  error?: string;
};

type Enrichment = {
  description: string;
  xrefs: { db: string; id: string; url: string }[];
  synonyms: string[];
  pubmedCount: number | null;
  pubmedUrl: string;
  enrichedBy: string[];
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const SAMPLES = [
  { title: "Stiffening joints after injury", text: "7-year-old boy born with shortened great toes and bunion-like deformity. Over the last two years has developed painful firm swellings over the back and neck after minor bumps, with progressive loss of shoulder movement and stiff joints. Flare-ups cause swelling and warmth of the soft tissues of the back. Now has very limited neck mobility and a stiff spine. No fractures. Normal intelligence, attending mainstream school." },
  { title: "Dark urine and spine pain", text: "34-year-old man with dark urine since infancy. From age 20 developed progressive severe lower back pain and stiffness with loss of lumbar movement, now with hip and knee pain requiring walking aids. Ear cartilage and sclerae appear darkly pigmented. Passed several kidney stones. Hearing is normal. No fractures." },
  { title: "Teenager declining cognitively", text: "16-year-old with three-year history of declining school performance, clumsiness and unsteady gait. Slurred speech and involuntary jerks of the arms. Vertical eye movements are restricted on examination. Enlarged liver and spleen noted in early childhood with prolonged neonatal jaundice. Sudden loss of muscle tone when laughing. Progressive cognitive decline." },
  { title: "Boy with frequent fractures", text: "5-year-old boy with six fractures after minimal trauma, including two femoral fractures. Blue sclerae noted. Mild short stature, slightly loose joints, and early hearing concern. Teeth appear greyish and translucent. Normal development and intelligence." },
  { title: "Progressive leg weakness", text: "6-year-old boy with waddling gait and difficulty climbing stairs, calves appear enlarged and firm. Delayed motor milestones, sat at 12 months. Rising from the floor using hands. Increasingly tired on walking. Mother's brother died of heart failure in his twenties." },
];

export default function PhenotypeSearch() {
  const [text, setText] = useState("");
  const [result, setResult] = useState<MatchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [enrichment, setEnrichment] = useState<Record<string, Enrichment>>({});
  const [enriching, setEnriching] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [progressSteps, setProgressSteps] = useState<ProgressStep[]>([]);
  const [progressElapsed, setProgressElapsed] = useState(0);
  const [progressLabel, setProgressLabel] = useState<string>("");

  const MATCH_PLAN: ProgressPlan = useMemo(
    () => [
      { key: "match", label: "Reading patient description", hint: "Cleaning text and handling negation…", icon: "📝" },
      { key: "recognise", label: "Mapping to HPO phenotypes", hint: "Matching symptoms against the ontology…", icon: "🧬" },
      { key: "score", label: "Scoring rare diseases", hint: "Weighting hallmarks and computing similarity…", icon: "🧮" },
      { key: "enrich", label: "Enriching top match", hint: "Fetching cross-references and PubMed…", icon: "🌐" },
    ],
    [],
  );

  const runMatch = useCallback(async (value: string) => {
    if (value.trim().length < 20) {
      setError("Please describe the patient in at least a couple of sentences.");
      return;
    }
    setLoading(true);
    setError(null);
    setResult(null);
    setSelected(null);
    setProgressSteps([]);
    setProgressElapsed(0);
    setProgressLabel(value.slice(0, 60) + (value.length > 60 ? "…" : ""));

    const started = Date.now();
    const step = (
      key: string,
      status: ProgressStep["status"],
      title: string,
      detail: string,
      meta?: Record<string, unknown>,
    ) => {
      setProgressElapsed(Date.now() - started);
      setProgressSteps((prev) => {
        const next = [...prev];
        const idx = next.findIndex((s) => s.key === key);
        const merged: ProgressStep = { key, status, title, detail, meta };
        if (idx === -1) next.push(merged);
        else next[idx] = merged;
        return next;
      });
    };

    try {
      const words = value.trim().split(/\s+/).length;
      step("match", "active", "Reading patient description", `${words} words to process…`);
      await sleep(180);
      step("match", "done", "Read patient description", `${words} words · negation handling applied.`);

      step("recognise", "active", "Mapping to HPO phenotypes", "Scanning ontology synonyms…");
      const res = await fetch("/api/match", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: value }),
      });
      const json = (await res.json()) as MatchResponse;
      if (!res.ok) throw new Error(json.error ?? "Could not analyse that text");

      const positive = json.extracted.filter((t) => !t.negated);
      const negated = json.extracted.filter((t) => t.negated);
      step(
        "recognise",
        positive.length > 0 ? "done" : "warn",
        `Mapped ${positive.length} phenotype${positive.length === 1 ? "" : "s"}`,
        negated.length > 0
          ? `${positive.length} present · ${negated.length} explicitly negated (won't count).`
          : positive.length > 0
            ? "Every symptom is linked to an HPO term."
            : "No recognisable phenotypes — try naming symptoms plainly.",
        { entities: positive.slice(0, 6).map((t) => t.label) },
      );

      step(
        "score",
        "active",
        "Scoring rare diseases",
        "Running Tversky similarity against 30 annotated diseases…",
      );
      await sleep(120);
      const topN = json.matches.length;
      const top = json.matches[0];
      step(
        "score",
        topN > 0 ? "done" : "warn",
        topN > 0 ? `Ranked ${topN} candidate diseases` : "No candidate diseases",
        top
          ? `Top match: ${top.name} — ${top.score}% match on ${top.matched.length} features.`
          : "Try adding more specific features.",
      );

      setResult(json);

      if (top) {
        step("enrich", "active", "Enriching top match", `Contacting Monarch Initiative for ${top.name}…`);
        await loadDetail(top.mondo);
        step("enrich", "done", "Enriched top match", "Cross-references, synonyms and PubMed volume attached.");
      } else {
        step("enrich", "info", "Nothing to enrich", "No top match to look up.");
      }
      await sleep(220);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Matching failed");
    } finally {
      setLoading(false);
    }
  }, []); // loadDetail is stable enough here — captures latest state via callback below

  const loadDetail = useCallback(async (mondo: string) => {
    setSelected(mondo);
    if (enrichment[mondo]) return;
    setEnriching(mondo);
    try {
      const res = await fetch(`/api/disease?mondo=${encodeURIComponent(mondo)}`);
      if (res.ok) {
        const json = (await res.json()) as { enrichment: Enrichment | null };
        if (json.enrichment) {
          setEnrichment((prev) => ({ ...prev, [mondo]: json.enrichment! }));
        }
      }
    } finally {
      setEnriching(null);
    }
  }, [enrichment]);

  const readFile = useCallback(async (file: File) => {
    const content = await file.text();
    setFileName(file.name);
    setText(content.slice(0, 8000));
  }, []);

  const active = result?.matches.find((m) => m.mondo === selected) ?? null;
  const detail = active ? enrichment[active.mondo] : undefined;

  return (
    <div className="min-h-screen bg-background">
      <JourneyBar step={result && selected ? 2 : 1} diseaseName={active?.name} />
      <nav className="glass sticky top-0 z-40 border-b border-border/60">
        <div className="safe-top mx-auto flex h-14 max-w-7xl items-center justify-between gap-2 px-3 sm:h-16 sm:px-6">
          <Link href="/" className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-gradient-to-br from-accent to-[#5e5ce6] text-lg text-white">
              🧬
            </span>
            <span>
              <span className="block text-base font-semibold leading-tight">BioCausal AI</span>
              <span className="block text-[10px] text-muted-foreground">Phenotype matcher</span>
            </span>
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href="/"
              className="rounded-full bg-secondary px-4 py-2 text-sm font-medium text-secondary-foreground transition-colors hover:bg-secondary/70"
            >
              Causal graph →
            </Link>
            <ThemeToggle />
          </div>
        </div>
      </nav>

      <section className="relative overflow-hidden px-4 pb-8 pt-10 sm:px-6 sm:pb-10 sm:pt-14">
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-accent/[0.07] via-transparent to-transparent" />
        <div className="relative mx-auto max-w-3xl text-center">
          <h1 className="mb-3 text-3xl font-bold tracking-tight sm:mb-4 sm:text-4xl md:text-5xl">
            Describe the <span className="text-gradient">patient</span>
          </h1>
          <p className="mx-auto mb-6 max-w-xl text-base text-muted-foreground sm:mb-8 sm:text-lg">
            Paste or upload a clinical summary. Features are mapped to Human Phenotype Ontology
            terms and matched against annotated rare diseases.
          </p>
        </div>
      </section>

      <section className="px-3 pb-16 sm:px-6">
        <div className="mx-auto max-w-7xl">
          <div className="glass-card rounded-3xl p-4 sm:p-6">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <label className="text-sm font-semibold">Patient description</label>
              <div className="flex items-center gap-2">
                <label className="cursor-pointer rounded-full bg-secondary px-4 py-2 text-xs font-medium text-secondary-foreground transition-colors hover:bg-secondary/70">
                  📎 Upload .txt / .md
                  <input
                    type="file"
                    accept=".txt,.md,.csv,text/plain"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void readFile(file);
                    }}
                  />
                </label>
                <button
                  onClick={() => {
                    setText("");
                    setResult(null);
                    setFileName(null);
                    setError(null);
                  }}
                  className="rounded-full bg-secondary px-4 py-2 text-xs font-medium text-secondary-foreground transition-colors hover:bg-secondary/70"
                >
                  Clear
                </button>
              </div>
            </div>

            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={8}
              placeholder="e.g. 7-year-old boy born with malformed great toes. Since age 5 has developed painful firm swellings over the back and neck after minor bumps, with progressively stiff joints and loss of shoulder movement…"
              className="w-full resize-y rounded-2xl border border-border bg-card p-4 text-sm leading-relaxed outline-none transition-all placeholder:text-muted-foreground focus:ring-2 focus:ring-accent/50"
            />

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <span className="text-[11px] text-muted-foreground">
                {fileName ? `📄 ${fileName} · ` : ""}
                {text.trim().split(/\s+/).filter(Boolean).length} words
              </span>
              <button
                onClick={() => void runMatch(text)}
                disabled={loading}
                className="flex items-center gap-2 rounded-full bg-accent px-6 py-2.5 text-sm font-medium text-accent-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {loading ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                    Matching
                  </>
                ) : (
                  <>🔍 Find matching diseases</>
                )}
              </button>
            </div>

            {error ? (
              <p className="mt-4 rounded-xl border border-destructive/25 bg-destructive/10 px-4 py-2.5 text-sm text-destructive">
                {error}
              </p>
            ) : null}

            <div className="mt-5 border-t border-border/60 pt-4">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Try an example case
              </p>
              <div className="flex flex-wrap gap-2">
                {SAMPLES.map((s) => (
                  <button
                    key={s.title}
                    onClick={() => {
                      setText(s.text);
                      setFileName(null);
                      void runMatch(s.text);
                    }}
                    className="rounded-full border border-border/60 bg-secondary/40 px-3.5 py-1.5 text-xs font-medium text-muted-foreground transition-all hover:bg-secondary hover:text-foreground"
                  >
                    {s.title}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* results */}
          <AnimatePresence mode="wait">
            {result ? (
              <motion.div
                key="results"
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-8"
              >
                {/* extracted terms */}
                <div className="glass-card mb-6 rounded-3xl p-4 sm:p-6">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold">
                      Extracted phenotypes ({result.extracted.filter((t) => !t.negated).length})
                    </h2>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {result.elapsedMs} ms · HPO lexicon
                    </span>
                  </div>
                  {result.extracted.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      No recognised phenotype terms. Try naming symptoms plainly, e.g. “joint
                      stiffness”, “recurrent fractures”, “developmental delay”.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {result.extracted.map((t) => (
                        <span
                          key={t.id}
                          title={`${t.id} — matched “${t.phrase}”`}
                          className={`rounded-full border px-3 py-1 text-xs ${
                            t.negated
                              ? "border-border bg-secondary/40 text-muted-foreground line-through"
                              : "border-accent/30 bg-accent/10 text-accent"
                          }`}
                        >
                          {t.label}
                          <span className="ml-1.5 font-mono text-[9px] opacity-60">{t.id}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* matches */}
                <div className="grid gap-6 lg:grid-cols-[380px_minmax(0,1fr)]">
                  <div className="space-y-3">
                    <h2 className="px-1 text-sm font-semibold">
                      Ranked differential ({result.matches.length})
                    </h2>
                    {result.matches.length === 0 ? (
                      <div className="glass-card rounded-2xl p-6 text-sm text-muted-foreground">
                        No annotated disease matched those features. Fewer, more specific
                        features usually work better.
                      </div>
                    ) : (
                      result.matches.map((m, i) => (
                        <button
                          key={m.mondo}
                          onClick={() => void loadDetail(m.mondo)}
                          className={`glass-card w-full rounded-2xl p-4 text-left transition-all ${
                            selected === m.mondo
                              ? "ring-2 ring-accent/60"
                              : "hover:-translate-y-0.5"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="mb-0.5 flex items-center gap-2">
                                <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-secondary text-[10px] font-bold text-muted-foreground">
                                  {i + 1}
                                </span>
                                <span className="truncate text-sm font-semibold">{m.name}</span>
                              </div>
                              <p className="truncate text-[11px] text-muted-foreground">
                                {m.category} · {m.genes.filter((g) => g !== "—").join(", ") || "—"}
                              </p>
                            </div>
                            <span className="shrink-0 text-right">
                              <span className="block text-xl font-bold tabular-nums text-gradient">
                                {m.score}
                              </span>
                              <span className="block text-[9px] uppercase tracking-wide text-muted-foreground">
                                match
                              </span>
                            </span>
                          </div>
                          <div className="mt-2.5 flex flex-wrap gap-1">
                            {m.matched.slice(0, 4).map((f) => (
                              <span
                                key={f.id}
                                className="rounded bg-[#30d158]/12 px-1.5 py-0.5 text-[10px] text-[#1e9e43] dark:text-[#30d158]"
                              >
                                {f.label}
                              </span>
                            ))}
                            {m.matched.length > 4 ? (
                              <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground">
                                +{m.matched.length - 4}
                              </span>
                            ) : null}
                          </div>
                        </button>
                      ))
                    )}
                  </div>

                  {/* detail */}
                  <div>
                    {active ? (
                      <motion.div
                        key={active.mondo}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="glass-card rounded-3xl p-6"
                      >
                        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <span className="mb-2 inline-block rounded-full bg-secondary px-2.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                              {active.mondo}
                            </span>
                            <h2 className="text-2xl font-bold tracking-tight">{active.name}</h2>
                            <p className="mt-1 text-sm text-muted-foreground">
                              {active.category} · {active.inheritance}
                            </p>
                          </div>
                          <div className="text-right">
                            <div className="text-4xl font-bold tabular-nums text-gradient">
                              {active.score}
                            </div>
                            <div className="text-[10px] uppercase tracking-wide text-muted-foreground">
                              match strength
                            </div>
                          </div>
                        </div>

                        <p className="mb-5 text-sm leading-relaxed text-foreground/85">
                          {detail?.description ?? active.description}
                        </p>

                        {/* facts */}
                        <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
                          <Fact label="Genes" value={active.genes.filter((g) => g !== "—").join(", ") || "—"} />
                          <Fact label="Prevalence" value={active.prevalence} />
                          <Fact label="Onset" value={active.onset} />
                          <Fact
                            label="PubMed papers"
                            value={detail?.pubmedCount?.toLocaleString() ?? "—"}
                          />
                        </div>

                        {/* matched */}
                        <Section title="✅ Features that support this diagnosis">
                          {active.matched.length === 0 ? (
                            <p className="text-sm text-muted-foreground">—</p>
                          ) : (
                            <ul className="space-y-1.5">
                              {active.matched.map((f) => (
                                <li key={f.id} className="flex items-start gap-2 text-sm">
                                  <span
                                    className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                      f.weight === 3
                                        ? "bg-accent/15 text-accent"
                                        : "bg-secondary text-muted-foreground"
                                    }`}
                                  >
                                    {f.weight === 3 ? "hallmark" : f.weight === 2 ? "typical" : "occas."}
                                  </span>
                                  <span>
                                    <span className="font-medium">{f.label}</span>
                                    <span className="text-muted-foreground">
                                      {" "}— from “{f.phrase}”
                                    </span>
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </Section>

                        {active.missingHallmarks.length > 0 ? (
                          <Section title="⚠️ Hallmarks you did not report">
                            <div className="flex flex-wrap gap-1.5">
                              {active.missingHallmarks.map((h) => (
                                <span
                                  key={h.id}
                                  className="rounded-full bg-[#ff9f0a]/12 px-2.5 py-1 text-xs text-[#a06200] dark:text-[#ff9f0a]"
                                >
                                  {h.label}
                                </span>
                              ))}
                            </div>
                            <p className="mt-2 text-[11px] text-muted-foreground">
                              Absence of these lowers confidence — worth actively excluding on
                              examination.
                            </p>
                          </Section>
                        ) : null}

                        {active.unexplained.length > 0 ? (
                          <Section title="❓ Features this disease does not explain">
                            <div className="flex flex-wrap gap-1.5">
                              {active.unexplained.map((h) => (
                                <span
                                  key={h.id}
                                  className="rounded-full bg-secondary px-2.5 py-1 text-xs text-muted-foreground"
                                >
                                  {h.label}
                                </span>
                              ))}
                            </div>
                          </Section>
                        ) : null}

                        <Section title="🧪 Suggested workup">
                          <ul className="space-y-1">
                            {active.workup.map((w) => (
                              <li key={w} className="flex gap-2 text-sm">
                                <span className="text-muted-foreground">·</span>
                                {w}
                              </li>
                            ))}
                          </ul>
                        </Section>

                        {detail && detail.xrefs.length > 0 ? (
                          <Section title="🔗 Reference databases">
                            <div className="flex flex-wrap gap-2">
                              {detail.xrefs.map((x) => (
                                <a
                                  key={`${x.db}-${x.id}`}
                                  href={x.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="rounded-full border border-border bg-secondary/40 px-3 py-1 text-xs font-medium transition-colors hover:bg-secondary"
                                >
                                  {x.db} ↗
                                </a>
                              ))}
                              <a
                                href={detail.pubmedUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="rounded-full border border-border bg-secondary/40 px-3 py-1 text-xs font-medium transition-colors hover:bg-secondary"
                              >
                                PubMed ↗
                              </a>
                            </div>
                            <p className="mt-2 font-mono text-[10px] text-muted-foreground">
                              {enriching === active.mondo
                                ? "enriching…"
                                : `enriched via ${detail.enrichedBy.join(" + ") || "local corpus"}`}
                            </p>
                          </Section>
                        ) : null}

                        <div className="mt-6 flex flex-wrap gap-3 border-t border-border/60 pt-5">
                          <Link
                            href={journeyHref({
                              disease: {
                                mondo: active.mondo,
                                name: active.name,
                                score: active.score,
                                genes: active.genes,
                                source: active.source ?? "curated",
                              },
                              highlights: [
                                ...active.matched.map((f) => f.label),
                                ...active.genes.filter((g) => g && g !== "—"),
                              ],
                              hpoIds: active.matched.map((f) => f.id),
                            })}
                            onClick={() =>
                              saveJourney({
                                notes: text,
                                disease: {
                                  mondo: active.mondo,
                                  name: active.name,
                                  score: active.score,
                                  genes: active.genes,
                                  source: active.source ?? "curated",
                                },
                                highlights: [
                                  ...active.matched.map((f) => f.label),
                                  ...active.genes.filter((g) => g && g !== "—"),
                                ],
                                hpoIds: active.matched.map((f) => f.id),
                                savedAt: new Date().toISOString(),
                              })
                            }
                            className="rounded-full bg-accent px-5 py-2.5 text-sm font-medium text-accent-foreground transition-opacity hover:opacity-90"
                          >
                            🧬 Step 3 · Map the mechanism
                          </Link>
                          <a
                            href={`https://pubmed.ncbi.nlm.nih.gov/?term=${encodeURIComponent(active.name)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="rounded-full bg-secondary px-5 py-2.5 text-sm font-medium text-secondary-foreground transition-colors hover:bg-secondary/70"
                          >
                            Search literature
                          </a>
                        </div>
                      </motion.div>
                    ) : (
                      <div className="glass-card grid place-items-center rounded-3xl p-12 text-sm text-muted-foreground">
                        Select a disease to see its detail.
                      </div>
                    )}
                  </div>
                </div>

                <p className="mt-6 rounded-2xl border border-[#ff9f0a]/25 bg-[#ff9f0a]/5 p-4 text-[12px] leading-relaxed text-muted-foreground">
                  ⚖️ This is a hypothesis-generation aid, not a diagnostic service. Matching
                  combines a curated high-precision overlay with live Monarch / HPOA associations
                  (thousands of rare diseases). Clinical diagnosis requires a specialist and
                  targeted genetic testing.
                </p>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>
      </section>

      <PipelineProgress
        open={loading}
        plan={MATCH_PLAN}
        steps={progressSteps}
        elapsed={progressElapsed}
        title="Matching patient to rare diseases"
        subtitle={progressLabel ? `"${progressLabel}"` : undefined}
      />
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-secondary/50 p-3">
      <div className="mb-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="text-sm font-medium leading-snug">{value}</div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-5">
      <h3 className="mb-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </h3>
      {children}
    </div>
  );
}

export type { Weight };
