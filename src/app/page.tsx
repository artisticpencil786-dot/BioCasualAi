import AppleDashboard from "@/components/AppleDashboard";
import { Providers } from "@/app/providers";
import type { RunRow } from "@/db/schema";
import {
  getLatestRunDetail,
  getRunDetail,
  listRuns,
  type RunDetail,
} from "@/lib/runs";

export const dynamic = "force-dynamic";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    run?: string;
    mondo?: string;
    hpo?: string;
    genes?: string;
    from?: string;
  }>;
}) {
  const { q, run, mondo, hpo, genes, from } = await searchParams;

  let detail: RunDetail | null = null;
  let runs: RunRow[] = [];

  try {
    if (run) {
      const id = Number.parseInt(run, 10);
      if (Number.isFinite(id)) detail = await getRunDetail(id);
    }
    if (!detail && !q) detail = await getLatestRunDetail();
    runs = await listRuns(15);
  } catch {
    detail = null;
    runs = [];
  }

  const highlights = (hpo ?? "")
    .split(/[|,]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const geneList = (genes ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  return (
    <Providers>
      <AppleDashboard
        initialDetail={q ? null : detail}
        initialRuns={runs}
        initialQuery={q ?? detail?.run.query}
        autoRun={Boolean(q)}
        journey={
          from === "match" || highlights.length > 0
            ? {
                mondo,
                diseaseName: q,
                highlights,
                genes: geneList,
                fromMatch: from === "match",
              }
            : undefined
        }
      />
    </Providers>
  );
}
