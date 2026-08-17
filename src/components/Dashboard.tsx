"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import CausalGraphView from "@/components/CausalGraphView";
import type { RunDetail } from "@/lib/runs";
import type { RunRow } from "@/db/schema";
import { INHIBITORY_RELATIONS, NODE_COLORS } from "@/lib/types";

type Status = {
  deepgram: boolean;
  firecrawl: boolean;
  featherless: boolean;
  model: string;
  pubmed: boolean;
};

const PRESETS = [
  "Fibrodysplasia Ossificans Progressiva",
  "Alkaptonuria HGD",
  "Niemann-Pick type C NPC1",
  "ACVR1 BMP signaling",
  "Duchenne muscular dystrophy",
  "Cystic fibrosis CFTR",
];

const STAGE_BLUEPRINT = [
  { key: "ingest", label: "Literature ingestion", hint: "PubMed E-utilities / Firecrawl deep scrape" },
  { key: "extract", label: "Causal triple extraction", hint: "Schema-validated structured extraction" },
  { key: "reason", label: "Multi-hop therapeutic reasoning", hint: "Graph traversal + LLM hypothesis synthesis" },
];

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onend: (() => void) | null;
};

export default function Dashboard({
  initialDetail,
  initialRuns,
  status,
}: {
  initialDetail: RunDetail | null;
  initialRuns: RunRow[];
  status: Status;
}) {
  const [query, setQuery] = useState(PRESETS[0]);
  const [detail, setDetail] = useState<RunDetail | null>(initialDetail);
  const [runs, setRuns] = useState<RunRow[]>(initialRuns);
  const [running, setRunning] = useState(false);
  const [activeStage, setActiveStage] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [focusNode, setFocusNode] = useState<string | null>(null);
  const [tab, setTab] = useState<"evidence" | "sources" | "json">("evidence");
  const [recording, setRecording] = useState(false);
  const [voiceMsg, setVoiceMsg] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    if (!running) return;
    setActiveStage(0);
    const timers = [
      setTimeout(() => setActiveStage(1), 2600),
      setTimeout(() => setActiveStage(2), 7000),
    ];
    return () => timers.forEach(clearTimeout);
  }, [running]);

  const runPipeline = useCallback(
    async (q: string, inputMode: string, transcript?: string) => {
      if (!q.trim()) return;
      setRunning(true);
      setError(null);
      setFocusNode(null);
      try {
        const res = await fetch("/api/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query: q, inputMode, transcript }),
        });
        const json = (await res.json()) as { detail?: RunDetail; error?: string };
        if (!res.ok || !json.detail) throw new Error(json.error ?? "Pipeline failed");
        setDetail(json.detail);
        if (json.detail.run.status === "empty") {
          setError(json.detail.run.error ?? "No literature matched this query.");
        }
        const listRes = await fetch("/api/runs");
        const listJson = (await listRes.json()) as { runs: RunRow[] };
        setRuns(listJson.runs);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Pipeline failed");
      } finally {
        setRunning(false);
      }
    },
    [],
  );

  const loadRun = useCallback(async (id: number) => {
    const res = await fetch(`/api/runs/${id}`);
    if (!res.ok) return;
    const json = (await res.json()) as { detail: RunDetail };
    setDetail(json.detail);
    setQuery(json.detail.run.query);
    setFocusNode(null);
  }, []);

  /* ---------------- voice capture ---------------- */

  const startBrowserSpeech = useCallback(() => {
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) {
      setVoiceMsg("Voice capture unavailable in this browser. Type the query instead.");
      return false;
    }
    const rec = new Ctor();
    rec.lang = "en-US";
    rec.interimResults = false;
    rec.continuous = false;
    rec.onresult = (event) => {
      const text = event.results[0][0].transcript;
      setQuery(text);
      setVoiceMsg(`On-device transcript: "${text}"`);
      void runPipeline(text, "voice-browser", text);
    };
    rec.onerror = () => setVoiceMsg("Speech recognition error — try typing.");
    rec.onend = () => setRecording(false);
    recognitionRef.current = rec;
    rec.start();
    setRecording(true);
    return true;
  }, [runPipeline]);

  const startRecording = useCallback(async () => {
    setVoiceMsg(null);
    if (!status.deepgram) {
      startBrowserSpeech();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => chunks.push(e.data);
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        setVoiceMsg("Transcribing with Deepgram Nova-2…");
        const res = await fetch("/api/transcribe", {
          method: "POST",
          headers: { "Content-Type": blob.type },
          body: blob,
        });
        if (res.status === 503) {
          setVoiceMsg("Deepgram key missing — using on-device recognition.");
          startBrowserSpeech();
          return;
        }
        const json = (await res.json()) as { transcript?: string; error?: string };
        if (json.transcript) {
          setQuery(json.transcript);
          setVoiceMsg(`Deepgram transcript: "${json.transcript}"`);
          void runPipeline(json.transcript, "voice-deepgram", json.transcript);
        } else {
          setVoiceMsg(json.error ?? "No speech detected.");
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setVoiceMsg("Microphone permission denied.");
      setRecording(false);
    }
  }, [runPipeline, startBrowserSpeech, status.deepgram]);

  const stopRecording = useCallback(() => {
    recorderRef.current?.stop();
    recognitionRef.current?.stop();
    setRecording(false);
  }, []);

  /* ---------------- derived views ---------------- */

  const filteredTriples = useMemo(() => {
    if (!detail) return [];
    if (!focusNode) return detail.triples;
    return detail.triples.filter((t) => t.source === focusNode || t.target === focusNode);
  }, [detail, focusNode]);

  const hubs = useMemo(() => {
    if (!detail) return [];
    return [...detail.graph.nodes].sort((a, b) => b.degree - a.degree).slice(0, 6);
  }, [detail]);

  const stages = detail?.run.stages ?? [];

  return (
    <div className="mx-auto max-w-[1500px] px-5 pb-16">
      {/* header */}
      <header className="flex flex-col gap-4 border-b border-white/10 py-7 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 place-items-center rounded-xl bg-gradient-to-br from-cyan-400 to-fuchsia-500 text-xl">
              🧬
            </span>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
                BioCausal AI
              </h1>
              <p className="text-sm text-slate-400">
                Voice → literature ingestion → causal triple extraction → multi-hop drug-repurposing reasoning
              </p>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 text-[11px]">
          <Pill live={status.deepgram} label="Deepgram voice" fallback="browser STT" />
          <Pill live={status.firecrawl} label="Firecrawl crawl" fallback="PubMed E-utilities" />
          <Pill live={status.featherless} label={`Featherless ${status.model.split("/").pop()}`} fallback="deterministic NLP" />
          <Pill live={status.pubmed} label="PubMed live index" fallback="offline" />
        </div>
      </header>

      {/* control bar */}
      <section className="mt-6 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
        <div className="flex flex-col gap-3 lg:flex-row">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !running) void runPipeline(query, "text");
            }}
            placeholder="Enter a rare disease, gene symbol, or pathway (e.g. ACVR1 BMP signaling)"
            className="flex-1 rounded-xl border border-white/10 bg-black/40 px-4 py-3 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400/60 focus:outline-none"
          />
          <button
            onClick={() => (recording ? stopRecording() : void startRecording())}
            className={`rounded-xl border px-4 py-3 text-sm font-semibold transition ${
              recording
                ? "animate-pulse border-rose-400/50 bg-rose-500/20 text-rose-200"
                : "border-white/10 bg-white/5 text-slate-200 hover:border-cyan-400/50 hover:text-white"
            }`}
          >
            {recording ? "◼ Stop & transcribe" : "🎙 Dictate query"}
          </button>
          <button
            disabled={running}
            onClick={() => void runPipeline(query, "text")}
            className="rounded-xl bg-gradient-to-r from-cyan-400 to-fuchsia-500 px-6 py-3 text-sm font-bold text-slate-950 transition hover:brightness-110 disabled:opacity-50"
          >
            {running ? "Running pipeline…" : "🚀 Run causal pipeline"}
          </button>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          {PRESETS.map((preset) => (
            <button
              key={preset}
              onClick={() => {
                setQuery(preset);
                void runPipeline(preset, "preset");
              }}
              disabled={running}
              className="rounded-full border border-white/10 bg-black/30 px-3 py-1 text-[11px] text-slate-300 transition hover:border-cyan-400/50 hover:text-white disabled:opacity-40"
            >
              {preset}
            </button>
          ))}
        </div>

        {voiceMsg ? <p className="mt-3 text-xs text-cyan-300">{voiceMsg}</p> : null}
        {error ? (
          <p className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {error}
          </p>
        ) : null}
      </section>

      {/* pipeline stages */}
      <section className="mt-4 grid gap-3 md:grid-cols-3">
        {STAGE_BLUEPRINT.map((blueprint, index) => {
          const stage = stages.find((s) => s.key === blueprint.key);
          const isActive = running && activeStage === index;
          const isDone = !running && Boolean(stage);
          return (
            <div
              key={blueprint.key}
              className={`rounded-xl border p-4 transition ${
                isActive
                  ? "border-cyan-400/60 bg-cyan-400/10"
                  : isDone
                    ? "border-emerald-400/25 bg-emerald-400/[0.06]"
                    : "border-white/10 bg-white/[0.02]"
              }`}
            >
              <div className="flex items-center justify-between text-[11px] uppercase tracking-wide text-slate-400">
                <span>Stage {index + 1}</span>
                <span>
                  {isActive ? "running…" : stage ? `${stage.ms} ms` : "idle"}
                </span>
              </div>
              <p className="mt-1 text-sm font-semibold text-white">{blueprint.label}</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                {stage?.detail ?? blueprint.hint}
              </p>
              {stage ? (
                <p className="mt-2 inline-block rounded bg-black/40 px-2 py-0.5 font-mono text-[10px] text-cyan-300">
                  {stage.engine}
                </p>
              ) : null}
            </div>
          );
        })}
      </section>

      {/* main grid */}
      <section className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-4">
          {detail ? (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-xs text-slate-300">
              <span className="font-semibold text-white">{detail.run.query}</span>
              <Metric label="papers" value={detail.run.docCount} />
              <Metric label="triples" value={detail.run.tripleCount} />
              <Metric label="hypotheses" value={detail.run.hypothesisCount} />
              <Metric label="latency" value={`${(detail.run.durationMs / 1000).toFixed(1)}s`} />
              <span className="ml-auto text-slate-500">
                run #{detail.run.id} · {new Date(detail.run.createdAt).toLocaleString()}
              </span>
            </div>
          ) : null}

          <CausalGraphView graph={detail?.graph ?? { nodes: [], edges: [] }} onSelect={setFocusNode} />

          {/* tabs */}
          <div className="rounded-2xl border border-white/10 bg-white/[0.03]">
            <div className="flex gap-1 border-b border-white/10 px-3 pt-3">
              {([
                ["evidence", `Causal evidence (${filteredTriples.length})`],
                ["sources", `Literature provenance (${detail?.documents.length ?? 0})`],
                ["json", "Graph JSON"],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setTab(key)}
                  className={`rounded-t-lg px-3 py-2 text-xs font-semibold transition ${
                    tab === key ? "bg-white/10 text-white" : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {label}
                </button>
              ))}
              {focusNode ? (
                <button
                  onClick={() => setFocusNode(null)}
                  className="ml-auto mb-1 self-center rounded-full border border-cyan-400/40 px-3 py-1 text-[11px] text-cyan-200"
                >
                  filtered by {focusNode} ✕
                </button>
              ) : null}
            </div>

            <div className="max-h-[460px] overflow-auto p-4">
              {tab === "evidence" ? (
                filteredTriples.length === 0 ? (
                  <Empty text="No triples yet." />
                ) : (
                  <ul className="space-y-2">
                    {filteredTriples.map((t) => (
                      <li key={t.id} className="rounded-xl border border-white/10 bg-black/30 p-3">
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <Chip label={t.source} type={t.sourceType} />
                          <span
                            className={`rounded px-2 py-0.5 font-mono text-[11px] ${
                              INHIBITORY_RELATIONS.has(t.relation)
                                ? "bg-rose-500/15 text-rose-300"
                                : "bg-emerald-500/15 text-emerald-300"
                            }`}
                          >
                            {t.relation} →
                          </span>
                          <Chip label={t.target} type={t.targetType} />
                          <span className="ml-auto font-mono text-[11px] text-slate-400">
                            conf {t.confidence.toFixed(2)}
                          </span>
                        </div>
                        {t.quote ? (
                          <p className="mt-2 border-l-2 border-cyan-400/40 pl-3 text-xs italic leading-relaxed text-slate-400">
                            “{t.quote}”
                          </p>
                        ) : null}
                        {t.sourceUrl ? (
                          <a
                            href={t.sourceUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-2 inline-block font-mono text-[11px] text-cyan-400 hover:underline"
                          >
                            {t.pmid ? `PMID ${t.pmid}` : t.sourceUrl}
                          </a>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )
              ) : null}

              {tab === "sources" ? (
                (detail?.documents.length ?? 0) === 0 ? (
                  <Empty text="No documents ingested yet." />
                ) : (
                  <ul className="space-y-2">
                    {detail!.documents.map((d) => (
                      <li key={d.id} className="rounded-xl border border-white/10 bg-black/30 p-3">
                        <a
                          href={d.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-sm font-semibold text-cyan-300 hover:underline"
                        >
                          {d.title}
                        </a>
                        <p className="mt-0.5 text-[11px] uppercase tracking-wide text-slate-500">
                          {[d.journal, d.year, d.source, d.pmid ? `PMID ${d.pmid}` : null]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                        <p className="mt-2 line-clamp-4 text-xs leading-relaxed text-slate-400">
                          {d.abstract}
                        </p>
                      </li>
                    ))}
                  </ul>
                )
              ) : null}

              {tab === "json" ? (
                <pre className="whitespace-pre-wrap break-words rounded-xl bg-black/50 p-3 font-mono text-[11px] leading-relaxed text-emerald-300">
                  {JSON.stringify(
                    {
                      disease: detail?.run.query ?? null,
                      engine: detail?.run.inferenceEngine ?? null,
                      model: detail?.run.model ?? null,
                      nodes: detail?.graph.nodes ?? [],
                      triples: (detail?.triples ?? []).map((t) => ({
                        source: t.source,
                        source_type: t.sourceType,
                        relation: t.relation,
                        target: t.target,
                        target_type: t.targetType,
                        confidence_score: t.confidence,
                        supporting_quote: t.quote,
                        source_url: t.sourceUrl,
                      })),
                      hypotheses: detail?.hypotheses ?? [],
                    },
                    null,
                    2,
                  )}
                </pre>
              ) : null}
            </div>
          </div>
        </div>

        {/* right rail */}
        <aside className="space-y-4">
          <Panel title="💊 Drug repurposing hypotheses" subtitle="multi-hop reasoning over the causal DAG">
            {(detail?.hypotheses.length ?? 0) === 0 ? (
              <Empty text="No multi-hop intervention routes found in this batch." />
            ) : (
              <ul className="space-y-2">
                {detail!.hypotheses.map((h) => (
                  <li key={h.id} className="rounded-xl border border-amber-400/20 bg-amber-400/[0.06] p-3">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-sm font-bold text-amber-300">{h.drug}</span>
                      <span className="rounded bg-black/40 px-2 py-0.5 font-mono text-[10px] text-amber-200">
                        {h.hops} hops · {h.score.toFixed(2)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-300">
                      modulates <span className="font-semibold text-white">{h.endpoint}</span>
                    </p>
                    <p className="mt-2 break-words font-mono text-[11px] leading-relaxed text-slate-400">
                      {h.chain}
                    </p>
                    {h.rationale ? (
                      <p className="mt-2 text-[11px] leading-relaxed text-slate-400">{h.rationale}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="🕸 Network hubs" subtitle="degree centrality on the extracted graph">
            {hubs.length === 0 ? (
              <Empty text="Run the pipeline to compute centrality." />
            ) : (
              <ul className="space-y-2">
                {hubs.map((n) => (
                  <li key={n.id}>
                    <button
                      onClick={() => setFocusNode(n.id === focusNode ? null : n.id)}
                      className="w-full text-left"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-2 text-slate-200">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ background: NODE_COLORS[n.type] ?? "#94a3b8" }}
                          />
                          {n.id}
                        </span>
                        <span className="font-mono text-[10px] text-slate-500">
                          in {n.inDegree} / out {n.outDegree}
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-fuchsia-500"
                          style={{ width: `${Math.max(6, n.centrality * 100)}%` }}
                        />
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="🗂 Research runs" subtitle="persisted in PostgreSQL">
            {runs.length === 0 ? (
              <Empty text="No runs yet." />
            ) : (
              <ul className="space-y-1.5">
                {runs.map((r) => (
                  <li key={r.id}>
                    <button
                      onClick={() => void loadRun(r.id)}
                      className={`w-full rounded-lg border px-3 py-2 text-left text-xs transition ${
                        detail?.run.id === r.id
                          ? "border-cyan-400/50 bg-cyan-400/10 text-white"
                          : "border-white/10 bg-black/20 text-slate-300 hover:border-white/25"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium">{r.query}</span>
                        <span className="shrink-0 font-mono text-[10px] text-slate-500">
                          {r.tripleCount}t
                        </span>
                      </div>
                      <span className="text-[10px] uppercase tracking-wide text-slate-500">
                        {r.inferenceEngine} · {r.inputMode} · {new Date(r.createdAt).toLocaleTimeString()}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {detail?.run.summary ? (
            <Panel title="📝 Synthesis" subtitle="auto-generated run summary">
              <p className="text-xs leading-relaxed text-slate-300">{detail.run.summary}</p>
            </Panel>
          ) : null}
        </aside>
      </section>
    </div>
  );
}

function Pill({ live, label, fallback }: { live: boolean; label: string; fallback: string }) {
  return (
    <span
      className={`rounded-full border px-2.5 py-1 font-medium ${
        live
          ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-300"
          : "border-white/10 bg-white/5 text-slate-400"
      }`}
    >
      <span className="mr-1">{live ? "●" : "○"}</span>
      {live ? label : `${label} → ${fallback}`}
    </span>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <span className="rounded-lg bg-black/40 px-2 py-1 font-mono text-[11px] text-slate-300">
      {value} <span className="text-slate-500">{label}</span>
    </span>
  );
}

function Chip({ label, type }: { label: string; type: string }) {
  const color = NODE_COLORS[type] ?? "#94a3b8";
  return (
    <span
      className="rounded-md px-2 py-0.5 text-xs font-semibold"
      style={{ background: `${color}22`, color, border: `1px solid ${color}44` }}
    >
      {label}
    </span>
  );
}

function Panel({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <h2 className="text-sm font-bold text-white">{title}</h2>
      <p className="mb-3 text-[11px] uppercase tracking-wide text-slate-500">{subtitle}</p>
      <div className="max-h-[420px] overflow-auto pr-1">{children}</div>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="py-6 text-center text-xs text-slate-500">{text}</p>;
}
