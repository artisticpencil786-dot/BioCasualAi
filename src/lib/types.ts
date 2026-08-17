export const ENTITY_TYPES = [
  "Gene",
  "Protein",
  "Drug",
  "Metabolite",
  "Pathway",
  "Phenotype",
  "Disease",
  "Cell",
] as const;

export type EntityType = (typeof ENTITY_TYPES)[number];

export const RELATIONS = [
  "upregulates",
  "downregulates",
  "inhibits",
  "activates",
  "phosphorylates",
  "binds",
  "causes",
  "alleviates",
  "associated_with",
] as const;

export type Relation = (typeof RELATIONS)[number];

export type CausalTriple = {
  source: string;
  sourceType: EntityType;
  relation: Relation;
  target: string;
  targetType: EntityType;
  confidence: number;
  quote: string;
  sourceUrl: string;
  pmid?: string | null;
};

export type LiteratureDoc = {
  pmid: string | null;
  title: string;
  url: string;
  journal: string | null;
  year: string | null;
  abstract: string;
  source: string;
};

export type Hypothesis = {
  drug: string;
  endpoint: string;
  hops: number;
  chain: string;
  rationale: string;
  score: number;
};

export const NODE_COLORS: Record<string, string> = {
  Gene: "#38bdf8",
  Protein: "#34d399",
  Drug: "#fbbf24",
  Metabolite: "#c084fc",
  Pathway: "#f472b6",
  Phenotype: "#fb7185",
  Disease: "#ef4444",
  Cell: "#94a3b8",
};

export const INHIBITORY_RELATIONS = new Set([
  "inhibits",
  "downregulates",
  "alleviates",
]);
