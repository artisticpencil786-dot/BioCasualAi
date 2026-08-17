import { DEFAULT_MODEL, featherlessEnabled } from "@/lib/featherless";
import { firecrawlEnabled } from "@/lib/pubmed";

export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({
    deepgram: Boolean(process.env.DEEPGRAM_API_KEY),
    firecrawl: firecrawlEnabled(),
    featherless: featherlessEnabled(),
    model: featherlessEnabled() ? DEFAULT_MODEL : "deterministic-nlp-v1",
    pubmed: true,
  });
}
