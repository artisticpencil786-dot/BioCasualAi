"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { RunDetail } from "@/lib/runs";
import {
  createInitialState,
  stepSimulation,
  type Intervention,
  type SimulationParameters,
  type SimulationState,
} from "@/lib/simulation";
import AiReasoningPanel from "@/components/AiReasoningPanel";
import IllustratedBiologyCanvas from "@/components/IllustratedBiologyCanvas";
import { computeBodyImpact, type BodyRegion, regionFor } from "@/components/HumanImpactMap";
import type { SimulationSnapshot } from "@/lib/aiReasoner";
import {
  burdenFromPathway,
  createPhysiologyState,
  MODEL_CITATIONS,
  pharmacologyForCandidate,
  stepPhysiology,
  VITAL_RANGES,
  type DrugPharmacology,
  type OrganSystem,
  type PhysiologyState,
  type Vitals,
} from "@/lib/physiology";

type RegistryModel = {
  id: string;
  title: string;
  source: string;
  url: string;
  description?: string | null;
};

const REGION_TO_SYSTEM: Partial<Record<BodyRegion, OrganSystem>> = {
  heart: "cardiovascular",
  lungs: "respiratory",
  kidneys: "renal",
  liver: "hepatic",
  brain: "neurological",
  muscles: "musculoskeletal",
  skeleton: "musculoskeletal",
  joints: "musculoskeletal",
};

/**
 * Fullscreen multi-organ human simulation.
 *
 * This is intentionally a systems-level anatomical model, not a full imported
 * surgical atlas or molecular dynamics. It is built from compartmental Three.js
 * meshes so it can run in-browser, while exposing the right extension point for
 * BodyParts3D / Z-Anatomy / AnatomyTOOL GLTF assets later.
 */

type Layer = "skin" | "muscles" | "bones" | "organs" | "vessels" | "nerves";
type Scenario = "healthy" | "disease" | "treated";

type OrganHandle = {
  region: BodyRegion;
  mesh: THREE.Object3D;
  baseColor: THREE.Color;
  label?: THREE.Sprite;
};

type BodyHandles = {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  organs: OrganHandle[];
  layers: Record<Layer, THREE.Group>;
  vessels: THREE.Curve<THREE.Vector3>[];
  particles: THREE.Mesh[];
  raycaster: THREE.Raycaster;
  pointer: THREE.Vector2;
  raf: number;
};

const LAYER_LABELS: Record<Layer, string> = {
  skin: "Skin / tissue envelope",
  muscles: "Muscle groups",
  bones: "Skeleton",
  organs: "Organs",
  vessels: "Vasculature",
  nerves: "Nervous system",
};

const REGION_NAMES: Record<BodyRegion, string> = {
  brain: "Brain / CNS",
  eyes: "Eyes",
  lungs: "Lungs",
  heart: "Heart",
  liver: "Liver / spleen",
  kidneys: "Kidneys",
  skeleton: "Skeleton",
  joints: "Joints",
  muscles: "Muscles",
  skin: "Skin",
};

function burdenColor(score: number): string {
  if (score > 0.72) return "#ff453a";
  if (score > 0.42) return "#ff9f0a";
  if (score > 0.18) return "#ffd60a";
  return "#30d158";
}

function defaultParams(detail: RunDetail, scenario: Scenario): SimulationParameters {
  const interventions: Intervention[] = detail.hypotheses.slice(0, 2).map((h, i) => ({
    drug: h.drug,
    target: h.endpoint,
    dose: i === 0 ? 0.7 : 0.45,
    enabled: scenario === "treated",
  }));
  return {
    mode: "ode",
    scenario: scenario === "healthy" ? "healthy" : scenario === "treated" ? "drug" : "disease",
    mutationStrength: scenario === "healthy" ? 0 : 1,
    expressionScale: 1,
    interventions,
    dt: 0.035,
    decay: 0.34,
  };
}

function steady(detail: RunDetail, params: SimulationParameters, n = 220): SimulationState {
  let s = createInitialState(detail.graph, params);
  for (let i = 0; i < n; i += 1) s = stepSimulation(s, detail.graph, params);
  return s;
}

function makeLabel(text: string): THREE.Sprite {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  canvas.width = 260;
  canvas.height = 56;
  ctx.fillStyle = "rgba(0,0,0,0.62)";
  ctx.roundRect(0, 0, 260, 56, 15);
  ctx.fill();
  ctx.fillStyle = "#e2e8f0";
  ctx.font = "700 24px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text.length > 18 ? `${text.slice(0, 17)}…` : text, 130, 29);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sprite.scale.set(1.8, 0.39, 1);
  sprite.renderOrder = 20;
  return sprite;
}

function mat(color: number | string, opacity = 1, emissive = 0): THREE.MeshStandardMaterial {
  const c = new THREE.Color(color);
  return new THREE.MeshStandardMaterial({
    color: c,
    emissive: c,
    emissiveIntensity: emissive,
    transparent: opacity < 1,
    opacity,
    roughness: 0.48,
    metalness: 0.05,
    depthWrite: opacity > 0.35,
  });
}

function capsule(
  radius: number,
  length: number,
  material: THREE.Material,
  position: [number, number, number],
  rotation: [number, number, number] = [0, 0, 0],
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 12, 24), material);
  mesh.position.set(...position);
  mesh.rotation.set(...rotation);
  return mesh;
}

function sphere(
  radius: number,
  material: THREE.Material,
  position: [number, number, number],
  scale: [number, number, number] = [1, 1, 1],
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 20), material);
  mesh.position.set(...position);
  mesh.scale.set(...scale);
  return mesh;
}

function cylinder(
  r1: number,
  r2: number,
  h: number,
  material: THREE.Material,
  position: [number, number, number],
  rotation: [number, number, number] = [0, 0, 0],
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, 18), material);
  mesh.position.set(...position);
  mesh.rotation.set(...rotation);
  return mesh;
}

function addPair(group: THREE.Group, left: THREE.Object3D, right: THREE.Object3D) {
  group.add(left);
  group.add(right);
}

function regionFromObject(name: string): BodyRegion | null {
  const key = name.split(":")[1] as BodyRegion | undefined;
  return key && key in REGION_NAMES ? key : null;
}

export default function HumanBodySimulationLab({
  detail,
  patientHighlights = [],
  onClose,
}: {
  detail: RunDetail;
  patientHighlights?: string[];
  onClose: () => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const handlesRef = useRef<BodyHandles | null>(null);
  const scenarioRef = useRef<Scenario>("disease");
  const stateRef = useRef<SimulationState | null>(null);
  const paramsRef = useRef<SimulationParameters>(defaultParams(detail, "disease"));
  const layerRef = useRef<Record<Layer, boolean>>({
    skin: true,
    muscles: true,
    bones: true,
    organs: true,
    vessels: true,
    nerves: true,
  });
  const injectionRef = useRef(false);
  const doseRef = useRef(0.7);

  const [scenario, setScenario] = useState<Scenario>("disease");
  const [state, setState] = useState(() => createInitialState(detail.graph, defaultParams(detail, "disease")));
  const [layers, setLayers] = useState(layerRef.current);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [dose, setDose] = useState(0.7);
  const [selectedRegion, setSelectedRegion] = useState<BodyRegion | null>(null);
  const [showLimit, setShowLimit] = useState(true);
  const [timeline, setTimeline] = useState(0);
  const [viewMode, setViewMode] = useState<"body" | "illustrated">("illustrated");
  const [mobilePanel, setMobilePanel] = useState<"none" | "controls" | "regions" | "ai">("none");
  const [physiology, setPhysiology] = useState<PhysiologyState>(() => createPhysiologyState());
  const [vitalHistory, setVitalHistory] = useState<
    { t: number; spo2: number; map: number; hr: number; conc: number }[]
  >([]);
  const [registry, setRegistry] = useState<RegistryModel[]>([]);
  const [registrySources, setRegistrySources] = useState<string[]>([]);
  const physRef = useRef<PhysiologyState>(createPhysiologyState());
  const organFunctionRef = useRef(physRef.current.organFunction);

  // Pharmacology for the top literature-derived candidates.
  const pharmacology = useMemo<DrugPharmacology[]>(
    () =>
      detail.hypotheses
        .slice(0, 2)
        .map((h) => pharmacologyForCandidate(h.drug, h.endpoint, dose, h.score)),
    [detail.hypotheses, dose],
  );

  const buildSnapshot = useCallback((): SimulationSnapshot => {
    const burden = burdenFromPathway(
      Object.values(state.nodes).map((n) => ({ id: n.id, type: n.type, activity: n.activity })),
    );
    const topPhenotypes = Object.values(state.nodes)
      .filter((n) => ["Phenotype", "Disease", "Pathway"].includes(n.type))
      .sort((a, b) => b.activity - a.activity)
      .slice(0, 8)
      .map((n) => ({ id: n.id, activity: n.activity }));
    const topEdges = [...detail.triples]
      .sort((a, b) => b.confidence - a.confidence)
      .slice(0, 10)
      .map((t) => ({
        source: t.source,
        relation: t.relation,
        target: t.target,
        confidence: t.confidence,
        pmid: t.pmid ?? null,
      }));
    return {
      disease: detail.run.query,
      scenario,
      time: physiology.time,
      burden,
      vitals: {
        hr: physiology.vitals.heartRate,
        map: physiology.vitals.meanArterialPressure,
        systolic: physiology.vitals.systolic,
        diastolic: physiology.vitals.diastolic,
        spo2: physiology.vitals.spo2,
        paCO2: physiology.vitals.paCO2,
        gfr: physiology.vitals.gfr,
        cardiacOutput: physiology.vitals.cardiacOutput,
        hemoglobin: physiology.vitals.hemoglobin,
        acuity: physiology.acuity,
      },
      organFunction: physiology.organFunction,
      drugs: pharmacology.map((d) => ({
        name: d.name,
        endpoint: d.endpoint ?? "",
        plasmaMgL: physiology.drugPlasma[d.name] ?? 0,
        effectPct: physiology.drugEffect[d.name] ?? 0,
        doseMg: d.doseMg,
        ec50MgL: d.ec50,
      })),
      topPhenotypes,
      topEdges,
    };
  }, [detail, physiology, scenario, state, pharmacology]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/models")
      .then((r) => r.json())
      .then((j) => {
        if (cancelled) return;
        setRegistry(j.models ?? []);
        setRegistrySources(j.sources ?? []);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const diseaseRegions = useMemo(() => {
    const set = new Set<BodyRegion>();
    for (const n of Object.values(state.nodes)) {
      if (n.isPhenotype || n.type === "Pathway") regionFor(n.id).forEach((r) => set.add(r));
    }
    for (const h of patientHighlights) regionFor(h).forEach((r) => set.add(r));
    return [...set];
  }, [state.nodes, patientHighlights]);

  const comparison = useMemo(() => {
    return {
      healthy: steady(detail, defaultParams(detail, "healthy")),
      disease: steady(detail, defaultParams(detail, "disease")),
      treated: steady(detail, {
        ...defaultParams(detail, "treated"),
        interventions: defaultParams(detail, "treated").interventions.map((i) => ({ ...i, dose })),
      }),
    };
  }, [detail, dose]);

  const drugEvidence = useMemo(() => {
    return detail.hypotheses.slice(0, 2).map((h) => {
      const treated = comparison.treated.phenotypeBurden;
      const disease = comparison.disease.phenotypeBurden;
      const improvement = disease > 0 ? Math.max(0, (disease - treated) / disease) : 0;
      const supporting = detail.triples.filter((t) => h.chain.includes(t.source) || h.chain.includes(t.target));
      const meanEvidence = supporting.length
        ? supporting.reduce((s, t) => s + t.confidence, 0) / supporting.length
        : h.score;
      return {
        drug: h.drug,
        endpoint: h.endpoint,
        chain: h.chain,
        score: h.score,
        evidence: meanEvidence,
        improvement,
        verdict:
          improvement > 0.25 && meanEvidence > 0.65
            ? "promising hypothesis"
            : improvement > 0.1
              ? "weak / uncertain benefit"
              : "no simulated benefit",
      };
    });
  }, [comparison, detail.hypotheses, detail.triples]);

  const applyScenario = useCallback(
    (next: Scenario) => {
      scenarioRef.current = next;
      const params = defaultParams(detail, next);
      params.interventions = params.interventions.map((i) => ({ ...i, dose }));
      paramsRef.current = params;
      const fresh = createInitialState(detail.graph, params);
      setScenario(next);
      setState(fresh);
      stateRef.current = fresh;
      setTimeline(0);
      const freshPhys = createPhysiologyState();
      physRef.current = freshPhys;
      organFunctionRef.current = freshPhys.organFunction;
      setPhysiology(freshPhys);
      setVitalHistory([]);
      injectionRef.current = next === "treated";
    },
    [detail, dose],
  );

  useEffect(() => {
    doseRef.current = dose;
    paramsRef.current = {
      ...paramsRef.current,
      interventions: paramsRef.current.interventions.map((i) => ({ ...i, dose })),
    };
  }, [dose]);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    layerRef.current = layers;
    const handles = handlesRef.current;
    if (handles) {
      for (const key of Object.keys(handles.layers) as Layer[]) {
        handles.layers[key].visible = layers[key];
      }
    }
  }, [layers]);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      let next = stateRef.current ?? createInitialState(detail.graph, paramsRef.current);
      const loops = Math.max(1, Math.round(speed * 2));
      for (let i = 0; i < loops; i += 1) next = stepSimulation(next, detail.graph, paramsRef.current);
      stateRef.current = next;
      setState(next);
      setTimeline((t) => t + loops);

      // ---- couple pathway burden -> whole-body physiology ----
      const burden = burdenFromPathway(
        Object.values(next.nodes).map((n) => ({ id: n.id, type: n.type, activity: n.activity })),
      );
      const treated = scenarioRef.current === "treated";
      let phys = physRef.current;
      const dtHours = 0.05 * loops;
      phys = stepPhysiology(phys, burden, treated ? pharmacology : [], dtHours, treated);
      physRef.current = phys;
      organFunctionRef.current = phys.organFunction;
      setPhysiology(phys);

      const firstDrug = pharmacology[0]?.name;
      setVitalHistory((prev) =>
        [
          ...prev,
          {
            t: phys.time,
            spo2: phys.vitals.spo2,
            map: phys.vitals.meanArterialPressure,
            hr: phys.vitals.heartRate,
            conc: firstDrug ? (phys.drugPlasma[firstDrug] ?? 0) : 0,
          },
        ].slice(-140),
      );
    }, 80);
    return () => window.clearInterval(id);
  }, [detail.graph, playing, speed, pharmacology]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    host.innerHTML = "";

    const width = Math.max(500, host.clientWidth);
    const height = Math.max(500, host.clientHeight);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x050710);
    scene.fog = new THREE.FogExp2(0x050710, 0.012);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 4.5, 22);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    host.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.target.set(0, 0.5, 0);
    controls.minDistance = 8;
    controls.maxDistance = 42;

    scene.add(new THREE.HemisphereLight(0x9cc8ff, 0x160b08, 1.45));
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(6, 12, 10);
    scene.add(key);
    const redFill = new THREE.PointLight(0xff453a, 24, 26);
    redFill.position.set(-6, 3, 8);
    scene.add(redFill);

    const layerGroups: Record<Layer, THREE.Group> = {
      skin: new THREE.Group(),
      muscles: new THREE.Group(),
      bones: new THREE.Group(),
      organs: new THREE.Group(),
      vessels: new THREE.Group(),
      nerves: new THREE.Group(),
    };
    for (const g of Object.values(layerGroups)) scene.add(g);

    const organHandles: OrganHandle[] = [];
    const register = (region: BodyRegion, mesh: THREE.Object3D, color: string) => {
      mesh.name = `region:${region}`;
      mesh.userData.region = region;
      layerGroups.organs.add(mesh);
      const label = makeLabel(REGION_NAMES[region]);
      label.position.copy(mesh.position).add(new THREE.Vector3(0, 0.65, 0));
      label.visible = false;
      layerGroups.organs.add(label);
      organHandles.push({ region, mesh, baseColor: new THREE.Color(color), label });
    };

    // Skin / tissue envelope
    const skinMaterial = mat(0xf3b58b, 0.17, 0.02);
    const trunkSkin = capsule(2.25, 6.3, skinMaterial, [0, 0.4, 0], [0, 0, 0]);
    trunkSkin.scale.set(1.1, 1, 0.55);
    layerGroups.skin.add(trunkSkin);
    layerGroups.skin.add(sphere(1.05, skinMaterial, [0, 5.4, 0], [0.88, 1.08, 0.84]));
    layerGroups.skin.add(capsule(0.48, 3.9, skinMaterial, [-2.25, 1.2, 0], [0, 0, -0.35]));
    layerGroups.skin.add(capsule(0.48, 3.9, skinMaterial, [2.25, 1.2, 0], [0, 0, 0.35]));
    layerGroups.skin.add(capsule(0.55, 5.1, skinMaterial, [-0.85, -4.1, 0], [0, 0, 0.08]));
    layerGroups.skin.add(capsule(0.55, 5.1, skinMaterial, [0.85, -4.1, 0], [0, 0, -0.08]));

    // Muscles
    const muscleM = mat(0xb91c1c, 0.48, 0.04);
    layerGroups.muscles.add(capsule(0.72, 4.5, muscleM, [-0.9, 0.6, 0.08], [0, 0, -0.05]));
    layerGroups.muscles.add(capsule(0.72, 4.5, muscleM, [0.9, 0.6, 0.08], [0, 0, 0.05]));
    layerGroups.muscles.add(capsule(0.34, 4.2, muscleM, [-2.45, 1.0, 0.05], [0, 0, -0.4]));
    layerGroups.muscles.add(capsule(0.34, 4.2, muscleM, [2.45, 1.0, 0.05], [0, 0, 0.4]));
    layerGroups.muscles.add(capsule(0.43, 5.3, muscleM, [-0.84, -4.0, 0.05], [0, 0, 0.08]));
    layerGroups.muscles.add(capsule(0.43, 5.3, muscleM, [0.84, -4.0, 0.05], [0, 0, -0.08]));

    // Bones / skeleton
    const boneM = mat(0xe7dac5, 0.78, 0.02);
    layerGroups.bones.add(capsule(0.18, 6.2, boneM, [0, 0.7, -0.16])); // spine
    layerGroups.bones.add(cylinder(0.08, 0.08, 3.6, boneM, [0, 2.0, -0.2], [0, 0, Math.PI / 2])); // clavicle-ish
    for (let i = 0; i < 9; i += 1) {
      const y = 2.65 - i * 0.33;
      const rib = new THREE.Mesh(
        new THREE.TorusGeometry(1.15 + i * 0.06, 0.025, 8, 80, Math.PI),
        boneM,
      );
      rib.position.set(0, y, -0.18);
      rib.scale.z = 0.36;
      rib.rotation.x = Math.PI / 2;
      layerGroups.bones.add(rib);
    }
    layerGroups.bones.add(sphere(0.92, boneM, [0, 5.45, -0.05], [0.82, 1.05, 0.8]));
    addPair(layerGroups.bones, capsule(0.13, 4.1, boneM, [-2.35, 1.05, -0.05], [0, 0, -0.35]), capsule(0.13, 4.1, boneM, [2.35, 1.05, -0.05], [0, 0, 0.35]));
    addPair(layerGroups.bones, capsule(0.16, 5.3, boneM, [-0.72, -4.1, -0.05], [0, 0, 0.08]), capsule(0.16, 5.3, boneM, [0.72, -4.1, -0.05], [0, 0, -0.08]));

    // Organs
    register("brain", sphere(0.72, mat(0xf472b6, 0.82, 0.08), [0, 5.58, 0.12], [1.08, 0.72, 0.9]), "#f472b6");
    const eyes = new THREE.Group();
    eyes.add(sphere(0.13, mat(0xf8fafc, 0.9, 0.05), [-0.25, 5.58, 0.83]));
    eyes.add(sphere(0.13, mat(0xf8fafc, 0.9, 0.05), [0.25, 5.58, 0.83]));
    eyes.position.set(0, 0, 0);
    register("eyes", eyes, "#f8fafc");
    register("lungs", capsule(0.75, 1.65, mat(0x60a5fa, 0.46, 0.04), [-0.62, 2.0, 0.08], [0.15, 0, 0.08]), "#60a5fa");
    register("lungs", capsule(0.75, 1.65, mat(0x60a5fa, 0.46, 0.04), [0.62, 2.0, 0.08], [0.15, 0, -0.08]), "#60a5fa");
    register("heart", sphere(0.48, mat(0xef4444, 0.82, 0.12), [0.28, 1.72, 0.48], [0.9, 1.18, 0.82]), "#ef4444");
    register("liver", sphere(0.72, mat(0xf97316, 0.72, 0.06), [-0.52, 0.66, 0.28], [1.45, 0.55, 0.72]), "#f97316");
    register("kidneys", sphere(0.36, mat(0xa855f7, 0.76, 0.06), [-0.65, -0.35, 0.2], [0.72, 1.15, 0.55]), "#a855f7");
    register("kidneys", sphere(0.36, mat(0xa855f7, 0.76, 0.06), [0.65, -0.35, 0.2], [0.72, 1.15, 0.55]), "#a855f7");
    register("skeleton", layerGroups.bones, "#e7dac5");
    register("joints", sphere(0.32, mat(0x22d3ee, 0.42, 0.08), [-0.9, -1.35, 0.45], [1, 1, 1]), "#22d3ee");
    register("joints", sphere(0.32, mat(0x22d3ee, 0.42, 0.08), [0.9, -1.35, 0.45], [1, 1, 1]), "#22d3ee");
    register("muscles", layerGroups.muscles, "#dc2626");
    register("skin", layerGroups.skin, "#f3b58b");

    // Vasculature
    const vessels: THREE.Curve<THREE.Vector3>[] = [];
    const vesselM = new THREE.LineBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.55 });
    const makeVessel = (pts: [number, number, number][]) => {
      const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
      vessels.push(curve);
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(80)), vesselM);
      layerGroups.vessels.add(line);
    };
    makeVessel([[-2.7, 1.2, 0.6], [-1.4, 2.0, 0.5], [0.22, 1.72, 0.5], [0, 0.4, 0.45], [-0.4, -2.2, 0.4], [-0.75, -5.8, 0.35]]);
    makeVessel([[2.7, 1.2, 0.6], [1.4, 2.0, 0.5], [0.22, 1.72, 0.5], [0, 0.4, 0.45], [0.4, -2.2, 0.4], [0.75, -5.8, 0.35]]);
    makeVessel([[0.22, 1.72, 0.5], [0, 2.6, 0.45], [0, 4.3, 0.28], [0, 5.6, 0.18]]);
    makeVessel([[0.22, 1.72, 0.5], [-0.58, 0.68, 0.42], [-0.65, -0.35, 0.28]]);
    makeVessel([[0.22, 1.72, 0.5], [0.62, 0.15, 0.42], [0.65, -0.35, 0.28]]);

    // Nervous system
    const nerveM = new THREE.LineBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.45 });
    const nerve = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 5.15, 0.7),
        new THREE.Vector3(0, 3.1, 0.35),
        new THREE.Vector3(0, 0.6, 0.25),
        new THREE.Vector3(0, -2.0, 0.18),
        new THREE.Vector3(-0.55, -5.8, 0.12),
      ]),
      nerveM,
    );
    layerGroups.nerves.add(nerve);
    const nerve2 = nerve.clone();
    (nerve2.geometry as THREE.BufferGeometry).setFromPoints([
      new THREE.Vector3(0, 5.15, 0.7),
      new THREE.Vector3(0, 3.1, 0.35),
      new THREE.Vector3(0, 0.6, 0.25),
      new THREE.Vector3(0, -2.0, 0.18),
      new THREE.Vector3(0.55, -5.8, 0.12),
    ]);
    layerGroups.nerves.add(nerve2);

    // Drug particles follow vasculature when treated.
    const particles: THREE.Mesh[] = [];
    for (let i = 0; i < 34; i += 1) {
      const p = new THREE.Mesh(
        new THREE.SphereGeometry(0.045 + Math.random() * 0.025, 12, 8),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9 }),
      );
      p.userData.curve = vessels[i % vessels.length];
      p.userData.offset = Math.random();
      layerGroups.vessels.add(p);
      particles.push(p);
    }

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const clickables = organHandles.map((o) => o.mesh).filter((m) => m instanceof THREE.Object3D);
    const onPointer = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(clickables, true)[0];
      let obj: THREE.Object3D | null = hit?.object ?? null;
      while (obj && !obj.userData.region && obj.parent) obj = obj.parent;
      const region = obj ? regionFromObject(obj.name) ?? (obj.userData.region as BodyRegion | undefined) : null;
      if (region) setSelectedRegion(region);
    };
    renderer.domElement.addEventListener("pointerdown", onPointer);

    const handles: BodyHandles = {
      renderer,
      scene,
      camera,
      controls,
      organs: organHandles,
      layers: layerGroups,
      vessels,
      particles,
      raycaster,
      pointer,
      raf: 0,
    };
    handlesRef.current = handles;

    const clock = new THREE.Clock();
    const animate = () => {
      handles.raf = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();
      const impacts = computeBodyImpact(stateRef.current ?? state);
      const impactBy = new Map(impacts.map((i) => [i.region, i.score]));

      for (const organ of organHandles) {
        const pathwayScore = impactBy.get(organ.region) ?? 0;
        // Physiological impairment (1 - organ function) is the ground truth for
        // how a real organ looks/behaves; pathway score seeds it.
        const system = REGION_TO_SYSTEM[organ.region];
        const physImpair = system
          ? 1 - (organFunctionRef.current[system] ?? 1)
          : 0;
        const score = Math.max(pathwayScore, physImpair);
        const selected = selectedRegion === organ.region;
        const color = new THREE.Color(burdenColor(score));
        organ.mesh.traverse((child: THREE.Object3D) => {
          const mesh = child as THREE.Mesh;
          const material = mesh.material as THREE.MeshStandardMaterial | undefined;
          if (!material?.color) return;
          const lerp = Math.min(0.95, score * 1.2);
          material.color.copy(organ.baseColor).lerp(color, lerp);
          material.emissive.copy(color);
          material.emissiveIntensity = (selected ? 0.8 : 0.18) + score * (0.7 + Math.sin(t * 4) * 0.18);
          if (material.opacity < 1) material.opacity = Math.min(0.9, Math.max(0.18, material.opacity + score * 0.08));
        });
        const pulse = 1 + score * 0.04 * Math.sin(t * 5);
        organ.mesh.scale.setScalar(selected ? 1.045 : pulse);
        if (organ.label) organ.label.visible = selected || score > 0.35;
      }

      const treated = scenarioRef.current === "treated" || injectionRef.current;
      for (const [i, p] of particles.entries()) {
        const curve = p.userData.curve as THREE.Curve<THREE.Vector3> | undefined;
        if (!curve) continue;
        p.visible = layerRef.current.vessels && treated;
        if (p.visible) {
          const progress = (t * 0.06 * (1 + doseRef.current * 2.2) + p.userData.offset + i * 0.012) % 1;
          p.position.copy(curve.getPoint(progress));
          p.scale.setScalar(1 + doseRef.current * 2.2 * (0.5 + 0.5 * Math.sin(t * 7 + i)));
        }
      }

      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const resize = () => {
      const w = Math.max(500, host.clientWidth);
      const h = Math.max(500, host.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    return () => {
      cancelAnimationFrame(handles.raf);
      ro.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointer);
      controls.dispose();
      scene.traverse((o: THREE.Object3D) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose?.();
        const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(material)) material.forEach((m) => m.dispose());
        else material?.dispose?.();
      });
      renderer.dispose();
      renderer.domElement.remove();
      handlesRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail.graph]);

  const impact = computeBodyImpact(state);
  const selectedImpact = selectedRegion ? impact.find((i) => i.region === selectedRegion) : null;
  const improvement = comparison.disease.phenotypeBurden > 0
    ? Math.max(0, (comparison.disease.phenotypeBurden - comparison.treated.phenotypeBurden) / comparison.disease.phenotypeBurden)
    : 0;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex h-dscreen flex-col overflow-hidden bg-[#03050b] text-slate-100"
    >
      <header className="safe-top flex shrink-0 flex-wrap items-center gap-2 border-b border-white/10 bg-black/50 px-3 py-2 backdrop-blur-xl sm:gap-3 sm:px-5 sm:py-3">
        <div className="min-w-0 flex-1">
          <p className="hidden text-[9px] font-semibold uppercase tracking-[0.18em] text-cyan-300 sm:block">
            Human body simulation lab · organ / muscle / bone / tissue layers
          </p>
          <h1 className="max-w-[220px] truncate text-sm font-bold text-white sm:max-w-[450px] sm:text-lg">
            {detail.run.query}
          </h1>
        </div>
        <div className="order-3 flex w-full snap-x snap-mandatory overflow-x-auto rounded-full border border-white/10 bg-white/[0.04] p-0.5 scrollbar-hidden sm:order-none sm:w-auto sm:overflow-visible">
          {(["healthy", "disease", "treated"] as Scenario[]).map((s) => (
            <button
              key={s}
              onClick={() => applyScenario(s)}
              className={`shrink-0 snap-start whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] font-bold capitalize transition sm:px-4 sm:text-xs ${
                scenario === s ? "bg-white text-slate-950" : "text-slate-400 hover:text-white"
              }`}
            >
              {s === "healthy" ? "🟢" : s === "disease" ? "🔴" : "💊"} {s}
            </button>
          ))}
        </div>
        <button
          onClick={() => setPlaying((p) => !p)}
          className={`grid h-9 w-9 place-items-center rounded-full ${playing ? "bg-cyan-500" : "bg-white/10"}`}
        >
          {playing ? "Ⅱ" : "▶"}
        </button>
        <select
          value={speed}
          onChange={(e) => setSpeed(Number(e.target.value))}
          className="hidden rounded-full border border-white/10 bg-black/50 px-3 py-2 text-xs text-slate-200 outline-none sm:block"
        >
          <option value={0.5}>0.5×</option>
          <option value={1}>1×</option>
          <option value={2}>2×</option>
          <option value={4}>4×</option>
        </select>
        <div className="flex items-center gap-2 sm:ml-auto">
          <span className="hidden rounded-full bg-white/10 px-3 py-1.5 text-xs text-slate-300 sm:inline">
            t={state.time.toFixed(1)} · step {timeline}
          </span>
          <button onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full bg-white/10 hover:bg-rose-500">
            ✕
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-[310px] shrink-0 overflow-y-auto border-r border-white/10 bg-black/30 p-4 md:block">
          <Panel title="Anatomy layers">
            {(Object.keys(LAYER_LABELS) as Layer[]).map((layer) => (
              <label key={layer} className="mb-2 flex items-center justify-between rounded-xl bg-white/[0.03] px-3 py-2 text-xs">
                <span>{LAYER_LABELS[layer]}</span>
                <input
                  type="checkbox"
                  checked={layers[layer]}
                  onChange={(e) =>
                    setLayers((prev) => ({ ...prev, [layer]: e.target.checked }))
                  }
                  className="accent-cyan-500"
                />
              </label>
            ))}
          </Panel>

          <Panel title="Drug injection kinetics">
            {detail.hypotheses.length === 0 ? (
              <p className="text-xs leading-relaxed text-slate-500">
                No drug paths were generated for this run, so the treated scenario cannot be simulated.
              </p>
            ) : (
              <>
                <label className="mb-3 block">
                  <span className="mb-1 flex justify-between text-[10px] text-slate-400">
                    <span>Dose / exposure</span>
                    <span className="font-mono text-cyan-300">{dose.toFixed(2)}</span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={dose}
                    onChange={(e) => setDose(Number(e.target.value))}
                    className="w-full accent-cyan-500"
                  />
                </label>
                <button
                  onClick={() => {
                    applyScenario("treated");
                    injectionRef.current = true;
                  }}
                  className="w-full rounded-full bg-gradient-to-r from-cyan-500 to-violet-500 px-4 py-2 text-xs font-bold text-white"
                >
                  💉 Inject candidate drug
                </button>
                <p className="mt-2 text-[10px] leading-relaxed text-slate-500">
                  Animated particles follow major vessels. Endpoint suppression is a saturating
                  dose-response derived from graph path confidence, not measured pharmacokinetics.
                </p>
              </>
            )}
          </Panel>

          <Panel title="Vital signs (live)">
            <div className="grid grid-cols-2 gap-2">
              {(
                ["heartRate", "meanArterialPressure", "spo2", "respiratoryRate", "cardiacOutput", "gfr"] as (keyof Vitals)[]
              ).map((key) => (
                <VitalTile key={key} vitalKey={key} value={physiology.vitals[key]} />
              ))}
            </div>
            <div className="mt-2 rounded-lg bg-black/30 px-2.5 py-2 text-[10px] text-slate-400">
              BP{" "}
              <strong className="text-white">
                {physiology.vitals.systolic.toFixed(0)}/{physiology.vitals.diastolic.toFixed(0)}
              </strong>{" "}
              · DO₂ {physiology.vitals.oxygenDelivery.toFixed(0)} mL/min · acuity{" "}
              <strong style={{ color: burdenColor(physiology.acuity) }}>
                {Math.round(physiology.acuity * 100)}%
              </strong>
            </div>
          </Panel>

          <Panel title="Organ function">
            {(Object.keys(physiology.organFunction) as OrganSystem[]).map((system) => {
              const fn = physiology.organFunction[system];
              return (
                <div key={system} className="mb-2">
                  <div className="flex justify-between text-[10px] capitalize text-slate-400">
                    <span>{system}</span>
                    <span style={{ color: burdenColor(1 - fn) }}>{Math.round(fn * 100)}%</span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${fn * 100}%`, background: burdenColor(1 - fn) }}
                    />
                  </div>
                </div>
              );
            })}
          </Panel>

          <Panel title="Works or not?">
            <div className="grid grid-cols-3 gap-2">
              <MiniMetric label="healthy" value={comparison.healthy.phenotypeBurden} color="#30d158" />
              <MiniMetric label="disease" value={comparison.disease.phenotypeBurden} color="#ff453a" />
              <MiniMetric label="treated" value={comparison.treated.phenotypeBurden} color="#38bdf8" />
            </div>
            <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <p className="text-xs font-semibold text-white">
                Simulated improvement: {Math.round(improvement * 100)}%
              </p>
              <p className="mt-1 text-[10px] text-slate-500">
                Based on disease burden reduction from literature-derived endpoint intervention.
              </p>
            </div>
            <div className="mt-3 space-y-2">
              {drugEvidence.map((d) => (
                <div key={`${d.drug}-${d.endpoint}`} className="rounded-xl bg-white/[0.03] p-2.5 text-[11px]">
                  <div className="flex justify-between gap-2">
                    <strong className="truncate text-amber-300">{d.drug}</strong>
                    <span className="text-slate-500">{Math.round(d.evidence * 100)}% evidence</span>
                  </div>
                  <p className="mt-1 text-slate-400">{d.verdict}</p>
                </div>
              ))}
            </div>
          </Panel>
        </aside>

        <main className="relative min-w-0 flex-1 bg-[#fdf1e3]">
          <div className={`absolute inset-0 ${viewMode === "body" ? "" : "hidden"}`} ref={hostRef} />
          <div className={`absolute inset-0 ${viewMode === "illustrated" ? "" : "hidden"}`}>
            <IllustratedBiologyCanvas
              graph={detail.graph}
              state={state}
              physiology={physiology}
              playing={playing}
              speed={speed}
            />
          </div>

          <div className="absolute left-1/2 top-2 z-20 flex max-w-[94vw] -translate-x-1/2 rounded-full border border-black/10 bg-white/80 p-1 shadow-lg backdrop-blur sm:top-3">
            {(
              [
                ["illustrated", "🧫 Illustrated biology"],
                ["body", "🧍 Anatomical body"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setViewMode(key)}
                className={`rounded-full px-3 py-1.5 text-[10px] font-semibold transition sm:px-4 sm:text-[11px] ${
                  viewMode === key
                    ? "bg-gradient-to-r from-cyan-500 to-violet-500 text-white"
                    : "text-slate-600 hover:bg-slate-900/5"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="pointer-events-none absolute left-3 right-3 top-14 z-10 rounded-2xl border border-black/10 bg-white/85 p-2.5 shadow-lg backdrop-blur sm:left-auto sm:right-4 sm:top-14 sm:max-w-[280px] sm:p-3">
            <p className="text-[11px] font-bold text-slate-900 sm:text-xs">Disease effect over time</p>
            <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
              {viewMode === "illustrated"
                ? "Molecules flow through vessel → membrane → cytoplasm → nucleus. Erythrocyte colour tracks SpO₂."
                : "Organs and tissues shift colour + glow as simulated activity changes."}
            </p>
          </div>
          <div className="pointer-events-none absolute bottom-16 left-3 right-3 z-10 rounded-2xl border border-black/10 bg-white/80 px-3 py-2 text-[10px] text-slate-600 shadow backdrop-blur sm:bottom-4 sm:left-4 sm:right-auto sm:rounded-full">
            {viewMode === "illustrated"
              ? "tap nodes for details · use controls below for regions and AI"
              : "drag to rotate · pinch/scroll to zoom · tap an organ"}
          </div>
        </main>

        <aside className="hidden w-[360px] shrink-0 overflow-y-auto border-l border-white/10 bg-black/30 p-4 md:block">
          <AiReasoningPanel
            snapshot={() => buildSnapshot()}
          />

          <div className="my-4" />

          <Panel title="Affected regions">
            <div className="space-y-2">
              {impact.slice(0, 8).map((r) => (
                <button
                  key={r.region}
                  onClick={() => setSelectedRegion(r.region)}
                  className={`w-full rounded-xl border p-3 text-left transition ${
                    selectedRegion === r.region
                      ? "border-cyan-400/50 bg-cyan-400/10"
                      : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]"
                  }`}
                >
                  <div className="flex justify-between gap-2 text-xs">
                    <span className="font-semibold text-white">{REGION_NAMES[r.region]}</span>
                    <span style={{ color: burdenColor(r.score) }}>{Math.round(r.score * 100)}%</span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                    <div className="h-full rounded-full" style={{ width: `${r.score * 100}%`, background: burdenColor(r.score) }} />
                  </div>
                  <p className="mt-1 line-clamp-2 text-[10px] text-slate-500">
                    {r.evidence.slice(0, 3).join(" · ") || "low current signal"}
                  </p>
                </button>
              ))}
            </div>
          </Panel>

          {selectedRegion ? (
            <Panel title={`Selected · ${REGION_NAMES[selectedRegion]}`}>
              <p className="text-xs leading-relaxed text-slate-300">
                Current simulated impact:{" "}
                <strong style={{ color: burdenColor(selectedImpact?.score ?? 0) }}>
                  {Math.round((selectedImpact?.score ?? 0) * 100)}%
                </strong>
              </p>
              <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                Evidence-driving nodes: {selectedImpact?.evidence.slice(0, 6).join(", ") || "none"}.
              </p>
              <div className="mt-3 space-y-2">
                {detail.triples
                  .filter((t) => regionFor(`${t.source} ${t.target}`).includes(selectedRegion))
                  .slice(0, 6)
                  .map((t) => (
                    <div key={t.id} className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5 text-[11px]">
                      <p className="text-slate-300">
                        <strong className="text-cyan-300">{t.source}</strong> {t.relation}{" "}
                        <strong className="text-emerald-300">{t.target}</strong>
                      </p>
                      <p className="mt-1 text-slate-500">confidence {t.confidence.toFixed(2)} · PMID {t.pmid ?? "—"}</p>
                    </div>
                  ))}
              </div>
            </Panel>
          ) : null}

          <Panel title="Pharmacokinetics / response">
            <PkChart history={vitalHistory} />
            {pharmacology.length > 0 ? (
              <div className="mt-2 space-y-1.5">
                {pharmacology.map((d) => (
                  <div key={d.name} className="rounded-lg bg-black/30 p-2 text-[10px]">
                    <div className="flex justify-between">
                      <strong className="truncate text-amber-300">{d.name}</strong>
                      <span className="text-slate-400">
                        {(physiology.drugPlasma[d.name] ?? 0).toFixed(1)} mg/L
                      </span>
                    </div>
                    <p className="mt-0.5 text-slate-500">
                      2-compartment · CL {d.clearance} L/h · V₁ {d.volumeCentral} L · EC₅₀ {d.ec50} mg/L ·
                      Emax {(d.emax * 100).toFixed(0)}% · effect{" "}
                      <strong className="text-cyan-300">
                        {Math.round((physiology.drugEffect[d.name] ?? 0) * 100)}%
                      </strong>
                    </p>
                  </div>
                ))}
              </div>
            ) : null}
          </Panel>

          <Panel title="Model provenance">
            <p className="mb-2 text-[10px] text-slate-500">Embedded published model classes:</p>
            <div className="space-y-1">
              {MODEL_CITATIONS.map((c) => (
                <div key={c.model} className="rounded-lg bg-black/30 px-2 py-1.5 text-[10px]">
                  <strong className="text-slate-200">{c.model}</strong>
                  <p className="text-slate-500">{c.source} — {c.use}</p>
                </div>
              ))}
            </div>
            {registry.length > 0 ? (
              <>
                <p className="mb-1 mt-3 text-[10px] text-slate-500">
                  Live curated repositories ({registrySources.join(" + ")}):
                </p>
                <div className="space-y-1">
                  {registry.slice(0, 5).map((m) => (
                    <a
                      key={`${m.source}-${m.id}`}
                      href={m.url}
                      target="_blank"
                      rel="noreferrer"
                      className="block truncate rounded-lg bg-white/[0.03] px-2 py-1.5 text-[10px] text-cyan-300 hover:bg-white/[0.07]"
                    >
                      {m.title} ↗
                    </a>
                  ))}
                </div>
              </>
            ) : null}
          </Panel>

          <Panel title="Model honesty">
            <p className="text-[11px] leading-relaxed text-slate-500">
              <strong className="text-slate-300">Embedded:</strong> a real closed-loop physiology
              engine (Windkessel haemodynamics with baroreflex, Severinghaus O₂ dissociation,
              alveolar ventilation, perfusion-dependent GFR, two-compartment PK, Hill/Emax PD) —
              the same published model classes used by Pulse and BioGears, reimplemented in
              TypeScript so it runs in-browser.
            </p>
            <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
              <strong className="text-slate-300">Referenced live:</strong> BioSimulations and the
              Physiome Model Repository for curated model provenance.
            </p>
            <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
              <strong className="text-slate-300">Not included:</strong> Pulse/BioGears C++ binaries
              (no WebAssembly distribution on npm), patient-specific kinetics, and atom-level
              molecular dynamics. Anatomy is procedural Three.js, swappable for BodyParts3D /
              Z-Anatomy GLTF assets. Reference parameters are textbook values, not measured
              patient data — this cannot be used for clinical decisions.
            </p>
          </Panel>
        </aside>
      </div>

      {/* Mobile FAB row */}
      <div className="safe-bottom pointer-events-auto fixed bottom-4 left-1/2 z-40 flex -translate-x-1/2 gap-2 md:hidden">
        <button
          onClick={() => setMobilePanel(mobilePanel === "controls" ? "none" : "controls")}
          className={`rounded-full px-3.5 py-2.5 text-[11px] font-bold shadow-lg backdrop-blur ${
            mobilePanel === "controls" ? "bg-white text-slate-950" : "bg-black/70 text-white"
          }`}
        >
          ⚙️ Controls
        </button>
        <button
          onClick={() => setMobilePanel(mobilePanel === "regions" ? "none" : "regions")}
          className={`rounded-full px-3.5 py-2.5 text-[11px] font-bold shadow-lg backdrop-blur ${
            mobilePanel === "regions" ? "bg-white text-slate-950" : "bg-black/70 text-white"
          }`}
        >
          🫀 Regions
        </button>
        <button
          onClick={() => setMobilePanel(mobilePanel === "ai" ? "none" : "ai")}
          className={`rounded-full px-3.5 py-2.5 text-[11px] font-bold shadow-lg backdrop-blur ${
            mobilePanel === "ai" ? "bg-white text-slate-950" : "bg-black/70 text-white"
          }`}
        >
          🧠 AI
        </button>
      </div>

      <AnimatePresence>
        {mobilePanel !== "none" ? (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-40 md:hidden"
            onClick={() => setMobilePanel("none")}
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
              {mobilePanel === "controls" ? (
                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-white">Controls</h3>
                  <Panel title="Anatomy layers">
                    {(Object.keys(LAYER_LABELS) as (keyof typeof LAYER_LABELS)[]).map((layer) => (
                      <label
                        key={layer}
                        className="mb-2 flex items-center justify-between rounded-xl bg-white/[0.03] px-3 py-2 text-xs"
                      >
                        <span>{LAYER_LABELS[layer]}</span>
                        <input
                          type="checkbox"
                          checked={layers[layer]}
                          onChange={(e) => setLayers((prev) => ({ ...prev, [layer]: e.target.checked }))}
                          className="accent-cyan-500"
                        />
                      </label>
                    ))}
                  </Panel>
                  <Panel title="Drug dose">
                    <label className="block">
                      <span className="mb-1 flex justify-between text-[10px] text-slate-400">
                        <span>Dose</span>
                        <span className="font-mono text-cyan-300">{dose.toFixed(2)}</span>
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.01}
                        value={dose}
                        onChange={(e) => setDose(Number(e.target.value))}
                        className="w-full accent-cyan-500"
                      />
                    </label>
                    <button
                      onClick={() => {
                        applyScenario("treated");
                        injectionRef.current = true;
                      }}
                      className="mt-2 w-full rounded-full bg-gradient-to-r from-cyan-500 to-violet-500 py-2 text-xs font-bold text-white"
                    >
                      💉 Inject drug
                    </button>
                  </Panel>
                  <Panel title="Vital signs">
                    <div className="grid grid-cols-2 gap-2">
                      {(["heartRate", "meanArterialPressure", "spo2", "respiratoryRate"] as (keyof Vitals)[]).map(
                        (key) => (
                          <VitalTile key={key} vitalKey={key} value={physiology.vitals[key]} />
                        ),
                      )}
                    </div>
                  </Panel>
                </div>
              ) : mobilePanel === "regions" ? (
                <div className="space-y-3">
                  <h3 className="text-sm font-bold text-white">Affected regions</h3>
                  {impact.slice(0, 10).map((r) => (
                    <button
                      key={r.region}
                      onClick={() => {
                        setSelectedRegion(r.region);
                        setMobilePanel("none");
                      }}
                      className={`w-full rounded-xl border p-3 text-left ${
                        selectedRegion === r.region
                          ? "border-cyan-400/50 bg-cyan-400/10"
                          : "border-white/10 bg-white/[0.03]"
                      }`}
                    >
                      <div className="flex justify-between text-xs">
                        <span className="font-semibold text-white">{REGION_NAMES[r.region]}</span>
                        <span style={{ color: burdenColor(r.score) }}>{Math.round(r.score * 100)}%</span>
                      </div>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                        <div className="h-full rounded-full" style={{ width: `${r.score * 100}%`, background: burdenColor(r.score) }} />
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <div>
                  <h3 className="mb-3 text-sm font-bold text-white">AI reasoning</h3>
                  <AiReasoningPanel snapshot={() => buildSnapshot()} />
                </div>
              )}
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <AnimatePresence>
        {showLimit ? (
          <motion.div
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 20, opacity: 0 }}
            className="absolute bottom-5 left-1/2 hidden max-w-2xl -translate-x-1/2 rounded-2xl border border-amber-400/30 bg-[#171205]/95 p-4 shadow-xl backdrop-blur md:block"
          >
            <div className="flex gap-3">
              <span>⚖️</span>
              <div>
                <p className="text-xs font-bold text-amber-200">Scientifically honest simulation</p>
                <p className="mt-1 text-[11px] leading-relaxed text-amber-100/70">
                  Texture and glow changes represent simulated pathway burden in organs/tissues.
                  They are evidence-weighted systems-biology estimates, not direct clinical imaging,
                  pharmacokinetics, or atom-by-atom dynamics.
                </p>
              </div>
              <button onClick={() => setShowLimit(false)} className="text-amber-200/70 hover:text-white">✕</button>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </motion.div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <h2 className="mb-3 text-[10px] font-semibold uppercase tracking-[0.15em] text-slate-500">{title}</h2>
      {children}
    </section>
  );
}

function VitalTile({ vitalKey, value }: { vitalKey: keyof Vitals; value: number }) {
  const range = VITAL_RANGES[vitalKey];
  const abnormal = value < range.low || value > range.high;
  return (
    <div
      className={`rounded-xl border p-2 ${
        abnormal ? "border-rose-500/40 bg-rose-500/10" : "border-white/10 bg-white/[0.03]"
      }`}
    >
      <p className="truncate text-[9px] uppercase tracking-wide text-slate-500">{range.label}</p>
      <p className={`text-base font-black tabular-nums ${abnormal ? "text-rose-300" : "text-white"}`}>
        {range.format(value)}
        <span className="ml-0.5 text-[9px] font-normal text-slate-500">{range.unit}</span>
      </p>
      <p className="text-[8px] text-slate-600">
        ref {range.low}–{range.high}
      </p>
    </div>
  );
}

function PkChart({
  history,
}: {
  history: { t: number; spo2: number; map: number; conc: number }[];
}) {
  if (history.length < 2) {
    return <p className="py-6 text-center text-[11px] text-slate-500">Run the simulation to plot.</p>;
  }
  const w = 300;
  const h = 110;
  const maxConc = Math.max(1, ...history.map((p) => p.conc));
  const line = (get: (p: (typeof history)[number]) => number, scale: number) =>
    history
      .map((p, i) => {
        const x = (i / (history.length - 1)) * w;
        const y = h - Math.min(1, get(p) / scale) * h;
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  return (
    <div>
      <svg viewBox={`0 0 ${w} ${h}`} className="h-28 w-full">
        <path d={line((p) => p.conc, maxConc)} fill="none" stroke="#38bdf8" strokeWidth="2" />
        <path d={line((p) => p.spo2, 100)} fill="none" stroke="#34d399" strokeWidth="2" />
        <path d={line((p) => p.map, 140)} fill="none" stroke="#fbbf24" strokeWidth="1.6" />
      </svg>
      <div className="mt-1 flex flex-wrap gap-3 text-[9px] text-slate-400">
        <span className="flex items-center gap-1">
          <i className="h-1.5 w-1.5 rounded-full bg-[#38bdf8]" /> plasma conc (peak {maxConc.toFixed(1)} mg/L)
        </span>
        <span className="flex items-center gap-1">
          <i className="h-1.5 w-1.5 rounded-full bg-[#34d399]" /> SpO₂
        </span>
        <span className="flex items-center gap-1">
          <i className="h-1.5 w-1.5 rounded-full bg-[#fbbf24]" /> MAP
        </span>
      </div>
    </div>
  );
}

function MiniMetric({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="rounded-xl bg-black/30 p-2 text-center">
      <p className="text-[8px] uppercase tracking-wide text-slate-500">{label}</p>
      <p className="text-lg font-black" style={{ color }}>{Math.round(value * 100)}%</p>
    </div>
  );
}
