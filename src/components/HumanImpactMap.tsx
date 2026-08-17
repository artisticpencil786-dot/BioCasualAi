"use client";

import { motion } from "framer-motion";
import type { SimulationState } from "@/lib/simulation";

export type BodyRegion =
  | "brain"
  | "eyes"
  | "lungs"
  | "heart"
  | "liver"
  | "kidneys"
  | "skeleton"
  | "joints"
  | "muscles"
  | "skin";

type RegionScore = { region: BodyRegion; score: number; evidence: string[] };

function regionFor(text: string): BodyRegion[] {
  const t = text.toLowerCase();
  const regions: BodyRegion[] = [];
  if (/brain|cognit|neuro|ataxia|seiz|myoclon|speech|intellectual|huntington|gaze/.test(t)) regions.push("brain");
  if (/eye|vision|retin|cataract|gaze|sclera|cornea/.test(t)) regions.push("eyes");
  if (/lung|respirat|breath|pulmonary|cystic fibrosis/.test(t)) regions.push("lungs");
  if (/heart|cardi|cardiac|arrhythm|valve/.test(t)) regions.push("heart");
  if (/liver|hepatic|hepat|spleen|jaundice/.test(t)) regions.push("liver");
  if (/kidney|renal|urine|nephro|stone/.test(t)) regions.push("kidneys");
  if (/bone|ossif|skelet|fracture|spine|scoliosis|ricket/.test(t)) regions.push("skeleton");
  if (/joint|stiff|arthritis|contracture|mobility/.test(t)) regions.push("joints");
  if (/muscle|weakness|dystroph|myopathy|myositis|atrophy/.test(t)) regions.push("muscles");
  if (/skin|rash|pigment|alopecia|sclero/.test(t)) regions.push("skin");
  return regions.length > 0 ? regions : ["skeleton"];
}

export function computeBodyImpact(state: SimulationState): RegionScore[] {
  const map = new Map<BodyRegion, RegionScore>();
  for (const node of Object.values(state.nodes)) {
    if (!node.isPhenotype && node.type !== "Pathway") continue;
    for (const region of regionFor(node.id)) {
      const entry = map.get(region) ?? { region, score: 0, evidence: [] };
      entry.score = Math.max(entry.score, node.activity);
      if (node.activity > 0.15) entry.evidence.push(node.id);
      map.set(region, entry);
    }
  }
  return [...map.values()].sort((a, b) => b.score - a.score);
}

const POSITIONS: Record<BodyRegion, { cx: number; cy: number; rx: number; ry: number }> = {
  brain: { cx: 150, cy: 51, rx: 28, ry: 18 },
  eyes: { cx: 150, cy: 64, rx: 20, ry: 5 },
  lungs: { cx: 150, cy: 139, rx: 39, ry: 50 },
  heart: { cx: 159, cy: 144, rx: 17, ry: 23 },
  liver: { cx: 133, cy: 196, rx: 31, ry: 18 },
  kidneys: { cx: 150, cy: 224, rx: 34, ry: 16 },
  skeleton: { cx: 150, cy: 267, rx: 71, ry: 170 },
  joints: { cx: 150, cy: 310, rx: 92, ry: 132 },
  muscles: { cx: 150, cy: 286, rx: 79, ry: 155 },
  skin: { cx: 150, cy: 255, rx: 94, ry: 206 },
};

function impactColor(score: number): string {
  if (score > 0.72) return "#ff453a";
  if (score > 0.42) return "#ff9f0a";
  if (score > 0.18) return "#ffd60a";
  return "#30d158";
}

export default function HumanImpactMap({
  state,
  disease,
  compact = false,
}: {
  state: SimulationState;
  disease: string;
  compact?: boolean;
}) {
  const impacts = computeBodyImpact(state);
  const byRegion = new Map(impacts.map((i) => [i.region, i]));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-2">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
          Human-system impact
        </p>
        <h3 className="truncate text-sm font-bold text-white">{disease}</h3>
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-b from-[#11182b] to-[#060810]">
        <svg
          viewBox="0 0 300 500"
          className="h-full w-full"
          role="img"
          aria-label={`Animated human impact model for ${disease}`}
        >
          <defs>
            <radialGradient id="bodyGlow">
              <stop offset="0" stopColor="#38bdf8" stopOpacity="0.12" />
              <stop offset="1" stopColor="#38bdf8" stopOpacity="0" />
            </radialGradient>
            <filter id="pulseGlow" x="-80%" y="-80%" width="260%" height="260%">
              <feGaussianBlur stdDeviation="7" />
            </filter>
            <linearGradient id="bodyLine" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#7dd3fc" stopOpacity="0.9" />
              <stop offset="1" stopColor="#818cf8" stopOpacity="0.45" />
            </linearGradient>
          </defs>

          <ellipse cx="150" cy="250" rx="140" ry="235" fill="url(#bodyGlow)" />

          {/* Human silhouette */}
          <g fill="none" stroke="url(#bodyLine)" strokeWidth="2" opacity="0.72">
            <circle cx="150" cy="54" r="35" />
            <path d="M132 88 C112 101 102 126 101 166 L94 270 L69 420 M168 88 C188 101 198 126 199 166 L206 270 L231 420" />
            <path d="M101 118 L58 185 L40 299 M199 118 L242 185 L260 299" />
            <path d="M108 103 C124 94 176 94 192 103 L206 270 C188 289 177 306 173 337 L168 469" />
            <path d="M192 103 L94 270 C112 289 123 306 127 337 L132 469" opacity="0" />
            <path d="M94 270 C113 284 123 306 127 337 L132 469 M206 270 C187 284 177 306 173 337 L168 469" />
            <path d="M118 111 Q150 128 182 111 M111 176 Q150 198 189 176 M107 238 Q150 258 193 238" opacity="0.35" />
          </g>

          {/* skeleton */}
          <g stroke="#e2e8f0" strokeWidth="1.4" fill="none" opacity="0.18">
            <path d="M150 92 L150 321 M121 119 L179 119 M110 129 Q150 160 190 129" />
            <path d="M150 321 L126 466 M150 321 L174 466 M121 119 L47 298 M179 119 L253 298" />
            {[144, 158, 172, 186, 200, 214].map((y) => (
              <ellipse key={y} cx="150" cy={y} rx={(y - 115) * 0.48} ry="9" />
            ))}
          </g>

          {/* anatomical base organs */}
          <g opacity="0.3">
            <path d="M145 112 C116 104 111 136 116 181 C122 207 139 192 146 163 Z" fill="#60a5fa" />
            <path d="M155 112 C184 104 189 136 184 181 C178 207 161 192 154 163 Z" fill="#60a5fa" />
            <path d="M151 128 C174 126 179 151 160 174 C145 154 140 137 151 128Z" fill="#fb7185" />
            <path d="M115 190 C138 181 166 187 177 205 C153 219 127 218 113 208Z" fill="#f59e0b" />
            <ellipse cx="127" cy="228" rx="12" ry="20" fill="#c084fc" />
            <ellipse cx="173" cy="228" rx="12" ry="20" fill="#c084fc" />
            <path d="M132 42 Q150 27 168 42 Q179 60 165 72 Q150 81 135 72 Q121 60 132 42Z" fill="#f472b6" />
          </g>

          {/* animated impact zones */}
          {impacts.map((impact) => {
            const pos = POSITIONS[impact.region];
            const color = impactColor(impact.score);
            const opacity = 0.18 + impact.score * 0.55;
            return (
              <g key={impact.region}>
                <motion.ellipse
                  cx={pos.cx}
                  cy={pos.cy}
                  rx={pos.rx * (impact.region === "skeleton" || impact.region === "skin" ? 0.55 : 1)}
                  ry={pos.ry * (impact.region === "skeleton" || impact.region === "skin" ? 0.75 : 1)}
                  fill={color}
                  filter="url(#pulseGlow)"
                  initial={{ opacity: 0, scale: 0.85 }}
                  animate={{ opacity: [opacity * 0.45, opacity, opacity * 0.45], scale: [0.92, 1.05, 0.92] }}
                  transition={{ duration: 1.2 + (1 - impact.score) * 1.8, repeat: Infinity, ease: "easeInOut" }}
                  style={{ transformOrigin: `${pos.cx}px ${pos.cy}px` }}
                />
                <ellipse
                  cx={pos.cx}
                  cy={pos.cy}
                  rx={Math.max(7, pos.rx * 0.2)}
                  ry={Math.max(5, pos.ry * 0.12)}
                  fill={color}
                  opacity={opacity}
                />
              </g>
            );
          })}

          {/* burden meter */}
          <g transform="translate(18 443)">
            <rect width="264" height="34" rx="17" fill="#020617" stroke="#ffffff18" />
            <rect
              x="5"
              y="5"
              width={254 * state.phenotypeBurden}
              height="24"
              rx="12"
              fill={impactColor(state.phenotypeBurden)}
              opacity="0.8"
            />
            <text x="132" y="21" textAnchor="middle" dominantBaseline="middle" fontSize="10" fill="white" fontWeight="700">
              SYSTEM BURDEN · {Math.round(state.phenotypeBurden * 100)}%
            </text>
          </g>
        </svg>
      </div>

      {!compact ? (
        <div className="mt-2 max-h-24 space-y-1 overflow-auto">
          {impacts.slice(0, 5).map((impact) => (
            <div key={impact.region} className="flex items-center gap-2 text-[10px] text-slate-400">
              <span className="h-2 w-2 rounded-full" style={{ background: impactColor(impact.score) }} />
              <span className="w-14 capitalize text-slate-300">{impact.region}</span>
              <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${impact.score * 100}%`, background: impactColor(impact.score) }}
                />
              </div>
              <span className="w-7 text-right tabular-nums">{Math.round(impact.score * 100)}%</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export { regionFor };
