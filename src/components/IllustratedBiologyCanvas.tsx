"use client";

import { useEffect, useRef } from "react";
import type { CausalGraph } from "@/lib/graph";
import { INHIBITORY_RELATIONS } from "@/lib/types";
import type { PhysiologyState } from "@/lib/physiology";
import type { SimulationState, Compartment } from "@/lib/simulation";

/**
 * Illustrated biology simulator inspired by Bodylight.js / Physiome cellular
 * cross-sections: a real anatomical illustration of intestine-vessel-liver-cell
 * compartments, animated proteins and molecules flowing along signalling and
 * transport pathways driven by the mathematical engine.
 *
 * Everything is rendered on canvas so it looks like a medical figure, not a
 * cartoon 3D game.
 */

type Particle = {
  cx: number;
  cy: number;
  progress: number;
  speed: number;
  path: (t: number) => { x: number; y: number };
  color: string;
  size: number;
  glow: string;
  fromId: string;
  toId: string;
};

export type IllustratedProps = {
  graph: CausalGraph;
  state: SimulationState;
  physiology: PhysiologyState;
  playing: boolean;
  speed: number;
  onSelect?: (id: string) => void;
};

const COMPARTMENT_LAYOUT: {
  key: Compartment;
  label: string;
  frame: { x: number; y: number; w: number; h: number };
  color: string;
  wall: string;
}[] = [
  { key: "extracellular", label: "Extracellular · vessel lumen", frame: { x: 40, y: 40, w: 780, h: 120 }, color: "rgba(226, 232, 255, 0.92)", wall: "#c7d2fe" },
  { key: "membrane", label: "Cell membrane · receptors", frame: { x: 40, y: 170, w: 780, h: 42 }, color: "rgba(253, 224, 71, 0.35)", wall: "#facc15" },
  { key: "cytoplasm", label: "Cytoplasm · signalling", frame: { x: 40, y: 220, w: 780, h: 250 }, color: "rgba(254, 240, 217, 0.94)", wall: "#f59e0b" },
  { key: "mitochondria", label: "Mitochondrion", frame: { x: 500, y: 260, w: 230, h: 90 }, color: "rgba(249, 168, 130, 0.55)", wall: "#c2410c" },
  { key: "lysosome", label: "Lysosome", frame: { x: 640, y: 380, w: 100, h: 80 }, color: "rgba(190, 242, 100, 0.6)", wall: "#65a30d" },
  { key: "nucleus", label: "Nucleus · transcription", frame: { x: 100, y: 290, w: 260, h: 160 }, color: "rgba(216, 180, 254, 0.8)", wall: "#a855f7" },
];

const TYPE_COLORS: Record<string, string> = {
  Gene: "#7c3aed",
  Protein: "#dc2626",
  Drug: "#0ea5e9",
  Metabolite: "#f97316",
  Pathway: "#db2777",
  Phenotype: "#16a34a",
  Disease: "#b91c1c",
  Cell: "#64748b",
};

const TYPE_SHAPES: Record<string, "hex" | "diamond" | "rect" | "circle" | "pill"> = {
  Gene: "hex",
  Protein: "circle",
  Drug: "diamond",
  Metabolite: "hex",
  Pathway: "pill",
  Phenotype: "rect",
  Disease: "rect",
  Cell: "circle",
};

function seeded(id: string, salt = 0): number {
  let h = 2166136261 + salt;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10_000) / 10_000;
}

function inferCompartment(id: string): Compartment {
  const n = id.toLowerCase();
  if (/receptor|membrane|channel|cftr|acvr|egfr|transporter|ferroportin|integrin/.test(n)) return "membrane";
  if (/mitochond|electron transport|oxidative|atp synth|complex i|complex iv/.test(n)) return "mitochondria";
  if (/lysosom|hepcidin|npc|autophag/.test(n)) return "lysosome";
  if (/gene|dna|mrna|transcription|nucleus|nuclear|smad|stat|p53|tp53|foxo|hif/.test(n)) return "nucleus";
  if (/ligand|cytokine|activin|bmp|il-?\d|tnf|hormone|iron\b|serum|plasma|hepcidin/.test(n)) return "extracellular";
  return "cytoplasm";
}

function nodePosition(id: string, comp: Compartment): { x: number; y: number } {
  const layout = COMPARTMENT_LAYOUT.find((c) => c.key === comp)!;
  const { x, y, w, h } = layout.frame;
  const pad = 22;
  const rx = seeded(id, 1);
  const ry = seeded(id, 2);
  return { x: x + pad + rx * (w - pad * 2), y: y + pad + ry * (h - pad * 2) };
}

/* Anatomy backdrop drawn with layered gradients + tissue textures */
function drawAnatomy(ctx: CanvasRenderingContext2D, w: number, h: number, physiology: PhysiologyState) {
  // Sky/plasma background
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, "#fef3ec");
  bg.addColorStop(1, "#fde7d5");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Vessel band (top) — pulsating with heart rate
  const t = performance.now() / 1000;
  const pulse = 0.5 + 0.5 * Math.sin((t * physiology.vitals.heartRate * Math.PI) / 60);
  const vessel = ctx.createLinearGradient(0, 40, 0, 160);
  vessel.addColorStop(0, `rgba(220, 38, 38, ${0.28 + pulse * 0.18})`);
  vessel.addColorStop(1, `rgba(190, 18, 60, ${0.42 + pulse * 0.18})`);
  ctx.fillStyle = vessel;
  ctx.fillRect(30, 30, w - 60, 140);
  // Vessel walls
  ctx.strokeStyle = "#7f1d1d";
  ctx.lineWidth = 2;
  ctx.strokeRect(30, 30, w - 60, 140);

  // Compartments — draw filled and outlined
  for (const layout of COMPARTMENT_LAYOUT) {
    if (layout.key === "extracellular") continue; // vessel is drawn above
    const { x, y, w: cw, h: ch } = layout.frame;
    ctx.save();
    if (layout.key === "nucleus") {
      const grad = ctx.createRadialGradient(x + cw / 2, y + ch / 2, 8, x + cw / 2, y + ch / 2, cw / 1.5);
      grad.addColorStop(0, "#f5d0fe");
      grad.addColorStop(1, "#c084fc");
      ctx.fillStyle = grad;
      roundedRect(ctx, x, y, cw, ch, 36);
      ctx.fill();
      ctx.strokeStyle = layout.wall;
      ctx.lineWidth = 2;
      ctx.stroke();
      // Chromatin dots
      for (let i = 0; i < 22; i += 1) {
        const dx = x + 20 + seeded("chrom", i) * (cw - 40);
        const dy = y + 20 + seeded("chromy", i) * (ch - 40);
        ctx.fillStyle = "#7c3aed";
        ctx.globalAlpha = 0.28;
        ctx.beginPath();
        ctx.arc(dx, dy, 2 + seeded("cs", i) * 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    } else if (layout.key === "mitochondria") {
      const grad = ctx.createLinearGradient(x, y, x + cw, y);
      grad.addColorStop(0, "#fed7aa");
      grad.addColorStop(1, "#fdba74");
      ctx.fillStyle = grad;
      roundedRect(ctx, x, y, cw, ch, 40);
      ctx.fill();
      ctx.strokeStyle = layout.wall;
      ctx.stroke();
      // Cristae
      ctx.strokeStyle = "rgba(154, 52, 18, 0.55)";
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 6; i += 1) {
        const cy = y + 18 + i * ((ch - 24) / 5);
        ctx.beginPath();
        ctx.moveTo(x + 30, cy);
        ctx.bezierCurveTo(x + 90, cy - 12, x + 160, cy + 12, x + cw - 25, cy);
        ctx.stroke();
      }
    } else if (layout.key === "lysosome") {
      const grad = ctx.createRadialGradient(x + cw / 2, y + ch / 2, 6, x + cw / 2, y + ch / 2, cw / 1.4);
      grad.addColorStop(0, "#d9f99d");
      grad.addColorStop(1, "#84cc16");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x + cw / 2, y + ch / 2, Math.min(cw, ch) / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = layout.wall;
      ctx.stroke();
    } else if (layout.key === "membrane") {
      // Phospholipid bilayer bands
      const grad = ctx.createLinearGradient(0, y, 0, y + ch);
      grad.addColorStop(0, "#fef08a");
      grad.addColorStop(0.5, "#fde68a");
      grad.addColorStop(1, "#facc15");
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, cw, ch);
      // Phospholipid heads
      ctx.fillStyle = "#eab308";
      for (let i = 0; i < 90; i += 1) {
        const dx = x + i * ((cw / 90) as number);
        ctx.beginPath();
        ctx.arc(dx, y + 6, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(dx, y + ch - 6, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      // Tail hatch
      ctx.strokeStyle = "rgba(120, 82, 4, 0.5)";
      ctx.lineWidth = 0.8;
      for (let i = 0; i < 90; i += 1) {
        const dx = x + i * (cw / 90);
        ctx.beginPath();
        ctx.moveTo(dx, y + 10);
        ctx.lineTo(dx, y + ch - 10);
        ctx.stroke();
      }
    } else if (layout.key === "cytoplasm") {
      ctx.fillStyle = layout.color;
      roundedRect(ctx, x, y, cw, ch, 30);
      ctx.fill();
      ctx.strokeStyle = layout.wall;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      // Cytoskeleton hints
      ctx.strokeStyle = "rgba(217, 119, 6, 0.14)";
      ctx.lineWidth = 1;
      for (let i = 0; i < 8; i += 1) {
        ctx.beginPath();
        ctx.moveTo(x + 30 + seeded("cy", i) * (cw - 60), y + 8);
        ctx.lineTo(x + 30 + seeded("cyt", i) * (cw - 60), y + ch - 8);
        ctx.stroke();
      }
    }
    // Label
    ctx.fillStyle = "rgba(30, 41, 59, 0.8)";
    ctx.font = "600 11px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.fillText(layout.label, x + 10, y + 16);
    ctx.restore();
  }

  // Erythrocytes drifting through the vessel — animated
  const rbcCount = 14;
  for (let i = 0; i < rbcCount; i += 1) {
    const offset = (t * 30 + i * 60) % (w - 60);
    const cy = 60 + Math.sin((t + i) * 1.2) * 6;
    drawErythrocyte(ctx, 30 + offset, cy + 20 + i * 3, physiology.vitals.spo2);
  }
}

function drawErythrocyte(ctx: CanvasRenderingContext2D, x: number, y: number, spo2: number) {
  const oxygen = Math.max(0, Math.min(1, (spo2 - 50) / 50));
  const color = `rgb(${200 + Math.round(oxygen * 40)}, ${40 + Math.round((1 - oxygen) * 30)}, ${60 - Math.round(oxygen * 20)})`;
  ctx.save();
  ctx.translate(x, y);
  const grad = ctx.createRadialGradient(-2, -2, 1, 0, 0, 8);
  grad.addColorStop(0, "#fecaca");
  grad.addColorStop(1, color);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(0, 0, 8, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(0,0,0,0.15)";
  ctx.beginPath();
  ctx.ellipse(0, 0, 3, 2.4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawShape(
  ctx: CanvasRenderingContext2D,
  shape: "hex" | "diamond" | "rect" | "circle" | "pill",
  x: number,
  y: number,
  size: number,
) {
  ctx.beginPath();
  if (shape === "circle") {
    ctx.arc(x, y, size, 0, Math.PI * 2);
  } else if (shape === "hex") {
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2 - Math.PI / 6;
      const px = x + Math.cos(a) * size;
      const py = y + Math.sin(a) * size;
      i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
    }
    ctx.closePath();
  } else if (shape === "diamond") {
    ctx.moveTo(x, y - size);
    ctx.lineTo(x + size, y);
    ctx.lineTo(x, y + size);
    ctx.lineTo(x - size, y);
    ctx.closePath();
  } else if (shape === "rect") {
    roundedRect(ctx, x - size, y - size * 0.7, size * 2, size * 1.4, 6);
  } else {
    roundedRect(ctx, x - size * 1.4, y - size * 0.55, size * 2.8, size * 1.1, size);
  }
}

function bezierPath(
  from: { x: number; y: number },
  to: { x: number; y: number },
  curve = 0.5,
): (t: number) => { x: number; y: number } {
  const mx = (from.x + to.x) / 2;
  const my = (from.y + to.y) / 2 - Math.abs(to.x - from.x) * 0.22 * curve;
  return (t: number) => {
    const u = 1 - t;
    return {
      x: u * u * from.x + 2 * u * t * mx + t * t * to.x,
      y: u * u * from.y + 2 * u * t * my + t * t * to.y,
    };
  };
}

export default function IllustratedBiologyCanvas({
  graph,
  state,
  physiology,
  playing,
  speed,
  onSelect,
}: IllustratedProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef(state);
  const physRef = useRef(physiology);
  const playingRef = useRef(playing);
  const speedRef = useRef(speed);
  stateRef.current = state;
  physRef.current = physiology;
  playingRef.current = playing;
  speedRef.current = speed;
  const nodePositionsRef = useRef(new Map<string, { x: number; y: number; type: string }>());
  const particlesRef = useRef<Particle[]>([]);

  useEffect(() => {
    const positions = new Map<string, { x: number; y: number; type: string }>();
    for (const node of graph.nodes) {
      const comp = inferCompartment(node.id);
      positions.set(node.id, { ...nodePosition(node.id, comp), type: node.type });
    }
    nodePositionsRef.current = positions;

    const particles: Particle[] = [];
    for (const edge of graph.edges) {
      const source = positions.get(edge.source);
      const target = positions.get(edge.target);
      if (!source || !target) continue;
      const path = bezierPath(source, target, 0.6 + seeded(`${edge.source}${edge.target}`) * 0.6);
      const inhibitory = INHIBITORY_RELATIONS.has(edge.relation);
      const color = inhibitory ? "#ef4444" : edge.relation === "causes" ? "#f59e0b" : "#0ea5e9";
      const glow = inhibitory ? "rgba(239,68,68,0.55)" : edge.relation === "causes" ? "rgba(245,158,11,0.55)" : "rgba(14,165,233,0.55)";
      for (let i = 0; i < 3; i += 1) {
        particles.push({
          cx: source.x,
          cy: source.y,
          progress: (i / 3 + seeded(edge.source + edge.target + i)) % 1,
          speed: 0.05 + edge.confidence * 0.15,
          path,
          color,
          glow,
          size: 3 + edge.confidence * 2,
          fromId: edge.source,
          toId: edge.target,
        });
      }
    }
    particlesRef.current = particles;
  }, [graph]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const parent = canvas.parentElement!;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const width = parent.clientWidth;
    const height = parent.clientHeight;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    const ctx = canvas.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const virtualW = 860;
    const virtualH = 500;
    const scale = Math.min(width / virtualW, height / virtualH);
    const offsetX = (width - virtualW * scale) / 2;
    const offsetY = (height - virtualH * scale) / 2;

    let raf = 0;
    const animate = () => {
      raf = requestAnimationFrame(animate);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.save();
      ctx.translate(offsetX, offsetY);
      ctx.scale(scale, scale);

      drawAnatomy(ctx, virtualW, virtualH, physRef.current);

      const positions = nodePositionsRef.current;
      const graphState = stateRef.current;

      // Draw edges (curved arrows)
      for (const edge of graph.edges) {
        const source = positions.get(edge.source);
        const target = positions.get(edge.target);
        if (!source || !target) continue;
        const sourceAct = graphState.nodes[edge.source]?.activity ?? 0;
        const opacity = 0.15 + sourceAct * 0.5;
        const inhibitory = INHIBITORY_RELATIONS.has(edge.relation);
        ctx.strokeStyle = inhibitory ? `rgba(239,68,68,${opacity})` : edge.relation === "causes" ? `rgba(245,158,11,${opacity})` : `rgba(14,165,233,${opacity})`;
        ctx.lineWidth = 1 + edge.confidence * 1.2;
        ctx.setLineDash(inhibitory ? [6, 4] : []);
        ctx.beginPath();
        const mx = (source.x + target.x) / 2;
        const my = (source.y + target.y) / 2 - Math.abs(target.x - source.x) * 0.22;
        ctx.moveTo(source.x, source.y);
        ctx.quadraticCurveTo(mx, my, target.x, target.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Animate particles
      for (const p of particlesRef.current) {
        const sourceAct = graphState.nodes[p.fromId]?.activity ?? 0;
        if (playingRef.current && sourceAct > 0.06) {
          p.progress = (p.progress + p.speed * speedRef.current * (0.4 + sourceAct)) % 1;
        }
        const pos = p.path(p.progress);
        ctx.save();
        ctx.shadowColor = p.glow;
        ctx.shadowBlur = 6 + sourceAct * 12;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, p.size + sourceAct * 1.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Draw nodes
      for (const node of graph.nodes) {
        const pos = positions.get(node.id);
        if (!pos) continue;
        const activity = graphState.nodes[node.id]?.activity ?? 0;
        const color = TYPE_COLORS[node.type] ?? "#0f172a";
        const shape = TYPE_SHAPES[node.type] ?? "circle";
        const size = 9 + activity * 6;
        ctx.save();
        ctx.shadowColor = color;
        ctx.shadowBlur = 6 + activity * 18;
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.85 + activity * 0.15;
        drawShape(ctx, shape, pos.x, pos.y, size);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = "rgba(15,23,42,0.9)";
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.restore();
        // Label
        ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
        ctx.font = "600 10px -apple-system, BlinkMacSystemFont, sans-serif";
        ctx.textAlign = "center";
        const label = node.id.length > 12 ? `${node.id.slice(0, 11)}…` : node.id;
        ctx.fillText(label, pos.x, pos.y + size + 11);
      }

      ctx.restore();
    };
    animate();

    const onClick = (event: MouseEvent) => {
      if (!onSelect) return;
      const rect = canvas.getBoundingClientRect();
      const clickX = ((event.clientX - rect.left) - offsetX) / scale;
      const clickY = ((event.clientY - rect.top) - offsetY) / scale;
      let bestId: string | null = null;
      let bestD = 18;
      for (const [id, pos] of nodePositionsRef.current) {
        const dx = pos.x - clickX;
        const dy = pos.y - clickY;
        const d = Math.hypot(dx, dy);
        if (d < bestD) {
          bestD = d;
          bestId = id;
        }
      }
      if (bestId) onSelect(bestId);
    };
    canvas.addEventListener("click", onClick);

    const observer = new ResizeObserver(() => {
      const w = parent.clientWidth;
      const h = parent.clientHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    });
    observer.observe(parent);
    return () => {
      cancelAnimationFrame(raf);
      canvas.removeEventListener("click", onClick);
      observer.disconnect();
    };
  }, [graph, onSelect]);

  return <canvas ref={canvasRef} className="h-full w-full cursor-pointer" />;
}
