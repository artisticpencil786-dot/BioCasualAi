# Biomedical Knowledge & Causal Discovery Landscape

## Existing Tools in Biomedical Knowledge Discovery

### 1. **Causaly** (Enterprise Biomedical KG)
- **Focus**: Large-scale biomedical knowledge graphs aggregating hundreds of millions of biomedical assertions.
- **Characteristics**: Geared towards large enterprise pharmacology workflows with extensive subscription models.

### 2. **TxGNN** (Academic / Therapeutics Graph Neural Network)
- **Focus**: Graph neural network architecture for zero-shot drug repurposing across rare and under-studied conditions (Nature Medicine 2024).
- **Characteristics**: Research-oriented algorithmic model evaluated primarily in offline benchmark environments.

### 3. **SemMedDB + SemRep** (NIH / NLM)
- **Focus**: Semantic predications extracted from PubMed titles and abstracts by the National Library of Medicine.
- **Characteristics**: Comprehensive public predication store, historically accessed via SQL dumps and command-line pipelines without live interactive exploration.

### 4. **PrimeKG** (Precision Medicine Knowledge Graph)
- **Focus**: Multimodal precision medicine dataset linking diseases, phenotypes, genes, drugs, and pathways.
- **Characteristics**: High-value static relational graph used as training and benchmarking infrastructure for biological AI models.

---

## What Makes BioCausal AI Unique

- **Continuous Patient Journey**: Bridges the gap between clinical presentation (unstructured notes and HPO extraction) and downstream mechanistic understanding (directed causal graphs with highlighted patient phenotypes and drug repurposing candidates).
- **Live Literature Reasoning**: Dynamically ingests real-time peer-reviewed publications from PubMed and extracts structured, schema-validated directed triples (`Source` → `Relation` → `Target`) backed by exact verbatim sentence provenance and PMIDs.
- **Multi-Hop Traversal & Drug Repurposing**: Traverses causal chains with sign propagation to surface hypotheses explaining how existing molecules can counteract aberrant biological signaling.
- **Dual Perspective (Expert & Plain-Language)**: Features both an interactive force-directed 2D/3D systems biology viewer and a plain-language synthesis mode designed for interdisciplinary teams and patient advocacy researchers.
- **Open Architecture**: Functional with zero API keys using deterministic biomedical NLP extraction while seamlessly scaling when external LLM endpoints (such as Featherless.ai) are configured.
