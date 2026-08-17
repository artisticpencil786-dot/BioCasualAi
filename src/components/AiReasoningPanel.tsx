"use client";

import { useCallback, useState } from "react";
import type { AiReasoning, SimulationSnapshot } from "@/lib/aiReasoner";

export default function AiReasoningPanel({
  snapshot,
  disabled,
}: {
  snapshot: () => SimulationSnapshot;
  disabled?: boolean;
}) {
  const [reasoning, setReasoning] = useState<AiReasoning | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastAt, setLastAt] = useState<Date | null>(null);

  const runAnalysis = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const snap = snapshot();
      const res = await fetch("/api/reason", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(snap),
      });
      const json = (await res.json()) as { reasoning?: AiReasoning; error?: string };
      if (!res.ok || !json.reasoning) throw new Error(json.error ?? "reasoning failed");
      setReasoning(json.reasoning);
      setLastAt(new Date());
    } catch (err) {
      setError(err instanceof Error ? err.message : "reasoning failed");
    } finally {
      setLoading(false);
    }
  }, [snapshot]);

  return (
    <div className="rounded-2xl border border-cyan-400/30 bg-cyan-400/[0.06] p-4">
      <div className="mb-2 flex items-center justify-between">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-cyan-300">
            Featherless AI reasoning
          </p>
          <p className="text-[10px] text-slate-500">
            Aggregates pathway state + vitals + PK/PD + literature evidence.
          </p>
        </div>
        <button
          onClick={runAnalysis}
          disabled={disabled || loading}
          className="rounded-full bg-gradient-to-r from-cyan-500 to-violet-500 px-3.5 py-1.5 text-[11px] font-bold text-white disabled:opacity-40"
        >
          {loading ? "Analysing…" : reasoning ? "Re-analyse" : "Analyse now"}
        </button>
      </div>

      {error ? (
        <div className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-[11px] text-rose-200">
          {error}
        </div>
      ) : null}

      {reasoning ? (
        <div className="space-y-3">
          <p className="text-xs leading-relaxed text-white">{reasoning.summary}</p>

          {reasoning.clinicalInterpretation ? (
            <div className="rounded-xl bg-black/30 p-3">
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Clinical interpretation
              </p>
              <p className="text-[11px] leading-relaxed text-slate-300">{reasoning.clinicalInterpretation}</p>
            </div>
          ) : null}

          {reasoning.drugVerdict.length > 0 ? (
            <div>
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Drug verdict
              </p>
              <div className="space-y-1.5">
                {reasoning.drugVerdict.map((d, i) => (
                  <div key={`${d.name}-${i}`} className="rounded-xl bg-black/30 p-2.5 text-[11px]">
                    <div className="flex justify-between gap-2">
                      <strong className="truncate text-amber-300">{d.name}</strong>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[9px] font-bold uppercase ${
                          d.verdict.includes("promising")
                            ? "bg-emerald-400/20 text-emerald-300"
                            : d.verdict.includes("no")
                              ? "bg-rose-400/20 text-rose-300"
                              : "bg-amber-400/20 text-amber-200"
                        }`}
                      >
                        {d.verdict}
                      </span>
                    </div>
                    <p className="mt-1 text-slate-400">{d.rationale}</p>
                    <p className="mt-1 text-[9px] text-slate-500">
                      model confidence · {Math.round(d.confidence * 100)}%
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {reasoning.redFlags.length > 0 ? (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3">
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-rose-300">
                Red flags
              </p>
              <ul className="space-y-1 text-[11px] text-rose-200">
                {reasoning.redFlags.map((flag, i) => (
                  <li key={i} className="flex gap-1.5">
                    <span>⚠</span>
                    <span>{flag}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {reasoning.nextExperiment ? (
            <div className="rounded-xl bg-violet-400/10 p-3">
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-violet-300">
                Suggested next experiment
              </p>
              <p className="text-[11px] text-slate-200">{reasoning.nextExperiment}</p>
            </div>
          ) : null}

          {reasoning.citations.length > 0 ? (
            <div>
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Cited PMIDs (from run only)
              </p>
              <div className="space-y-1">
                {reasoning.citations.map((c, i) => (
                  <a
                    key={`${c.pmid}-${i}`}
                    href={`https://pubmed.ncbi.nlm.nih.gov/${c.pmid}/`}
                    target="_blank"
                    rel="noreferrer"
                    className="block rounded-lg bg-black/30 p-2 text-[10px] hover:bg-black/50"
                  >
                    <span className="font-mono text-cyan-300">PMID {c.pmid}</span>
                    <span className="ml-1 text-slate-400">— {c.note}</span>
                  </a>
                ))}
              </div>
            </div>
          ) : null}

          {lastAt ? (
            <p className="text-[9px] text-slate-500">
              Last analysed at {lastAt.toLocaleTimeString()}. Re-run after changing scenario / dose.
            </p>
          ) : null}
        </div>
      ) : (
        <p className="text-[11px] text-slate-500">
          Click <strong className="text-cyan-300">Analyse now</strong> to have the reasoning model
          read the current simulation and grade whether the therapy is likely to work, cite the
          exact PMIDs supporting each claim, and suggest the next experiment.
        </p>
      )}
    </div>
  );
}
