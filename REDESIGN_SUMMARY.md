# BioCausal AI — Apple-Style Redesign Summary

## What's New

### 1. **Apple-Inspired Design System**
- Clean, minimal interface with generous whitespace
- Glass morphism cards with backdrop blur
- Gradient text accents and smooth animations
- SF Pro-inspired typography hierarchy
- Rounded corners (2xl/3xl) everywhere

### 2. **Dark & Light Mode**
- Automatic system preference detection
- Manual toggle in navigation
- Carefully crafted color palettes for both modes
- CSS custom properties for instant switching

### 3. **Simple Mode (Novice-Friendly)**
- **"✨ Explain Simply"** button reveals plain-language summary
- Translates technical triples into readable sentences
- Shows "What This Means" section for patients/students
- Highlights key mechanisms and treatment candidates
- Confidence scores converted to percentages

### 4. **Improved Graph Visualization**
- **Three view modes**: 2D Force / 3D Orbit / Summary
- Physics-based force simulation (springs + repulsion)
- Real-time 3D rotation animation
- Interactive: drag to pan, scroll to zoom, click to focus
- Glow effects on hover/selection
- Color-coded by entity type (genes=blue, drugs=yellow, etc.)
- Edge labels showing relationship types
- Zoom controls (50% to 300%)

### 5. **Guided Tour**
- Automatic first-time user onboarding
- 5-step walkthrough of key features
- Progress indicator
- Can restart anytime from bottom-right button
- LocalStorage remembers if user has seen it

### 6. **Streamlined Information Architecture**
```
┌─────────────────────────────────────┐
│  Logo + Dark/Light + Simple Mode   │  ← Navigation
├─────────────────────────────────────┤
│         Hero Search Box            │  ← Big, centered
│    [Presets: FOP | NPC1 | ...]     │
├─────────────────────────────────────┤
│  📄 Papers | 🔗 Links | 💊 Drugs   │  ← Stats cards
├─────────────────────────────────────┤
│  [Graph] [Evidence] [Papers]       │  ← Tab navigation
│                                    │
│   ┌─────────────────────────┐     │
│   │  Interactive Network   │     │  ← Main visualization
│   │  (2D/3D/Summary)       │     │
│   └─────────────────────────┘     │
├─────────────────────────────────────┤
│  💊 Treatment Hypotheses           │  ← Card grid
│  [Drug A] [Drug B] [Drug C]        │
└─────────────────────────────────────┘
```

### 7. **Micro-Interactions**
- Framer Motion animations throughout
- Staggered entrance animations
- Hover lift effects on cards
- Smooth tab transitions
- Loading spinner in search button
- Modal scale animations

## Database Schema

**PostgreSQL with Drizzle ORM:**

```sql
runs (id, query, inputMode, status, stages[], durationMs, createdAt)
documents (id, runId, pmid, title, url, journal, year, abstract)
triples (id, runId, source, sourceType, relation, target, targetType, confidence, quote)
hypotheses (id, runId, drug, endpoint, hops, chain, rationale, score)
```

## Dataset Source

**PubMed E-utilities API** (free, no key required)
- Real-time search of 35M+ biomedical articles
- Abstract retrieval with structured metadata
- Fallback retry logic with rate limiting
- Optional Firecrawl integration for full-text

## Key Improvements Over Original

| Aspect | Before | After |
|--------|--------|-------|
| **Visual Design** | Functional, dense | Apple aesthetic, breathable |
| **Accessibility** | Expert-only | Simple mode for novices |
| **Graph** | Static SVG | Interactive physics simulation |
| **Mobile** | Not optimized | Responsive, touch-friendly |
| **Onboarding** | None | 5-step guided tour |
| **Theming** | Dark only | Dark + Light + System |
| **UX** | Complex forms | Single search box |

## How to Use

1. **Search**: Type any disease or gene (e.g., "ACVR1 FOP")
2. **Analyze**: Click "Analyze" or press Enter
3. **Explore**: 
   - View interactive network graph
   - Switch between 2D/3D/Summary views
   - Click nodes to focus
   - Read evidence and source papers
4. **Understand**: Click "✨ Explain Simply" for plain language
5. **Discover**: Review AI-generated treatment hypotheses

## Competitive Advantages

1. **Only tool with Simple Mode** — makes causal biology accessible to patients
2. **Works without API keys** — zero setup required
3. **Real-time analysis** — not static datasets
4. **Open source** — transparent and extensible
5. **Apple-quality UX** — consumer-grade experience

## Suggested Next Features

### Quick Wins
- Export graph as PNG/SVG
- Share analysis via URL
- Bookmark favorite discoveries
- PDF paper upload

### Medium Term
- User accounts & saved history
- Team collaboration spaces
- AI chat to ask questions about results
- Confidence scoring ML model

### Advanced
- Predictive hypothesis ranking
- Clinical trial matcher
- Patent literature integration
- Protein structure (AlphaFold) links

---

**Built with**: Next.js 16 + React 19 + TypeScript + Tailwind CSS v4 + Framer Motion + PostgreSQL + Drizzle ORM
