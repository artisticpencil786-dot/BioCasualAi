import Link from "next/link";
import { notFound } from "next/navigation";
import AppleDashboard from "@/components/AppleDashboard";
import { getRunDetail, listRuns } from "@/lib/runs";

export const dynamic = "force-dynamic";

export default async function SharedRunPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const runId = Number.parseInt(id, 10);
  if (!Number.isFinite(runId)) notFound();

  const detail = await getRunDetail(runId);
  if (!detail) notFound();

  const runs = await listRuns(15);

  return (
    <div>
      <div className="border-b border-[#ff9f0a]/25 bg-[#ff9f0a]/10">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-6 py-3 text-sm">
          <span>
            📤 Shared analysis of <strong>{detail.run.query}</strong> · run #{detail.run.id}
          </span>
          <Link href="/" className="font-medium text-accent hover:underline">
            Run your own query →
          </Link>
        </div>
      </div>
      <AppleDashboard
        initialDetail={detail}
        initialRuns={runs}
        sharedMode
        sharedRunId={runId}
      />
    </div>
  );
}
