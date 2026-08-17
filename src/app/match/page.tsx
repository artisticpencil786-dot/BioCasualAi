import PhenotypeSearch from "@/components/PhenotypeSearch";

export const metadata = {
  title: "Phenotype matcher — BioCausal AI",
  description:
    "Describe a patient in plain language and get ranked rare-disease hypotheses with HPO-matched features and suggested workup.",
};

export default function MatchPage() {
  return <PhenotypeSearch />;
}
