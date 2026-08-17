"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PdbLigand, ProteinInfo, ProteinStructure } from "@/lib/protein";

type Interaction = {
  source: string;
  relation: string;
  target: string;
  confidence: number;
};

type ResidueHit = {
  resn: string;
  resi: number;
  chain: string;
  elem: string;
  atom: string;
  ss: string;
  hetflag: boolean;
};

const REPS: { key: string; label: string; icon: string }[] = [
  { key: "cartoon", label: "Cartoon", icon: "🧬" },
  { key: "surface", label: "Surface", icon: "🫧" },
  { key: "sticks", label: "Sticks", icon: "🥢" },
  { key: "spheres", label: "Spheres", icon: "🔮" },
  { key: "ribbon", label: "Ribbon", icon: "🎗" },
];

const COLORS: { key: string; label: string }[] = [
  { key: "spectrum", label: "Spectrum" },
  { key: "chain", label: "Chain" },
  { key: "ssJmol", label: "Structure" },
  { key: "hydrophobicity", label: "Hydrophobicity" },
];

const STAGES = [
  "Contacting UniProt…",
  "Fetching experimental structures…",
  "Loading PDB coordinates…",
  "Rendering 3D model…",
];

export default function ProteinViewer({
  protein,
  interactions,
  onClose,
}: {
  protein: string;
  interactions: Interaction[];
  onClose: () => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<any>(null);
  const modelRef = useRef<string | null>(null);
  const repRef = useRef("cartoon");
  const colorRef = useRef("spectrum");
  const spinRef = useRef(false);
  const structureIdxRef = useRef(0);

  const [info, setInfo] = useState<ProteinInfo | null>(null);
  const [stage, setStage] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pdb, setPdb] = useState<string | null>(null);
  const [ligands, setLigands] = useState<PdbLigand[]>([]);
  const [atomCount, setAtomCount] = useState(0);
  const [structureIdx, setStructureIdx] = useState(0);
  const [rep, setRep] = useState("cartoon");
  const [color, setColor] = useState("spectrum");
  const [spin, setSpin] = useState(false);
  const [residue, setResidue] = useState<ResidueHit | null>(null);
  const [showInfo, setShowInfo] = useState(true);
  const [rendered, setRendered] = useState(false);

  const structures: ProteinStructure[] = useMemo(() => {
    const list = info?.structures ?? [];
    if (info?.uniprotId) {
      list.push({
        pdbId: `AF-${info.uniprotId}`,
        title: "AlphaFold predicted model",
        method: "Predicted",
        resolution: null,
        depositionDate: null,
        polymerCount: 1,
        predicted: true,
      });
    }
    return list;
  }, [info]);

  /* ---------------- lookup ---------------- */
  useEffect(() => {
    let cancelled = false;
    setStage(0);
    setError(null);
    setRendered(false);

    (async () => {
      const t = window.setInterval(() => {
        setStage((s) => (s < STAGES.length - 1 ? s + 1 : s));
      }, 1100);

      try {
        const res = await fetch(`/api/protein?node=${encodeURIComponent(protein)}`);
        const json = (await res.json()) as { info?: ProteinInfo; error?: string };
        if (cancelled) return;
        if (!res.ok || !json.info) throw new Error(json.error ?? "Protein lookup failed");
        setInfo(json.info);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Lookup failed");
      } finally {
        window.clearInterval(t);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [protein]);

  /* ---------------- 3D viewer ---------------- */
  const applyStyle = useCallback((viewer: any, repKey: string, colorKey: string) => {
    viewer.removeAllSurfaces();
    viewer.setStyle({}, {});
    if (repKey === "cartoon") {
      viewer.setStyle({}, { cartoon: { color: colorKey, opacity: 0.95 } });
    } else if (repKey === "surface") {
      viewer.setStyle({}, { cartoon: { color: colorKey, opacity: 0.35 } });
      viewer.addSurface("VDW", { opacity: 0.55, colorscheme: colorKey }, { hetflag: false });
    } else if (repKey === "sticks") {
      viewer.setStyle({}, { stick: { radius: 0.2, colorscheme: "element" } });
    } else if (repKey === "spheres") {
      viewer.setStyle({}, { sphere: { scale: 0.2, colorscheme: "element" } });
    } else if (repKey === "ribbon") {
      viewer.setStyle({}, { ribbon: { color: colorKey } });
    }
    // Always render bound ligands prominently
    viewer.setStyle({ hetflag: true }, { stick: { radius: 0.22, colorscheme: "element" } });
    viewer.render();
  }, []);

  const loadStructure = useCallback(
    async (index: number) => {
      if (!structures[index]) return;
      const target = structures[index];
      setStructureIdx(index);
      structureIdxRef.current = index;
      setStage(2);
      setError(null);
      setResidue(null);

      try {
        const res = await fetch(`/api/protein/pdb/${target.pdbId}`);
        const json = (await res.json()) as { ok?: boolean; pdb?: string; ligands?: PdbLigand[]; atomCount?: number; error?: string };
        if (!res.ok || !json.pdb) throw new Error(json.error ?? "Structure fetch failed");
        setPdb(json.pdb);
        setLigands(json.ligands ?? []);
        setAtomCount(json.atomCount ?? 0);
        setStage(3);
        setRendered(false);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Structure fetch failed");
      }
    },
    [structures],
  );

  useEffect(() => {
    if (!info) return;
    if (structures.length === 0) return;
    void loadStructure(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info]);

  useEffect(() => {
    if (!pdb || !containerRef.current) return;
    const el = containerRef.current;

    (async () => {
      const mod = await import("3dmol");
      const $3Dmol = (mod as any).default ?? mod;

      el.innerHTML = "";
      const width = el.clientWidth || 900;
      const height = el.clientHeight || 640;
      const viewer = $3Dmol.createViewer(el, {
        backgroundColor: 0x0a0f1e,
        antialias: true,
        width,
        height,
      });

      viewer.addModel(pdb, "pdb");
      applyStyle(viewer, repRef.current, colorRef.current);
      viewer.zoomTo();
      viewer.render();
      if (spinRef.current) viewer.spin(true);
      setRendered(true);

      viewer.setClickable({}, true, (atom: any) => {
        setResidue({
          resn: atom.resn,
          resi: atom.resi,
          chain: atom.chain,
          elem: atom.elem,
          atom: atom.atom,
          ss: atom.ss ?? "",
          hetflag: Boolean(atom.hetflag),
        });
        viewer.render();
      });

      viewerRef.current = viewer;
      modelRef.current = pdb;
    })();

    const onResize = () => {
      const v = viewerRef.current;
      if (v && el.clientWidth > 0) v.resize();
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      if (viewerRef.current) viewerRef.current.clear();
      viewerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdb]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const setRepAndStyle = (key: string) => {
    setRep(key);
    repRef.current = key;
    if (viewerRef.current) applyStyle(viewerRef.current, key, colorRef.current);
  };

  const setColorAndStyle = (key: string) => {
    setColor(key);
    colorRef.current = key;
    if (viewerRef.current) applyStyle(viewerRef.current, repRef.current, key);
  };

  const toggleSpin = () => {
    const next = !spin;
    setSpin(next);
    spinRef.current = next;
    if (viewerRef.current) viewerRef.current.spin(next);
  };

  const zoomToLigand = (lig: PdbLigand) => {
    const v = viewerRef.current;
    if (!v) return;
    v.zoomTo({ resn: lig.name, chain: lig.chain, resi: lig.resSeq });
    v.render();
  };

  const involved = useMemo(() => {
    if (!info) return [];
    return interactions.filter(
      (i) =>
        i.source === protein ||
        i.target === protein ||
        (info.gene && (i.source.includes(info.gene) || i.target.includes(info.gene))),
    );
  }, [interactions, info, protein]);

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 flex h-dscreen flex-col bg-[#05070f]"
      >
        {/* header */}
        <header className="safe-top flex items-center justify-between gap-2 border-b border-white/10 bg-black/40 px-3 py-2 sm:px-5 sm:py-3">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
              Real 3D protein simulation · RCSB PDB + UniProt + AlphaFold
            </p>
            <h2 className="truncate text-lg font-bold text-white">{info?.name ?? protein}</h2>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {info?.uniprotId ? (
              <a
                href={info.uniprotUrl ?? "#"}
                target="_blank"
                rel="noreferrer"
                className="rounded-full border border-white/15 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
              >
                UniProt {info.uniprotId} ↗
              </a>
            ) : null}
            <button
              onClick={() => setShowInfo((v) => !v)}
              className="rounded-full border border-white/15 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
            >
              {showInfo ? "Hide info" : "ℹ️ Info"}
            </button>
            <button
              onClick={onClose}
              className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20"
              aria-label="Close"
            >
              ✕
            </button>
          </div>
        </header>

        {/* controls */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-white/10 bg-black/30 px-3 py-2 sm:gap-2 sm:px-5 sm:py-2.5">
          <div className="flex rounded-full border border-white/15 p-0.5">
            {REPS.map((r) => (
              <button
                key={r.key}
                onClick={() => setRepAndStyle(r.key)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  rep === r.key ? "bg-white text-slate-950" : "text-slate-300 hover:text-white"
                }`}
              >
                {r.icon} {r.label}
              </button>
            ))}
          </div>
          <select
            value={color}
            onChange={(e) => setColorAndStyle(e.target.value)}
            className="rounded-full border border-white/15 bg-black/40 px-3 py-1.5 text-xs font-medium text-slate-200 outline-none"
          >
            {COLORS.map((c) => (
              <option key={c.key} value={c.key} className="bg-slate-900">
                Color: {c.label}
              </option>
            ))}
          </select>
          <button
            onClick={toggleSpin}
            className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
              spin ? "border-cyan-400/50 bg-cyan-400/15 text-cyan-300" : "border-white/15 text-slate-200 hover:bg-white/10"
            }`}
          >
            {spin ? "⏸ Stop spin" : "▶ Spin"}
          </button>
          <button
            onClick={() => {
              const v = viewerRef.current;
              if (v) {
                v.zoomTo();
                v.render();
              }
            }}
            className="rounded-full border border-white/15 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
          >
            ⊙ Reset view
          </button>
          <button
            onClick={() => {
              const v = viewerRef.current;
              if (v) {
                v.zoom(1.35);
                v.render();
              }
            }}
            className="rounded-full border border-white/15 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
          >
            ＋
          </button>
          <button
            onClick={() => {
              const v = viewerRef.current;
              if (v) {
                v.zoom(0.74);
                v.render();
              }
            }}
            className="rounded-full border border-white/15 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
          >
            －
          </button>

          {/* structure selector */}
          <div className="ml-auto flex max-w-[45%] flex-wrap justify-end gap-1.5">
            {structures.map((s, i) => (
              <button
                key={s.pdbId}
                onClick={() => void loadStructure(i)}
                disabled={!rendered && structureIdx === i}
                className={`rounded-full px-3 py-1.5 text-[11px] font-mono font-semibold transition ${
                  structureIdx === i
                    ? "bg-gradient-to-r from-cyan-500 to-violet-500 text-white"
                    : "border border-white/15 text-slate-300 hover:bg-white/10"
                }`}
              >
                {s.predicted ? "AF2 model" : s.pdbId}
              </button>
            ))}
          </div>
        </div>

        {/* body */}
        <div className="flex min-h-0 flex-1">
          {/* viewer */}
          <div className="relative min-w-0 flex-1">
            <div ref={containerRef} className="absolute inset-0" />
            {!pdb && !error ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#05070f]">
                <div className="relative h-14 w-14">
                  <div className="absolute inset-0 animate-spin rounded-full border-2 border-cyan-400/30 border-t-cyan-400" />
                  <div className="absolute inset-2 animate-pulse rounded-full border border-violet-400/40" />
                </div>
                <p className="font-mono text-sm text-cyan-300">{STAGES[stage]}</p>
                <p className="text-xs text-slate-500">free open-data APIs — no key needed</p>
              </div>
            ) : null}
            {error ? (
              <div className="absolute inset-0 flex items-center justify-center bg-[#05070f] p-6">
                <div className="max-w-md rounded-2xl border border-rose-500/30 bg-rose-500/10 p-5 text-center">
                  <p className="text-sm text-rose-200">{error}</p>
                  <button
                    onClick={onClose}
                    className="mt-3 rounded-full bg-white/10 px-4 py-2 text-xs font-semibold text-white"
                  >
                    Close
                  </button>
                </div>
              </div>
            ) : null}

            {/* residue tooltip */}
            {residue ? (
              <div className="absolute left-4 top-4 rounded-xl border border-white/10 bg-black/70 px-3.5 py-2.5 backdrop-blur">
                <p className="text-sm font-bold text-white">
                  {residue.hetflag ? "💊 Ligand" : "Amino acid"}{" "}
                  <span className="font-mono text-cyan-300">{residue.resn}</span>
                </p>
                <p className="mt-0.5 font-mono text-xs text-slate-300">
                  chain {residue.chain} · residue {residue.resi}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-400">
                  {residue.elem} · {residue.atom}
                  {residue.ss ? ` · ${residue.ss}` : ""}
                </p>
              </div>
            ) : null}

            {/* stats */}
            {rendered ? (
              <div className="absolute bottom-3 left-4 rounded-full border border-white/10 bg-black/60 px-3 py-1.5 text-[11px] text-slate-300 backdrop-blur">
                {structures[structureIdx]?.pdbId} · {atomCount.toLocaleString()} atoms ·{" "}
                {ligands.length} ligand groups
                <span className="ml-2 text-slate-500">click any atom for details</span>
              </div>
            ) : null}
          </div>

          {/* info panel — always mounted, animated in on mobile */}
          <aside
            className={`fixed inset-y-0 right-0 z-40 w-[92vw] max-w-sm overflow-y-auto border-l border-white/10 bg-black/95 p-5 shadow-2xl transition-transform lg:static lg:z-auto lg:block lg:w-[340px] lg:max-w-none lg:translate-x-0 lg:bg-black/30 lg:shadow-none ${
              showInfo ? "translate-x-0" : "translate-x-full lg:translate-x-0"
            }`}
          >
              {info ? (
                <div className="space-y-5">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                      Protein
                    </p>
                    <h3 className="mt-1 text-base font-bold text-white">{info.name}</h3>
                    <p className="mt-0.5 text-xs text-slate-400">
                      {info.gene} · {info.organism}
                      {info.length ? ` · ${info.length} aa` : ""}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">{info.note}</p>
                  </div>

                  {info.function ? (
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                        Function (UniProt)
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-300">{info.function}</p>
                    </div>
                  ) : null}

                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                      Structures
                    </p>
                    <ul className="mt-2 space-y-2">
                      {structures.map((s) => (
                        <li
                          key={s.pdbId}
                          onClick={() => void loadStructure(structures.indexOf(s))}
                          className={`cursor-pointer rounded-xl border p-3 transition ${
                            structureIdx === structures.indexOf(s)
                              ? "border-cyan-400/50 bg-cyan-400/10"
                              : "border-white/10 bg-black/30 hover:border-white/25"
                          }`}
                        >
                          <p className="font-mono text-xs font-bold text-cyan-300">{s.pdbId}</p>
                          <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-slate-300">
                            {s.title}
                          </p>
                          <p className="mt-1 text-[10px] text-slate-500">
                            {s.method}
                            {s.resolution ? ` · ${s.resolution.toFixed(1)} Å` : ""}
                            {s.predicted ? " · AlphaFold" : ""}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                      Bound ligands · cofactors · drugs
                    </p>
                    {ligands.length === 0 ? (
                      <p className="mt-1 text-xs text-slate-500">None detected in this structure.</p>
                    ) : (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {ligands.slice(0, 18).map((lig) => (
                          <button
                            key={`${lig.name}-${lig.chain}-${lig.resSeq}`}
                            onClick={() => zoomToLigand(lig)}
                            title={`chain ${lig.chain} · residue ${lig.resSeq} · ${lig.count} atoms`}
                            className="rounded-full border border-violet-400/40 bg-violet-400/10 px-2.5 py-1 font-mono text-[11px] font-semibold text-violet-300 hover:bg-violet-400/20"
                          >
                            {lig.name}
                            <span className="ml-1 text-[9px] opacity-60">×{lig.count}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    <p className="mt-2 text-[10px] text-slate-500">
                      Click a ligand to zoom to its binding pocket.
                    </p>
                  </div>

                  {involved.length > 0 ? (
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                        Pathway interactions (this run)
                      </p>
                      <ul className="mt-2 space-y-1.5">
                        {involved.slice(0, 8).map((i, idx) => (
                          <li key={idx} className="rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-[11px] text-slate-300">
                            <span className="font-semibold text-cyan-300">{i.source}</span>{" "}
                            <span className="text-violet-300">{i.relation}</span>{" "}
                            <span className="font-semibold text-emerald-300">{i.target}</span>
                            <span className="ml-1.5 text-[9px] text-slate-500">
                              conf {i.confidence.toFixed(2)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  <div className="flex flex-wrap gap-2">
                    {info.uniprotUrl ? (
                      <a
                        href={info.uniprotUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-full bg-[#0071e3] px-3.5 py-1.5 text-xs font-semibold text-white hover:brightness-110"
                      >
                        UniProt ↗
                      </a>
                    ) : null}
                    {info.alphafoldUrl ? (
                      <a
                        href={info.alphafoldUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-full border border-white/15 px-3.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
                      >
                        AlphaFold ↗
                      </a>
                    ) : null}
                    {structures[structureIdx] && !structures[structureIdx].predicted ? (
                      <a
                        href={`https://www.rcsb.org/structure/${structures[structureIdx].pdbId}`}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-full border border-white/15 px-3.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
                      >
                        RCSB PDB ↗
                      </a>
                    ) : null}
                  </div>
                </div>
              ) : (
                <div className="space-y-3 pt-2">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="h-20 animate-pulse rounded-xl bg-white/5" />
                  ))}
                </div>
              )}
          </aside>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
