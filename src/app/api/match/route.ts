import { liveDiseasesForPhenotypes } from "@/lib/monarch";
import { extractPhenotypes, matchDiseases, mergeLiveMatches } from "@/lib/phenotype";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  let body: { text?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const text = typeof body.text === "string" ? body.text : "";
  if (text.trim().length < 20) {
    return Response.json(
      { error: "Please describe the patient in at least a couple of sentences." },
      { status: 400 },
    );
  }

  const started = Date.now();
  const clipped = text.slice(0, 8000);
  const extracted = extractPhenotypes(clipped);
  const presentIds = extracted.filter((t) => !t.negated).map((t) => t.id);

  let usedLive = false;
  let liveDiseases = 0;
  let associations = 0;
  let matches;

  try {
    const live = await liveDiseasesForPhenotypes(presentIds);
    liveDiseases = live.diseases.length;
    associations = live.associations;
    usedLive = live.diseases.length > 0;
    const merged = mergeLiveMatches(clipped, live.diseases, 10);
    matches = merged.matches;
  } catch {
    const local = matchDiseases(clipped, 10);
    matches = local.matches;
  }

  return Response.json({
    ok: true,
    extracted,
    negated: extracted.filter((t) => t.negated),
    matches,
    corpusSize: usedLive ? liveDiseases + 30 : 30,
    live: {
      used: usedLive,
      diseases: liveDiseases,
      associations,
      source: usedLive ? "monarch+curated" : "curated",
    },
    elapsedMs: Date.now() - started,
  });
}
