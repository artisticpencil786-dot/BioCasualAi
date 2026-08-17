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
import { AnimatePresence, motion } from "framer-motion";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CausalGraph, GraphEdge, GraphNode } from "@/lib/graph";
import { INHIBITORY_RELATIONS, NODE_COLORS } from "@/lib/types";

type ViewMode = "2d" | "3d" | "summary";

type SimNode = SimulationNodeDatum &
  GraphNode & { z: number; fx: number | null; fy: number | null };

type SimLink = SimulationLinkDatum<SimNode> & {
  relation: string;
  confidence: number;
};

export type ExportHandle = { svg: SVGSVGElement | null; label: string };

interface Props {
  graph: CausalGraph;
  onSelect?: (nodeId: string | null) => void;
  selectedNode?: string | null;
  simpleMode?: boolean;
  onExportRef?: (handle: ExportHandle) => void;
  highlightTerms?: string[];
  /** Open the real 3D protein structure for a node. */
  onView3D?: (nodeId: string) => void;
}

const HEIGHT = 560;
const HEIGHT_MOBILE = 380;
const PAD = 54;

function edgeStroke(relation: string): string {
  if (INHIBITORY_RELATIONS.has(relation)) return "#ff453a";
  if (relation === "associated_with") return "#8e8e93";
  if (relation === "causes") return "#ff9f0a";
  return "#30d158";
}

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function nodeMatchesHighlights(nodeId: string, terms: string[]): boolean {
  if (terms.length === 0) return false;
  const n = norm(nodeId);
  if (!n) return false;
  return terms.some((raw) => {
    const t = norm(raw);
    if (!t) return false;
    if (n === t || n.includes(t) || t.includes(n)) return true;
    const words = t.split(" ").filter((w) => w.length > 3);
    return words.some((w) => n.includes(w));
  });
}

export default function GraphVisualization({
  graph,
  onSelect,
  selectedNode = null,
  simpleMode = false,
  onExportRef,
  highlightTerms = [],
  onView3D,
}: Props) {
  const [viewMode, setViewMode] = useState<ViewMode>("2d");
  const [tick, setTick] = useState(0);
  const [hovered, setHovered] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [size, setSize] = useState({ w: 900, h: HEIGHT });

  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const simRef = useRef<Simulation<SimNode, SimLink> | null>(null);
  const nodesRef = useRef<SimNode[]>([]);
  const angleRef = useRef(0);
  const dragNode = useRef<string | null>(null);
  const panning = useRef<{ active: boolean; x: number; y: number }>({
    active: false,
    x: 0,
    y: 0,
  });

  /* ---------------- responsive sizing ---------------- */
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => {
      const w = Math.max(280, el.clientWidth);
      const h = window.innerWidth < 640 ? HEIGHT_MOBILE : HEIGHT;
      setSize({ w, h });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const width = size.w;
  const height = size.h;

  /* ---------------- build simulation ---------------- */
  const links = useMemo<SimLink[]>(() => {
    return graph.edges.map((e: GraphEdge) => ({
      source: e.source,
      target: e.target,
      relation: e.relation,
      confidence: e.confidence,
    }));
  }, [graph.edges]);

  useEffect(() => {
    if (graph.nodes.length === 0) return;

    const radius = Math.min(width, height) * 0.34;
    nodesRef.current = graph.nodes.map((n, i) => {
      const a = (i / Math.max(1, graph.nodes.length)) * Math.PI * 2;
      return {
        ...n,
        x: width / 2 + Math.cos(a) * radius + (Math.random() - 0.5) * 20,
        y: height / 2 + Math.sin(a) * radius + (Math.random() - 0.5) * 20,
        z: Math.sin(i * 1.7) * Math.min(width, height) * 0.18,
        vx: 0,
        vy: 0,
        fx: null,
        fy: null,
      };
    });

    const sim = forceSimulation<SimNode>(nodesRef.current)
      .force(
        "link",
        forceLink<SimNode, SimLink>(links)
          .id((d) => d.id)
          .distance((l) => 150 - 55 * l.confidence)
          .strength(0.5),
      )
      .force("charge", forceManyBody<SimNode>().strength(-620))
      .force("center", forceCenter(width / 2, height / 2).strength(0.9))
      .force("x", forceX<SimNode>(width / 2).strength(0.05))
      .force("y", forceY<SimNode>(height / 2).strength(0.08))
      .force(
        "collide",
        forceCollide<SimNode>().radius((d) => 26 + d.centrality * 14),
      )
      .stop();

    // The sim stays stopped: our own rAF loop drives it so rendering and
    // physics advance in lock-step (and never double-tick).
    sim.stop();
    sim.alpha(1);
    simRef.current = sim;
    return () => {
      sim.stop();
      simRef.current = null;
    };
  }, [graph.nodes, links, width, height]);

  /* ---------------- render loop ---------------- */
  useEffect(() => {
    let raf = 0;
    let last = 0;
    const loop = (t: number) => {
      const sim = simRef.current;
      if (sim && viewMode === "2d") {
        if (sim.alpha() > 0.004) sim.tick(1);
        for (const n of nodesRef.current) {
          if (n.fx !== null) n.x = n.fx;
          if (n.fy !== null) n.y = n.fy;
          n.x = Math.min(width - PAD, Math.max(PAD, n.x ?? width / 2));
          n.y = Math.min(height - PAD, Math.max(PAD, n.y ?? height / 2));
        }
      }
      if (viewMode === "3d") angleRef.current += 0.0045;
      if (t - last > 32) {
        last = t;
        setTick((v) => v + 1);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [viewMode, width, height]);

  /* ---------------- expose svg for export ---------------- */
  useEffect(() => {
    onExportRef?.({ svg: svgRef.current, label: "causal-graph" });
  }, [onExportRef, size, viewMode]);

  /* ---------------- projection ---------------- */
  const project = useCallback(
    (n: SimNode) => {
      const x = n.x ?? width / 2;
      const y = n.y ?? height / 2;
      if (viewMode === "2d") return { x, y, s: 1, depth: 0 };
      const a = angleRef.current;
      const cx = x - width / 2;
      const rx = cx * Math.cos(a) - n.z * Math.sin(a);
      const rz = cx * Math.sin(a) + n.z * Math.cos(a);
      const persp = 700 / (700 + rz);
      return {
        x: width / 2 + rx * persp,
        y: height / 2 + (y - height / 2) * persp,
        s: Math.max(0.35, persp),
        depth: rz,
      };
    },
    [viewMode, width, height],
  );

  const positions = useMemo(() => {
    const map = new Map<string, { x: number; y: number; s: number; depth: number }>();
    for (const n of nodesRef.current) map.set(n.id, project(n));
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, tick, nodesRef.current.length]);

  const focus = hovered ?? selectedNode;
  const neighbourhood = useMemo(() => {
    if (!focus) return null;
    const set = new Set<string>([focus]);
    for (const e of graph.edges) {
      if (e.source === focus) set.add(e.target);
      if (e.target === focus) set.add(e.source);
    }
    return set;
  }, [focus, graph.edges]);

  const orderedNodes = useMemo(() => {
    const list = [...nodesRef.current];
    if (viewMode === "3d") {
      list.sort((a, b) => (positions.get(b.id)?.depth ?? 0) - (positions.get(a.id)?.depth ?? 0));
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, positions, nodesRef.current.length]);

  /* ---------------- interactions ---------------- */
  const toSvgPoint = useCallback(
    (clientX: number, clientY: number) => {
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      const sx = ((clientX - rect.left) / rect.width) * width;
      const sy = ((clientY - rect.top) / rect.height) * height;
      return { x: (sx - pan.x - width / 2) / zoom + width / 2, y: (sy - pan.y - height / 2) / zoom + height / 2 };
    },
    [pan, zoom, width, height],
  );

  const onPointerMove = (e: React.PointerEvent) => {
    if (dragNode.current) {
      const p = toSvgPoint(e.clientX, e.clientY);
      const n = nodesRef.current.find((v) => v.id === dragNode.current);
      if (n) {
        n.fx = Math.min(width - PAD, Math.max(PAD, p.x));
        n.fy = Math.min(height - PAD, Math.max(PAD, p.y));
        simRef.current?.alpha(0.45);
      }
    } else if (panning.current.active) {
      setPan({
        x: e.clientX - panning.current.x,
        y: e.clientY - panning.current.y,
      });
    }
  };

  const endInteraction = () => {
    if (dragNode.current) {
      const n = nodesRef.current.find((v) => v.id === dragNode.current);
      if (n) {
        n.fx = null;
        n.fy = null;
      }
      simRef.current?.alpha(0.3);
    }
    dragNode.current = null;
    panning.current.active = false;
  };

  /* ---------------- summary view ---------------- */
  if (simpleMode || viewMode === "summary") {
    const byType = new Map<string, number>();
    for (const n of graph.nodes) byType.set(n.type, (byType.get(n.type) ?? 0) + 1);
    const drugs = graph.nodes.filter((n) => n.type === "Drug").length;
    const hubs = [...graph.nodes].sort((a, b) => b.degree - a.degree).slice(0, 5);

    return (
      <div className="glass-card rounded-3xl p-8">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
          <Stat icon="🧬" value={graph.nodes.length} label="Biological entities" />
          <Stat icon="🔗" value={graph.edges.length} label="Causal links" />
          <Stat icon="💊" value={drugs} label="Drugs found" />
          <Stat
            icon="⚡"
            value={[...byType.entries()].sort((a, b) => b[1] - a[1])[0]?.[1] ?? 0}
            label={`Mostly ${[...byType.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "—"}`}
          />
        </div>
        <h4 className="text-sm font-semibold text-muted-foreground mb-2 uppercase tracking-wide">
          Biggest connectors
        </h4>
        <div className="space-y-2">
          {hubs.map((n) => (
            <div key={n.id} className="flex items-center gap-3">
              <span
                className="h-2.5 w-2.5 rounded-full shrink-0"
                style={{ background: NODE_COLORS[n.type] ?? "#8e8e93" }}
              />
              <span className="text-sm font-medium w-40 truncate">{n.id}</span>
              <div className="flex-1 h-1.5 rounded-full bg-secondary overflow-hidden">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.max(8, n.centrality * 100)}%`,
                    background: NODE_COLORS[n.type] ?? "#8e8e93",
                  }}
                />
              </div>
              <span className="text-xs text-muted-foreground w-16 text-right">
                {n.degree} links
              </span>
            </div>
          ))}
        </div>
        {!simpleMode && (
          <button onClick={() => setViewMode("2d")} className="btn-primary mt-8">
            Explore interactive graph
          </button>
        )}
      </div>
    );
  }

  if (graph.nodes.length === 0) {
    return (
      <div className="glass-card rounded-3xl p-14 flex flex-col items-center justify-center text-center">
        <div className="h-16 w-16 rounded-2xl bg-secondary flex items-center justify-center mb-4 text-2xl">
          🧬
        </div>
        <h3 className="text-lg font-semibold mb-2">No graph data yet</h3>
        <p className="text-sm text-muted-foreground max-w-sm">
          Run an analysis to map cause-and-effect relationships from biomedical literature.
        </p>
      </div>
    );
  }

  const showLabels = zoom > 0.65 || Boolean(focus);

  return (
    <div className="glass-card rounded-3xl overflow-hidden">
      {/* toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-3 py-2 sm:gap-3 sm:px-5 sm:py-3">
        <div className="flex items-center gap-1 bg-secondary/70 rounded-full p-1">
          {(["2d", "3d", "summary"] as ViewMode[]).map((m) => (
            <button
              key={m}
              onClick={() => setViewMode(m)}
              className={`px-4 py-1.5 rounded-full text-xs font-medium transition-all ${
                viewMode === m
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {m === "2d" ? "2D Force" : m === "3d" ? "3D Orbit" : "Summary"}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1">
          <IconBtn label="Zoom out" onClick={() => setZoom((z) => Math.max(0.35, z * 0.85))} path="M20 12H4" />
          <span className="text-xs font-medium text-muted-foreground w-11 text-center tabular-nums">
            {Math.round(zoom * 100)}%
          </span>
          <IconBtn
            label="Zoom in"
            onClick={() => setZoom((z) => Math.min(3, z * 1.18))}
            path="M12 4v16m8-8H4"
          />
          <button
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
              simRef.current?.alpha(0.9);
            }}
            className="ml-2 px-3 py-1.5 rounded-full bg-secondary text-xs font-medium hover:bg-secondary/70 transition-colors"
          >
            Reset
          </button>
        </div>
      </div>

      {/* canvas */}
      <div
        ref={wrapRef}
        className="relative overflow-hidden cursor-grab active:cursor-grabbing"
        style={{ height }}
        onPointerDown={(e) => {
          panning.current = { active: true, x: e.clientX - pan.x, y: e.clientY - pan.y };
        }}
        onPointerMove={onPointerMove}
        onPointerUp={endInteraction}
        onPointerLeave={endInteraction}
        onWheel={(e) => {
          e.preventDefault();
          setZoom((z) => Math.max(0.35, Math.min(3, z * (e.deltaY < 0 ? 1.1 : 0.9))));
        }}
      >
        <svg
          ref={svgRef}
          width="100%"
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="xMidYMid meet"
          style={{ display: "block", background: "var(--background)" }}
        >
          <defs>
            {[...new Set(graph.edges.map((e) => edgeStroke(e.relation)))].map((c) => (
              <marker
                key={c}
                id={`arw-${c.slice(1)}`}
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 0 L 10 5 L 0 10 z" fill={c} />
              </marker>
            ))}
          </defs>

          <g transform={`translate(${pan.x} ${pan.y}) translate(${width / 2} ${height / 2}) scale(${zoom}) translate(${-width / 2} ${-height / 2})`}>
            {/* edges */}
            {graph.edges.map((e, i) => {
              const a = positions.get(e.source);
              const b = positions.get(e.target);
              if (!a || !b) return null;
              const active = !neighbourhood || (neighbourhood.has(e.source) && neighbourhood.has(e.target));
              const colour = edgeStroke(e.relation);
              const dx = b.x - a.x;
              const dy = b.y - a.y;
              const dist = Math.hypot(dx, dy) || 1;
              const ra = 13;
              const rb = 16;
              const sx = a.x + (dx / dist) * ra;
              const sy = a.y + (dy / dist) * ra;
              const ex = b.x - (dx / dist) * rb;
              const ey = b.y - (dy / dist) * rb;
              const mx = (sx + ex) / 2 - (dy / dist) * 16;
              const my = (sy + ey) / 2 + (dx / dist) * 16;
              return (
                <g key={`${e.source}-${e.target}-${i}`} opacity={active ? 1 : 0.1}>
                  <path
                    d={`M ${sx} ${sy} Q ${mx} ${my} ${ex} ${ey}`}
                    fill="none"
                    stroke={colour}
                    strokeWidth={0.9 + e.confidence * 1.9}
                    strokeOpacity={active ? 0.8 : 0.4}
                    markerEnd={`url(#arw-${colour.slice(1)})`}
                  />
                  {showLabels && active ? (
                    <text
                      x={mx}
                      y={my - 3}
                      textAnchor="middle"
                      fontSize={8}
                      fill="var(--muted-foreground)"
                      style={{ paintOrder: "stroke", stroke: "var(--background)", strokeWidth: 3 }}
                    >
                      {e.relation}
                    </text>
                  ) : null}
                </g>
              );
            })}

            {/* nodes */}
            {orderedNodes.map((n) => {
              const p = positions.get(n.id);
              if (!p) return null;
              const r = (11 + n.centrality * 13) * p.s;
              const dim = neighbourhood && !neighbourhood.has(n.id);
              const colour = NODE_COLORS[n.type] ?? "#8e8e93";
              const isFocus = hovered === n.id || selectedNode === n.id;
              const fromNotes = nodeMatchesHighlights(n.id, highlightTerms);
              return (
                <g
                  key={n.id}
                  transform={`translate(${p.x} ${p.y})`}
                  opacity={dim ? 0.16 : 1}
                  style={{ cursor: "pointer" }}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    dragNode.current = n.id;
                    simRef.current?.alpha(0.5);
                  }}
                  onPointerEnter={() => setHovered(n.id)}
                  onPointerLeave={() => setHovered(null)}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelect?.(selectedNode === n.id ? null : n.id);
                  }}
                >
                  {fromNotes ? (
                    <circle r={r + 8} fill="none" stroke="#ff9f0a" strokeWidth={2.2} opacity={0.95}>
                      <animate
                        attributeName="r"
                        values={`${r + 6};${r + 11};${r + 6}`}
                        dur="2.2s"
                        repeatCount="indefinite"
                      />
                      <animate
                        attributeName="opacity"
                        values="0.95;0.35;0.95"
                        dur="2.2s"
                        repeatCount="indefinite"
                      />
                    </circle>
                  ) : null}
                  {isFocus && <circle r={r + 9} fill={colour} opacity={0.22} />}
                  <circle
                    r={r}
                    fill={colour}
                    fillOpacity={0.92}
                    stroke={fromNotes ? "#ff9f0a" : selectedNode === n.id ? "var(--foreground)" : "var(--background)"}
                    strokeWidth={fromNotes || selectedNode === n.id ? 2.6 : 1.5}
                  />
                  <text
                    y={r + 13}
                    textAnchor="middle"
                    fontSize={11}
                    fontWeight={600}
                    fill="var(--foreground)"
                    style={{ paintOrder: "stroke", stroke: "var(--background)", strokeWidth: 3.5 }}
                  >
                    {n.id.length > 18 ? `${n.id.slice(0, 17)}…` : n.id}
                  </text>
                  {fromNotes ? (
                    <text
                      y={-r - 8}
                      textAnchor="middle"
                      fontSize={7}
                      fontWeight={700}
                      fill="#c77700"
                    >
                      from notes
                    </text>
                  ) : null}
                  {showLabels ? (
                    <text
                      y={r + 24}
                      textAnchor="middle"
                      fontSize={7.5}
                      fill="var(--muted-foreground)"
                      style={{ paintOrder: "stroke", stroke: "var(--background)", strokeWidth: 3 }}
                    >
                      {n.type.toUpperCase()}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </g>
        </svg>

        {/* legend */}
        <div className="absolute bottom-4 left-4 glass rounded-xl px-3 py-2.5">
          <div className="text-[10px] font-semibold text-muted-foreground mb-1.5 uppercase tracking-wide">
            Entity types
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1">
            {Object.entries(NODE_COLORS).slice(0, 8).map(([type, colour]) => (
              <span key={type} className="flex items-center gap-1.5 text-[10px] text-foreground/80">
                <span className="h-2 w-2 rounded-full" style={{ background: colour }} />
                {type}
              </span>
            ))}
          </div>
        </div>

        {/* focus card */}
        <AnimatePresence>
          {focus ? (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 12 }}
              className="absolute bottom-4 right-4 glass rounded-xl px-4 py-3 max-w-[220px]"
            >
              <div className="flex items-center justify-between gap-3 mb-1">
                <span className="text-sm font-semibold truncate">{focus}</span>
                {selectedNode ? (
                  <button
                    onClick={() => onSelect?.(null)}
                    className="text-muted-foreground hover:text-foreground"
                    aria-label="Clear selection"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                ) : null}
              </div>
              {(() => {
                const n = graph.nodes.find((v) => v.id === focus);
                if (!n) return null;
                return (
                  <div className="text-[11px] text-muted-foreground space-y-0.5">
                    <div>Type · {n.type}</div>
                    <div>{n.degree} connections ({n.inDegree} in / {n.outDegree} out)</div>
                    {nodeMatchesHighlights(n.id, highlightTerms) ? (
                      <div className="text-[#c77700] dark:text-[#ff9f0a]">Matched from patient notes</div>
                    ) : null}
                    {onView3D && ["Gene", "Protein", "Drug", "Metabolite"].includes(n.type) ? (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onView3D(n.id);
                        }}
                        className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-full bg-[#0071e3] px-3 py-1.5 text-[11px] font-semibold text-white transition hover:brightness-110"
                      >
                        🧬 View real 3D structure
                      </button>
                    ) : null}
                  </div>
                );
              })()}
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>

      <div className="px-5 py-3 border-t border-border/60 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          {graph.nodes.length} entities · {graph.edges.length} relationships · drag nodes, scroll to zoom
        </span>
        <span className="flex items-center gap-3">
          <span className="flex items-center gap-1.5">
            <i className="h-2 w-2 rounded-full inline-block" style={{ background: "#30d158" }} /> activates
          </span>
          <span className="flex items-center gap-1.5">
            <i className="h-2 w-2 rounded-full inline-block" style={{ background: "#ff453a" }} /> inhibits
          </span>
          <span className="flex items-center gap-1.5">
            <i className="h-2 w-2 rounded-full inline-block" style={{ background: "#ff9f0a" }} /> causes
          </span>
        </span>
      </div>
    </div>
  );
}

function Stat({ icon, value, label }: { icon: string; value: number; label: string }) {
  return (
    <div className="text-center p-4 rounded-2xl bg-secondary/60">
      <div className="text-xl mb-1">{icon}</div>
      <div className="text-2xl font-bold text-gradient tabular-nums">{value}</div>
      <div className="text-[11px] text-muted-foreground mt-0.5">{label}</div>
    </div>
  );
}

function IconBtn({ label, onClick, path }: { label: string; onClick: () => void; path: string }) {
  return (
    <button
      aria-label={label}
      onClick={onClick}
      className="p-2 rounded-full hover:bg-secondary transition-colors text-foreground/70"
    >
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeWidth={2} d={path} />
      </svg>
    </button>
  );
}
