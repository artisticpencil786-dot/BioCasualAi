import { z } from "zod";
import { extractJson, featherlessChat, featherlessEnabled } from "./featherless";
import {
  ENTITY_TYPES,
  RELATIONS,
  type CausalTriple,
  type EntityType,
  type LiteratureDoc,
  type Relation,
} from "./types";

const tripleSchema = z.object({
  source: z.string().min(1).max(80),
  source_type: z.string(),
  relation: z.string(),
  target: z.string().min(1).max(80),
  target_type: z.string(),
  confidence_score: z.coerce.number().min(0).max(1).optional(),
  supporting_quote: z.string().optional(),
  source_url: z.string().optional(),
  pmid: z.string().optional(),
});

const graphSchema = z.object({
  disease: z.string().optional(),
  triples: z.array(tripleSchema).default([]),
});

const TYPE_ALIASES: Record<string, EntityType> = {
  gene: "Gene",
  genes: "Gene",
  mutation: "Gene",
  protein: "Protein",
  receptor: "Protein",
  kinase: "Protein",
  enzyme: "Protein",
  cytokine: "Protein",
  drug: "Drug",
  compound: "Drug",
  therapy: "Drug",
  inhibitor: "Drug",
  metabolite: "Metabolite",
  molecule: "Metabolite",
  pathway: "Pathway",
  signaling: "Pathway",
  process: "Pathway",
  phenotype: "Phenotype",
  symptom: "Phenotype",
  disease: "Disease",
  disorder: "Disease",
  condition: "Disease",
  cell: "Cell",
  tissue: "Cell",
};

const RELATION_ALIASES: Record<string, Relation> = {
  upregulate: "upregulates",
  upregulates: "upregulates",
  increases: "upregulates",
  enhances: "upregulates",
  promotes: "upregulates",
  downregulate: "downregulates",
  downregulates: "downregulates",
  decreases: "downregulates",
  reduces: "downregulates",
  suppresses: "downregulates",
  inhibit: "inhibits",
  inhibits: "inhibits",
  blocks: "inhibits",
  antagonizes: "inhibits",
  activate: "activates",
  activates: "activates",
  induces: "activates",
  stimulates: "activates",
  triggers: "activates",
  phosphorylate: "phosphorylates",
  phosphorylates: "phosphorylates",
  bind: "binds",
  binds: "binds",
  interacts: "binds",
  cause: "causes",
  causes: "causes",
  drives: "causes",
  leads_to: "causes",
  alleviate: "alleviates",
  alleviates: "alleviates",
  ameliorates: "alleviates",
  rescues: "alleviates",
  treats: "alleviates",
  associated: "associated_with",
  associated_with: "associated_with",
  correlates: "associated_with",
};

function normalizeType(raw: string): EntityType {
  const cleaned = raw.trim().toLowerCase();
  const exact = ENTITY_TYPES.find((t) => t.toLowerCase() === cleaned);
  if (exact) return exact;
  for (const [key, value] of Object.entries(TYPE_ALIASES)) {
    if (cleaned.includes(key)) return value;
  }
  return "Protein";
}

function normalizeRelation(raw: string): Relation {
  const cleaned = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const exact = RELATIONS.find((r) => r === cleaned);
  if (exact) return exact;
  for (const [key, value] of Object.entries(RELATION_ALIASES)) {
    if (cleaned.includes(key)) return value;
  }
  return "associated_with";
}

function tidyEntity(raw: string): string {
  return raw
    .replace(/^(the|a|an|these|this|those|both|its|their)\s+/i, "")
    .replace(/[.,;:()"']+$/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

export function dedupeTriples(list: CausalTriple[]): CausalTriple[] {
  const map = new Map<string, CausalTriple>();
  for (const t of list) {
    if (!t.source || !t.target) continue;
    if (t.source.toLowerCase() === t.target.toLowerCase()) continue;
    const key = `${t.source.toLowerCase()}|${t.relation}|${t.target.toLowerCase()}`;
    const existing = map.get(key);
    if (!existing || existing.confidence < t.confidence) map.set(key, t);
  }
  return [...map.values()].sort((a, b) => b.confidence - a.confidence).slice(0, 60);
}

/* ------------------------------------------------------------------ */
/* Stage 1a: Featherless.ai structured extraction                      */
/* ------------------------------------------------------------------ */

function buildContext(docs: LiteratureDoc[], budget = 16000): string {
  const parts: string[] = [];
  let used = 0;
  for (const doc of docs) {
    const slice = doc.abstract.slice(0, 3200);
    const block = `SOURCE_URL: ${doc.url}\nPMID: ${doc.pmid ?? "n/a"}\nTITLE: ${doc.title}\nTEXT: ${slice}`;
    if (used + block.length > budget) break;
    used += block.length;
    parts.push(block);
  }
  return parts.join("\n\n---\n\n");
}

export async function llmExtractTriples(
  query: string,
  docs: LiteratureDoc[],
): Promise<CausalTriple[]> {
  const context = buildContext(docs);
  const prompt = `You are a computational systems biologist performing causal information extraction.

Analyze the biomedical literature below about "${query}".

Extract every DIRECTED causal or mechanistic biomedical relationship as strict JSON:
{
  "disease": "${query}",
  "triples": [
    {
      "source": "ACVR1",
      "source_type": "Gene",
      "relation": "activates",
      "target": "BMP-SMAD1/5 signaling",
      "target_type": "Pathway",
      "confidence_score": 0.94,
      "supporting_quote": "verbatim snippet from the text",
      "source_url": "https://pubmed.ncbi.nlm.nih.gov/...",
      "pmid": "12345678"
    }
  ]
}

Rules:
- source_type/target_type must be one of: ${ENTITY_TYPES.join(", ")}.
- relation must be one of: ${RELATIONS.join(", ")}.
- Use short canonical entity names (gene symbols, protein names, drug names, pathway names).
- Every triple must include a verbatim supporting_quote and the SOURCE_URL of the document it came from.
- Return between 8 and 30 triples. Return ONLY JSON.

LITERATURE:
${context}`;

  const raw = await featherlessChat(
    [
      {
        role: "system",
        content:
          "You are a precise biomedical causal-extraction agent. You always return only valid JSON matching the requested schema.",
      },
      { role: "user", content: prompt },
    ],
    { temperature: 0.1, maxTokens: 3000 },
  );

  const parsed = graphSchema.parse(extractJson(raw));
  const urlByPmid = new Map(docs.map((d) => [d.pmid ?? "", d.url] as const));

  return dedupeTriples(
    parsed.triples.map((t) => {
      const url =
        t.source_url && t.source_url.startsWith("http")
          ? t.source_url
          : urlByPmid.get(t.pmid ?? "") ?? docs[0]?.url ?? "";
      return {
        source: tidyEntity(t.source),
        sourceType: normalizeType(t.source_type),
        relation: normalizeRelation(t.relation),
        target: tidyEntity(t.target),
        targetType: normalizeType(t.target_type),
        confidence: Math.min(1, Math.max(0.05, t.confidence_score ?? 0.7)),
        quote: (t.supporting_quote ?? "").slice(0, 600),
        sourceUrl: url,
        pmid: t.pmid ?? null,
      } satisfies CausalTriple;
    }),
  );
}

/* ------------------------------------------------------------------ */
/* Stage 1b: deterministic dictionary + pattern extractor (no-API)     */
/* ------------------------------------------------------------------ */

type Mention = { name: string; type: EntityType; start: number; end: number };

const VERB_PATTERNS: { re: RegExp; relation: Relation; weight: number }[] = [
  { re: /\b(phosphorylat\w+)\b/gi, relation: "phosphorylates", weight: 0.1 },
  { re: /\b(up-?regulat\w+|overexpress\w+|elevat\w+|increas\w+|enhanc\w+|potentiat\w+|amplif\w+)\b/gi, relation: "upregulates", weight: 0.05 },
  { re: /\b(down-?regulat\w+|decreas\w+|reduc\w+|attenuat\w+|suppress\w+|abrogat\w+|impair\w+)\b/gi, relation: "downregulates", weight: 0.05 },
  { re: /\b(inhibit\w+|block\w+|antagoniz\w+|blockade of|silenc\w+|knockdown of)\b/gi, relation: "inhibits", weight: 0.09 },
  { re: /\b(activat\w+|induc\w+|stimulat\w+|trigger\w+|promot\w+|drives|driving|hyperactivat\w+|upregulat\w+ of)\b/gi, relation: "activates", weight: 0.07 },
  { re: /\b(binds?|bound to|interacts? with|complexes with|recruit\w+)\b/gi, relation: "binds", weight: 0.05 },
  { re: /\b(caus\w+|leads? to|resulting in|results? in|underlies|underlying|responsible for|gives? rise to|drives?)\b/gi, relation: "causes", weight: 0.1 },
  { re: /\b(ameliorat\w+|alleviat\w+|rescu\w+|improv\w+|treat\w+|prevent\w+|mitigat\w+|protects? against)\b/gi, relation: "alleviates", weight: 0.07 },
  { re: /\b(mediat\w+|regulat\w+|modulat\w+|control\w+)\b/gi, relation: "activates", weight: -0.02 },
  { re: /\b(associated with|correlat\w+ with|linked to|implicated in|characteri[sz]ed by|marked by)\b/gi, relation: "associated_with", weight: -0.05 },
];

/** Passive voice: "X is driven by Y" => Y --relation--> X (direction flips). */
const PASSIVE_PATTERNS: { re: RegExp; relation: Relation; weight: number }[] = [
  { re: /\b(?:is|are|was|were|be|been|being)\s+(?:primarily\s+|largely\s+|partly\s+|directly\s+)?(caused|driven|precipitated|provoked)\s+by\b/gi, relation: "causes", weight: 0.1 },
  { re: /\b(?:is|are|was|were|be|been|being)\s+(?:primarily\s+|largely\s+|partly\s+|directly\s+)?(induced|activated|triggered|stimulated|mediated|initiated)\s+by\b/gi, relation: "activates", weight: 0.07 },
  { re: /\b(?:is|are|was|were|be|been|being)\s+(?:primarily\s+|largely\s+|partly\s+|directly\s+)?(inhibited|suppressed|blocked|abrogated|attenuated|reduced)\s+by\b/gi, relation: "inhibits", weight: 0.08 },
  { re: /\b(?:is|are|was|were|be|been|being)\s+(?:primarily\s+|largely\s+|partly\s+|directly\s+)?(upregulated|increased|elevated|enhanced)\s+by\b/gi, relation: "upregulates", weight: 0.05 },
  { re: /\b(?:is|are|was|were|be|been|being)\s+(?:primarily\s+|largely\s+|partly\s+|directly\s+)?(treated|ameliorated|rescued|prevented|improved)\s+(?:by|with)\b/gi, relation: "alleviates", weight: 0.06 },
  { re: /\b(?:results?|resulting|arises?|arising|stems?|stemming)\s+from\b/gi, relation: "causes", weight: 0.08 },
];

const ACRONYM_BLOCKLIST = new Set(
  `DNA RNA MRNA CDNA PCR QPCR RT ELISA MRI CT PET USA UK EU WHO FDA NIH CI OR HR SD SEM BMI ICU KO WT AAV SNP GWAS IRB ANOVA HPLC MS NMR IV IM SC PO BID QD FIG TABLE II III IV VI VII AND THE FOR NOT ALL NEW ONE TWO SIX AGE MEN`.split(
    /\s+/,
  ),
);

const METABOLITES = new Set([
  "ATP", "ADP", "AMP", "GTP", "NAD", "NADH", "NADPH", "CAMP", "CGMP", "ROS", "CA2+", "GLUCOSE",
]);

const CURATED_DRUGS = new Set(
  `palovarotene garetosmab rapamycin sirolimus nitisinone imatinib saracatinib metformin ivacaftor lumacaftor elexacaftor tezacaftor miglustat cyclodextrin prednisone prednisolone dexamethasone thalidomide sildenafil losartan ataluren eteplirsen givinostat vamorolone bisphosphonate retinoic`.split(
    /\s+/,
  ),
);

const DRUG_SUFFIX =
  /\b([A-Za-z][a-z]{3,}(?:tinib|nib|mab|zumab|ximab|statin|parotene|cycline|pril|sartan|olol|azole|mycin|cillin|prazole|dipine|profen|sone|onide|caftor|rotene|virine|navir|cept))\b/g;

const DRUG_CLASS_RE =
  /\b(NSAIDs?|glucocorticoids?|corticosteroids?|bisphosphonates?|retinoids?|kinase inhibitors?|ACVR1 inhibitors?|monoclonal antibodies|gene therapy|enzyme replacement therapy|antisense oligonucleotides?|small molecule inhibitors?|immunosuppressants?)\b/gi;

const PATHWAY_RE =
  /\b([A-Za-z0-9][A-Za-z0-9\-/]{1,16}(?:[ -](?:beta|alpha|β|α))?)[ -](signall?ing(?:\s+pathway)?|pathway|cascade|axis)\b/gi;

const PHENOTYPE_RE =
  /\b((?:heterotopic|ectopic|abnormal|progressive|excessive|chronic|acute|skeletal|muscle|bone|renal|hepatic|cardiac|pulmonary|neuronal)\s+)?(ossification|bone formation|fibrosis|inflammation|apoptosis|proliferation|differentiation|calcification|angiogenesis|osteogenesis|chondrogenesis|myopathy|neurodegeneration|degeneration|cell death|autophagy|oxidative stress|muscle weakness|flare-ups?|flares?|pain|stiffness|tumou?r growth|metastasis|insulin resistance|immobility|deformit(?:y|ies))\b/gi;

const DISEASE_RE =
  /\b((?!He |She |It |The |This |These |Our |We |Their )[A-Z][a-z]+(?:[- ][a-z]+){0,2}\s+(?:disease|syndrome|disorder|dystrophy|deficiency|anemia|progressiva))\b/g;

const NAMED_PROTEIN_RE =
  /\b(p\d{2,3}|mTOR|mTORC[12]|Wnt\d?|Notch\d?|Smad\d(?:\/\d)?|Hedgehog|beta-catenin|β-catenin|Hippo|Hif-?1α?|NF-?κB|NF-?kB|Sonic hedgehog)\b/g;

const SYMBOL_RE = /\b([A-Z][A-Z0-9]{1,7}(?:[-/][A-Z0-9]{1,7})?)\b/g;

const CELL_RE =
  /\b((?:endothelial|mesenchymal|stem|immune|progenitor|muscle|satellite|smooth muscle)\s+cells?|macrophages?|fibroblasts?|osteoblasts?|osteoclasts?|chondrocytes?|neurons?|lymphocytes?|monocytes?|myoblasts?)\b/gi;

function pushMention(list: Mention[], m: Mention) {
  // Keep the longest, non-overlapping mentions.
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const other = list[i];
    const overlaps = m.start < other.end && other.start < m.end;
    if (!overlaps) continue;
    if (m.end - m.start > other.end - other.start) list.splice(i, 1);
    else return;
  }
  list.push(m);
}

function collect(
  list: Mention[],
  sentence: string,
  re: RegExp,
  type: EntityType | ((match: RegExpExecArray) => EntityType | null),
  nameIndex = 0,
) {
  re.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(sentence)) !== null) {
    const raw = (nameIndex === 0 ? match[0] : match[nameIndex] ?? match[0]).trim();
    if (!raw) continue;
    const resolved = typeof type === "function" ? type(match) : type;
    if (!resolved) continue;
    const name = tidyEntity(raw);
    if (!name || name.length < 2) continue;
    pushMention(list, {
      name,
      type: resolved,
      start: match.index,
      end: match.index + match[0].length,
    });
  }
}

type Alias = { name: string; type: EntityType };

function classifyPhrase(phrase: string): EntityType {
  if (/(signall?ing|pathway|cascade|axis)/i.test(phrase)) return "Pathway";
  if (/(disease|syndrome|disorder|dystrophy|deficiency|anemia|progressiva|alkaptonuria|niemann)/i.test(phrase))
    return "Disease";
  if (
    /(ossification|fibrosis|inflammation|calcification|degeneration|apoptosis|proliferation|bone formation|pain|flare)/i.test(
      phrase,
    )
  )
    return "Phenotype";
  if (/(cells?|macrophages?|fibroblasts?)/i.test(phrase)) return "Cell";
  return "Protein";
}

/** Resolve "heterotopic ossification (HO)" style abbreviations to full names. */
export function resolveAbbreviations(text: string): Map<string, Alias> {
  const map = new Map<string, Alias>();
  const re = /([A-Za-z][\w-]*(?:\s+[\w-]+){0,4})\s*[([]([A-Z][A-Za-z0-9]{1,6})[)\]]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const phrase = m[1].trim();
    const acronym = m[2];
    const words = phrase.split(/\s+/).filter(Boolean);
    const initials = words.map((w) => w[0].toUpperCase()).join("");
    const letters = acronym.replace(/[^A-Za-z]/g, "").toUpperCase();
    const tail = words.slice(-letters.length).map((w) => w[0].toUpperCase()).join("");
    if (tail !== letters && !initials.endsWith(letters)) continue;
    const name = words
      .slice(-letters.length)
      .join(" ")
      .replace(/^(the|a|an)\s+/i, "");
    if (name.length < 4) continue;
    const canonical = name.charAt(0).toUpperCase() + name.slice(1);
    map.set(acronym, { name: canonical, type: classifyPhrase(canonical) });
  }
  return map;
}

function findMentions(sentence: string, diseaseAliases: Map<string, Alias>): Mention[] {
  const mentions: Mention[] = [];

  // Aliases derived from the query and from in-text abbreviation definitions.
  for (const [alias, canonical] of diseaseAliases) {
    const re = new RegExp(`\\b${alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi");
    let m: RegExpExecArray | null;
    while ((m = re.exec(sentence)) !== null) {
      pushMention(mentions, {
        name: canonical.name,
        type: canonical.type,
        start: m.index,
        end: m.index + m[0].length,
      });
    }
  }

  collect(mentions, sentence, PATHWAY_RE, "Pathway");
  collect(mentions, sentence, PHENOTYPE_RE, "Phenotype");
  collect(mentions, sentence, DISEASE_RE, (match) =>
    /\b(is|are|was|were|has|have|and|or|with|that|which|the|this|these|for|from|any|all)\b/i.test(match[0])
      ? null
      : "Disease",
  );
  collect(mentions, sentence, CELL_RE, "Cell");
  collect(mentions, sentence, NAMED_PROTEIN_RE, "Protein");
  collect(mentions, sentence, DRUG_SUFFIX, "Drug");
  collect(mentions, sentence, DRUG_CLASS_RE, "Drug");

  // Curated drug names.
  for (const drug of CURATED_DRUGS) {
    const idx = sentence.toLowerCase().indexOf(drug);
    if (idx === -1) continue;
    const raw = sentence.slice(idx, idx + drug.length);
    pushMention(mentions, {
      name: raw.charAt(0).toUpperCase() + raw.slice(1),
      type: "Drug",
      start: idx,
      end: idx + drug.length,
    });
  }

  // Gene / protein symbols.
  collect(mentions, sentence, SYMBOL_RE, (match) => {
    const token = match[1];
    if (ACRONYM_BLOCKLIST.has(token)) return null;
    if (METABOLITES.has(token)) return "Metabolite";
    if (!/\d/.test(token) && token.replace(/[^A-Z]/g, "").length < 3) return null;
    return /\d/.test(token) ? "Gene" : "Protein";
  }, 1);

  return mentions.sort((a, b) => a.start - b.start);
}

function buildDiseaseAliases(query: string): Map<string, Alias> {
  const aliases = new Map<string, Alias>();
  const clean = query.replace(/\s+/g, " ").trim();
  if (!clean) return aliases;
  const GENERIC_QUERY_WORDS = new Set([
    "modulator", "modulators", "pathway", "pathways", "signaling", "signalling",
    "mutation", "mutations", "gene", "genes", "protein", "proteins",
    "inhibitor", "inhibitors", "therapy", "treatment", "disease",
  ]);
  const words = clean
    .split(" ")
    .filter((w) => w.length > 2 && !GENERIC_QUERY_WORDS.has(w.toLowerCase()));
  const canonical = words
    .slice(0, 3)
    .map((w) => (w === w.toUpperCase() ? w : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()))
    .join(" ");
  const canonicalAlias: Alias = { name: canonical, type: classifyPhrase(canonical) };
  if (words.length >= 2) {
    aliases.set(clean, canonicalAlias);
    const acronym = words.map((w) => w.charAt(0).toUpperCase()).join("");
    if (acronym.length >= 2 && acronym.length <= 6) aliases.set(acronym, canonicalAlias);
  }
  const single = words.find((w) => w.length > 6);
  if (single) {
    const name = single.charAt(0).toUpperCase() + single.slice(1).toLowerCase();
    aliases.set(single, words.length >= 2 ? canonicalAlias : { name, type: classifyPhrase(name) });
  }
  return aliases;
}

function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+(?=[A-Z0-9])/)
    .filter((s) => s.length > 40 && s.length < 700);
}

export function heuristicExtractTriples(
  query: string,
  docs: LiteratureDoc[],
): CausalTriple[] {
  const aliases = buildDiseaseAliases(query);
  const out: CausalTriple[] = [];
  const WINDOW = 130;

  for (const doc of docs) {
    const docAliases = new Map(aliases);
    for (const [acronym, alias] of resolveAbbreviations(doc.abstract)) {
      if (!docAliases.has(acronym)) docAliases.set(acronym, alias);
    }
    for (const sentence of splitSentences(doc.abstract)) {
      const mentions = findMentions(sentence, docAliases);
      if (mentions.length < 2) continue;
      const hedged =
        /\b(may|might|could|suggest\w*|potential\w*|possibl\w*|hypothes\w*|unclear|remains? unknown)\b/i.test(
          sentence,
        );

      const emit = (
        left: Mention,
        right: Mention,
        relation: Relation,
        weight: number,
        gap: number,
      ) => {
        if (left.name.toLowerCase() === right.name.toLowerCase()) return false;
        let confidence = 0.62 + weight;
        if (left.type === "Gene" || left.type === "Drug") confidence += 0.08;
        if (["Pathway", "Phenotype", "Disease"].includes(right.type)) confidence += 0.06;
        if (gap < 40) confidence += 0.05;
        if (hedged) confidence -= 0.16;
        confidence = Math.max(0.15, Math.min(0.97, confidence));
        out.push({
          source: left.name,
          sourceType: left.type,
          relation,
          target: right.name,
          targetType: right.type,
          confidence: Number(confidence.toFixed(2)),
          quote: sentence.slice(0, 500),
          sourceUrl: doc.url,
          pmid: doc.pmid,
        });
        return true;
      };

      let emitted = 0;

      // Passive constructions first — they carry the clearest direction.
      for (const pattern of PASSIVE_PATTERNS) {
        if (emitted >= 3) break;
        pattern.re.lastIndex = 0;
        let vm: RegExpExecArray | null;
        while ((vm = pattern.re.exec(sentence)) !== null && emitted < 3) {
          const vStart = vm.index;
          const vEnd = vm.index + vm[0].length;
          const patient = [...mentions].filter((m) => m.end <= vStart && vStart - m.end < WINDOW).pop();
          const agent = mentions.find((m) => m.start >= vEnd && m.start - vEnd < WINDOW);
          if (!patient || !agent) continue;
          if (emit(agent, patient, pattern.relation, pattern.weight, agent.start - vEnd)) emitted += 1;
        }
      }

      // Active constructions.
      for (const pattern of VERB_PATTERNS) {
        if (emitted >= 3) break;
        pattern.re.lastIndex = 0;
        let vm: RegExpExecArray | null;
        while ((vm = pattern.re.exec(sentence)) !== null && emitted < 3) {
          const vStart = vm.index;
          const vEnd = vm.index + vm[0].length;
          const left = [...mentions].filter((m) => m.end <= vStart && vStart - m.end < WINDOW).pop();
          const right = mentions.find((m) => m.start >= vEnd && m.start - vEnd < WINDOW);
          if (!left || !right) continue;
          if (emit(left, right, pattern.relation, pattern.weight, vStart - left.end)) emitted += 1;
        }
      }

      // Co-mention fallback: keeps review-style abstracts from producing an
      // empty graph, but the edge is flagged as a weak association.
      if (emitted === 0) {
        const salient = mentions.filter((m) =>
          ["Disease", "Gene", "Drug", "Pathway", "Protein", "Phenotype"].includes(m.type),
        );
        for (let i = 0; i + 1 < salient.length && i < 2; i += 1) {
          const a = salient[i];
          const b = salient[i + 1];
          if (a.name.toLowerCase() === b.name.toLowerCase()) continue;
          out.push({
            source: a.name,
            sourceType: a.type,
            relation: "associated_with",
            target: b.name,
            targetType: b.type,
            confidence: hedged ? 0.22 : 0.32,
            quote: sentence.slice(0, 500),
            sourceUrl: doc.url,
            pmid: doc.pmid,
          });
        }
      }
    }
  }

  return dedupeTriples(out);
}

export async function extractCausalGraph(
  query: string,
  docs: LiteratureDoc[],
): Promise<{ triples: CausalTriple[]; engine: string; note: string }> {
  if (featherlessEnabled()) {
    try {
      const triples = await llmExtractTriples(query, docs);
      if (triples.length > 0) {
        return {
          triples,
          engine: "featherless",
          note: `Featherless LLM extracted ${triples.length} schema-validated causal triples`,
        };
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        triples: heuristicExtractTriples(query, docs),
        engine: "heuristic",
        note: `Featherless call failed (${message.slice(0, 120)}) — fell back to the deterministic biomedical extractor`,
      };
    }
  }
  return {
    triples: heuristicExtractTriples(query, docs),
    engine: "heuristic",
    note: featherlessEnabled()
      ? "LLM returned no triples; deterministic biomedical extractor used"
      : "No FEATHERLESS_API_KEY set — deterministic dictionary + dependency-pattern extractor used",
  };
}
