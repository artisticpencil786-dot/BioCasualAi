"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import HumanImpactMap, { computeBodyImpact } from "@/components/HumanImpactMap";
import ProteinViewer from "@/components/ProteinViewer";
import SystemsBiologyScene, { type SceneView } from "@/components/SystemsBiologyScene";
import type { RunDetail } from "@/lib/runs";
import {
  COMPARTMENT_LABELS,
  chooseDrivers,
  createInitialState,
  recordPoint,
  stepSimulation,
  topTrackedNodes,
  type ActivityPoint,
  type DynamicNode,
  type Intervention,
  type Scenario,
  type SimulationMode,
  type SimulationParameters,
  type SimulationState,
} from "@/lib/simulation";
import { NODE_COLORS } from "@/lib/types";

type StudioView = "cell" | "network" | "human";
type EvidenceLevel = "measured" | "curated" | "inferred" | "hypothesis";

const SCENARIOS: { key: Scenario; label: string; icon: string }[] = [
  { key: "healthy", label: "Healthy", icon: "🟢" },
  { key: "disease", label: "Disease", icon: "🧬" },
  { key: "drug", label: "Drug A", icon: "💊" },
  { key: "combination", label: "Combination", icon: "⚗️" },
];

const MODES: { key: SimulationMode; label: string; detail: string }[] = [
  { key: "boolean", label: "Boolean", detail: "on / off state propagation" },
  { key: "ode", label: "ODE", detail: "continuous activity over time" },
  { key: "probabilistic", label: "Probabilistic", detail: "confidence-weighted uncertainty" },
];

function defaultParameters(detail: RunDetail): SimulationParameters {
  const candidates = detail.hypotheses.slice(0, 2).map((h, i) => ({
    drug: h.drug,
    target: h.endpoint,
    dose: i === 0 ? 0.55 : 0.35,
    enabled: false,
  }));
  return {
    mode: "ode",
    scenario: "disease",
    mutationStrength: 1,
    expressionScale: 1,
    interventions: candidates,
    dt: 0.035,
    decay: 0.34,
  };
}

function runToSteadyState(
  detail: RunDetail,
  parameters: SimulationParameters,
  iterations = 150,
): SimulationState {
  let state = createInitialState(detail.graph, parameters);
  for (let i = 0; i < iterations; i += 1) {
    state = stepSimulation(state, detail.graph, parameters);
  }
  return state;
}

export default function DiseaseSimulationStudio({
  detail,
  patientHighlights = [],
  onClose,
}: {
  detail: RunDetail;
  patientHighlights?: string[];
  onClose: () => void;
}) {
  const initialParameters = useMemo(() => defaultParameters(detail), [detail]);
  const [parameters, setParameters] = useState(initialParameters);
  const [state, setState] = useState(() => createInitialState(detail.graph, initialParameters));
  const [history, setHistory] = useState<ActivityPoint[]>([]);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [view, setView] = useState<StudioView>("cell");
  const [selected, setSelected] = useState<string | null>(chooseDrivers(detail.graph)[0] ?? null);
  const [isolate, setIsolate] = useState<string | null>(null);
  const [showCompartments, setShowCompartments] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [showEvidence, setShowEvidence] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [mobileSheet, setMobileSheet] = useState<"none" | "controls" | "analytics">("none");
  const [proteinNode, setProteinNode] = useState<string | null>(null);
  const [disclaimerOpen, setDisclaimerOpen] = useState(true);
  const [timeline, setTimeline] = useState(0);
  const tracked = useMemo(() => topTrackedNodes(detail.graph, 6), [detail.graph]);
  const stateRef = useRef(state);
  const paramsRef = useRef(parameters);
  stateRef.current = state;
  paramsRef.current = parameters;

  const reset = useCallback(
    (nextParams = parameters) => {
      const fresh = createInitialState(detail.graph, nextParams);
      setState(fresh);
      setHistory([recordPoint(fresh, tracked)]);
      setTimeline(0);
    },
    [detail.graph, parameters, tracked],
  );

  useEffect(() => {
    reset(parameters);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parameters.mode, parameters.scenario]);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      let next = stateRef.current;
      const count = Math.max(1, Math.round(speed * 2));
      for (let i = 0; i < count; i += 1) {
        next = stepSimulation(next, detail.graph, paramsRef.current);
      }
      stateRef.current = next;
      setState(next);
      setTimeline((t) => t + count);
      setHistory((prev) => [...prev, recordPoint(next, tracked)].slice(-180));
    }, 70);
    return () => window.clearInterval(id);
  }, [playing, speed, detail.graph, tracked]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.code === "Space" && !proteinNode) {
        e.preventDefault();
        setPlaying((p) => !p);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, proteinNode]);

  const comparisons = useMemo(() => {
    const healthy = runToSteadyState(detail, {
      ...parameters,
      scenario: "healthy",
      mutationStrength: 0,
      interventions: parameters.interventions.map((i) => ({ ...i, enabled: false })),
    });
    const disease = runToSteadyState(detail, {
      ...parameters,
      scenario: "disease",
      interventions: parameters.interventions.map((i) => ({ ...i, enabled: false })),
    });
    const treated = runToSteadyState(detail, {
      ...parameters,
      scenario: parameters.interventions.length > 1 ? "combination" : "drug",
      interventions: parameters.interventions.map((i) => ({ ...i, enabled: true })),
    });
    return { healthy, disease, treated };
  }, [detail, parameters.mode, parameters.mutationStrength, parameters.expressionScale, parameters.interventions]);

  const selectedNode = selected ? state.nodes[selected] : null;
  const selectedEdges = selected
    ? detail.triples.filter((t) => t.source === selected || t.target === selected)
    : [];

  const applyScenario = (scenario: Scenario) => {
    const nextInterventions = parameters.interventions.map((i, index) => ({
      ...i,
      enabled:
        scenario === "combination" ? true : scenario === "drug" ? index === 0 : false,
    }));
    const next = {
      ...parameters,
      scenario,
      mutationStrength: scenario === "healthy" ? 0 : Math.max(0.2, parameters.mutationStrength),
      interventions: nextInterventions,
    };
    setParameters(next);
    reset(next);
  };

  const updateIntervention = (index: number, patch: Partial<Intervention>) => {
    const interventions = parameters.interventions.map((i, idx) =>
      idx === index ? { ...i, ...patch } : i,
    );
    const next = { ...parameters, interventions };
    setParameters(next);
    reset(next);
  };

  const interactions = detail.triples.map((t) => ({
    source: t.source,
    relation: t.relation,
    target: t.target,
    confidence: t.confidence,
  }));

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex h-dscreen flex-col overflow-hidden bg-[#03050b] text-slate-100"
    >
      {/* header */}
      <header className="safe-top flex shrink-0 flex-wrap items-center gap-2 border-b border-white/10 bg-black/40 px-3 py-2 backdrop-blur-xl sm:gap-3 sm:px-4 sm:py-2.5">
        <div className="min-w-0">
          <p className="text-[9px] font-semibold uppercase tracking-[0.18em] text-cyan-400">
            Multi-scale systems biology simulation
          </p>
          <h1 className="max-w-[200px] truncate text-sm font-bold text-white sm:max-w-[420px] sm:text-base">
            {detail.run.query}
          </h1>
        </div>

        <div className="order-3 flex w-full snap-x snap-mandatory overflow-x-auto rounded-full border border-white/10 bg-white/[0.04] p-0.5 scrollbar-hidden sm:order-none sm:ml-2 sm:w-auto sm:overflow-visible">
          {SCENARIOS.map((s) => (
            <button
              key={s.key}
              onClick={() => applyScenario(s.key)}
              className={`shrink-0 snap-start whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${
                parameters.scenario === s.key
                  ? "bg-white text-slate-950 shadow"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              {s.icon} {s.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setPlaying((p) => !p)}
            className={`grid h-9 w-9 place-items-center rounded-full transition ${
              playing ? "bg-cyan-500 text-white" : "bg-white/10 text-white"
            }`}
            title="Play / pause (space)"
          >
            {playing ? "Ⅱ" : "▶"}
          </button>
          <button
            onClick={() => reset()}
            className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white hover:bg-white/15"
            title="Reset simulation"
          >
            ↻
          </button>
          <select
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
            className="rounded-full border border-white/10 bg-black/50 px-3 py-2 text-[11px] font-medium text-slate-200 outline-none"
          >
            <option value={0.25}>0.25×</option>
            <option value={0.5}>0.5×</option>
            <option value={1}>1×</option>
            <option value={2}>2×</option>
            <option value={4}>4×</option>
          </select>
        </div>

        <div className="ml-auto flex items-center gap-1.5">
          <button
            onClick={() => setShowEvidence((v) => !v)}
            className={`rounded-full px-3 py-2 text-[11px] font-semibold ${
              showEvidence ? "bg-violet-500 text-white" : "bg-white/10 text-slate-200"
            }`}
          >
            ⚖ <span className="hidden sm:inline">Evidence</span>
          </button>
          <button
            onClick={() => setShowControls((v) => !v)}
            className="hidden rounded-full bg-white/10 px-3 py-2 text-[11px] font-semibold text-slate-200 md:block"
          >
            ☷ Controls
          </button>
          <button
            onClick={onClose}
            className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white hover:bg-rose-500"
          >
            ✕
          </button>
        </div>
      </header>

      {/* time/status strip */}
      <div className="flex shrink-0 items-center gap-3 overflow-x-auto border-b border-white/10 bg-[#070b14] px-3 py-1.5 text-[10px] text-slate-400 scrollbar-hidden sm:gap-4 sm:px-4">
        <span className="flex items-center gap-1.5">
          <i className={`h-2 w-2 rounded-full ${playing ? "animate-pulse bg-emerald-400" : "bg-slate-600"}`} />
          {playing ? "SIMULATING" : "PAUSED"}
        </span>
        <span className="font-mono">t = {state.time.toFixed(2)}</span>
        <span className="font-mono">step {timeline}</span>
        <span>
          mode · <strong className="text-cyan-300">{parameters.mode.toUpperCase()}</strong>
        </span>
        <span>
          burden ·{" "}
          <strong style={{ color: burdenColor(state.phenotypeBurden) }}>
            {Math.round(state.phenotypeBurden * 100)}%
          </strong>
        </span>
        <span>
          uncertainty · {Math.round(state.uncertainty * 100)}%
        </span>
        <span className="ml-auto text-amber-300">
          inferred dynamics · not molecular dynamics
        </span>
      </div>

      {/* main */}
      <div className="flex min-h-0 flex-1">
        {/* controls left (desktop) */}
        {showControls ? (
          <aside className="hidden w-[290px] shrink-0 overflow-y-auto border-r border-white/10 bg-black/30 p-4 md:block">
            <ControlSection title="Simulation model">
              <div className="space-y-1.5">
                {MODES.map((m) => (
                  <button
                    key={m.key}
                    onClick={() => setParameters((p) => ({ ...p, mode: m.key }))}
                    className={`w-full rounded-xl border px-3 py-2 text-left transition ${
                      parameters.mode === m.key
                        ? "border-cyan-400/50 bg-cyan-400/10"
                        : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]"
                    }`}
                  >
                    <span className="block text-xs font-semibold text-white">{m.label}</span>
                    <span className="block text-[10px] text-slate-500">{m.detail}</span>
                  </button>
                ))}
              </div>
            </ControlSection>

            <ControlSection title="Disease parameters">
              <Slider
                label="Mutation / driver strength"
                value={parameters.mutationStrength}
                min={0}
                max={2}
                step={0.05}
                suffix="×"
                onChange={(v) => setParameters((p) => ({ ...p, mutationStrength: v }))}
              />
              <Slider
                label="Global expression"
                value={parameters.expressionScale}
                min={0.25}
                max={1.5}
                step={0.05}
                suffix="×"
                onChange={(v) => setParameters((p) => ({ ...p, expressionScale: v }))}
              />
              <Slider
                label="Signal decay"
                value={parameters.decay}
                min={0.05}
                max={0.9}
                step={0.01}
                onChange={(v) => setParameters((p) => ({ ...p, decay: v }))}
              />
              <button
                onClick={() => reset(parameters)}
                className="mt-2 w-full rounded-full bg-white/10 px-3 py-2 text-[11px] font-semibold text-white hover:bg-white/15"
              >
                Apply parameters & reset
              </button>
            </ControlSection>

            <ControlSection title="Drug interventions">
              {parameters.interventions.length === 0 ? (
                <p className="text-[11px] leading-relaxed text-slate-500">
                  No literature-derived drug paths were available in this run.
                </p>
              ) : (
                <div className="space-y-3">
                  {parameters.interventions.map((intervention, i) => (
                    <div key={`${intervention.drug}-${i}`} className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                      <label className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          checked={intervention.enabled}
                          onChange={(e) => updateIntervention(i, { enabled: e.target.checked })}
                          className="mt-0.5 accent-cyan-500"
                        />
                        <span className="min-w-0">
                          <span className="block truncate text-xs font-bold text-amber-300">
                            {intervention.drug}
                          </span>
                          <span className="block truncate text-[10px] text-slate-500">
                            target · {intervention.target}
                          </span>
                        </span>
                      </label>
                      <div className="mt-2">
                        <Slider
                          label="Dose"
                          value={intervention.dose}
                          min={0}
                          max={1}
                          step={0.02}
                          suffix=""
                          onChange={(v) => updateIntervention(i, { dose: v })}
                          compact
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </ControlSection>

            <ControlSection title="Scene">
              <label className="flex items-center justify-between text-xs text-slate-300">
                Cell compartments
                <input
                  type="checkbox"
                  checked={showCompartments}
                  onChange={(e) => setShowCompartments(e.target.checked)}
                  className="accent-cyan-500"
                />
              </label>
              <label className="mt-2 flex items-center justify-between text-xs text-slate-300">
                Node labels
                <input
                  type="checkbox"
                  checked={showLabels}
                  onChange={(e) => setShowLabels(e.target.checked)}
                  className="accent-cyan-500"
                />
              </label>
              <button
                onClick={() => setIsolate(isolate ? null : selected)}
                disabled={!selected}
                className="mt-3 w-full rounded-full border border-white/10 px-3 py-2 text-[11px] font-semibold text-white hover:bg-white/10 disabled:opacity-30"
              >
                {isolate ? "Show all branches" : "Isolate selected branch"}
              </button>
            </ControlSection>
          </aside>
        ) : null}

        {/* central stage */}
        <main className="relative min-w-0 flex-1 bg-[#050710]">
          <div className="absolute left-1/2 top-3 z-20 flex -translate-x-1/2 rounded-full border border-white/10 bg-black/60 p-1 backdrop-blur-xl">
            {(
              [
                ["cell", "🫧 Cellular"],
                ["network", "🕸 Network"],
                ["human", "🧍 Human impact"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setView(key)}
                className={`rounded-full px-4 py-1.5 text-[11px] font-semibold transition ${
                  view === key ? "bg-white text-slate-950" : "text-slate-300 hover:text-white"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {view === "human" ? (
            <div className="absolute inset-0 p-14 pt-16">
              <HumanImpactMap state={state} disease={detail.run.query} />
            </div>
          ) : (
            <SystemsBiologyScene
              graph={detail.graph}
              state={state}
              view={view as SceneView}
              showCompartments={showCompartments}
              showLabels={showLabels}
              isolate={isolate}
              speed={speed}
              playing={playing}
              onSelect={setSelected}
            />
          )}

          <div className="pointer-events-none absolute bottom-3 left-3 rounded-xl border border-white/10 bg-black/60 px-3 py-2 text-[10px] text-slate-400 backdrop-blur">
            drag to orbit · scroll to zoom · click a node
          </div>
        </main>

        {/* analytics right */}
        <aside className="hidden w-[340px] shrink-0 overflow-y-auto border-l border-white/10 bg-black/30 p-4 md:block">
          <div className="grid grid-cols-3 gap-2">
            <CompareCard label="Healthy" value={comparisons.healthy.phenotypeBurden} color="#30d158" />
            <CompareCard label="Disease" value={comparisons.disease.phenotypeBurden} color="#ff453a" />
            <CompareCard label="Treated" value={comparisons.treated.phenotypeBurden} color="#38bdf8" />
          </div>

          <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
              Activity over time
            </p>
            <ActivityChart history={history} tracked={tracked} />
          </div>

          {selectedNode ? (
            <div className="mt-4 rounded-2xl border border-cyan-400/20 bg-cyan-400/[0.05] p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-white">{selectedNode.id}</p>
                  <p className="text-[10px] text-slate-500">
                    {selectedNode.type} · {COMPARTMENT_LABELS[selectedNode.compartment]}
                  </p>
                </div>
                <span
                  className="rounded-full px-2 py-1 font-mono text-xs font-bold"
                  style={{
                    color: activityColor(selectedNode.activity),
                    background: `${activityColor(selectedNode.activity)}18`,
                  }}
                >
                  {Math.round(selectedNode.activity * 100)}%
                </span>
              </div>

              <div className="mt-3">
                <Slider
                  label="Manual activity / concentration"
                  value={selectedNode.activity}
                  min={0}
                  max={1}
                  step={0.01}
                  onChange={(v) => {
                    setState((s) => ({
                      ...s,
                      nodes: {
                        ...s.nodes,
                        [selectedNode.id]: { ...s.nodes[selectedNode.id], activity: v },
                      },
                    }));
                  }}
                  compact
                />
              </div>

              <div className="mt-3 flex gap-2">
                {["Gene", "Protein", "Drug", "Metabolite"].includes(selectedNode.type) ? (
                  <button
                    onClick={() => setProteinNode(selectedNode.id)}
                    className="flex-1 rounded-full bg-gradient-to-r from-cyan-500 to-violet-500 px-3 py-2 text-[11px] font-bold text-white"
                  >
                    🧬 Real 3D structure
                  </button>
                ) : null}
                <button
                  onClick={() => setIsolate(isolate ? null : selectedNode.id)}
                  className="rounded-full border border-white/10 px-3 py-2 text-[11px] font-semibold text-white"
                >
                  {isolate ? "Unfocus" : "Focus"}
                </button>
              </div>

              <div className="mt-3 max-h-36 space-y-1.5 overflow-auto">
                {selectedEdges.slice(0, 8).map((edge) => (
                  <div key={edge.id} className="rounded-lg border border-white/10 bg-black/30 p-2 text-[10px]">
                    <p className="text-slate-300">
                      <strong className="text-cyan-300">{edge.source}</strong>{" "}
                      <span className="text-violet-300">{edge.relation}</span>{" "}
                      <strong className="text-emerald-300">{edge.target}</strong>
                    </p>
                    <p className="mt-0.5 text-slate-500">
                      confidence {edge.confidence.toFixed(2)} · PMID {edge.pmid ?? "—"}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div className="mt-4 h-[330px] rounded-2xl border border-white/10 bg-white/[0.03] p-3">
            <HumanImpactMap state={state} disease={detail.run.query} compact />
          </div>
        </aside>
      </div>

      {/* evidence drawer */}
      <AnimatePresence>
        {showEvidence ? (
          <motion.aside
            initial={{ x: 430 }}
            animate={{ x: 0 }}
            exit={{ x: 430 }}
            className="absolute bottom-0 right-0 top-[101px] z-40 w-[420px] overflow-y-auto border-l border-white/10 bg-[#080b13]/95 p-5 shadow-2xl backdrop-blur-xl"
          >
            <div className="mb-4 flex items-start justify-between gap-2">
              <div>
                <h2 className="font-bold text-white">Evidence ledger</h2>
                <p className="text-[11px] text-slate-500">
                  What is measured, curated, inferred or hypothetical.
                </p>
              </div>
              <button onClick={() => setShowEvidence(false)} className="text-slate-400 hover:text-white">
                ✕
              </button>
            </div>
            <EvidenceLegend />
            <div className="mt-4 space-y-2">
              {detail.triples.map((t) => {
                const level: EvidenceLevel = t.pmid
                  ? t.confidence >= 0.8
                    ? "curated"
                    : "inferred"
                  : "hypothesis";
                return (
                  <div key={t.id} className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <EvidenceBadge level={level} />
                      <span className="font-mono text-[9px] text-slate-500">
                        conf {t.confidence.toFixed(2)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-200">
                      <strong>{t.source}</strong> {t.relation} <strong>{t.target}</strong>
                    </p>
                    <p className="mt-1 line-clamp-3 text-[10px] italic leading-relaxed text-slate-500">
                      “{t.quote}”
                    </p>
                    {t.sourceUrl ? (
                      <a
                        href={t.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1.5 inline-block text-[10px] text-cyan-400 hover:underline"
                      >
                        PMID {t.pmid ?? "source"} ↗
                      </a>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </motion.aside>
        ) : null}
      </AnimatePresence>

      {/* scientific honesty notice */}
      <AnimatePresence>
        {disclaimerOpen ? (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            className="absolute bottom-4 left-1/2 z-40 max-w-xl -translate-x-1/2 rounded-2xl border border-amber-400/30 bg-[#171205]/95 p-4 shadow-xl backdrop-blur"
          >
            <div className="flex items-start gap-3">
              <span>⚖️</span>
              <div>
                <p className="text-xs font-bold text-amber-200">Systems-biology model, not atomic molecular dynamics</p>
                <p className="mt-1 text-[11px] leading-relaxed text-amber-100/65">
                  The 3D locations are compartment-aware visualisations. ODE rates are inferred from
                  causal direction and literature confidence—not measured patient-specific kinetics.
                  Use this to explore hypotheses, never to select treatment.
                </p>
              </div>
              <button onClick={() => setDisclaimerOpen(false)} className="text-amber-200/60 hover:text-white">
                ✕
              </button>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {proteinNode ? (
        <ProteinViewer protein={proteinNode} interactions={interactions} onClose={() => setProteinNode(null)} />
      ) : null}

      {/* mobile floating action toggles */}
      <div className="pointer-events-auto safe-bottom fixed bottom-4 left-1/2 z-40 flex -translate-x-1/2 gap-2 md:hidden">
        <button
          onClick={() => setMobileSheet(mobileSheet === "controls" ? "none" : "controls")}
          className={`rounded-full px-4 py-2.5 text-xs font-bold shadow-lg backdrop-blur ${
            mobileSheet === "controls"
              ? "bg-white text-slate-950"
              : "bg-black/70 text-white"
          }`}
        >
          ⚙️ Controls
        </button>
        <button
          onClick={() => setMobileSheet(mobileSheet === "analytics" ? "none" : "analytics")}
          className={`rounded-full px-4 py-2.5 text-xs font-bold shadow-lg backdrop-blur ${
            mobileSheet === "analytics"
              ? "bg-white text-slate-950"
              : "bg-black/70 text-white"
          }`}
        >
          📊 Analytics
        </button>
      </div>

      <AnimatePresence>
        {mobileSheet !== "none" ? (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-40 md:hidden"
            onClick={() => setMobileSheet("none")}
          >
            <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", stiffness: 260, damping: 30 }}
              onClick={(e) => e.stopPropagation()}
              className="safe-bottom absolute inset-x-0 bottom-0 max-h-[82vh] overflow-y-auto rounded-t-3xl border-t border-white/10 bg-[#050710] p-4 shadow-2xl"
            >
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20" />
              {mobileSheet === "controls" ? (
                <MobileControls
                  parameters={parameters}
                  setParameters={setParameters}
                  reset={reset}
                  updateIntervention={updateIntervention}
                  showCompartments={showCompartments}
                  setShowCompartments={setShowCompartments}
                  showLabels={showLabels}
                  setShowLabels={setShowLabels}
                  isolate={isolate}
                  setIsolate={setIsolate}
                  selected={selected}
                />
              ) : (
                <MobileAnalytics
                  comparisons={comparisons}
                  history={history}
                  tracked={tracked}
                  state={state}
                  selectedNode={selectedNode}
                  selectedEdges={selectedEdges}
                  isolate={isolate}
                  setIsolate={setIsolate}
                  detail={detail}
                  setProteinNode={setProteinNode}
                  setState={setState}
                />
              )}
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </motion.div>
  );
}

function MobileControls(props: {
  parameters: SimulationParameters;
  setParameters: React.Dispatch<React.SetStateAction<SimulationParameters>>;
  reset: (p?: SimulationParameters) => void;
  updateIntervention: (index: number, patch: Partial<Intervention>) => void;
  showCompartments: boolean;
  setShowCompartments: (v: boolean) => void;
  showLabels: boolean;
  setShowLabels: (v: boolean) => void;
  isolate: string | null;
  setIsolate: (v: string | null) => void;
  selected: string | null;
}) {
  const {
    parameters,
    setParameters,
    reset,
    updateIntervention,
    showCompartments,
    setShowCompartments,
    showLabels,
    setShowLabels,
    isolate,
    setIsolate,
    selected,
  } = props;
  return (
    <div className="space-y-4">
      <h3 className="text-sm font-bold text-white">Controls</h3>
      <div>
        <p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Model</p>
        <div className="flex gap-2">
          {MODES.map((m) => (
            <button
              key={m.key}
              onClick={() => setParameters((p) => ({ ...p, mode: m.key }))}
              className={`flex-1 rounded-xl border px-2 py-2 text-xs ${
                parameters.mode === m.key
                  ? "border-cyan-400/60 bg-cyan-400/10 text-cyan-200"
                  : "border-white/10 bg-white/5 text-slate-300"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>
      <Slider
        label="Mutation strength"
        value={parameters.mutationStrength}
        min={0}
        max={2}
        step={0.05}
        suffix="×"
        onChange={(v) => setParameters((p) => ({ ...p, mutationStrength: v }))}
      />
      <Slider
        label="Expression"
        value={parameters.expressionScale}
        min={0.25}
        max={1.5}
        step={0.05}
        suffix="×"
        onChange={(v) => setParameters((p) => ({ ...p, expressionScale: v }))}
      />
      <Slider
        label="Signal decay"
        value={parameters.decay}
        min={0.05}
        max={0.9}
        step={0.01}
        onChange={(v) => setParameters((p) => ({ ...p, decay: v }))}
      />
      <button
        onClick={() => reset(parameters)}
        className="w-full rounded-full bg-white/10 py-2 text-xs font-semibold text-white"
      >
        Apply parameters
      </button>
      {parameters.interventions.length > 0 ? (
        <div>
          <p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            Drug interventions
          </p>
          <div className="space-y-2">
            {parameters.interventions.map((intervention, i) => (
              <div key={`${intervention.drug}-${i}`} className="rounded-xl border border-white/10 bg-white/5 p-3">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={intervention.enabled}
                    onChange={(e) => updateIntervention(i, { enabled: e.target.checked })}
                    className="accent-cyan-500"
                  />
                  <span className="text-xs font-bold text-amber-300">{intervention.drug}</span>
                </label>
                <Slider
                  label="Dose"
                  value={intervention.dose}
                  min={0}
                  max={1}
                  step={0.02}
                  onChange={(v) => updateIntervention(i, { dose: v })}
                  compact
                />
              </div>
            ))}
          </div>
        </div>
      ) : null}
      <div className="space-y-2 rounded-xl border border-white/10 bg-white/5 p-3">
        <label className="flex items-center justify-between text-xs text-slate-300">
          Cell compartments
          <input
            type="checkbox"
            checked={showCompartments}
            onChange={(e) => setShowCompartments(e.target.checked)}
            className="accent-cyan-500"
          />
        </label>
        <label className="flex items-center justify-between text-xs text-slate-300">
          Node labels
          <input
            type="checkbox"
            checked={showLabels}
            onChange={(e) => setShowLabels(e.target.checked)}
            className="accent-cyan-500"
          />
        </label>
        <button
          onClick={() => setIsolate(isolate ? null : selected)}
          disabled={!selected}
          className="w-full rounded-full border border-white/10 py-2 text-xs font-semibold text-white disabled:opacity-30"
        >
          {isolate ? "Show all branches" : "Isolate selected"}
        </button>
      </div>
    </div>
  );
}

function MobileAnalytics(props: {
  comparisons: { healthy: SimulationState; disease: SimulationState; treated: SimulationState };
  history: ActivityPoint[];
  tracked: string[];
  state: SimulationState;
  selectedNode: DynamicNode | null;
  selectedEdges: RunDetail["triples"];
  isolate: string | null;
  setIsolate: (v: string | null) => void;
  detail: RunDetail;
  setProteinNode: (id: string | null) => void;
  setState: React.Dispatch<React.SetStateAction<SimulationState>>;
}) {
  const { comparisons, history, tracked, selectedNode, selectedEdges, isolate, setIsolate, setProteinNode, setState } = props;
  return (
    <div className="space-y-4">
      <h3 className="text-sm font-bold text-white">Analytics</h3>
      <div className="grid grid-cols-3 gap-2">
        <CompareCard label="Healthy" value={comparisons.healthy.phenotypeBurden} color="#30d158" />
        <CompareCard label="Disease" value={comparisons.disease.phenotypeBurden} color="#ff453a" />
        <CompareCard label="Treated" value={comparisons.treated.phenotypeBurden} color="#38bdf8" />
      </div>
      <div className="rounded-xl border border-white/10 bg-white/5 p-3">
        <p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
          Activity over time
        </p>
        <ActivityChart history={history} tracked={tracked} />
      </div>
      {selectedNode ? (
        <div className="rounded-xl border border-cyan-400/30 bg-cyan-400/5 p-3">
          <div className="flex items-center justify-between">
            <span className="truncate text-sm font-bold text-white">{selectedNode.id}</span>
            <span className="font-mono text-xs" style={{ color: activityColor(selectedNode.activity) }}>
              {Math.round(selectedNode.activity * 100)}%
            </span>
          </div>
          <Slider
            label="Manual activity"
            value={selectedNode.activity}
            min={0}
            max={1}
            step={0.01}
            compact
            onChange={(v) =>
              setState((s) => ({
                ...s,
                nodes: {
                  ...s.nodes,
                  [selectedNode.id]: { ...s.nodes[selectedNode.id], activity: v },
                },
              }))
            }
          />
          <div className="mt-2 flex gap-2">
            {["Gene", "Protein", "Drug", "Metabolite"].includes(selectedNode.type) ? (
              <button
                onClick={() => setProteinNode(selectedNode.id)}
                className="flex-1 rounded-full bg-gradient-to-r from-cyan-500 to-violet-500 py-2 text-[11px] font-bold text-white"
              >
                🧬 3D structure
              </button>
            ) : null}
            <button
              onClick={() => setIsolate(isolate ? null : selectedNode.id)}
              className="rounded-full border border-white/10 px-3 py-2 text-[11px] font-semibold text-white"
            >
              {isolate ? "Unfocus" : "Focus"}
            </button>
          </div>
          <div className="mt-3 max-h-40 space-y-1 overflow-auto">
            {selectedEdges.slice(0, 6).map((edge) => (
              <div key={edge.id} className="rounded-lg bg-black/30 p-2 text-[10px]">
                <p className="text-slate-300">
                  <strong>{edge.source}</strong> {edge.relation} <strong>{edge.target}</strong>
                </p>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ControlSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-5 border-b border-white/10 pb-5 last:border-0">
      <h2 className="mb-3 text-[10px] font-semibold uppercase tracking-[0.15em] text-slate-500">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  suffix = "",
  onChange,
  compact = false,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  suffix?: string;
  onChange: (value: number) => void;
  compact?: boolean;
}) {
  return (
    <label className={`block ${compact ? "mb-1" : "mb-3"}`}>
      <span className="mb-1 flex justify-between gap-2 text-[10px] text-slate-400">
        <span>{label}</span>
        <span className="font-mono text-cyan-300">
          {value.toFixed(step < 0.05 ? 2 : 1)}{suffix}
        </span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-1.5 w-full cursor-pointer accent-cyan-500"
      />
    </label>
  );
}

function CompareCard({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-2 text-center">
      <p className="text-[9px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-lg font-black tabular-nums" style={{ color }}>
        {Math.round(value * 100)}%
      </p>
      <p className="text-[8px] text-slate-600">burden</p>
    </div>
  );
}

function ActivityChart({ history, tracked }: { history: ActivityPoint[]; tracked: string[] }) {
  const width = 300;
  const height = 145;
  const colors = ["#38bdf8", "#f472b6", "#34d399", "#fbbf24", "#a78bfa", "#fb7185"];
  const points = history.slice(-100);
  const pathFor = (id: string) => {
    if (points.length < 2) return "";
    return points
      .map((p, i) => {
        const x = (i / (points.length - 1)) * width;
        const y = height - (p.values[id] ?? 0) * height;
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  };

  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-36 w-full overflow-visible">
        {[0, 0.25, 0.5, 0.75, 1].map((v) => (
          <g key={v}>
            <line x1="0" y1={height - v * height} x2={width} y2={height - v * height} stroke="#ffffff10" />
            <text x="2" y={height - v * height - 2} fontSize="7" fill="#64748b">
              {Math.round(v * 100)}
            </text>
          </g>
        ))}
        {tracked.map((id, i) => (
          <path
            key={id}
            d={pathFor(id)}
            fill="none"
            stroke={colors[i % colors.length]}
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        ))}
      </svg>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
        {tracked.map((id, i) => (
          <span key={id} className="flex max-w-[135px] items-center gap-1 text-[9px] text-slate-400">
            <i className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: colors[i % colors.length] }} />
            <span className="truncate">{id}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

function EvidenceLegend() {
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {(["measured", "curated", "inferred", "hypothesis"] as EvidenceLevel[]).map((level) => (
        <div key={level} className="flex items-center gap-1.5 rounded-lg bg-white/[0.03] px-2 py-1.5">
          <EvidenceBadge level={level} />
        </div>
      ))}
    </div>
  );
}

function EvidenceBadge({ level }: { level: EvidenceLevel }) {
  const styles: Record<EvidenceLevel, string> = {
    measured: "bg-emerald-400/15 text-emerald-300",
    curated: "bg-cyan-400/15 text-cyan-300",
    inferred: "bg-violet-400/15 text-violet-300",
    hypothesis: "bg-amber-400/15 text-amber-300",
  };
  return (
    <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide ${styles[level]}`}>
      {level}
    </span>
  );
}

function activityColor(value: number): string {
  if (value > 0.75) return "#ff453a";
  if (value > 0.45) return "#ff9f0a";
  if (value > 0.2) return "#38bdf8";
  return "#64748b";
}

function burdenColor(value: number): string {
  if (value > 0.65) return "#ff453a";
  if (value > 0.35) return "#ff9f0a";
  return "#30d158";
}
