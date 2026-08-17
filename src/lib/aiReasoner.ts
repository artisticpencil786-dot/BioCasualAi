import { extractJson, featherlessChat } from "./featherless";
import type { PhysiologyState, SystemBurden } from "./physiology";

export type SimulationSnapshot = {
  disease: string;
  scenario: "healthy" | "disease" | "treated";
  time: number;
  burden: SystemBurden;
  vitals: {
    hr: number;
    map: number;
    systolic: number;
    diastolic: number;
    spo2: number;
    paCO2: number;
    gfr: number;
    cardiacOutput: number;
    hemoglobin: number;
    acuity: number;
  };
  organFunction: Record<string, number>;
  drugs: {
    name: string;
    endpoint: string;
    plasmaMgL: number;
    effectPct: number;
    doseMg: number;
    ec50MgL: number;
  }[];
  topPhenotypes: { id: string; activity: number }[];
  topEdges: { source: string; relation: string; target: string; confidence: number; pmid?: string | null }[];
};

export type AiReasoning = {
  summary: string;
  clinicalInterpretation: string;
  drugVerdict: { name: string; verdict: string; rationale: string; confidence: number }[];
  redFlags: string[];
  nextExperiment: string;
  citations: { pmid: string; note: string }[];
};

const SYSTEM_PROMPT = `You are a translational clinical scientist reading a live disease
simulation. You reason step by step, then output ONLY strict JSON. Never invent
PubMed IDs — reuse only those provided. Every claim must be grounded in either
the simulated numbers or the evidence you were given. If a metric is normal, say
so; do not manufacture pathology. Be precise and terse.`;

function buildPrompt(snap: SimulationSnapshot): string {
  const burdenLines = Object.entries(snap.burden)
    .filter(([, v]) => (v ?? 0) > 0.05)
    .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
    .map(([k, v]) => `- ${k}: ${Math.round((v ?? 0) * 100)}%`)
    .join("\n") || "- (all systems within simulated normal)";
  const organLines = Object.entries(snap.organFunction)
    .map(([k, v]) => `- ${k}: ${Math.round(v * 100)}% function`)
    .join("\n");
  const drugLines = snap.drugs.length
    ? snap.drugs
        .map(
          (d) =>
            `- ${d.name} → ${d.endpoint} | plasma ${d.plasmaMgL.toFixed(2)} mg/L (EC50 ${d.ec50MgL}), effect ${Math.round(
              d.effectPct * 100,
            )}%`,
        )
        .join("\n")
    : "- (no drugs administered)";
  const phenoLines = snap.topPhenotypes
    .slice(0, 6)
    .map((p) => `- ${p.id} · activity ${Math.round(p.activity * 100)}%`)
    .join("\n");
  const evidenceLines = snap.topEdges
    .slice(0, 8)
    .map(
      (e) =>
        `- ${e.source} —[${e.relation}, conf ${e.confidence.toFixed(2)}]→ ${e.target}${e.pmid ? ` (PMID ${e.pmid})` : ""}`,
    )
    .join("\n");

  return `Disease under simulation: ${snap.disease}
Scenario: ${snap.scenario}
Simulation time: ${snap.time.toFixed(1)} h

Vitals now:
- HR ${snap.vitals.hr.toFixed(0)} bpm
- BP ${snap.vitals.systolic.toFixed(0)}/${snap.vitals.diastolic.toFixed(0)} (MAP ${snap.vitals.map.toFixed(0)})
- SpO2 ${snap.vitals.spo2.toFixed(0)}% · PaCO2 ${snap.vitals.paCO2.toFixed(0)} mmHg
- Cardiac output ${snap.vitals.cardiacOutput.toFixed(1)} L/min
- GFR ${snap.vitals.gfr.toFixed(0)} mL/min · Hb ${snap.vitals.hemoglobin.toFixed(1)} g/dL
- Composite acuity ${Math.round(snap.vitals.acuity * 100)}%

Per-system burden from the causal graph:
${burdenLines}

Organ function after physiology integration:
${organLines}

Current pharmacology (2-compartment PK, Hill/Emax PD):
${drugLines}

Most active phenotype/pathway nodes:
${phenoLines}

Highest-confidence literature edges available (only these PMIDs can be cited):
${evidenceLines}

Return this JSON schema and nothing else:
{
 "summary": "one sentence, plain English",
 "clinicalInterpretation": "3-5 sentence physiology interpretation of the vitals, tying them to the pathway state",
 "drugVerdict": [
   { "name": "drug", "verdict": "promising|weak|no benefit|not modelled", "rationale": "why", "confidence": 0.0 }
 ],
 "redFlags": ["short warning strings if any vital is abnormal"],
 "nextExperiment": "one concrete wet-lab / clinical follow-up",
 "citations": [{"pmid":"...","note":"why cited"}]
}`;
}

export async function reasonAboutSimulation(snap: SimulationSnapshot): Promise<AiReasoning> {
  // Prefer a fast non-reasoning instruct model for structured JSON;
  // the configured reasoning model burns most of the token budget on trace.
  const raw = await featherlessChat(
    [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: buildPrompt(snap) },
    ],
    { temperature: 0.15, maxTokens: 2200, model: "Qwen/Qwen2.5-7B-Instruct" },
  );

  const parsed = extractJson(raw) as Partial<AiReasoning>;
  return {
    summary: parsed.summary?.slice(0, 400) ?? "",
    clinicalInterpretation: parsed.clinicalInterpretation?.slice(0, 1200) ?? "",
    drugVerdict: Array.isArray(parsed.drugVerdict)
      ? parsed.drugVerdict.slice(0, 4).map((d) => ({
          name: String(d?.name ?? "").slice(0, 60),
          verdict: String(d?.verdict ?? "not modelled").slice(0, 40),
          rationale: String(d?.rationale ?? "").slice(0, 320),
          confidence: Math.max(0, Math.min(1, Number(d?.confidence ?? 0.5))),
        }))
      : [],
    redFlags: Array.isArray(parsed.redFlags)
      ? parsed.redFlags.slice(0, 6).map((s) => String(s).slice(0, 160))
      : [],
    nextExperiment: parsed.nextExperiment?.slice(0, 400) ?? "",
    citations: Array.isArray(parsed.citations)
      ? parsed.citations.slice(0, 8).map((c) => ({
          pmid: String(c?.pmid ?? "").slice(0, 20),
          note: String(c?.note ?? "").slice(0, 160),
        }))
      : [],
  };
}
