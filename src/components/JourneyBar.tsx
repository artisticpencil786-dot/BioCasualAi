"use client";

import Link from "next/link";

export type JourneyStep = 1 | 2 | 3;

export default function JourneyBar({
  step,
  diseaseName,
  compact = false,
}: {
  step: JourneyStep;
  diseaseName?: string | null;
  compact?: boolean;
}) {
  const steps = [
    { n: 1 as const, label: "Patient notes", href: "/match" },
    {
      n: 2 as const,
      label: diseaseName ? diseaseName : "Match disease",
      href: "/match",
    },
    { n: 3 as const, label: "Mechanism graph", href: null },
  ];

  return (
    <div className={compact ? "" : "border-b border-border/60 bg-secondary/30"}>
      <ol
        className={`mx-auto flex max-w-7xl items-center gap-1 overflow-x-auto scrollbar-hidden ${
          compact ? "" : "px-3 py-2.5 sm:px-6"
        }`}
      >
        {steps.map((s, i) => {
          const active = step === s.n;
          const done = step > s.n;
          const inner = (
            <span
              className={`flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                active
                  ? "bg-accent text-accent-foreground"
                  : done
                    ? "text-foreground"
                    : "text-muted-foreground"
              }`}
            >
              <span
                className={`grid h-5 w-5 place-items-center rounded-full text-[10px] font-bold ${
                  active
                    ? "bg-white/20"
                    : done
                      ? "bg-[#30d158]/20 text-[#1e9e43] dark:text-[#30d158]"
                      : "bg-secondary"
                }`}
              >
                {done ? "✓" : s.n}
              </span>
              <span className="max-w-[140px] truncate sm:max-w-[180px]">{s.label}</span>
            </span>
          );
          return (
            <li key={s.n} className="flex min-w-0 items-center gap-1">
              {s.href && !active ? (
                <Link href={s.href} className="hover:opacity-80">
                  {inner}
                </Link>
              ) : (
                inner
              )}
              {i < steps.length - 1 ? (
                <span className="px-1 text-muted-foreground/50">→</span>
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
