"use client";

import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from "d3-force";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CausalGraph, GraphNode } from "@/lib/graph";
import { INHIBITORY_RELATIONS, NODE_COLORS } from "@/lib/types";

type SimNode = SimulationNodeDatum & GraphNode & { z: number };
type SimLink = SimulationLinkDatum<SimNode> & {
  relation: string;
  confidence: number;
  quote: string;
  url: string;
};

const WIDTH = 900;
const HEIGHT = 560;

function edgeColor(relation: string): string {
  if (INHIBITORY_RELATIONS.has(relation)) return "#f87171";
  if (relation === "associated_with") return "#64748b";
  if (relation === "causes") return "#f59e0b";
  return "#34d399";
}

export default function CausalGraphView({
  graph,
  onSelect,
}: {
  graph: CausalGraph;
  onSelect?: (nodeId: string | null) => void;
}) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [, setFrame] = useState(0);
  const [mode, setMode] = useState<"2d" | "3d">("2d");
  const [hover, setHover] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [transform, setTransform] = useState({ k: 1, x: 0, y: 0 });
  const angleRef = useRef(0);
  const dragRef = useRef<{ id: string | null; panning: boolean; px: number; py: number }>({
    id: null,
    panning: false,
    px: 0,
    py: 0,
  });

  const { nodes, links } = useMemo(() => {
    const simNodes: SimNode[] = graph.nodes.map((n, i) => ({
      ...n,
      z: Math.sin(i * 1.7) * 140 + (n.centrality - 0.5) * 90,
      x: WIDTH / 2 + Math.cos((i / Math.max(1, graph.nodes.length)) * Math.PI * 2) * 220,
      y: HEIGHT / 2 + Math.sin((i / Math.max(1, graph.nodes.length)) * Math.PI * 2) * 180,
    }));
    const byId = new Map(simNodes.map((n) => [n.id, n]));
    const simLinks: SimLink[] = graph.edges
      .filter((e) => byId.has(e.source) && byId.has(e.target))
      .map((e) => ({
        relation: e.relation,
        confidence: e.confidence,
        quote: e.quote,
        url: e.url,
        source: byId.get(e.source)!,
        target: byId.get(e.target)!,
      }));
    return { nodes: simNodes, links: simLinks };
  }, [graph]);

  const simRef = useRef<Simulation<SimNode, SimLink> | null>(null);

  useEffect(() => {
    if (nodes.length === 0) return;
    const sim = forceSimulation<SimNode>(nodes)
      .force(
        "link",
        forceLink<SimNode, SimLink>(links)
          .id((d) => d.id)
          .distance((l) => 120 - 40 * (l.confidence ?? 0.5))
          .strength(0.55),
      )
      .force("charge", forceManyBody<SimNode>().strength(-520))
      .force("center", forceCenter(WIDTH / 2, HEIGHT / 2))
      .force("collide", forceCollide<SimNode>().radius((d) => 24 + d.centrality * 16))
      .force("x", forceX(WIDTH / 2).strength(0.04))
      .force("y", forceY(HEIGHT / 2).strength(0.06))
      .stop();
    simRef.current = sim;

    let raf = 0;
    const loop = () => {
      if (sim.alpha() > 0.005) {
        sim.tick(2);
      }
      if (mode === "3d") angleRef.current += 0.004;
      setFrame((f) => f + 1);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      sim.stop();
    };
  }, [nodes, links, mode]);

  const toLocal = useCallback(
    (clientX: number, clientY: number) => {
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      const sx = ((clientX - rect.left) / rect.width) * WIDTH;
      const sy = ((clientY - rect.top) / rect.height) * HEIGHT;
      return { x: (sx - transform.x) / transform.k, y: (sy - transform.y) / transform.k };
    },
    [transform],
  );

  const project = useCallback(
    (n: SimNode) => {
      const x = n.x ?? 0;
      const y = n.y ?? 0;
      if (mode === "2d") return { x, y, scale: 1, depth: 0 };
      const a = angleRef.current;
      const cx = x - WIDTH / 2;
      const rx = cx * Math.cos(a) - n.z * Math.sin(a);
      const rz = cx * Math.sin(a) + n.z * Math.cos(a);
      const persp = 620 / (620 + rz);
      return {
        x: WIDTH / 2 + rx * persp,
        y: HEIGHT / 2 + (y - HEIGHT / 2) * persp,
        scale: persp,
        depth: rz,
      };
    },
    [mode],
  );

  const positions = new Map<string, { x: number; y: number; scale: number; depth: number }>();
  for (const n of nodes) positions.set(n.id, project(n));

  const neighbors = useMemo(() => {
    const focus = hover ?? selected;
    if (!focus) return null;
    const set = new Set<string>([focus]);
    for (const e of graph.edges) {
      if (e.source === focus) set.add(e.target);
      if (e.target === focus) set.add(e.source);
    }
    return set;
  }, [hover, selected, graph.edges]);

  const handlePointerMove = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    if (drag.id) {
      const p = toLocal(event.clientX, event.clientY);
      const node = nodes.find((n) => n.id === drag.id);
      if (node) {
        node.fx = p.x;
        node.fy = p.y;
        simRef.current?.alpha(0.35).restart();
        simRef.current?.stop();
      }
    } else if (drag.panning) {
      setTransform((t) => ({
        ...t,
        x: t.x + (event.clientX - drag.px),
        y: t.y + (event.clientY - drag.py),
      }));
      drag.px = event.clientX;
      drag.py = event.clientY;
    }
  };

  const endDrag = () => {
    const drag = dragRef.current;
    if (drag.id) {
      const node = nodes.find((n) => n.id === drag.id);
      if (node) {
        node.fx = null;
        node.fy = null;
      }
    }
    dragRef.current = { id: null, panning: false, px: 0, py: 0 };
  };

  const sortedNodes = mode === "3d" ? [...nodes].sort((a, b) => (positions.get(b.id)!.depth) - (positions.get(a.id)!.depth)) : nodes;

  if (graph.nodes.length === 0) {
    return (
      <div className="flex h-[420px] items-center justify-center rounded-2xl border border-white/10 bg-[#080c17] text-sm text-slate-500">
        No causal graph yet — run the pipeline to synthesise one.
      </div>
    );
  }

  return (
    <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#070b14]">
      <div className="absolute left-3 top-3 z-10 flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg border border-white/10 bg-black/50 p-0.5 backdrop-blur">
          {(["2d", "3d"] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              className={`rounded-md px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide transition ${
                mode === m ? "bg-cyan-400/90 text-slate-950" : "text-slate-300 hover:text-white"
              }`}
            >
              {m === "2d" ? "2D force" : "3D orbit"}
            </button>
          ))}
        </div>
        <button
          onClick={() => {
            setTransform({ k: 1, x: 0, y: 0 });
            simRef.current?.alpha(0.9).restart();
            simRef.current?.stop();
          }}
          className="rounded-lg border border-white/10 bg-black/50 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-300 backdrop-blur hover:text-white"
        >
          Re-simulate
        </button>
      </div>

      <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex flex-wrap gap-2 text-[10px] uppercase tracking-wide">
        {Object.entries(NODE_COLORS).map(([type, color]) => (
          <span key={type} className="flex items-center gap-1 rounded-md bg-black/40 px-1.5 py-0.5 text-slate-300 backdrop-blur">
            <span className="h-2 w-2 rounded-full" style={{ background: color }} />
            {type}
          </span>
        ))}
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="h-[560px] w-full touch-none select-none"
        onPointerDown={(e) => {
          dragRef.current = { id: null, panning: true, px: e.clientX, py: e.clientY };
        }}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerLeave={endDrag}
        onWheel={(e) => {
          const factor = e.deltaY < 0 ? 1.12 : 0.89;
          setTransform((t) => ({ ...t, k: Math.min(3, Math.max(0.35, t.k * factor)) }));
        }}
      >
        <defs>
          {["#f87171", "#34d399", "#f59e0b", "#64748b"].map((c) => (
            <marker
              key={c}
              id={`arrow-${c.slice(1)}`}
              viewBox="0 0 10 10"
              refX="10"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 0 L 10 5 L 0 10 z" fill={c} />
            </marker>
          ))}
          <radialGradient id="glow">
            <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#22d3ee" stopOpacity="0" />
          </radialGradient>
        </defs>

        <rect width={WIDTH} height={HEIGHT} fill="#070b14" />
        <circle cx={WIDTH / 2} cy={HEIGHT / 2} r={260} fill="url(#glow)" />

        <g transform={`translate(${transform.x},${transform.y}) scale(${transform.k})`}>
          {links.map((l, i) => {
            const s = positions.get((l.source as SimNode).id);
            const t = positions.get((l.target as SimNode).id);
            if (!s || !t) return null;
            const focusActive = Boolean(neighbors);
            const active =
              !focusActive ||
              (neighbors!.has((l.source as SimNode).id) && neighbors!.has((l.target as SimNode).id));
            const color = edgeColor(l.relation);
            const dx = t.x - s.x;
            const dy = t.y - s.y;
            const dist = Math.hypot(dx, dy) || 1;
            const targetR = 12 + (l.target as SimNode).centrality * 12;
            const ex = t.x - (dx / dist) * targetR;
            const ey = t.y - (dy / dist) * targetR;
            const mx = (s.x + ex) / 2;
            const my = (s.y + ey) / 2;
            return (
              <g key={`${l.relation}-${i}`} opacity={active ? 1 : 0.12}>
                <line
                  x1={s.x}
                  y1={s.y}
                  x2={ex}
                  y2={ey}
                  stroke={color}
                  strokeWidth={0.8 + l.confidence * 2.2}
                  strokeOpacity={0.75}
                  markerEnd={`url(#arrow-${color.slice(1)})`}
                />
                {(focusActive && active) || links.length <= 18 ? (
                  <text
                    x={mx}
                    y={my - 4}
                    textAnchor="middle"
                    className="fill-slate-300"
                    style={{ fontSize: 8, letterSpacing: 0.4 }}
                  >
                    {l.relation}
                  </text>
                ) : null}
              </g>
            );
          })}

          {sortedNodes.map((n) => {
            const p = positions.get(n.id)!;
            const r = (10 + n.centrality * 14) * (mode === "3d" ? p.scale : 1);
            const dim = neighbors && !neighbors.has(n.id);
            const color = NODE_COLORS[n.type] ?? "#94a3b8";
            return (
              <g
                key={n.id}
                transform={`translate(${p.x},${p.y})`}
                opacity={dim ? 0.15 : 1}
                style={{ cursor: "pointer" }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  dragRef.current = { id: n.id, panning: false, px: e.clientX, py: e.clientY };
                }}
                onPointerEnter={() => setHover(n.id)}
                onPointerLeave={() => setHover(null)}
                onClick={(e) => {
                  e.stopPropagation();
                  const next = selected === n.id ? null : n.id;
                  setSelected(next);
                  onSelect?.(next);
                }}
              >
                <circle r={r + 5} fill={color} opacity={selected === n.id ? 0.35 : 0.12} />
                <circle
                  r={r}
                  fill={color}
                  stroke={selected === n.id ? "#ffffff" : "rgba(255,255,255,0.35)"}
                  strokeWidth={selected === n.id ? 2 : 1}
                />
                <text
                  y={r + 11}
                  textAnchor="middle"
                  className="fill-slate-100"
                  style={{ fontSize: Math.max(8, 10 * (mode === "3d" ? p.scale : 1)), fontWeight: 600 }}
                >
                  {n.id.length > 22 ? `${n.id.slice(0, 21)}…` : n.id}
                </text>
              </g>
            );
          })}
        </g>
      </svg>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-black/30 px-4 py-2 text-[11px] text-slate-400">
        <span>
          {graph.nodes.length} nodes · {graph.edges.length} directed edges · drag nodes, scroll to zoom
        </span>
        <span>
          {hover ?? selected
            ? `focus: ${hover ?? selected}`
            : "hover a node to isolate its causal neighbourhood"}
        </span>
      </div>
    </div>
  );
}
