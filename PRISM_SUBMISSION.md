# 1. Project Title

**BioCausal AI — Multi-Scale Causal Disease Simulation Studio**

---

# 2. Selected Track

**Healthcare & Human Wellbeing**

BioCausal AI sits at the intersection of computational biology, biomedical knowledge discovery, medical visualization, and translational decision support.

---

# 3. Problem Statement

## What problem are you solving?

Researchers, clinicians, and translational scientists face a major bottleneck when trying to understand how a disease works mechanistically across multiple biological scales.

For rare and complex diseases, answering even basic questions is slow:

- Which genes and proteins are driving the disease?
- Which pathways are activated or inhibited?
- Which organs or tissues are affected downstream?
- Which drugs could intervene, and how strong is the evidence?
- How do phenotype-level symptoms connect back to molecular mechanisms?

Today, these answers are spread across many disconnected tools and sources:

- PubMed abstracts and papers
- pathway databases
- protein structure databases
- phenotype ontologies
- physiology simulations
- pharmacology references

As a result, understanding a disease often requires days or weeks of manual literature review and cross-referencing.

## Who experiences this problem?

This problem affects:

- biomedical researchers
- rare disease investigators
- translational medicine teams
- clinicians and physician-scientists
- medical students and educators
- patient advocacy groups seeking understandable disease explanations

## Why is the problem important?

Rare diseases and complex disorders often suffer from delayed understanding, delayed diagnosis, and delayed therapeutic exploration.

A molecular hypothesis may exist in literature, but not in a form that is:

- visual
- interactive
- computable
- evidence-linked
- understandable across expertise levels

This slows both research progress and communication between scientists, clinicians, and patients.

## What are the existing limitations or gaps?

Current limitations include:

1. **Literature is unstructured** — key mechanisms are buried in text.
2. **Knowledge graphs are often static** — they show connections but not dynamic state changes.
3. **Pathway tools are fragmented** — phenotype search, molecular pathways, protein structure, and physiology are rarely integrated into one workflow.
4. **Many systems are expert-only** — difficult for non-specialists to interpret.
5. **Whole-body disease effect is usually not visualized** — there is little linkage from genes → pathways → organs → phenotype burden.
6. **Simulation tools and evidence tools are disconnected** — users either get nice visuals without biological grounding, or simulations without intuitive human-readable context.

---

# 4. Your Solution

BioCausal AI is a full-stack, AI-powered biomedical discovery and simulation platform that unifies the journey from **patient notes → disease hypothesis → pathway graph → protein structure → organ-level simulation → whole-body physiology reasoning**.

## Core solution components

### A. Phenotype-to-disease matching
Users can paste or upload patient descriptions.

The system:

- extracts Human Phenotype Ontology-like features
- detects negations
- matches them against a curated rare-disease corpus
- expands the search using live Monarch phenotype–disease associations
- ranks diseases with explainable weighted similarity scoring

### B. Causal literature synthesis
For a selected disease, the system queries biomedical literature and constructs a directed causal graph of:

- genes
- proteins
- pathways
- metabolites
- drugs
- phenotypes
- diseases

Each edge retains:

- confidence
- supporting quote
- PubMed provenance

### C. Multi-scale simulation
BioCausal AI provides two simulation windows:

#### 1. Pathway Simulation Studio
A systems-biology simulation environment with:

- healthy / disease / drug / combination scenarios
- Boolean, ODE, and probabilistic modes
- mutation strength controls
- drug intervention controls
- activity charts
- 3D cellular pathway scene
- evidence ledger

#### 2. Human Body Simulation Lab
A layered anatomical simulation with:

- skin / tissue
- muscle
- skeleton
- organs
- vessels
- nervous system
- disease burden mapped to body regions
- drug injection and PK/PD response
- live vitals and organ-function changes
- physiology-based evidence of whether treatment appears to help

### D. Real protein structure integration
For molecular entities, the system retrieves real structures from:

- UniProt
- RCSB PDB
- AlphaFold DB

Users can inspect:

- protein structure
- ligands
- binding pockets
- structural context of disease proteins and drugs

### E. AI reasoning layer
Featherless AI is used to:

- aggregate simulation state
- interpret organ-level and pathway-level effects
- summarize likely treatment benefit
- explain whether a drug appears promising or weak
- cite only evidence present in the current run
- suggest next experiments

## How the solution addresses the problem

BioCausal AI converts scattered biomedical evidence into a single interactive computational environment.

It solves the identified problem by making disease understanding:

- **faster** through AI literature extraction
- **more explainable** through evidence-linked simulations
- **more intuitive** through pathway and whole-body visualization
- **more actionable** through candidate intervention testing
- **more accessible** through plain-language explanation layers

---

# 5. Prototype / Demonstration

This submission includes a working fullstack prototype demonstrating:

## Working software
- live disease query pipeline
- phenotype matcher from patient notes
- causal graph generation
- interactive 2D / 3D graph exploration
- live simulation progress tracking
- real protein structure viewer
- fullscreen disease simulation studio
- fullscreen human body simulation lab
- export and sharing features

## Simulations
- cellular and pathway activity simulation
- whole-body physiology simulation
- PK/PD drug intervention modeling
- anatomical organ/tissue impact visualization
- illustrated biomedical flow simulation

## Demonstration modes
- text-based disease query
- patient description to disease hypothesis
- disease mechanism graph
- pathway simulation
- human simulation
- protein drill-down

---

# 6. Project Presentation

## Concept
BioCausal AI is an evidence-grounded disease simulation platform that connects molecular biology, disease phenotypes, anatomy, and treatment reasoning inside one interactive environment.

## Implementation
The system is implemented as a full-stack web application with:

- literature ingestion and causal extraction
- phenotype-based disease ranking
- interactive visual analytics
- multi-scale biological simulation
- organ-level physiology modeling
- structure-based protein visualization
- AI-powered evidence aggregation and reasoning

## Expected impact
BioCausal AI can help:

- shorten literature review time
- improve rare-disease understanding
- support translational hypothesis generation
- improve scientific communication
- create more intuitive educational and research tools

It is especially impactful for rare diseases, where mechanism understanding is fragmented and often difficult to communicate.

---

# 7. Supporting Materials

Optional supporting materials included in this project may include:

- technical documentation
- simulation-engine notes
- model provenance references
- API integrations
- protein visualization pipeline
- disease matching methodology
- physiology model citations
- research references
- screenshots and exported reports

Suggested attached materials:

- screenshots of disease graph view
- screenshots of pathway simulation studio
- screenshots of human body simulation lab
- screenshots of real protein structure viewer
- exported PDF report
- evidence CSV / JSON export

---

# 8. Demo / Video

A short demonstration video is strongly recommended.

## Suggested demo structure

### Part 1 — Problem
Explain the biomedical bottleneck:
manual literature review, disconnected tools, difficulty linking molecular mechanisms to organ-level effects.

### Part 2 — Patient notes to disease hypothesis
Paste a patient case into the phenotype matcher.
Show ranked diseases and explainable matched features.

### Part 3 — Disease mechanism graph
Select a disease and show the causal graph generated from literature.
Highlight evidence, confidence, and provenance.

### Part 4 — Pathway simulation
Open the Pathway Simulation Studio.
Show:
- healthy vs disease vs treated
- drug intervention controls
- cellular 3D scene
- evidence ledger

### Part 5 — Human simulation
Open the Human Body Simulation Lab.
Show:
- layered anatomy
- disease-affected regions
- live vitals
- PK/PD drug response
- illustrated biology mode
- AI reasoning verdict on whether treatment appears effective

### Part 6 — Protein structure
Open a real disease protein in the 3D structure viewer.
Show real PDB / AlphaFold structures, ligands, and contextual interactions.

### Part 7 — Impact
Close by explaining how the platform compresses molecular discovery, disease interpretation, and therapeutic reasoning into one usable interface.

---

# Short Submission Summary

**BioCausal AI** is a multi-scale disease discovery and simulation platform for healthcare and human wellbeing. It allows users to move from patient phenotype descriptions to disease matching, literature-derived causal graphs, real protein structures, dynamic pathway simulations, and whole-body organ-level physiology models. By combining computational biology, interactive simulation, and evidence-linked AI reasoning, the project transforms fragmented biomedical knowledge into an intuitive, testable, and explainable research environment.
