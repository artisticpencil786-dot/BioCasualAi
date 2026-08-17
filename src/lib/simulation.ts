import type { CausalGraph, GraphEdge, GraphNode } from "./graph";
import { INHIBITORY_RELATIONS } from "./types";

export type SimulationMode = "boolean" | "ode" | "probabilistic";
export type Scenario = "healthy" | "disease" | "drug" | "combination";
export type Compartment =
  | "extracellular"
  | "membrane"
  | "cytoplasm"
  | "nucleus"
  | "mitochondria"
  | "lysosome";

export type DynamicNode = GraphNode & {
  activity: number;
  baseline: number;
  compartment: Compartment;
  isDriver: boolean;
  isDrug: boolean;
  isPhenotype: boolean;
};

export type SimulationState = {
  time: number;
  nodes: Record<string, DynamicNode>;
  uncertainty: number;
  phenotypeBurden: number;
};

export type Intervention = {
  drug: string;
  /** Predicted downstream endpoint; used when the drug is not an explicit graph node. */
  target?: string;
  dose: number;
  enabled: boolean;
};

export type SimulationParameters = {
  mode: SimulationMode;
  scenario: Scenario;
  mutationStrength: number;
  expressionScale: number;
  interventions: Intervention[];
  dt: number;
  decay: number;
};

export type ActivityPoint = {
  time: number;
  burden: number;
  uncertainty: number;
  values: Record<string, number>;
};

const clamp = (n: number) => Math.max(0, Math.min(1, n));

export function signedEdge(edge: GraphEdge): number {
  if (INHIBITORY_RELATIONS.has(edge.relation)) return -1;
  if (edge.relation === "associated_with") return 0.2;
  return 1;
}

export function inferCompartment(node: GraphNode): Compartment {
  const n = node.id.toLowerCase();
  if (/receptor|membrane|channel|cftr|acvr|egfr|integrin|transport/.test(n)) return "membrane";
  if (/transcription|nuclear|smad|stat|fox|p53|tp53|dna|rna|gene/.test(n) || node.type === "Gene") return "nucleus";
  if (/mitochond|oxidative|atp|respiratory chain|electron transport/.test(n)) return "mitochondria";
  if (/lysosom|npc|gba|glucosyl|autophag/.test(n)) return "lysosome";
  if (/cytokine|ligand|growth factor|activin|bmp|interleukin|tnf/.test(n)) return "extracellular";
  return "cytoplasm";
}

export function chooseDrivers(graph: CausalGraph): string[] {
  const preferred = graph.nodes
    .filter((n) => ["Gene", "Protein"].includes(n.type) && n.outDegree > 0)
    .sort((a, b) => b.outDegree - a.outDegree || b.degree - a.degree);
  return preferred.slice(0, Math.max(1, Math.min(3, preferred.length))).map((n) => n.id);
}

export function createInitialState(
  graph: CausalGraph,
  parameters: SimulationParameters,
): SimulationState {
  const drivers = new Set(chooseDrivers(graph));
  const nodes: Record<string, DynamicNode> = {};

  for (const node of graph.nodes) {
    const isDriver = drivers.has(node.id);
    const isDrug = node.type === "Drug";
    const isPhenotype = ["Phenotype", "Disease"].includes(node.type);
    const baseline = isDrug ? 0 : isPhenotype ? 0.05 : 0.18 + node.centrality * 0.12;
    const diseaseBoost =
      parameters.scenario === "healthy" ? 0 : isDriver ? 0.35 * parameters.mutationStrength : 0;
    nodes[node.id] = {
      ...node,
      baseline,
      activity: clamp((baseline + diseaseBoost) * parameters.expressionScale),
      compartment: inferCompartment(node),
      isDriver,
      isDrug,
      isPhenotype,
    };
  }

  applyInterventions(nodes, parameters.interventions);
  return summarizeState({ time: 0, nodes, uncertainty: 0, phenotypeBurden: 0 }, graph);
}

function applyInterventions(
  nodes: Record<string, DynamicNode>,
  interventions: Intervention[],
) {
  for (const intervention of interventions) {
    if (!intervention.enabled) continue;
    const target = nodes[intervention.drug];
    if (target) target.activity = clamp(intervention.dose);
  }
}

/**
 * Advance one simulation step.
 *
 * ODE mode uses a saturating first-order activation model:
 *   dx_i/dt = baseline_i + Σ(sign * confidence * x_j * (1-x_i)) - decay*x_i
 * Boolean mode thresholds the same causal input. Probabilistic mode additionally
 * discounts each edge by its literature confidence and propagates uncertainty.
 * These are inferred systems-biology parameters, not experimentally measured rates.
 */
export function stepSimulation(
  state: SimulationState,
  graph: CausalGraph,
  parameters: SimulationParameters,
): SimulationState {
  const next: Record<string, DynamicNode> = {};
  const incoming = new Map<string, GraphEdge[]>();
  for (const edge of graph.edges) {
    const list = incoming.get(edge.target) ?? [];
    list.push(edge);
    incoming.set(edge.target, list);
  }

  for (const node of Object.values(state.nodes)) {
    let excitation = 0;
    let confidenceMass = 0;
    for (const edge of incoming.get(node.id) ?? []) {
      const source = state.nodes[edge.source];
      if (!source) continue;
      const confidence = parameters.mode === "probabilistic" ? edge.confidence : 1;
      excitation += signedEdge(edge) * confidence * source.activity;
      confidenceMass += 1 - edge.confidence;
    }

    let activity: number;
    const driverBoost =
      parameters.scenario !== "healthy" && node.isDriver
        ? 0.22 * parameters.mutationStrength
        : 0;

    if (parameters.mode === "boolean") {
      const signal = node.baseline + driverBoost + excitation;
      activity = signal >= 0.5 ? 1 : signal <= 0.15 ? 0 : node.activity;
    } else {
      const positive = Math.max(0, excitation) * (1 - node.activity);
      const negative = Math.max(0, -excitation) * node.activity;
      const derivative =
        node.baseline * 0.2 +
        driverBoost +
        positive -
        negative -
        parameters.decay * node.activity;
      activity = clamp(node.activity + parameters.dt * derivative);
    }

    next[node.id] = {
      ...node,
      activity: clamp(activity * parameters.expressionScale),
    };

    if (confidenceMass > 0) {
      next[node.id].activity = clamp(next[node.id].activity);
    }
  }

  applyInterventions(next, parameters.interventions);

  // A treatment modulates its predicted endpoint using a saturating dose-response.
  for (const intervention of parameters.interventions) {
    if (!intervention.enabled) continue;
    const doseResponse = intervention.dose / (0.35 + intervention.dose);

    // A graph-derived repurposing hypothesis has an intended therapeutic endpoint.
    // Model it as uncertain suppression (65% efficacy ceiling), regardless of whether
    // the seed happens to also be a graph hub; this prevents an activating hub from
    // being mistaken for an agonist drug.
    if (intervention.target && next[intervention.target]) {
      next[intervention.target].activity = clamp(
        next[intervention.target].activity * (1 - doseResponse * 0.65),
      );
      continue;
    }

    // Explicit Drug nodes without a hypothesis endpoint retain their signed biology.
    const directEdges = graph.edges.filter((e) => e.source === intervention.drug);
    for (const edge of directEdges) {
      const target = next[edge.target];
      if (!target) continue;
      if (INHIBITORY_RELATIONS.has(edge.relation) || edge.relation === "alleviates") {
        target.activity = clamp(target.activity * (1 - doseResponse * edge.confidence));
      } else {
        target.activity = clamp(target.activity + doseResponse * edge.confidence * 0.35);
      }
    }
  }

  const uncertainty =
    graph.edges.length === 0
      ? 1
      : graph.edges.reduce((sum, e) => sum + (1 - e.confidence), 0) / graph.edges.length;

  return summarizeState(
    {
      time: state.time + parameters.dt,
      nodes: next,
      uncertainty,
      phenotypeBurden: 0,
    },
    graph,
  );
}

function summarizeState(state: SimulationState, graph: CausalGraph): SimulationState {
  const phenotypes = Object.values(state.nodes).filter((n) => n.isPhenotype);
  const pathways = Object.values(state.nodes).filter((n) => n.type === "Pathway");
  const targets = phenotypes.length > 0 ? phenotypes : pathways;
  const burden =
    targets.length > 0
      ? targets.reduce((sum, n) => sum + n.activity, 0) / targets.length
      : graph.nodes.length > 0
        ? Object.values(state.nodes).reduce((sum, n) => sum + n.activity, 0) /
          graph.nodes.length
        : 0;
  return { ...state, phenotypeBurden: clamp(burden) };
}

export function recordPoint(
  state: SimulationState,
  tracked: string[],
): ActivityPoint {
  return {
    time: state.time,
    burden: state.phenotypeBurden,
    uncertainty: state.uncertainty,
    values: Object.fromEntries(
      tracked.map((id) => [id, state.nodes[id]?.activity ?? 0]),
    ),
  };
}

export function topTrackedNodes(graph: CausalGraph, max = 5): string[] {
  const endpoints = graph.nodes
    .filter((n) => ["Phenotype", "Disease", "Pathway"].includes(n.type))
    .sort((a, b) => b.degree - a.degree);
  const drivers = graph.nodes
    .filter((n) => ["Gene", "Protein"].includes(n.type))
    .sort((a, b) => b.outDegree - a.outDegree);
  return [...new Set([...drivers, ...endpoints].map((n) => n.id))].slice(0, max);
}

export const COMPARTMENT_LABELS: Record<Compartment, string> = {
  extracellular: "Extracellular space",
  membrane: "Cell membrane",
  cytoplasm: "Cytoplasm",
  nucleus: "Nucleus",
  mitochondria: "Mitochondria",
  lysosome: "Lysosome",
};
