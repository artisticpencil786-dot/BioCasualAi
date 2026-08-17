"use client";

import type { RunDetail } from "@/lib/runs";

/* ------------------------------------------------------------------ */
/* PNG — rasterise the live SVG graph                                  */
/* ------------------------------------------------------------------ */

export async function exportGraphPng(
  svg: SVGSVGElement | null,
  filename = "biocausal-graph",
): Promise<void> {
  if (!svg) throw new Error("Graph is not ready yet");

  const clone = svg.cloneNode(true) as SVGSVGElement;
  const box = svg.viewBox.baseVal;
  const w = box?.width || svg.clientWidth || 1200;
  const h = box?.height || svg.clientHeight || 700;
  const scale = 2;

  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", String(w));
  clone.setAttribute("height", String(h));

  // Inline the theme variables so the rasterised image matches what is on screen.
  const styles = window.getComputedStyle(document.body);
  const bg = styles.backgroundColor || "#ffffff";
  const fg = styles.color || "#1d1d1f";

  const wrapper = document.createElementNS("http://www.w3.org/2000/svg", "g");
  wrapper.setAttribute("fill", fg);
  while (clone.firstChild) wrapper.appendChild(clone.firstChild);

  const root = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  root.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  root.setAttribute("width", String(w));
  root.setAttribute("height", String(h));
  root.setAttribute("viewBox", `0 0 ${w} ${h}`);

  const bgRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  bgRect.setAttribute("width", String(w));
  bgRect.setAttribute("height", String(h));
  bgRect.setAttribute("fill", bg);
  root.appendChild(bgRect);
  root.appendChild(wrapper);

  const source = new XMLSerializer().serializeToString(root);
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`;

  await new Promise<void>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = w * scale;
      canvas.height = h * scale;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("Canvas unavailable"));
        return;
      }
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error("Could not encode image"));
          return;
        }
        downloadBlob(blob, `${filename}.png`);
        resolve();
      }, "image/png");
    };
    img.onerror = () => reject(new Error("Could not rasterise graph"));
    img.src = url;
  });
}

/* ------------------------------------------------------------------ */
/* CSV — evidence table                                                */
/* ------------------------------------------------------------------ */

function csvCell(value: unknown): string {
  const str = value === null || value === undefined ? "" : String(value);
  return `"${str.replace(/"/g, '""').replace(/\r?\n/g, " ")}"`;
}

export function exportTriplesCsv(detail: RunDetail, filename?: string): void {
  const header = [
    "source",
    "source_type",
    "relation",
    "target",
    "target_type",
    "confidence",
    "supporting_quote",
    "pmid",
    "source_url",
  ];
  const rows = detail.triples.map((t) =>
    [
      t.source,
      t.sourceType,
      t.relation,
      t.target,
      t.targetType,
      t.confidence.toFixed(3),
      t.quote,
      t.pmid ?? "",
      t.sourceUrl,
    ]
      .map(csvCell)
      .join(","),
  );
  const csv = [header.join(","), ...rows].join("\n");
  downloadText(csv, `${filename ?? slug(detail.run.query)}-evidence`, ".csv", "text/csv");
}

export function exportGraphJson(detail: RunDetail, filename?: string): void {
  const payload = {
    query: detail.run.query,
    generatedAt: detail.run.createdAt,
    method: {
      searchQuery: detail.run.searchQuery ?? null,
      ingestEngine: detail.run.ingestEngine,
      inferenceEngine: detail.run.inferenceEngine,
      model: detail.run.model,
      durationMs: detail.run.durationMs,
      stages: detail.run.stages,
    },
    nodes: detail.graph.nodes,
    edges: detail.graph.edges,
    triples: detail.triples.map((t) => ({
      source: t.source,
      source_type: t.sourceType,
      relation: t.relation,
      target: t.target,
      target_type: t.targetType,
      confidence_score: t.confidence,
      supporting_quote: t.quote,
      pmid: t.pmid,
      source_url: t.sourceUrl,
    })),
    hypotheses: detail.hypotheses,
    documents: detail.documents.map((d) => ({
      pmid: d.pmid,
      title: d.title,
      url: d.url,
      journal: d.journal,
      year: d.year,
    })),
  };
  downloadText(
    JSON.stringify(payload, null, 2),
    `${filename ?? slug(detail.run.query)}-graph`,
    ".json",
    "application/json",
  );
}

/* ------------------------------------------------------------------ */
/* PDF — full research report                                          */
/* ------------------------------------------------------------------ */

export async function exportReportPdf(
  detail: RunDetail,
  svg?: SVGSVGElement | null,
): Promise<void> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 48;
  const maxW = pageW - margin * 2;
  let y = margin;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - margin) {
      doc.addPage();
      y = margin;
    }
  };

  const heading = (text: string, size = 15) => {
    ensureSpace(size + 18);
    doc.setFont("helvetica", "bold").setFontSize(size).setTextColor(20, 20, 22);
    doc.text(text, margin, y);
    y += size + 8;
    doc.setDrawColor(225, 225, 228).setLineWidth(0.7);
    doc.line(margin, y - 6, pageW - margin, y - 6);
    y += 8;
  };

  const body = (text: string, opts: { size?: number; grey?: boolean } = {}) => {
    const size = opts.size ?? 10;
    doc.setFont("helvetica", "normal").setFontSize(size);
    doc.setTextColor(opts.grey ? 90 : 35, opts.grey ? 90 : 35, opts.grey ? 95 : 37);
    const lines = doc.splitTextToSize(text, maxW) as string[];
    for (const line of lines) {
      ensureSpace(size + 4);
      doc.text(line, margin, y);
      y += size + 4;
    }
  };

  /* title block */
  doc.setFont("helvetica", "bold").setFontSize(22).setTextColor(15, 15, 17);
  doc.text("BioCausal AI — Causal Discovery Report", margin, y);
  y += 30;
  doc.setFont("helvetica", "normal").setFontSize(12).setTextColor(90, 90, 95);
  doc.text(detail.run.query, margin, y);
  y += 18;
  body(
    `Generated ${new Date().toLocaleString()} · run #${detail.run.id} · ${(detail.run.durationMs / 1000).toFixed(1)}s pipeline time`,
    { size: 9, grey: true },
  );
  y += 10;

  /* summary */
  heading("1 · Overview");
  body(
    detail.run.summary ??
      `Synthesised ${detail.triples.length} causal relationships from ${detail.documents.length} papers.`,
  );
  const counts = new Map<string, number>();
  for (const n of detail.graph.nodes) counts.set(n.type, (counts.get(n.type) ?? 0) + 1);
  body(
    `Entities: ${detail.graph.nodes.length} (${[...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${v} ${k.toLowerCase()}`)
      .join(", ")}). Directed edges: ${detail.graph.edges.length}.`,
    { grey: true },
  );
  y += 6;

  /* method */
  heading("2 · How this was found");
  const stages = detail.run.stages ?? [];
  const stageLines: [string, string][] = [
    [
      "Query construction",
      detail.run.searchQuery
        ? `PubMed boolean query: ${detail.run.searchQuery}`
        : "PubMed relevance-ranked search restricted to abstracts mentioning mechanism, signaling or mutation.",
    ],
    [
      "Literature retrieval",
      stages.find((s) => s.key === "ingest")?.detail ??
        `${detail.documents.length} peer-reviewed records retrieved via NCBI E-utilities (esearch + efetch).`,
    ],
    [
      "Entity recognition",
      "Gene/protein symbols, pathways, drugs, metabolites, phenotypes and cell types detected with a biomedical dictionary, plus in-text abbreviation resolution (e.g. \u201cheterotopic ossification (HO)\u201d).",
    ],
    [
      "Relation extraction",
      stages.find((s) => s.key === "extract")?.detail ?? `${detail.triples.length} directed causal triples extracted.`,
    ],
    [
      "Graph reasoning",
      stages.find((s) => s.key === "reason")?.detail ?? `${detail.hypotheses.length} multi-hop hypotheses generated.`,
    ],
  ];
  for (const [label, text] of stageLines) {
    ensureSpace(30);
    doc.setFont("helvetica", "bold").setFontSize(9.5).setTextColor(20, 20, 22);
    doc.text(label, margin, y);
    y += 12;
    body(text, { size: 9, grey: true });
    y += 4;
  }
  y += 4;

  /* graph image */
  if (svg) {
    try {
      const dataUrl = await rasteriseSvg(svg, 1.6);
      heading("3 · Causal network");
      const imgH = (maxW * svg.viewBox.baseVal.height) / (svg.viewBox.baseVal.width || 1);
      ensureSpace(imgH + 10);
      doc.addImage(dataUrl, "PNG", margin, y, maxW, Math.min(imgH, pageH - margin * 2));
      y += Math.min(imgH, pageH - margin * 2) + 14;
    } catch {
      /* image optional */
    }
  }

  /* hubs */
  heading("4 · Key network hubs");
  const hubs = [...detail.graph.nodes].sort((a, b) => b.degree - a.degree).slice(0, 8);
  for (const n of hubs) {
    ensureSpace(16);
    doc.setFont("helvetica", "normal").setFontSize(9.5).setTextColor(35, 35, 37);
    doc.text(`${n.id} (${n.type}) — ${n.degree} links, ${n.inDegree} in / ${n.outDegree} out`, margin, y);
    y += 14;
  }
  y += 8;

  /* hypotheses */
  if (detail.hypotheses.length > 0) {
    heading("5 · Drug repurposing hypotheses");
    for (const h of detail.hypotheses.slice(0, 8)) {
      ensureSpace(40);
      doc.setFont("helvetica", "bold").setFontSize(10).setTextColor(20, 20, 22);
      doc.text(`${h.drug} → ${h.endpoint}  (${h.hops} hops, score ${h.score.toFixed(2)})`, margin, y);
      y += 14;
      if (h.chain) body(h.chain.replace(/—\[/g, "-[").replace(/\]→/g, "]->"), { size: 8.5, grey: true });
      if (h.rationale) body(h.rationale, { size: 8.5, grey: true });
      y += 6;
    }
    y += 6;
  }

  /* evidence table */
  heading(`${detail.hypotheses.length > 0 ? 6 : 5} · Evidence table`);
  doc.setFont("helvetica", "bold").setFontSize(8).setTextColor(120, 120, 125);
  doc.text("SOURCE", margin, y);
  doc.text("RELATION", margin + 150, y);
  doc.text("TARGET", margin + 250, y);
  doc.text("CONF", pageW - margin - 60, y);
  y += 12;
  for (const t of detail.triples.slice(0, 40)) {
    ensureSpace(14);
    doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(40, 40, 44);
    const src = doc.splitTextToSize(t.source, 140) as string[];
    const tgt = doc.splitTextToSize(t.target, 180) as string[];
    doc.text(src[0] ?? "", margin, y);
    doc.text(t.relation.slice(0, 22), margin + 150, y);
    doc.text(tgt[0] ?? "", margin + 250, y);
    doc.text(t.confidence.toFixed(2), pageW - margin - 55, y);
    y += 12;
    if (t.pmid) {
      ensureSpace(10);
      doc.setFontSize(7).setTextColor(120, 120, 125);
      doc.text(`PMID ${t.pmid}`, margin + 6, y);
      y += 10;
    }
  }
  y += 8;

  /* sources */
  heading(`${detail.hypotheses.length > 0 ? 7 : 6} · Source literature`);
  for (const d of detail.documents) {
    ensureSpace(30);
    doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(35, 35, 37);
    const title = doc.splitTextToSize(d.title, maxW) as string[];
    doc.text(title[0] ?? "", margin, y);
    y += 12;
    doc.setFontSize(8).setTextColor(120, 120, 125);
    const meta = [d.journal, d.year, d.pmid ? `PMID ${d.pmid}` : null, d.url]
      .filter(Boolean)
      .join(" · ");
    const metaLines = doc.splitTextToSize(meta, maxW) as string[];
    for (const line of metaLines.slice(0, 2)) {
      ensureSpace(11);
      doc.text(line, margin, y);
      y += 10;
    }
    y += 6;
  }

  ensureSpace(30);
  doc.setFont("helvetica", "italic").setFontSize(8).setTextColor(140, 140, 145);
  doc.text(
    "Generated by BioCausal AI from PubMed abstracts. Hypotheses are literature-derived and require experimental validation. Not medical advice.",
    margin,
    pageH - margin / 1.6,
  );

  doc.save(`${slug(detail.run.query)}-report.pdf`);
}

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

async function rasteriseSvg(svg: SVGSVGElement, scale: number): Promise<string> {
  const box = svg.viewBox.baseVal;
  const w = box?.width || svg.clientWidth || 1200;
  const h = box?.height || svg.clientHeight || 700;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", String(w));
  clone.setAttribute("height", String(h));
  const styles = window.getComputedStyle(document.body);
  const bg = styles.backgroundColor || "#ffffff";
  const source = new XMLSerializer().serializeToString(clone);
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`;
  return new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = w * scale;
      canvas.height = h * scale;
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("Canvas unavailable"));
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => reject(new Error("rasterise failed"));
    img.src = url;
  });
}

function slug(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "biocausal"
  );
}

function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function downloadText(text: string, name: string, ext: string, mime: string): void {
  downloadBlob(new Blob([text], { type: `${mime};charset=utf-8` }), `${name}${ext}`);
}

/* ------------------------------------------------------------------ */
/* Bookmarks (localStorage)                                            */
/* ------------------------------------------------------------------ */

export type Bookmark = {
  id: number;
  query: string;
  savedAt: string;
  tripleCount: number;
  docCount: number;
  hypothesisCount: number;
  note?: string;
};

const BOOKMARK_KEY = "biocausal-bookmarks";

export function readBookmarks(): Bookmark[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(BOOKMARK_KEY);
    const parsed = raw ? (JSON.parse(raw) as Bookmark[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeBookmarks(list: Bookmark[]): void {
  try {
    window.localStorage.setItem(BOOKMARK_KEY, JSON.stringify(list.slice(0, 100)));
    window.dispatchEvent(new Event("biocausal-bookmarks"));
  } catch {
    /* storage full / unavailable */
  }
}

export function toggleBookmark(
  detail: RunDetail,
  note?: string,
): { saved: boolean; bookmarks: Bookmark[] } {
  const list = readBookmarks();
  const existing = list.find((b) => b.id === detail.run.id);
  if (existing) {
    const next = list.filter((b) => b.id !== detail.run.id);
    writeBookmarks(next);
    return { saved: false, bookmarks: next };
  }
  const entry: Bookmark = {
    id: detail.run.id,
    query: detail.run.query,
    savedAt: new Date().toISOString(),
    tripleCount: detail.triples.length,
    docCount: detail.documents.length,
    hypothesisCount: detail.hypotheses.length,
    note,
  };
  const next = [entry, ...list];
  writeBookmarks(next);
  return { saved: true, bookmarks: next };
}

export function removeBookmark(id: number): Bookmark[] {
  const next = readBookmarks().filter((b) => b.id !== id);
  writeBookmarks(next);
  return next;
}

export function isBookmarked(id: number): boolean {
  return readBookmarks().some((b) => b.id === id);
}
