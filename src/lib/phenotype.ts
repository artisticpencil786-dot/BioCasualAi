/**
 * Phenotype → rare-disease matching engine.
 *
 * Three layers:
 *  1. HPO lexicon — maps free text in a patient description to Human Phenotype
 *     Ontology terms (label + synonym matching, with negation detection).
 *  2. Curated disease corpus — rare diseases annotated with weighted HPO terms
 *     (hallmark / typical / occasional), causal genes, prevalence, inheritance.
 *  3. Explainable scoring — a Tversky index over weighted term sets. We report
 *     what matched, which hallmarks are missing, and which patient features the
 *     disease does NOT explain.
 */

/* ------------------------------------------------------------------ */
/* 1. HPO lexicon                                                      */
/* ------------------------------------------------------------------ */

export type HpoTerm = {
  id: string;
  label: string;
  synonyms: string[];
};

export const HPO: HpoTerm[] = [
  { id: "HP:0001376", label: "Joint stiffness", synonyms: ["stiff joints", "joint stiffness", "immobile joints", "limited joint mobility", "frozen joint", "contracture of joint", "joint contractures", "stiff joint", "stiffness of joints", "reduced joint movement", "loss of joint movement", "limited neck mobility", "stiff neck", "stiff spine", "loss of shoulder movement", "limited mobility", "ankylosis", "cannot move joint"] },
  { id: "HP:0001388", label: "Joint laxity", synonyms: ["joint hypermobility", "hypermobility", "lax joints", "loose joints", "double-jointed", "joint laxity"] },
  { id: "HP:0000924", label: "Abnormality of the skeletal system", synonyms: ["skeletal abnormality", "bone abnormality"] },
  { id: "HP:0002757", label: "Recurrent fractures", synonyms: ["recurrent fractures", "repeated fractures", "frequent fractures", "multiple fractures", "fragile bones", "bone fragility", "fractures", "fracture", "broken bones", "broken bone", "bone breaks", "fractured", "low trauma fracture", "minimal trauma fracture", "fractures after minimal trauma", "femoral fracture", "low-impact fracture"] },
  { id: "HP:0002653", label: "Bone pain", synonyms: ["bone pain", "aching bones", "skeletal pain", "bone crises", "painful swelling of bone", "back pain", "lower back pain", "spine pain"] },
  { id: "HP:0004322", label: "Short stature", synonyms: ["short stature", "growth failure", "growth retardation", "failure to grow", "small stature", "dwarfism"] },
  { id: "HP:0000098", label: "Tall stature", synonyms: ["tall stature", "excessive height", "overgrowth"] },
  { id: "HP:0002652", label: "Osteopenia", synonyms: ["osteopenia", "low bone density", "reduced bone mineral density", "osteoporosis"] },
  { id: "HP:0000925", label: "Abnormality of the vertebral column", synonyms: ["vertebral anomaly", "spine abnormality", "spinal deformity"] },
  { id: "HP:0002650", label: "Scoliosis", synonyms: ["scoliosis", "curved spine", "spinal curvature"] },
  { id: "HP:0000768", label: "Pectus deformity", synonyms: ["pectus excavatum", "pectus carinatum", "chest wall deformity", "sunken chest"] },
  { id: "HP:0000939", label: "Osteoporosis", synonyms: ["osteoporosis"] },
  { id: "HP:0001371", label: "Flexion contracture", synonyms: ["flexion contracture", "joint contractures", "camptodactyly", "arthrogryposis"] },
  { id: "HP:0000369", label: "Hearing impairment", synonyms: ["hearing loss", "deafness", "hearing impairment", "sensorineural hearing loss", "hard of hearing", "hearing concern", "hearing problems", "poor hearing", "hears poorly", "ear infections", "chronic otitis media", "otitis media", "recurrent ear infections"] },
  { id: "HP:0000518", label: "Cataract", synonyms: ["cataract", "cataracts", "cloudy lens"] },
  { id: "HP:0000572", label: "Visual loss", synonyms: ["vision loss", "visual loss", "blindness", "visual impairment", "retinal degeneration", "poor vision", "night blindness", "tunnel vision", "retinal detachment", "severe myopia", "high myopia", "dislocated lens", "lens dislocation", "corneal clouding", "cloudy cornea", "photophobia"] },
  { id: "HP:0000639", label: "Nystagmus", synonyms: ["nystagmus", "involuntary eye movements"] },
  { id: "HP:0000486", label: "Strabismus", synonyms: ["strabismus", "crossed eyes", "squint", "eye misalignment"] },
  { id: "HP:0000252", label: "Microcephaly", synonyms: ["microcephaly", "small head", "small head circumference"] },
  { id: "HP:0000256", label: "Macrocephaly", synonyms: ["macrocephaly", "large head", "big head"] },
  { id: "HP:0001999", label: "Abnormal facial shape", synonyms: ["dysmorphic facies", "coarse facies", "facial dysmorphism", "abnormal facial shape", "distinctive facial features", "coarse facial features"] },
  { id: "HP:0001249", label: "Intellectual disability", synonyms: ["intellectual disability", "developmental delay", "cognitive impairment", "global developmental delay", "learning disability", "mental retardation", "delayed development", "speech delay", "declining school performance", "poor school performance", "cognitive decline", "progressive cognitive decline", "problems at school", "developmental regression", "did not meet milestones", "delayed milestones", "speech and language delay", "normal intelligence", "mainstream school"] },
  { id: "HP:0001250", label: "Seizure", synonyms: ["seizure", "seizures", "epilepsy", "convulsions", "fits", "epileptic"] },
  { id: "HP:0001251", label: "Ataxia", synonyms: ["ataxia", "unsteady gait", "loss of coordination", "poor coordination", "clumsiness"] },
  { id: "HP:0001336", label: "Myoclonus", synonyms: ["myoclonus", "myoclonic jerks", "muscle jerks", "involuntary jerks", "jerking movements", "twitching"] },
  { id: "HP:0001272", label: "Cerebellar atrophy", synonyms: ["cerebellar atrophy", "cerebellar degeneration"] },
  { id: "HP:0002180", label: "Neurodegeneration", synonyms: ["neurodegeneration", "progressive neurological decline", "neurological deterioration", "regression", "developmental regression"] },
  { id: "HP:0001257", label: "Spasticity", synonyms: ["spasticity", "spastic", "increased muscle tone", "hypertonia", "stiff muscles"] },
  { id: "HP:0001279", label: "Syncope", synonyms: ["syncope", "fainting", "loss of consciousness"] },
  { id: "HP:0001298", label: "Encephalopathy", synonyms: ["encephalopathy", "brain dysfunction"] },
  { id: "HP:0003474", label: "Sensory neuropathy", synonyms: ["peripheral neuropathy", "numbness", "loss of sensation", "sensory neuropathy", "tingling", "paresthesia"] },
  { id: "HP:0003202", label: "Muscle weakness", synonyms: ["muscle weakness", "weakness", "hypotonia", "low muscle tone", "floppy", "motor delay", "difficulty walking", "muscle wasting", "atrophy", "progressive weakness", "loss of muscle tone", "hypotonic", "poor head control", "tired on walking", "cannot keep up with peers", "difficulty rising from floor", "used hands to stand up", "gower sign"] },
  { id: "HP:0003546", label: "Exercise intolerance", synonyms: ["exercise intolerance", "fatigue on exertion", "poor stamina", "cramps after exercise", "exercise-induced pain", "rhabdomyolysis", "dark urine after exercise"] },
  { id: "HP:0003325", label: "Limb muscle weakness", synonyms: ["limb weakness", "proximal weakness", "difficulty climbing stairs", "waddling gait", "gower"] },
  { id: "HP:0002094", label: "Respiratory insufficiency", synonyms: ["respiratory insufficiency", "breathing difficulty", "shortness of breath", "respiratory failure", "restrictive lung disease", "ventilator"] },
  { id: "HP:0001639", label: "Hypertrophic cardiomyopathy", synonyms: ["hypertrophic cardiomyopathy", "thickened heart muscle", "cardiomyopathy", "heart muscle disease"] },
  { id: "HP:0001649", label: "Tachycardia", synonyms: ["tachycardia", "rapid heart rate", "palpitations", "arrhythmia", "heart rhythm", "cardiac arrhythmia"] },
  { id: "HP:0001626", label: "Abnormality of the cardiovascular system", synonyms: ["congenital heart defect", "heart defect", "cardiac anomaly"] },
  { id: "HP:0001433", label: "Hepatosplenomegaly", synonyms: ["hepatosplenomegaly", "enlarged liver and spleen", "hepatomegaly", "enlarged liver", "splenomegaly", "enlarged spleen"] },
  { id: "HP:0002014", label: "Diarrhea", synonyms: ["diarrhea", "diarrhoea", "loose stools", "chronic diarrhea"] },
  { id: "HP:0002019", label: "Constipation", synonyms: ["constipation", "infrequent stools"] },
  { id: "HP:0002027", label: "Abdominal pain", synonyms: ["abdominal pain", "stomach pain", "belly pain", "cramping"] },
  { id: "HP:0002013", label: "Vomiting", synonyms: ["vomiting", "emesis", "nausea", "recurrent vomiting"] },
  { id: "HP:0001508", label: "Failure to thrive", synonyms: ["failure to thrive", "poor weight gain", "feeding difficulties", "feeding problems", "poor feeding", "poor growth"] },
  { id: "HP:0001943", label: "Hypoglycemia", synonyms: ["hypoglycemia", "low blood sugar", "hypoglycaemia"] },
  { id: "HP:0001941", label: "Acidosis", synonyms: ["acidosis", "metabolic acidosis", "ketoacidosis", "lactic acidosis"] },
  { id: "HP:0001987", label: "Hyperammonemia", synonyms: ["hyperammonemia", "high ammonia", "hyperammonaemia"] },
  { id: "HP:0003121", label: "Hypophosphatemia", synonyms: ["hypophosphatemia", "low phosphate", "rickets", "phosphate wasting"] },
  { id: "HP:0003076", label: "Hypercalciuria", synonyms: ["hypercalciuria", "kidney stones", "nephrolithiasis", "renal calculi"] },
  { id: "HP:0000083", label: "Renal insufficiency", synonyms: ["renal insufficiency", "kidney failure", "renal failure", "chronic kidney disease", "nephropathy"] },
  { id: "HP:0000790", label: "Hematuria", synonyms: ["hematuria", "blood in urine", "haematuria"] },
  { id: "HP:0000080", label: "Abnormality of renal morphology", synonyms: ["polycystic kidneys", "renal cysts", "cystic kidney"] },
  { id: "HP:0001903", label: "Anemia", synonyms: ["anemia", "anaemia", "low hemoglobin", "pallor"] },
  { id: "HP:0001873", label: "Thrombocytopenia", synonyms: ["thrombocytopenia", "low platelets", "easy bruising", "petechiae", "bleeding tendency"] },
  { id: "HP:0002721", label: "Immunodeficiency", synonyms: ["immunodeficiency", "recurrent infections", "frequent infections", "recurrent pneumonia", "immune deficiency", "opportunistic infection"] },
  { id: "HP:0002960", label: "Autoimmunity", synonyms: ["autoimmunity", "autoimmune", "autoantibodies"] },
  { id: "HP:0000989", label: "Pruritus", synonyms: ["pruritus", "itching", "itch"] },
  { id: "HP:0000988", label: "Skin rash", synonyms: ["rash", "dermatitis", "eczema", "skin rash", "photosensitivity", "sun sensitivity", "blistering"] },
  { id: "HP:0000962", label: "Hyperpigmentation", synonyms: ["hyperpigmentation", "dark skin patches", "skin darkening", "pigmentary changes", "bronze skin", "albinism", "hypopigmentation"] },
  { id: "HP:0001596", label: "Alopecia", synonyms: ["alopecia", "hair loss", "balding", "sparse hair"] },
  { id: "HP:0001067", label: "Hyperextensible skin", synonyms: ["hyperextensible skin", "stretchy skin", "fragile skin", "thin skin", "cigarette-paper scars", "abnormal scarring", "atrophic scars"] },
  { id: "HP:0000707", label: "Abnormality of the nervous system", synonyms: ["neurological abnormality", "developmental abnormality"] },
  { id: "HP:0000716", label: "Depression", synonyms: ["depression", "depressed mood", "anxiety", "psychiatric", "behavioral problems", "psychosis"] },
  { id: "HP:0002315", label: "Headache", synonyms: ["headache", "headaches", "migraine"] },
  { id: "HP:0000737", label: "Emotional lability", synonyms: ["mood swings", "irritability", "aggression", "autism", "autistic features", "hyperactivity", "adhd"] },
  { id: "HP:0001760", label: "Abnormality of the foot", synonyms: ["clubfoot", "pes planus", "flat feet", "abnormal feet", "foot deformity", "toe deformity"] },
  { id: "HP:0010049", label: "Short metatarsal", synonyms: ["short toes", "brachydactyly", "short fingers", "clinodactyly", "broad thumbs"] },
  { id: "HP:0009885", label: "Short phalanges", synonyms: ["short phalanges"] },
  { id: "HP:0000951", label: "Abnormality of the skin", synonyms: ["skin abnormality", "thick skin", "hyperkeratosis", "scleroderma", "hard skin"] },
  { id: "HP:0000819", label: "Abnormality of the genital system", synonyms: ["hypogonadism", "cryptorchidism", "ambiguous genitalia", "delayed puberty", "infertility", "small testes"] },
  { id: "HP:0000821", label: "Hypothyroidism", synonyms: ["hypothyroidism", "underactive thyroid"] },
  { id: "HP:0001513", label: "Obesity", synonyms: ["obesity", "weight gain", "overweight", "severe obesity"] },
  { id: "HP:0000878", label: "Diabetes mellitus", synonyms: ["diabetes", "diabetes mellitus", "hyperglycemia", "insulin resistance", "high blood sugar"] },
  { id: "HP:0005218", label: "Intestinal obstruction", synonyms: ["intestinal obstruction", "bowel obstruction", "volvulus", "megacolon", "hirschsprung"] },
  { id: "HP:0001541", label: "Situs inversus", synonyms: ["situs inversus", "organs reversed", "dextrocardia"] },
  { id: "HP:0006530", label: "Recurrent respiratory infections", synonyms: ["recurrent chest infections", "recurrent bronchitis", "chronic cough", "sinusitis"] },
  { id: "HP:0002789", label: "Tachypnea", synonyms: ["tachypnea", "rapid breathing", "hyperventilation"] },
  { id: "HP:0002088", label: "Abnormal lung morphology", synonyms: ["interstitial lung disease", "pulmonary fibrosis", "lung disease"] },
  { id: "HP:0100760", label: "Scoliosis of the thoracic spine", synonyms: ["kyphoscoliosis"] },
  { id: "HP:0002075", label: "Cerebellar atrophy", synonyms: ["cerebellar atrophy"] },
  { id: "HP:0000767", label: "Abnormality of the abdomen", synonyms: ["abdominal distension", "distended abdomen", "hepatobiliary abnormality"] },
  { id: "HP:0002072", label: "Chorea", synonyms: ["chorea", "choreiform", "involuntary jerky movements", "jerky movements", "choreoathetosis"] },
  { id: "HP:0002515", label: "Abnormality of the dentition", synonyms: ["dental caries", "dental abscess", "abnormal teeth", "tooth abnormality", "dentinogenesis imperfecta", "greyish teeth", "translucent teeth", "dental anomalies", "loose teeth"] },
  { id: "HP:0002403", label: "Positive stroke-like episode", synonyms: ["stroke-like episode", "stroke like episode", "hemiparesis", "focal seizure with impairment", "cortical blindness", "transient hemiplegia"] },
  { id: "HP:0003750", label: "Muscle edema", synonyms: ["muscle edema", "muscle swelling", "firm calves", "enlarged calves", "pseudohypertrophy of calves", "calf enlargement", "muscle pseudohypertrophy"] },
  { id: "HP:0001260", label: "Dysarthria", synonyms: ["dysarthria", "slurred speech", "speech difficulty", "poor speech", "difficulty speaking", "nasal speech"] },
  { id: "HP:0000511", label: "Vertical supranuclear gaze palsy", synonyms: ["vertical supranuclear gaze palsy", "restricted vertical gaze", "impaired upgaze", "difficulty looking up", "vertical eye movements restricted", "supranuclear gaze palsy", "saccadic palsy"] },
  { id: "HP:0002904", label: "Jaundice", synonyms: ["jaundice", "icterus", "yellowing of skin", "neonatal jaundice", "prolonged jaundice", "cholestasis", "cholestatic jaundice"] },
  { id: "HP:0002546", label: "Cataplexy", synonyms: ["cataplexy", "sudden loss of muscle tone", "drop attacks when laughing", "emotion-triggered weakness"] },
  { id: "HP:0000023", label: "Inguinal hernia", synonyms: ["inguinal hernia", "umbilical hernia", "hernia"] },
  { id: "HP:0000765", label: "Decreased pigmentation of the retina", synonyms: ["retinal pigmentation change", "bone spicule pigmentation", "retinitis pigmentosa"] },
  { id: "HP:0000613", label: "Photophobia", synonyms: ["photophobia", "light sensitivity", "painful eye movements"] },
  { id: "HP:0000020", label: "Urinary urgency", synonyms: ["urinary urgency", "bladder urgency", "incontinence", "nocturia", "frequent urination", "polyuria", "excessive thirst", "polydipsia"] },
  { id: "HP:0001574", label: "Abnormality of the integument", synonyms: ["angiofibroma", "shagreen patch", "hypomelanotic macule", "ash leaf spot", "cafe-au-lait"] },
  { id: "HP:0001191", label: "Abnormality of fetal cardiac development", synonyms: ["rhabdomyoma", "fetal cardiac tumour"] },
  { id: "HP:0011804", label: "Abnormality of muscle physiology", synonyms: ["myotonia", "difficulty relaxing grip", "stiff after contraction", "grip myotonia", "percussion myotonia"] },
  { id: "HP:0003645", label: "Short 4th metatarsal", synonyms: ["short fourth toe", "short metatarsal", "brachydactyly of toe", "malformed great toe", "shortened great toe", "bunion-like deformity", "hallux valgus", "great toe deformity", "toe malformation"] },
  { id: "HP:0002641", label: "Abnormality of bone mineral density", synonyms: ["high bone density", "sclerotic bone", "dense bone"] },
  { id: "HP:0011988", label: "Heterotopic ossification", synonyms: ["heterotopic ossification", "ectopic bone", "ectopic bone formation", "bone forming in muscle", "new bone formation in soft tissue", "firm swellings", "painful firm swellings", "hard lumps under the skin", "ossification of muscle", "flare-ups", "disease flare", "painful swelling after injury", "swelling after minor bump", "soft tissue swelling over the back", "bony swelling"] },
  { id: "HP:0000592", label: "Blue sclerae", synonyms: ["blue sclerae", "blue sclera", "blue whites of the eyes", "sclerae appear blue"] },
  { id: "HP:0002797", label: "Abnormality of the respiratory system", synonyms: ["oligohydramnios", "neonatal respiratory distress", "wet lung"] },
];

const HPO_BY_ID = new Map(HPO.map((t) => [t.id, t]));

/** Terms that indicate the *absence* of a feature. */
const NEGATIONS = [
  "no ", "not ", "without ", "denies ", "absent ", "negative for ",
  "no history of ", "no evidence of ", "never had ", "free of ",
];

export type ExtractedTerm = {
  id: string;
  label: string;
  /** Which phrase in the patient text triggered the match. */
  phrase: string;
  negated: boolean;
};

/** Extract HPO terms (with negation handling) from free clinical text. */
export function extractPhenotypes(text: string): ExtractedTerm[] {
  const normalised = text
    .toLowerCase()
    .replace(/[\r\n]+/g, " ")
    .replace(/[^a-z0-9\s'-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalised) return [];

  const found = new Map<string, ExtractedTerm>();

  for (const term of HPO) {
    const variants = [term.label, ...term.synonyms].map((v) => v.toLowerCase());
    // Longest variant first so "recurrent fractures" beats "fractures".
    variants.sort((a, b) => b.length - a.length);

    for (const variant of variants) {
      const escaped = variant.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`(?<![a-z])${escaped}(?![a-z])`, "g");
      let match: RegExpExecArray | null;
      while ((match = re.exec(normalised)) !== null) {
        const idx = match.index;
        const prefix = normalised.slice(Math.max(0, idx - 28), idx);
        const negated = NEGATIONS.some((n) => prefix.includes(n));
        const existing = found.get(term.id);
        // Prefer an affirmative mention over a negated one.
        if (existing && existing.negated === false) break;
        found.set(term.id, {
          id: term.id,
          label: term.label,
          phrase: match[0],
          negated,
        });
        break;
      }
      if (found.has(term.id) && found.get(term.id)!.phrase.length >= variant.length) break;
    }
  }

  return [...found.values()];
}

/* ------------------------------------------------------------------ */
/* 2. Curated rare-disease corpus                                      */
/* ------------------------------------------------------------------ */

export type Weight = 3 | 2 | 1; // 3 = hallmark, 2 = typical, 1 = occasional

export type Disease = {
  mondo: string;
  name: string;
  synonyms: string[];
  category: string;
  genes: string[];
  inheritance: string;
  prevalence: string;
  onset: string;
  description: string;
  /** HPO id → weight */
  features: Record<string, Weight>;
  workup: string[];
};

export const DISEASES: Disease[] = [
  {
    mondo: "MONDO:0007514",
    name: "Fibrodysplasia ossificans progressiva",
    synonyms: ["FOP", "myositis ossificans progressiva", "stone man syndrome"],
    category: "Skeletal / connective tissue",
    genes: ["ACVR1"],
    inheritance: "Autosomal dominant",
    prevalence: "~1 in 1,000,000",
    onset: "Congenital / early childhood",
    description:
      "Progressive heterotopic ossification of muscle, tendon and ligament following soft-tissue injury, together with congenital malformation of the great toes. Caused by activating mutations in ACVR1 (ALK2), a bone morphogenetic protein type I receptor.",
    features: {
      "HP:0011988": 3, "HP:0001376": 3, "HP:0001371": 3, "HP:0003645": 3,
      "HP:0001760": 3, "HP:0002653": 2, "HP:0003325": 2, "HP:0003202": 2,
      "HP:0000925": 2, "HP:0000768": 2, "HP:0002757": 1, "HP:0002094": 1,
      "HP:0001513": 1,
    },
    workup: ["ACVR1 (R206H) sequencing", "Radiographs of great toes and spine", "Whole-body MRI for early pre-osseous lesions"],
  },
  {
    mondo: "MONDO:0008120",
    name: "Alkaptonuria",
    synonyms: ["AKU", "ochronosis", "homogentisic acid oxidase deficiency"],
    category: "Metabolic",
    genes: ["HGD"],
    inheritance: "Autosomal recessive",
    prevalence: "~1 in 250,000",
    onset: "Adulthood (pigment in infancy)",
    description:
      "Deficiency of homogentisate 1,2-dioxygenase causes homogentisic acid accumulation, binding to collagen as ochre pigment in connective tissue. Presents with dark urine from infancy, then early-onset severe osteoarthritis of the spine and large joints, kidney stones and cardiac valve calcification.",
    features: {
      "HP:0002653": 3, "HP:0001376": 3, "HP:0002650": 3, "HP:0003076": 3,
      "HP:0000962": 3, "HP:0000951": 3, "HP:0002757": 2, "HP:0000925": 2,
      "HP:0003325": 2, "HP:0001639": 1, "HP:0002014": 1, "HP:0000369": 1,
    },
    workup: ["Urinary homogentisic acid", "HGD sequencing", "Spinal and joint radiographs"],
  },
  {
    mondo: "MONDO:0018982",
    name: "Niemann-Pick disease type C",
    synonyms: ["NPC", "Niemann-Pick C"],
    category: "Lysosomal storage",
    genes: ["NPC1", "NPC2"],
    inheritance: "Autosomal recessive",
    prevalence: "~1 in 120,000",
    onset: "Variable: perinatal to adulthood",
    description:
      "Impaired intracellular lipid trafficking leads to visceral and neurological disease. Classic neonatal cholestatic jaundice and hepatosplenomegaly, vertical supranuclear gaze palsy, ataxia, dystonia, cataplexy and progressive cognitive decline.",
    features: {
      "HP:0001433": 3, "HP:0001251": 3, "HP:0001272": 3, "HP:0002180": 3,
      "HP:0001249": 3, "HP:0001257": 2, "HP:0000639": 2, "HP:0002013": 2,
      "HP:0001336": 2, "HP:0000572": 2, "HP:0003325": 1, "HP:0002075": 1,
      "HP:0002094": 2,
    },
    workup: ["Oxysterols (cholestane-3β,5α,6β-triol)", "Lyso-SM-509", "NPC1/NPC2 sequencing", "Filipin skin biopsy"],
  },
  {
    mondo: "MONDO:0008092",
    name: "Duchenne muscular dystrophy",
    synonyms: ["DMD", "pseudohypertrophic muscular dystrophy"],
    category: "Neuromuscular",
    genes: ["DMD"],
    inheritance: "X-linked recessive",
    prevalence: "~1 in 5,000 male births",
    onset: "Early childhood",
    description:
      "Loss of dystrophin causes progressive proximal muscle wasting with calf pseudohypertrophy, delayed motor milestones, Gower sign, and later cardiomyopathy and respiratory failure.",
    features: {
      "HP:0003325": 3, "HP:0003202": 3, "HP:0003546": 2, "HP:0001639": 3,
      "HP:0002094": 3, "HP:0001249": 2, "HP:0002650": 3, "HP:0001388": 1,
      "HP:0001508": 2,
    },
    workup: ["Serum creatine kinase", "DMD deletion/duplication MLPA", "Muscle MRI", "Echocardiogram"],
  },
  {
    mondo: "MONDO:0010613",
    name: "Marfan syndrome",
    synonyms: ["MFS"],
    category: "Connective tissue",
    genes: ["FBN1"],
    inheritance: "Autosomal dominant",
    prevalence: "~1 in 5,000",
    onset: "Congenital, progresses with age",
    description:
      "Fibrillin-1 deficiency producing tall stature with long limbs, joint hypermobility, lens dislocation, pectus deformity and life-threatening aortic root dilatation.",
    features: {
      "HP:0000098": 3, "HP:0001388": 3, "HP:0000768": 3, "HP:0001067": 2,
      "HP:0000252": 1, "HP:0002650": 2, "HP:0002094": 1, "HP:0001649": 2,
      "HP:0002757": 1, "HP:0001513": 1, "HP:0000518": 2,
    },
    workup: ["Revised Ghent criteria", "FBN1 sequencing", "Echocardiographic aortic root surveillance"],
  },
  {
    mondo: "MONDO:0007523",
    name: "Ehlers-Danlos syndrome, hypermobility type",
    synonyms: ["hEDS", "EDS type 3", "joint hypermobility syndrome"],
    category: "Connective tissue",
    genes: ["—"],
    inheritance: "Autosomal dominant",
    prevalence: "~1 in 5,000",
    onset: "Childhood",
    description:
      "Generalised joint hypermobility with recurrent subluxations, soft hyperextensible skin, chronic musculoskeletal pain, easy fatigability and gastrointestinal dysmotility.",
    features: {
      "HP:0001388": 3, "HP:0001067": 3, "HP:0002653": 3, "HP:0000925": 3,
      "HP:0002019": 2, "HP:0002027": 2, "HP:0000716": 2,
      "HP:0000737": 1, "HP:0001760": 2, "HP:0002757": 1,
    },
    workup: ["2017 hEDS diagnostic criteria", "Echocardiogram to exclude vascular EDS"],
  },
  {
    mondo: "MONDO:0007433",
    name: "Osteogenesis imperfecta",
    synonyms: ["OI", "brittle bone disease", "lobstein syndrome"],
    category: "Skeletal",
    genes: ["COL1A1", "COL1A2"],
    inheritance: "Autosomal dominant (most types)",
    prevalence: "~1 in 15,000",
    onset: "Congenital / perinatal",
    description:
      "Type I collagen defects causing bone fragility with recurrent low-trauma fractures, blue sclerae, dentinogenesis imperfecta, hearing loss and scoliosis.",
    features: {
      "HP:0002757": 3, "HP:0002652": 3, "HP:0000939": 3, "HP:0002650": 3,
      "HP:0000592": 3, "HP:0002515": 3, "HP:0000369": 3, "HP:0004322": 2,
      "HP:0001388": 2, "HP:0001067": 2, "HP:0000768": 2, "HP:0000518": 1,
      "HP:0002653": 2,
    },
    workup: ["COL1A1/COL1A2 sequencing", "Bone density (DEXA)", "Scleral and dental examination"],
  },
  {
    mondo: "MONDO:0009249",
    name: "Gaucher disease",
    synonyms: ["glucocerebrosidase deficiency"],
    category: "Lysosomal storage",
    genes: ["GBA1"],
    inheritance: "Autosomal recessive",
    prevalence: "~1 in 50,000",
    onset: "Childhood to adulthood",
    description:
      "Glucosylceramide accumulation in macrophages producing hepatosplenomegaly, cytopenias, bone crises with osteopenia and fractures, and (in neuronopathic forms) neurological decline.",
    features: {
      "HP:0001433": 3, "HP:0001903": 3, "HP:0001873": 3, "HP:0002653": 3,
      "HP:0002757": 2, "HP:0000925": 2, "HP:0002650": 2, "HP:0001249": 1,
      "HP:0001257": 1, "HP:0001336": 1, "HP:0002014": 1,
    },
    workup: ["Glucocerebrosidase (leukocyte) activity", "GBA1 sequencing", "Chitotriosidase", "MRI/MARROW for bone disease"],
  },
  {
    mondo: "MONDO:0018153",
    name: "Fabry disease",
    synonyms: ["alpha-galactosidase A deficiency", "Anderson-Fabry"],
    category: "Lysosomal storage",
    genes: ["GLA"],
    inheritance: "X-linked",
    prevalence: "~1 in 40,000",
    onset: "Childhood",
    description:
      "Globotriaosylceramide deposition causing neuropathic pain crises in hands and feet, angiokeratomas, hypohidrosis, corneal opacities, and progressive renal, cardiac and cerebrovascular disease.",
    features: {
      "HP:0003474": 3, "HP:0000988": 3, "HP:0000083": 3, "HP:0001639": 3,
      "HP:0000989": 2, "HP:0002653": 2, "HP:0001649": 2, "HP:0002014": 2,
      "HP:0003325": 2, "HP:0000962": 2, "HP:0002094": 1, "HP:0002315": 2,
    },
    workup: ["Alpha-galactosidase A activity", "Lyso-Gb3", "GLA sequencing", "Urinary protein and ECG"],
  },
  {
    mondo: "MONDO:0009727",
    name: "Mucopolysaccharidosis type I",
    synonyms: ["Hurler syndrome", "MPS I", "alpha-L-iduronidase deficiency"],
    category: "Lysosomal storage",
    genes: ["IDUA"],
    inheritance: "Autosomal recessive",
    prevalence: "~1 in 100,000",
    onset: "Infancy",
    description:
      "Glycosaminoglycan accumulation causing coarse facies, corneal clouding, hepatosplenomegaly, dysostosis multiplex, short stature, cardiac valve disease and developmental decline.",
    features: {
      "HP:0001999": 3, "HP:0000572": 3, "HP:0001433": 3, "HP:0004322": 3,
      "HP:0001249": 3, "HP:0000925": 3, "HP:0002650": 3, "HP:0001376": 3,
      "HP:0001639": 2, "HP:0002094": 2, "HP:0000369": 3,
    },
    workup: ["Urinary glycosaminoglycans", "Alpha-L-iduronidase activity", "IDUA sequencing"],
  },
  {
    mondo: "MONDO:0005279",
    name: "Cystic fibrosis",
    synonyms: ["CF", "mucoviscidosis"],
    category: "Multi-system / channelopathy",
    genes: ["CFTR"],
    inheritance: "Autosomal recessive",
    prevalence: "~1 in 3,000 (European)",
    onset: "Neonatal to adulthood",
    description:
      "CFTR dysfunction producing thick secretions: recurrent respiratory infection with bronchiectasis, pancreatic exocrine insufficiency with failure to thrive, meconium ileus, and male infertility.",
    features: {
      "HP:0006530": 3, "HP:0001508": 3, "HP:0002014": 3, "HP:0005218": 3,
      "HP:0002088": 3, "HP:0002094": 3, "HP:0000819": 3, "HP:0002789": 2,
      "HP:0002013": 1, "HP:0001903": 1, "HP:0000951": 2,
    },
    workup: ["Sweat chloride", "CFTR sequencing", "Faecal elastase", "Chest CT"],
  },
  {
    mondo: "MONDO:0005004",
    name: "Hereditary fructose intolerance",
    synonyms: ["HFI", "aldolase B deficiency"],
    category: "Metabolic",
    genes: ["ALDOB"],
    inheritance: "Autosomal recessive",
    prevalence: "~1 in 20,000",
    onset: "Infancy (weaning)",
    description:
      "Aldolase B deficiency causing severe hypoglycaemia, vomiting and abdominal pain after fructose ingestion, with failure to thrive, hepatomegaly and lactic acidosis.",
    features: {
      "HP:0001943": 3, "HP:0002013": 3, "HP:0002027": 3, "HP:0001508": 3,
      "HP:0001433": 3, "HP:0001941": 3, "HP:0002014": 2, "HP:0001513": 1,
      "HP:0003202": 1,
    },
    workup: ["ALDOB sequencing", "Fructose challenge (caution)", "Urine reducing substances"],
  },
  {
    mondo: "MONDO:0010174",
    name: "Medium-chain acyl-CoA dehydrogenase deficiency",
    synonyms: ["MCADD", "MCAD deficiency"],
    category: "Metabolic (fatty acid oxidation)",
    genes: ["ACADM"],
    inheritance: "Autosomal recessive",
    prevalence: "~1 in 15,000",
    onset: "Infancy / early childhood",
    description:
      "Impaired beta-oxidation causing fasting-induced hypoketotic hypoglycaemia, lethargy, vomiting and seizures, with risk of sudden death; classically triggered by intercurrent illness.",
    features: {
      "HP:0001943": 3, "HP:0001250": 3, "HP:0002013": 3, "HP:0001508": 3,
      "HP:0001257": 1, "HP:0003202": 2, "HP:0001941": 2, "HP:0001298": 1,
      "HP:0000767": 1,
    },
    workup: ["Plasma acylcarnitine profile (C8)", "ACADM sequencing", "Urine organic acids"],
  },
  {
    mondo: "MONDO:0011663",
    name: "Alport syndrome",
    synonyms: ["hereditary nephritis with hearing loss"],
    category: "Renal / basement membrane",
    genes: ["COL4A5", "COL4A3", "COL4A4"],
    inheritance: "X-linked (85%) / autosomal recessive",
    prevalence: "~1 in 5,000",
    onset: "Childhood",
    description:
      "Type IV collagen defects in glomerular basement membrane causing progressive haematuria and renal failure with sensorineural hearing loss and anterior lenticonus.",
    features: {
      "HP:0000790": 3, "HP:0000083": 3, "HP:0000369": 3, "HP:0000518": 2,
      "HP:0000572": 2, "HP:0001903": 1, "HP:0002653": 1,
    },
    workup: ["Urinalysis for haematuria", "COL4A3/4/5 sequencing", "Audiometry", "Renal biopsy with collagen IV staining"],
  },
  {
    mondo: "MONDO:0010924",
    name: "Hereditary spastic paraplegia",
    synonyms: ["HSP", "Strümpell disease"],
    category: "Neurodegenerative",
    genes: ["SPG4/SPAST", "SPG7", "KIF5A"],
    inheritance: "Autosomal dominant (commonly)",
    prevalence: "~1 in 10,000",
    onset: "Childhood to adulthood",
    description:
      "Length-dependent degeneration of the corticospinal tracts producing progressive lower-limb spasticity and weakness, often with urinary urgency and subtle dorsal column sensory loss.",
    features: {
      "HP:0001257": 3, "HP:0003325": 3, "HP:0003202": 3, "HP:0003474": 2,
      "HP:0002019": 2, "HP:0001250": 1, "HP:0002650": 1, "HP:0002094": 1,
    },
    workup: ["Spastic paraplegia gene panel", "Spinal MRI to exclude compressive causes", "Neurophysiology"],
  },
  {
    mondo: "MONDO:0007739",
    name: "Huntington disease",
    synonyms: ["HD", "Huntington chorea"],
    category: "Neurodegenerative",
    genes: ["HTT"],
    inheritance: "Autosomal dominant",
    prevalence: "~1 in 10,000",
    onset: "Adulthood (30–45 typical)",
    description:
      "CAG repeat expansion in HTT causing striatal and cortical degeneration with chorea, psychiatric disturbance, and progressive cognitive and motor decline.",
    features: {
      "HP:0002072": 3, "HP:0002180": 3, "HP:0001249": 3, "HP:0000716": 3,
      "HP:0000737": 3, "HP:0003202": 2, "HP:0001251": 2, "HP:0001336": 2,
      "HP:0002094": 1, "HP:0002019": 1,
    },
    workup: ["HTT CAG repeat size", "MRI caudate atrophy", "Neuropsychiatric assessment"],
  },
  {
    mondo: "MONDO:0010823",
    name: "Wilson disease",
    synonyms: ["hepatolenticular degeneration"],
    category: "Metabolic (copper transport)",
    genes: ["ATP7B"],
    inheritance: "Autosomal recessive",
    prevalence: "~1 in 30,000",
    onset: "Adolescence to adulthood",
    description:
      "Impaired biliary copper excretion causing hepatic disease, neurological movement disorder and psychiatric symptoms, with Kayser-Fleischer rings and low caeruloplasmin.",
    features: {
      "HP:0001433": 2, "HP:0002014": 2, "HP:0001257": 2, "HP:0001336": 3,
      "HP:0002072": 3, "HP:0000716": 3, "HP:0000737": 2, "HP:0001251": 2,
      "HP:0001903": 2, "HP:0001873": 2, "HP:0000572": 1, "HP:0002180": 2,
    },
    workup: ["Serum caeruloplasmin", "24-hour urinary copper", "Slit-lamp for Kayser-Fleischer rings", "ATP7B sequencing"],
  },
  {
    mondo: "MONDO:0010185",
    name: "Tuberous sclerosis complex",
    synonyms: ["TSC", "Bourneville disease"],
    category: "Neurocutaneous",
    genes: ["TSC1", "TSC2"],
    inheritance: "Autosomal dominant",
    prevalence: "~1 in 6,000",
    onset: "Congenital / infancy",
    description:
      "mTOR dysregulation causing hamartomas across brain, skin, kidney, heart and lung: epilepsy, developmental delay, autism, hypomelanotic macules, facial angiofibromas and renal angiomyolipomas.",
    features: {
      "HP:0001250": 3, "HP:0001249": 3, "HP:0000962": 3, "HP:0000737": 3,
      "HP:0000256": 3, "HP:0000988": 3, "HP:0000080": 2, "HP:0001639": 2,
      "HP:0002088": 2, "HP:0000572": 1, "HP:0002789": 2,
    },
    workup: ["Brain MRI", "Renal ultrasound", "Echocardiogram (rhabdomyoma)", "TSC1/TSC2 sequencing", "Wood lamp skin exam"],
  },
  {
    mondo: "MONDO:0008044",
    name: "X-linked hypophosphatemia",
    synonyms: ["XLH", "familial hypophosphatemic rickets", "vitamin D-resistant rickets"],
    category: "Metabolic (phosphate wasting)",
    genes: ["PHEX"],
    inheritance: "X-linked dominant",
    prevalence: "~1 in 20,000",
    onset: "Childhood",
    description:
      "Excess FGF23 signalling causing renal phosphate wasting and rickets with short stature, bowed legs, bone pain and dental abscesses.",
    features: {
      "HP:0003121": 3, "HP:0004322": 3, "HP:0002653": 3, "HP:0002515": 2,
      "HP:0000925": 2, "HP:0002757": 2, "HP:0001376": 2, "HP:0002650": 3,
      "HP:0003076": 1, "HP:0001760": 2,
    },
    workup: ["Serum phosphate with TmP/GFR", "ALKP, PTH, 25-OH vitamin D", "PHEX sequencing", "Lower-limb radiographs"],
  },
  {
    mondo: "MONDO:0010601",
    name: "Friedreich ataxia",
    synonyms: ["FRDA", "hereditary spinal ataxia"],
    category: "Neurodegenerative",
    genes: ["FXN"],
    inheritance: "Autosomal recessive",
    prevalence: "~1 in 50,000",
    onset: "Childhood / adolescence",
    description:
      "GAA repeat expansion in FXN causing spinocerebellar degeneration with progressive gait and limb ataxia, dysarthria, loss of proprioception, scoliosis, hypertrophic cardiomyopathy and diabetes.",
    features: {
      "HP:0001251": 3, "HP:0003474": 3, "HP:0002650": 3, "HP:0001371": 3,
      "HP:0001639": 3, "HP:0000878": 2, "HP:0000369": 2, "HP:0003202": 2,
      "HP:0002094": 2, "HP:0001250": 1,
    },
    workup: ["FXN GAA repeat analysis", "Echocardiogram", "Glucose tolerance test", "Nerve conduction studies"],
  },
  {
    mondo: "MONDO:0007186",
    name: "Mitochondrial encephalomyopathy with lactic acidosis and stroke-like episodes",
    synonyms: ["MELAS"],
    category: "Mitochondrial",
    genes: ["MT-TL1"],
    inheritance: "Maternal",
    prevalence: "~1 in 40,000",
    onset: "Childhood to adulthood",
    description:
      "Mitochondrial tRNA mutation causing stroke-like episodes, seizures, lactic acidosis, exercise intolerance, short stature, deafness and diabetes.",
    features: {
      "HP:0001250": 3, "HP:0001941": 3, "HP:0003546": 3, "HP:0002403": 3,
      "HP:0004322": 3, "HP:0000369": 2, "HP:0000878": 2, "HP:0002315": 3,
      "HP:0003202": 2, "HP:0001251": 2, "HP:0000572": 1, "HP:0001257": 1,
    },
    workup: ["Plasma and CSF lactate", "Muscle biopsy with COX staining", "mtDNA sequencing (m.3243A>G)"],
  },
  {
    mondo: "MONDO:0010959",
    name: "Systemic lupus erythematosus (monogenic mimic panel)",
    synonyms: ["SLE", "complement deficiency-associated lupus"],
    category: "Autoimmune",
    genes: ["C1QA", "C1QB", "C2", "C4A"],
    inheritance: "Varies",
    prevalence: "~1 in 1,000 (early-onset monogenic rare)",
    onset: "Childhood",
    description:
      "Early-onset autoimmunity with photosensitive malar rash, arthritis, nephritis and cytopenias; classical complement gene deficiencies produce a lupus-like phenotype with recurrent infection.",
    features: {
      "HP:0000988": 3, "HP:0000962": 3, "HP:0002960": 3, "HP:0001903": 3,
      "HP:0001873": 3, "HP:0000083": 3, "HP:0001376": 2, "HP:0002653": 2,
      "HP:0002721": 2, "HP:0000790": 2, "HP:0000989": 2, "HP:0000716": 1,
    },
    workup: ["ANA, anti-dsDNA, C3/C4", "Urinalysis and protein:creatinine ratio", "Complement gene sequencing if early-onset"],
  },
  {
    mondo: "MONDO:0009061",
    name: "Cystinosis",
    synonyms: ["nephropathic cystinosis"],
    category: "Lysosomal transport",
    genes: ["CTNS"],
    inheritance: "Autosomal recessive",
    prevalence: "~1 in 100,000",
    onset: "Infancy",
    description:
      "Cystine accumulation causing Fanconi syndrome with polyuria, dehydration, rickets and failure to thrive, later hypothyroidism, photophobia from corneal crystals and renal failure.",
    features: {
      "HP:0000083": 3, "HP:0001508": 3, "HP:0003121": 3, "HP:0004322": 3,
      "HP:0002653": 3, "HP:0000821": 2, "HP:0000572": 2, "HP:0002650": 2,
      "HP:0002013": 2, "HP:0002757": 2, "HP:0000989": 1,
    },
    workup: ["Leukocyte cystine", "CTNS sequencing", "Urinalysis for Fanconi syndrome", "Slit-lamp examination"],
  },
  {
    mondo: "MONDO:0010073",
    name: "Sickle cell disease",
    synonyms: ["SCD", "HbSS disease"],
    category: "Haematological",
    genes: ["HBB"],
    inheritance: "Autosomal recessive",
    prevalence: "~1 in 400 (African ancestry)",
    onset: "Infancy",
    description:
      "Haemoglobin polymerisation causing vaso-occlusive pain crises, haemolytic anaemia, stroke, acute chest syndrome, avascular necrosis and sickle nephropathy.",
    features: {
      "HP:0001903": 3, "HP:0002653": 3, "HP:0002757": 2, "HP:0002315": 3,
      "HP:0000083": 2, "HP:0000790": 2, "HP:0002094": 3, "HP:0002019": 1,
      "HP:0000951": 2, "HP:0001250": 1, "HP:0003325": 1, "HP:0001257": 1,
    },
    workup: ["Haemoglobin electrophoresis / HPLC", "Full blood count with reticulocytes", "Transcranial Doppler"],
  },
  {
    mondo: "MONDO:0005301",
    name: "Primary ciliary dyskinesia",
    synonyms: ["PCD", "immotile cilia syndrome", "Kartagener syndrome"],
    category: "Structural / ciliary",
    genes: ["DNAH5", "DNAI1", "DNAAF"],
    inheritance: "Autosomal recessive",
    prevalence: "~1 in 15,000",
    onset: "Neonatal",
    description:
      "Defective ciliary beating causing neonatal respiratory distress, chronic otitis and sinusitis, bronchiectasis, and situs inversus in about half of cases; male subfertility is common.",
    features: {
      "HP:0006530": 3, "HP:0002088": 3, "HP:0001541": 3, "HP:0000369": 3,
      "HP:0002094": 2, "HP:0002789": 3, "HP:0000819": 2, "HP:0002019": 1,
      "HP:0000951": 1, "HP:0000925": 1, "HP:0002650": 2,
    },
    workup: ["Nasal nitric oxide", "High-speed video microscopy of cilia", "Transmission electron microscopy", "Genetic panel"],
  },
  {
    mondo: "MONDO:0011382",
    name: "Stickler syndrome",
    synonyms: ["hereditary arthro-ophthalmopathy"],
    category: "Connective tissue",
    genes: ["COL2A1", "COL11A1", "COL11A2"],
    inheritance: "Autosomal dominant",
    prevalence: "~1 in 7,500",
    onset: "Congenital",
    description:
      "Type II/XI collagen defects producing midface hypoplasia and cleft palate, severe early-onset myopia with retinal detachment, hearing loss, and mild spondyloepiphyseal dysplasia with joint pain.",
    features: {
      "HP:0000572": 3, "HP:0000369": 3, "HP:0002653": 3, "HP:0001999": 3,
      "HP:0001388": 2, "HP:0000256": 2, "HP:0002650": 2, "HP:0000925": 2,
      "HP:0000518": 2, "HP:0004322": 2, "HP:0001760": 2, "HP:0001067": 1,
    },
    workup: ["Dilated retinal examination", "Audiometry", "Collagen gene panel", "Palate assessment"],
  },
  {
    mondo: "MONDO:0008183",
    name: "Pompe disease",
    synonyms: ["acid alpha-glucosidase deficiency", "glycogen storage disease type II"],
    category: "Metabolic / lysosomal",
    genes: ["GAA"],
    inheritance: "Autosomal recessive",
    prevalence: "~1 in 40,000",
    onset: "Infancy (classic) to adulthood",
    description:
      "Lysosomal glycogen accumulation causing hypotonia and hypertrophic cardiomyopathy in infants, or limb-girdle weakness with respiratory insufficiency in late-onset forms.",
    features: {
      "HP:0003202": 3, "HP:0001639": 3, "HP:0003325": 3, "HP:0002094": 3,
      "HP:0003750": 3, "HP:0003546": 2, "HP:0002650": 2, "HP:0001249": 2,
      "HP:0002014": 1, "HP:0000369": 1,
    },
    workup: ["GAA enzyme activity (dried blood spot)", "GAA sequencing", "Creatine kinase", "Echocardiogram", "Spirometry supine/upright"],
  },
  {
    mondo: "MONDO:0011502",
    name: "Autosomal recessive polycystic kidney disease",
    synonyms: ["ARPKD"],
    category: "Renal / fibropolycystic",
    genes: ["PKHD1"],
    inheritance: "Autosomal recessive",
    prevalence: "~1 in 20,000",
    onset: "Perinatal",
    description:
      "Dilatation of collecting ducts causing bilaterally enlarged echogenic kidneys with oligohydramnios, respiratory insufficiency, hypertension and portal tract fibrosis with portal hypertension.",
    features: {
      "HP:0000080": 3, "HP:0000083": 3, "HP:0002094": 3, "HP:0001433": 2,
      "HP:0001903": 1, "HP:0002014": 1, "HP:0004322": 2, "HP:0005218": 1,
      "HP:0002653": 1, "HP:0000767": 1,
    },
    workup: ["Renal ultrasound", "PKHD1 sequencing", "Blood pressure and renal function", "Liver ultrasound with portal Doppler"],
  },
  {
    mondo: "MONDO:0005347",
    name: "Achondroplasia",
    synonyms: ["ACH", "achondroplastic dwarfism"],
    category: "Skeletal dysplasia",
    genes: ["FGFR3"],
    inheritance: "Autosomal dominant",
    prevalence: "~1 in 25,000",
    onset: "Congenital",
    description:
      "Activating FGFR3 mutation causing impaired endochondral ossification with rhizomelic short stature, macrocephaly with frontal bossing, midface hypoplasia, trident hand and foramen magnum stenosis.",
    features: {
      "HP:0004322": 3, "HP:0000256": 3, "HP:0001999": 3, "HP:0002650": 3,
      "HP:0000925": 3, "HP:0001376": 2, "HP:0002094": 2, "HP:0000369": 3,
      "HP:0001513": 1, "HP:0001760": 2, "HP:0002653": 1, "HP:0002789": 2,
    },
    workup: ["FGFR3 p.Gly380Arg testing", "Skeletal survey", "Cervicomedullary MRI", "Sleep study"],
  },
  {
    mondo: "MONDO:0000434",
    name: "Hereditary hemochromatosis",
    synonyms: ["HH", "iron overload disease"],
    category: "Metabolic (iron)",
    genes: ["HFE", "HJV", "HAMP", "TFR2"],
    inheritance: "Autosomal recessive",
    prevalence: "~1 in 200 (C282Y homozygosity)",
    onset: "Adulthood",
    description:
      "Increased dietary iron absorption causing fatigue, arthropathy of the second and third metacarpophalangeal joints, bronze skin pigmentation, diabetes, hypogonadism and cirrhosis with cardiomyopathy.",
    features: {
      "HP:0000962": 3, "HP:0000878": 3, "HP:0000819": 3, "HP:0002653": 3,
      "HP:0001376": 3, "HP:0000716": 2, "HP:0001639": 2, "HP:0001433": 3,
      "HP:0001903": 1, "HP:0003202": 2, "HP:0002019": 1,
    },
    workup: ["Transferrin saturation and ferritin", "HFE C282Y/H63D genotyping", "Liver MRI iron quantification", "Glycated haemoglobin"],
  },
  {
    mondo: "MONDO:0007915",
    name: "Myotonic dystrophy type 1",
    synonyms: ["DM1", "Steinert disease"],
    category: "Neuromuscular",
    genes: ["DMPK"],
    inheritance: "Autosomal dominant (anticipation)",
    prevalence: "~1 in 8,000",
    onset: "Congenital to adulthood",
    description:
      "CTG repeat expansion with RNA toxic gain of function causing myotonia, distal then proximal weakness, cataracts, cardiac conduction disease, insulin resistance, hypersomnia and gonadal dysfunction.",
    features: {
      "HP:0003202": 3, "HP:0000518": 3, "HP:0001649": 3, "HP:0000878": 3,
      "HP:0000819": 3, "HP:0001249": 2, "HP:0001257": 1, "HP:0002094": 2,
      "HP:0003325": 3, "HP:0002019": 2, "HP:0000716": 2, "HP:0002650": 1,
    },
    workup: ["DMPK CTG repeat analysis", "EMG for myotonic discharges", "Annual ECG", "Slit-lamp examination"],
  },
];

const DISEASE_BY_MONDO = new Map(DISEASES.map((d) => [d.mondo, d]));

export function findDisease(mondo: string): Disease | undefined {
  return DISEASE_BY_MONDO.get(mondo);
}

/* ------------------------------------------------------------------ */
/* 3. Explainable matching                                             */
/* ------------------------------------------------------------------ */

export type MatchedFeature = { id: string; label: string; phrase: string; weight: Weight };

export type MatchSource = "curated" | "monarch" | "both";

export type DiseaseMatch = {
  mondo: string;
  name: string;
  category: string;
  genes: string[];
  prevalence: string;
  inheritance: string;
  onset: string;
  description: string;
  /** 0–100 confidence-style match strength. */
  score: number;
  /** Features of this disease the patient actually has. */
  matched: MatchedFeature[];
  /** Hallmark features that were NOT reported. */
  missingHallmarks: { id: string; label: string }[];
  /** Reported patient features this disease does not explain. */
  unexplained: { id: string; label: string }[];
  workup: string[];
  source: MatchSource;
};

const ALPHA = 0.4; // weight of patient features the disease misses
const BETA = 0.75; // weight of disease hallmarks the patient lacks

export function matchDiseases(
  text: string,
  limit = 8,
): { matches: DiseaseMatch[]; extracted: ExtractedTerm[] } {
  const extracted = extractPhenotypes(text);
  const present = extracted.filter((t) => !t.negated);
  const matches: DiseaseMatch[] = [];

  for (const disease of DISEASES) {
    if (present.length === 0) {
      const hit = [disease.name, ...disease.synonyms].some((n) =>
        text.toLowerCase().includes(n.toLowerCase()),
      );
      if (!hit) continue;
      matches.push(toMatch(disease, [], present, 22, [], [], "curated"));
      continue;
    }

    const scored = scoreFeatureOverlap(present, disease.features);
    if (scored.matched.length === 0) continue;
    matches.push(
      toMatch(
        disease,
        scored.matched,
        present,
        scored.score,
        scored.missingHallmarks,
        scored.unexplained,
        "curated",
      ),
    );
  }

  matches.sort((a, b) => b.score - a.score);
  return { matches: matches.slice(0, limit), extracted };
}

export type LiveMatchStats = {
  queriedPhenotypes: number;
  associations: number;
  liveDiseases: number;
  usedLive: boolean;
};

/** Merge the curated high-precision overlay with live Monarch associations. */
export function mergeLiveMatches(
  text: string,
  live: { mondo: string; name: string; features: Record<string, Weight>; featureLabels: Record<string, string> }[],
  limit = 10,
): { matches: DiseaseMatch[]; extracted: ExtractedTerm[]; stats: LiveMatchStats } {
  const local = matchDiseases(text, 40);
  const present = local.extracted.filter((t) => !t.negated);
  const byMondo = new Map<string, DiseaseMatch>();

  for (const m of local.matches) byMondo.set(m.mondo, m);

  for (const disease of live) {
    if (present.length === 0) continue;
    const scored = scoreFeatureOverlap(present, disease.features, disease.featureLabels);
    if (scored.matched.length === 0) continue;

    const curated = findDisease(disease.mondo);
    const existing = byMondo.get(disease.mondo);

    if (curated || existing) {
      const base = existing ?? (curated
        ? toMatch(
            curated,
            scored.matched,
            present,
            scored.score,
            scored.missingHallmarks,
            scored.unexplained,
            "curated",
          )
        : null);
      if (!base) continue;
      // Precision overlay: keep curated metadata, take the stronger score, tag as both.
      const mergedMatched = dedupeMatched([...base.matched, ...scored.matched]);
      byMondo.set(disease.mondo, {
        ...base,
        score: Math.min(97, Math.max(base.score, scored.score) + 4),
        matched: mergedMatched,
        source: "both",
        unexplained: scored.unexplained,
      });
    } else {
      if (present.length >= 2 && scored.matched.length < 2) continue;
      const capped = Math.min(scored.score - 8, 18 + scored.matched.length * 16);
      byMondo.set(disease.mondo, {
        mondo: disease.mondo,
        name: titleCase(disease.name),
        category: "Monarch / HPOA",
        genes: [],
        prevalence: "See Monarch / Orphanet",
        inheritance: "See references",
        onset: "See references",
        description: `${titleCase(disease.name)} is linked to ${Object.keys(disease.features).length} of this patient's phenotypes in the Human Phenotype Ontology annotations (Monarch Initiative).`,
        score: Math.max(3, capped),
        matched: scored.matched,
        missingHallmarks: scored.missingHallmarks.slice(0, 8),
        unexplained: scored.unexplained,
        workup: [
          "Confirm phenotype match against published diagnostic criteria",
          "Review Monarch / OMIM entry for causative genes",
          "Consider targeted or exome sequencing after specialist review",
        ],
        source: "monarch",
      });
    }
  }

  const matches = [...byMondo.values()]
    .sort((a, b) => b.score - a.score || b.matched.length - a.matched.length)
    .slice(0, limit);
  return {
    matches,
    extracted: local.extracted,
    stats: {
      queriedPhenotypes: present.length,
      associations: live.reduce((n, d) => n + Object.keys(d.features).length, 0),
      liveDiseases: live.length,
      usedLive: live.length > 0,
    },
  };
}

function dedupeMatched(list: MatchedFeature[]): MatchedFeature[] {
  const map = new Map<string, MatchedFeature>();
  for (const m of list) {
    const prev = map.get(m.id);
    if (!prev || prev.weight < m.weight) map.set(m.id, m);
  }
  return [...map.values()];
}

function titleCase(name: string): string {
  if (!name) return name;
  if (name === name.toUpperCase() && name.length <= 8) return name;
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function toMatch(
  disease: Disease,
  matched: MatchedFeature[],
  present: ExtractedTerm[],
  score: number,
  missingHallmarks: { id: string; label: string }[],
  unexplained: { id: string; label: string }[] = [],
  source: MatchSource = "curated",
): DiseaseMatch {
  const accounted = new Set(matched.map((m) => m.id));
  return {
    mondo: disease.mondo,
    name: disease.name,
    category: disease.category,
    genes: disease.genes,
    prevalence: disease.prevalence,
    inheritance: disease.inheritance,
    onset: disease.onset,
    description: disease.description,
    score,
    matched,
    missingHallmarks,
    unexplained: unexplained.length > 0 ? unexplained : present
      .filter((t) => !accounted.has(t.id))
      .map((t) => ({ id: t.id, label: t.label })),
    workup: disease.workup,
    source,
  };
}

export function scoreFeatureOverlap(
  present: ExtractedTerm[],
  features: Record<string, Weight>,
  labels: Record<string, string> = {},
): {
  matched: MatchedFeature[];
  missingHallmarks: { id: string; label: string }[];
  unexplained: { id: string; label: string }[];
  score: number;
} {
  const presentIds = new Set(present.map((t) => t.id));
  const matched: MatchedFeature[] = [];
  let weightedOverlap = 0;

  for (const term of present) {
    const weight = features[term.id];
    if (!weight) continue;
    weightedOverlap += weight;
    matched.push({ id: term.id, label: term.label, phrase: term.phrase, weight });
  }

  const hallmarks = Object.entries(features)
    .filter(([, w]) => w === 3)
    .map(([id]) => ({ id, label: labels[id] ?? HPO_BY_ID.get(id)?.label ?? id }));
  const missingHallmarks = hallmarks.filter((h) => !presentIds.has(h.id));
  const unexplained = present
    .filter((t) => !features[t.id])
    .map((t) => ({ id: t.id, label: t.label }));

  if (matched.length === 0) {
    return { matched, missingHallmarks, unexplained, score: 0 };
  }

  const totalDiseaseWeight = Object.values(features).reduce((a, b) => a + b, 0);
  const weightedPatientTerms = present.length * 2;
  const denominator =
    weightedOverlap + ALPHA * (weightedPatientTerms - weightedOverlap) + BETA * missingHallmarks.length * 3;
  const tversky = denominator > 0 ? weightedOverlap / denominator : 0;
  const coverage = matched.length / Math.max(1, present.length);
  const specificity = totalDiseaseWeight > 0 ? matched.length / Object.keys(features).length : 0;
  const raw = 0.62 * tversky + 0.26 * coverage + 0.12 * specificity;
  const score = Math.max(3, Math.min(97, Math.round(raw * 118)));
  return { matched, missingHallmarks, unexplained, score };
}

export const SAMPLE_CASES = [
  {
    title: "Stiffening joints after injury",
    text: "7-year-old boy born with shortened great toes and bunion-like deformity. Over the last two years has developed painful firm swellings over the back and neck after minor bumps and injections, with progressive loss of shoulder movement and stiff joints. Flare-ups cause swelling, warmth and pain in the soft tissues of the back. Mother reports the child now has very limited neck mobility and a stiff spine. No fractures. Normal intelligence, attending mainstream school.",
  },
  {
    title: "Child with dark urine and spine pain",
    text: "34-year-old man with dark urine since infancy. From age 20 developed progressive severe lower back pain and stiffness with loss of lumbar movement, now with hip and knee pain requiring walking aids. Ear cartilage and sclerae appear darkly pigmented. Passed several kidney stones. Hearing is normal. No fractures.",
  },
  {
    title: "Teenager with declining school performance",
    text: "16-year-old with three-year history of declining school performance, clumsiness and unsteady gait. Slurred speech and involuntary jerks of the arms. Vertical eye movements are restricted on examination. Enlarged liver and spleen noted in early childhood with prolonged neonatal jaundice. Occasional falls with sudden loss of muscle tone when laughing. Progressive cognitive decline.",
  },
  {
    title: "Boy with frequent fractures and blue sclerae",
    text: "5-year-old boy with six fractures after minimal trauma, including two femoral fractures. Blue sclerae noted by paediatrician. Mild short stature, slightly loose joints, and early hearing concern. Teeth appear greyish and translucent. Normal development and intelligence.",
  },
];
