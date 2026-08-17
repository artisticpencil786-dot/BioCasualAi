import type { LiteratureDoc } from "./types";

const EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";

/** The exact boolean query we send to PubMed (surfaced in the UI for transparency). */
export function buildSearchTerm(query: string): string {
  return `${query} AND hasabstract AND (signaling[Title/Abstract] OR pathway[Title/Abstract] OR mechanism[Title/Abstract] OR mutation[Title/Abstract] OR inhibitor[Title/Abstract] OR expression[Title/Abstract] OR therapeutic[Title/Abstract])`;
}

function decodeEntities(input: string): string {
  return input
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_m, dec: string) =>
      String.fromCodePoint(parseInt(dec, 10)),
    )
    .replace(/&amp;/g, "&");
}

function stripTags(input: string): string {
  return decodeEntities(input.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function firstMatch(xml: string, tag: string): string | null {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i");
  const m = xml.match(re);
  return m ? stripTags(m[1]) : null;
}

function withKey(url: string): string {
  const key = process.env.NCBI_API_KEY;
  return key ? `${url}&api_key=${key}` : url;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchRetry(url: string, ms = 20000, attempts = 3): Promise<string | null> {
  for (let i = 0; i < attempts; i += 1) {
    try {
      const res = await fetchWithTimeout(withKey(url), ms);
      if (res.ok) {
        const text = await res.text();
        if (text.trim().length > 0) return text;
      }
    } catch {
      /* retry */
    }
    await sleep(400 * (i + 1));
  }
  return null;
}

async function fetchWithTimeout(url: string, ms = 20000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "BioCausalAI/1.0 (research demo)" },
      cache: "no-store",
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function searchPubmed(
  query: string,
  limit = 6,
): Promise<LiteratureDoc[]> {
  const term = buildSearchTerm(query);
  const searchUrl =
    `${EUTILS}/esearch.fcgi?db=pubmed&retmode=json&sort=relevance&retmax=${limit}` +
    `&term=${encodeURIComponent(term)}`;

  const parseIds = (text: string | null): string[] => {
    if (!text) return [];
    try {
      const json = JSON.parse(text) as { esearchresult?: { idlist?: string[] } };
      return json.esearchresult?.idlist ?? [];
    } catch {
      return [];
    }
  };

  let ids = parseIds(await fetchRetry(searchUrl));

  if (ids.length === 0) {
    // Retry with a looser query before giving up.
    const fallbackUrl =
      `${EUTILS}/esearch.fcgi?db=pubmed&retmode=json&sort=relevance&retmax=${limit}` +
      `&term=${encodeURIComponent(query)}`;
    ids = parseIds(await fetchRetry(fallbackUrl));
  }

  if (ids.length === 0) return [];

  await sleep(350); // stay within NCBI's 3 requests/second courtesy limit
  const fetchUrl = `${EUTILS}/efetch.fcgi?db=pubmed&retmode=xml&id=${ids.join(",")}`;
  const xml = await fetchRetry(fetchUrl, 25000);
  if (!xml) return [];

  const articles = xml.split(/<PubmedArticle[\s>]/).slice(1);
  const docs: LiteratureDoc[] = [];

  for (const chunk of articles) {
    const pmid = firstMatch(chunk, "PMID");
    const title = firstMatch(chunk, "ArticleTitle") ?? "Untitled article";
    const journal = firstMatch(chunk, "Title");
    const year = firstMatch(chunk, "Year");
    const abstractParts = [...chunk.matchAll(/<AbstractText[^>]*>([\s\S]*?)<\/AbstractText>/gi)]
      .map((m) => stripTags(m[1]))
      .filter(Boolean);
    const abstract = abstractParts.join(" ");
    if (!abstract || abstract.length < 100) continue;
    docs.push({
      pmid,
      title,
      url: pmid ? `https://pubmed.ncbi.nlm.nih.gov/${pmid}/` : "",
      journal,
      year,
      abstract,
      source: "pubmed",
    });
  }

  return docs;
}

export function firecrawlEnabled(): boolean {
  return Boolean(process.env.FIRECRAWL_API_KEY);
}

type FirecrawlDoc = {
  title?: string;
  url?: string;
  markdown?: string;
  description?: string;
  metadata?: { title?: string; sourceURL?: string; description?: string };
};

/**
 * Optional deep-crawl layer. When FIRECRAWL_API_KEY is present we augment the
 * PubMed E-utilities corpus with full-text markdown from PMC / ClinicalTrials.
 */
export async function firecrawlSearch(
  query: string,
  limit = 3,
): Promise<LiteratureDoc[]> {
  const apiKey = process.env.FIRECRAWL_API_KEY;
  if (!apiKey) return [];
  const searchQuery = `${query} pathway mechanism drug site:ncbi.nlm.nih.gov OR site:clinicaltrials.gov`;
  try {
    const res = await fetch("https://api.firecrawl.dev/v1/search", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        query: searchQuery,
        limit,
        scrapeOptions: { formats: ["markdown"] },
      }),
      cache: "no-store",
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { data?: FirecrawlDoc[] };
    return (json.data ?? [])
      .map((doc) => {
        const md = (doc.markdown ?? doc.description ?? "").slice(0, 6000);
        return {
          pmid: null,
          title: doc.title ?? doc.metadata?.title ?? "Web literature",
          url: doc.url ?? doc.metadata?.sourceURL ?? "",
          journal: "Firecrawl deep scrape",
          year: null,
          abstract: md,
          source: "firecrawl",
        } satisfies LiteratureDoc;
      })
      .filter((d) => d.abstract.length > 200);
  } catch {
    return [];
  }
}
