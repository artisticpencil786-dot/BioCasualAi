/** Shared, dependency-free description of the retrieval method. Safe on client + server. */

export const MECHANISM_TERMS = [
  "signaling[Title/Abstract]",
  "pathway[Title/Abstract]",
  "mechanism[Title/Abstract]",
  "mutation[Title/Abstract]",
  "inhibitor[Title/Abstract]",
  "expression[Title/Abstract]",
  "therapeutic[Title/Abstract]",
] as const;

export function buildSearchTermClient(query: string): string {
  return `${query} AND hasabstract AND (${MECHANISM_TERMS.join(" OR ")})`;
}

export const RELATION_TYPES = [
  { key: "activates", kind: "up", blurb: "switches on / increases activity" },
  { key: "upregulates", kind: "up", blurb: "raises expression or abundance" },
  { key: "phosphorylates", kind: "up", blurb: "adds a phosphate group, changing activity" },
  { key: "binds", kind: "neutral", blurb: "physically attaches to" },
  { key: "inhibits", kind: "down", blurb: "blocks or reduces activity" },
  { key: "downregulates", kind: "down", blurb: "lowers expression or abundance" },
  { key: "causes", kind: "causal", blurb: "produces the downstream effect" },
  { key: "alleviates", kind: "therapeutic", blurb: "reduces the downstream effect" },
  { key: "associated_with", kind: "weak", blurb: "co-occurs, direction unproven" },
] as const;

export function relationColour(relation: string): string {
  switch (relation) {
    case "inhibits":
    case "downregulates":
      return "#ff453a";
    case "causes":
      return "#ff9f0a";
    case "alleviates":
      return "#30d158";
    case "associated_with":
      return "#8e8e93";
    default:
      return "#30d158";
  }
}
