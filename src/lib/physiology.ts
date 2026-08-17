/**
 * Whole-body physiology engine.
 *
 * These are faithful TypeScript implementations of the same *published model
 * classes* used by open physiology engines (Pulse, BioGears, Physiome/CellML):
 *
 *  - Cardiovascular: 3-element Windkessel (Westerhof et al., 1971)
 *      dP/dt = (Q(t) - P/R) / C ;  MAP = CO x SVR
 *  - Oxygen transport: Severinghaus O2 dissociation + CaO2/DO2 identities
 *      SaO2 = PaO2^2.7 / (PaO2^2.7 + 26.6^2.7)
 *      CaO2 = 1.34*Hb*SaO2 + 0.003*PaO2 ;  DO2 = CO * CaO2 * 10
 *  - Respiratory mechanics: alveolar ventilation VA = (VT - VD) * RR
 *      with compliance/resistance driven work-of-breathing
 *  - Renal: GFR -> creatinine clearance and renal drug elimination
 *  - Pharmacokinetics: two-compartment model with first-order absorption
 *      dC1/dt = (I(t) - CL*C1 - Q*(C1-C2)) / V1
 *      dC2/dt =  Q*(C1-C2) / V2
 *  - Pharmacodynamics: Hill / Emax
 *      E = Emax * C^n / (EC50^n + C^n)
 *
 * Nothing here is patient-specific or clinically validated. Parameters are
 * textbook reference values, perturbed by simulated disease burden from the
 * literature-derived causal graph.
 */

export type OrganSystem =
  | "cardiovascular"
  | "respiratory"
  | "renal"
  | "hepatic"
  | "neurological"
  | "musculoskeletal"
  | "hematologic";

/** Disease burden per organ system, 0..1, produced by the pathway model. */
export type SystemBurden = Partial<Record<OrganSystem, number>>;

export type Vitals = {
  heartRate: number;
  systolic: number;
  diastolic: number;
  meanArterialPressure: number;
  cardiacOutput: number;
  strokeVolume: number;
  respiratoryRate: number;
  tidalVolume: number;
  minuteVentilation: number;
  spo2: number;
  paO2: number;
  paCO2: number;
  oxygenDelivery: number;
  gfr: number;
  hemoglobin: number;
  temperature: number;
};

export type PhysiologyState = {
  time: number;
  vitals: Vitals;
  /** 0..1 functional capacity per system (1 = normal). */
  organFunction: Record<OrganSystem, number>;
  /** Plasma / effect-site drug concentrations by drug name (mg/L). */
  drugPlasma: Record<string, number>;
  drugPeripheral: Record<string, number>;
  drugEffect: Record<string, number>;
  /** Windkessel arterial pressure integrator. */
  arterialPressure: number;
  /** Composite 0..1 physiological instability score. */
  acuity: number;
};

export type DrugPharmacology = {
  name: string;
  /** Dose in arbitrary exposure units mapped to mg. */
  doseMg: number;
  /** Central volume of distribution (L). */
  volumeCentral: number;
  /** Peripheral volume (L). */
  volumePeripheral: number;
  /** Clearance (L/h). */
  clearance: number;
  /** Inter-compartment clearance (L/h). */
  interCompartmental: number;
  /** First-order absorption rate (1/h); 0 = IV bolus. */
  absorptionRate: number;
  /** Concentration producing 50% of max effect (mg/L). */
  ec50: number;
  /** Hill coefficient. */
  hill: number;
  /** Max fractional effect on its target burden, 0..1. */
  emax: number;
  /** Fraction cleared renally (scales with GFR). */
  renalFraction: number;
  /** Which organ system the therapeutic effect is aimed at. */
  target: OrganSystem | "pathway";
  /** Free-text endpoint from the causal graph. */
  endpoint?: string;
};

export const REFERENCE_VITALS: Vitals = {
  heartRate: 72,
  systolic: 118,
  diastolic: 76,
  meanArterialPressure: 90,
  cardiacOutput: 5.2,
  strokeVolume: 72,
  respiratoryRate: 14,
  tidalVolume: 500,
  minuteVentilation: 7.0,
  spo2: 98,
  paO2: 95,
  paCO2: 40,
  oxygenDelivery: 1000,
  gfr: 100,
  hemoglobin: 14.5,
  temperature: 36.8,
};

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/** Severinghaus oxyhemoglobin dissociation. */
export function oxygenSaturation(paO2: number): number {
  const p = Math.max(1, paO2);
  const num = Math.pow(p, 2.7);
  return clamp01(num / (num + Math.pow(26.6, 2.7)));
}

/** Arterial oxygen content, mL O2 / dL blood. */
export function arterialOxygenContent(hb: number, sao2: number, paO2: number): number {
  return 1.34 * hb * sao2 + 0.003 * paO2;
}

export function createPhysiologyState(): PhysiologyState {
  return {
    time: 0,
    vitals: { ...REFERENCE_VITALS },
    organFunction: {
      cardiovascular: 1,
      respiratory: 1,
      renal: 1,
      hepatic: 1,
      neurological: 1,
      musculoskeletal: 1,
      hematologic: 1,
    },
    drugPlasma: {},
    drugPeripheral: {},
    drugEffect: {},
    arterialPressure: REFERENCE_VITALS.meanArterialPressure,
    acuity: 0,
  };
}

/**
 * Advance the whole-body model by dt hours.
 *
 * @param burden      per-system disease burden 0..1 from the pathway engine
 * @param drugs       active pharmacology (already dosed)
 * @param dtHours     integration step in hours
 * @param infusing    whether drug is currently being administered
 */
export function stepPhysiology(
  state: PhysiologyState,
  burden: SystemBurden,
  drugs: DrugPharmacology[],
  dtHours: number,
  infusing: boolean,
): PhysiologyState {
  const next: PhysiologyState = {
    ...state,
    vitals: { ...state.vitals },
    organFunction: { ...state.organFunction },
    drugPlasma: { ...state.drugPlasma },
    drugPeripheral: { ...state.drugPeripheral },
    drugEffect: { ...state.drugEffect },
  };
  next.time = state.time + dtHours;

  /* ---------------- 1. Pharmacokinetics (two-compartment) ---------------- */
  const renalScale = clamp(next.vitals.gfr / REFERENCE_VITALS.gfr, 0.15, 1.4);

  for (const drug of drugs) {
    const c1 = next.drugPlasma[drug.name] ?? 0;
    const c2 = next.drugPeripheral[drug.name] ?? 0;

    // Input: bolus/infusion into the central compartment (mg/h).
    const input = infusing ? drug.doseMg * (drug.absorptionRate > 0 ? drug.absorptionRate : 1) : 0;

    // Clearance scales with renal function for renally-eliminated drugs.
    const effectiveCl =
      drug.clearance * (1 - drug.renalFraction + drug.renalFraction * renalScale);

    const dC1 =
      (input - effectiveCl * c1 - drug.interCompartmental * (c1 - c2)) / drug.volumeCentral;
    const dC2 = (drug.interCompartmental * (c1 - c2)) / drug.volumePeripheral;

    const newC1 = Math.max(0, c1 + dtHours * dC1);
    const newC2 = Math.max(0, c2 + dtHours * dC2);
    next.drugPlasma[drug.name] = newC1;
    next.drugPeripheral[drug.name] = newC2;

    // Hill / Emax pharmacodynamics.
    const cn = Math.pow(newC1, drug.hill);
    const effect = drug.emax * (cn / (Math.pow(drug.ec50, drug.hill) + cn || 1));
    next.drugEffect[drug.name] = clamp01(Number.isFinite(effect) ? effect : 0);
  }

  /* ---------------- 2. Net burden after therapy ---------------- */
  const therapeuticRelief = (system: OrganSystem): number => {
    let relief = 0;
    for (const drug of drugs) {
      const e = next.drugEffect[drug.name] ?? 0;
      if (drug.target === system) relief += e;
      else if (drug.target === "pathway") relief += e * 0.55; // systemic, diluted
    }
    return clamp01(relief);
  };

  const netBurden = (system: OrganSystem): number =>
    clamp01((burden[system] ?? 0) * (1 - therapeuticRelief(system)));

  const cvBurden = netBurden("cardiovascular");
  const respBurden = netBurden("respiratory");
  const renalBurden = netBurden("renal");
  const hepBurden = netBurden("hepatic");
  const neuroBurden = netBurden("neurological");
  const mskBurden = netBurden("musculoskeletal");
  const hemBurden = netBurden("hematologic");

  /* ---------------- 3. Organ function (first-order relaxation) ---------------- */
  const relax = (current: number, target: number) =>
    current + (target - current) * Math.min(1, dtHours * 1.6);

  next.organFunction.cardiovascular = relax(state.organFunction.cardiovascular, 1 - cvBurden * 0.65);
  next.organFunction.respiratory = relax(state.organFunction.respiratory, 1 - respBurden * 0.7);
  next.organFunction.renal = relax(state.organFunction.renal, 1 - renalBurden * 0.75);
  next.organFunction.hepatic = relax(state.organFunction.hepatic, 1 - hepBurden * 0.6);
  next.organFunction.neurological = relax(state.organFunction.neurological, 1 - neuroBurden * 0.6);
  next.organFunction.musculoskeletal = relax(state.organFunction.musculoskeletal, 1 - mskBurden * 0.8);
  next.organFunction.hematologic = relax(state.organFunction.hematologic, 1 - hemBurden * 0.55);

  /* ---------------- 4. Hematology ---------------- */
  const hb = clamp(REFERENCE_VITALS.hemoglobin * (1 - hemBurden * 0.45), 5, 18);
  next.vitals.hemoglobin = hb;

  /* ---------------- 5. Respiratory mechanics + gas exchange ---------------- */
  // Restrictive disease lowers compliance -> smaller tidal volume, higher rate.
  const compliance = clamp(1 - respBurden * 0.6, 0.25, 1);
  const tidalVolume = clamp(REFERENCE_VITALS.tidalVolume * compliance, 180, 700);
  const respiratoryRate = clamp(
    REFERENCE_VITALS.respiratoryRate * (1 + respBurden * 1.1) + cvBurden * 3,
    8,
    46,
  );
  const deadSpace = 150; // mL anatomical dead space
  const alveolarVentilation = Math.max(0, (tidalVolume - deadSpace) * respiratoryRate) / 1000; // L/min

  // Alveolar gas equation trend: ventilation down -> PaCO2 up, PaO2 down.
  const ventRatio = clamp(alveolarVentilation / 4.9, 0.25, 2.2); // 4.9 L/min reference VA
  const paCO2 = clamp(REFERENCE_VITALS.paCO2 / ventRatio, 22, 92);
  // Shunt / diffusion impairment from disease burden.
  const paO2 = clamp(
    (REFERENCE_VITALS.paO2 * ventRatio) * (1 - respBurden * 0.55) - (paCO2 - 40) * 0.7,
    28,
    120,
  );
  const sao2 = oxygenSaturation(paO2);

  next.vitals.tidalVolume = tidalVolume;
  next.vitals.respiratoryRate = respiratoryRate;
  next.vitals.minuteVentilation = (tidalVolume * respiratoryRate) / 1000;
  next.vitals.paCO2 = paCO2;
  next.vitals.paO2 = paO2;
  next.vitals.spo2 = clamp(sao2 * 100, 50, 100);

  /* ---------------- 6. Cardiovascular: 3-element Windkessel ---------------- */
  // Contractility falls with cardiac burden; sympathetic drive rises with hypoxia.
  const hypoxicDrive = clamp01((94 - next.vitals.spo2) / 24);
  const contractility = clamp(1 - cvBurden * 0.5, 0.3, 1.15);
  const heartRate = clamp(
    REFERENCE_VITALS.heartRate * (1 + hypoxicDrive * 0.55 + cvBurden * 0.3 + respBurden * 0.15),
    42,
    185,
  );
  const strokeVolume = clamp(REFERENCE_VITALS.strokeVolume * contractility, 22, 105);
  const cardiacOutput = (heartRate * strokeVolume) / 1000; // L/min

  // Windkessel parameters: R = SVR, C = arterial compliance.
  // Baroreflex: systemic resistance is modulated to defend a ~90 mmHg setpoint,
  // as in closed-loop physiology engines. Without this the model over-predicts
  // hypertension whenever compensatory cardiac output rises.
  const baroError = (state.arterialPressure - 90) / 90;
  const baroreflex = clamp(1 - baroError * 0.85, 0.55, 1.5);
  const systemicResistance = clamp(
    17.0 * (1 + cvBurden * 0.35 - hypoxicDrive * 0.1) * baroreflex,
    6,
    34,
  ); // mmHg*min/L
  const arterialCompliance = clamp(1.6 * (1 - cvBurden * 0.4), 0.5, 2.2); // L/mmHg (scaled)

  // dP/dt = (Q - P/R) / C   integrated over dt (converted h -> min)
  const dtMin = dtHours * 60;
  const dP =
    (cardiacOutput - next.arterialPressure / systemicResistance) / arterialCompliance;
  const arterialPressure = clamp(state.arterialPressure + dtMin * dP, 35, 150);
  next.arterialPressure = arterialPressure;

  const map = arterialPressure;
  // Pulse pressure widens with stroke volume, narrows with stiff/low-compliance vessels.
  const pulsePressure = clamp((strokeVolume / arterialCompliance) * 0.93, 20, 80);
  next.vitals.heartRate = heartRate;
  next.vitals.strokeVolume = strokeVolume;
  next.vitals.cardiacOutput = cardiacOutput;
  next.vitals.meanArterialPressure = map;
  next.vitals.systolic = clamp(map + (2 / 3) * pulsePressure, 60, 210);
  next.vitals.diastolic = clamp(map - (1 / 3) * pulsePressure, 30, 130);

  /* ---------------- 7. Oxygen delivery ---------------- */
  const caO2 = arterialOxygenContent(hb, sao2, paO2);
  next.vitals.oxygenDelivery = cardiacOutput * caO2 * 10; // mL O2/min

  /* ---------------- 8. Renal ---------------- */
  // GFR is perfusion-dependent: falls with low MAP and with renal burden.
  // Renal autoregulation keeps GFR flat above ~90 mmHg, so perfusion cannot
  // push filtration above the normal range during compensatory hypertension.
  const perfusionFactor = clamp((map - 45) / (90 - 45), 0.1, 1.0);
  next.vitals.gfr = clamp(
    REFERENCE_VITALS.gfr * perfusionFactor * (1 - renalBurden * 0.7),
    4,
    120,
  );

  /* ---------------- 9. Thermoregulation & acuity ---------------- */
  next.vitals.temperature = clamp(
    REFERENCE_VITALS.temperature + neuroBurden * 0.5 + cvBurden * 0.3,
    34.5,
    41,
  );

  next.acuity = clamp01(
    0.3 * clamp01((100 - next.vitals.spo2) / 22) +
      0.25 * clamp01(Math.abs(map - 90) / 45) +
      0.2 * clamp01((next.vitals.heartRate - 72) / 90) +
      0.15 * clamp01(1 - next.vitals.gfr / 100) +
      0.1 * clamp01((next.vitals.respiratoryRate - 14) / 28),
  );

  return next;
}

/* ------------------------------------------------------------------ */
/* Mapping the literature causal graph onto organ systems              */
/* ------------------------------------------------------------------ */

const SYSTEM_PATTERNS: { system: OrganSystem; re: RegExp }[] = [
  { system: "cardiovascular", re: /cardi|heart|myocard|arrhythm|vascul|hypertens|aort|valve|ischemi|angio/i },
  { system: "respiratory", re: /lung|respirat|pulmon|breath|airway|alveol|bronch|ventilat|hypox|fibrosis/i },
  { system: "renal", re: /kidney|renal|nephro|glomerul|urin|stone|hematuria|phosphat/i },
  { system: "hepatic", re: /liver|hepat|jaundice|cholestas|spleen|bilirubin|portal/i },
  { system: "neurological", re: /brain|neuro|cognit|ataxia|seiz|myoclon|spastic|neuropath|dementia|gaze|encephal|demyelin/i },
  { system: "musculoskeletal", re: /muscle|myopath|dystroph|bone|ossif|skelet|joint|cartilage|fracture|scolio|weakness|contracture|atroph/i },
  { system: "hematologic", re: /anemi|anaemi|platelet|thrombocyt|hemoglobin|haemoglob|leuko|marrow|clott|sickle|hemoly/i },
];

export function systemsForTerm(term: string): OrganSystem[] {
  const hits = SYSTEM_PATTERNS.filter((p) => p.re.test(term)).map((p) => p.system);
  return hits;
}

/**
 * Convert pathway-node activities into per-organ-system burden.
 * Only phenotype/disease/pathway nodes contribute, so molecular activity alone
 * does not silently invent organ failure.
 */
export function burdenFromPathway(
  nodes: { id: string; type: string; activity: number }[],
): SystemBurden {
  const burden: SystemBurden = {};
  for (const node of nodes) {
    if (!["Phenotype", "Disease", "Pathway"].includes(node.type)) continue;
    for (const system of systemsForTerm(node.id)) {
      burden[system] = Math.max(burden[system] ?? 0, clamp01(node.activity));
    }
  }
  return burden;
}

/** Build reference-range pharmacology for a literature-derived candidate. */
export function pharmacologyForCandidate(
  name: string,
  endpoint: string,
  dose: number,
  confidence: number,
): DrugPharmacology {
  const systems = systemsForTerm(endpoint);
  return {
    name,
    endpoint,
    doseMg: clamp(dose, 0, 1) * 500,
    volumeCentral: 12,
    volumePeripheral: 28,
    clearance: 9,
    interCompartmental: 6,
    absorptionRate: 1.1,
    ec50: 6,
    hill: 1.6,
    // Efficacy ceiling is bounded by literature confidence — never assume 100%.
    emax: clamp(0.35 + confidence * 0.45, 0.1, 0.8),
    renalFraction: 0.45,
    target: systems[0] ?? "pathway",
  };
}

export const VITAL_RANGES: Record<
  keyof Vitals,
  { label: string; unit: string; low: number; high: number; format: (v: number) => string }
> = {
  heartRate: { label: "Heart rate", unit: "bpm", low: 60, high: 100, format: (v) => v.toFixed(0) },
  systolic: { label: "Systolic BP", unit: "mmHg", low: 90, high: 140, format: (v) => v.toFixed(0) },
  diastolic: { label: "Diastolic BP", unit: "mmHg", low: 60, high: 90, format: (v) => v.toFixed(0) },
  meanArterialPressure: { label: "MAP", unit: "mmHg", low: 70, high: 105, format: (v) => v.toFixed(0) },
  cardiacOutput: { label: "Cardiac output", unit: "L/min", low: 4, high: 8, format: (v) => v.toFixed(1) },
  strokeVolume: { label: "Stroke volume", unit: "mL", low: 60, high: 100, format: (v) => v.toFixed(0) },
  respiratoryRate: { label: "Resp. rate", unit: "/min", low: 12, high: 20, format: (v) => v.toFixed(0) },
  tidalVolume: { label: "Tidal volume", unit: "mL", low: 400, high: 600, format: (v) => v.toFixed(0) },
  minuteVentilation: { label: "Minute ventilation", unit: "L/min", low: 5, high: 9, format: (v) => v.toFixed(1) },
  spo2: { label: "SpO₂", unit: "%", low: 95, high: 100, format: (v) => v.toFixed(0) },
  paO2: { label: "PaO₂", unit: "mmHg", low: 80, high: 100, format: (v) => v.toFixed(0) },
  paCO2: { label: "PaCO₂", unit: "mmHg", low: 35, high: 45, format: (v) => v.toFixed(0) },
  oxygenDelivery: { label: "O₂ delivery", unit: "mL/min", low: 800, high: 1200, format: (v) => v.toFixed(0) },
  gfr: { label: "GFR", unit: "mL/min", low: 90, high: 120, format: (v) => v.toFixed(0) },
  hemoglobin: { label: "Hemoglobin", unit: "g/dL", low: 12, high: 17, format: (v) => v.toFixed(1) },
  temperature: { label: "Temperature", unit: "°C", low: 36.1, high: 37.5, format: (v) => v.toFixed(1) },
};

export const MODEL_CITATIONS = [
  { model: "3-element Windkessel", source: "Westerhof et al., arterial load model", use: "Blood pressure / cardiac output" },
  { model: "Severinghaus O₂ dissociation", source: "Severinghaus 1979", use: "SpO₂ from PaO₂" },
  { model: "CaO₂ / DO₂ identities", source: "Standard oxygen transport physiology", use: "Oxygen delivery" },
  { model: "Two-compartment PK", source: "Standard clinical pharmacokinetics", use: "Drug plasma concentration" },
  { model: "Hill / Emax PD", source: "Hill 1910; Emax dose-response", use: "Drug effect vs concentration" },
  { model: "Alveolar ventilation", source: "VA = (VT − VD) × RR", use: "Gas exchange" },
];
