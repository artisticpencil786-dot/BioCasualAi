"use client";

import { motion, AnimatePresence } from "framer-motion";
import type { RunDetail } from "@/lib/runs";
import { INHIBITORY_RELATIONS } from "@/lib/types";

interface SimpleExplanationProps {
  detail: RunDetail | null;
  isOpen: boolean;
  onClose: () => void;
}

export default function SimpleExplanation({ detail, isOpen, onClose }: SimpleExplanationProps) {
  if (!detail || !isOpen) return null;
  
  const { run, triples, hypotheses, documents } = detail;
  
  // Analyze the findings
  const keyFindings = {
    mainEntity: run.query,
    papersAnalyzed: documents.length,
    relationshipsFound: triples.length,
    drugCandidates: hypotheses.length,
    
    // Key mechanisms
    activationCount: triples.filter((t) => 
      ["activates", "upregulates", "causes"].includes(t.relation)
    ).length,
    inhibitionCount: triples.filter((t) => 
      INHIBITORY_RELATIONS.has(t.relation)
    ).length,
    
    // Top entity types
    genes: [...new Set(triples.filter((t) => t.sourceType === "Gene").map((t) => t.source))],
    pathways: [...new Set(triples.filter((t) => t.targetType === "Pathway").map((t) => t.target))],
    drugs: [...new Set(triples.filter((t) => t.sourceType === "Drug").map((t) => t.source))],
  };
  
  // Generate plain-language summary
  const generateSummary = () => {
    const parts: string[] = [];
    
    parts.push(`The AI analyzed ${keyFindings.papersAnalyzed} research papers about ${keyFindings.mainEntity}.`);
    
    if (keyFindings.relationshipsFound > 0) {
      parts.push(`It discovered ${keyFindings.relationshipsFound} cause-and-effect relationships between biological elements.`);
    }
    
    if (keyFindings.genes.length > 0) {
      parts.push(`Key genes involved: ${keyFindings.genes.slice(0, 3).join(", ")}.`);
    }
    
    if (keyFindings.pathways.length > 0) {
      parts.push(`Important biological pathways: ${keyFindings.pathways.slice(0, 2).join(" and ")}.`);
    }
    
    if (keyFindings.drugCandidates > 0) {
      parts.push(`The AI suggests ${keyFindings.drugCandidates} potential treatment approaches based on these connections.`);
    }
    
    return parts.join(" ");
  };
  
  // Identify the most important relationship
  const getKeyInsight = () => {
    const sorted = [...triples].sort((a, b) => b.confidence - a.confidence);
    const top = sorted[0];
    if (!top) return null;
    
    const action = INHIBITORY_RELATIONS.has(top.relation) 
      ? "reduces or blocks" 
      : "activates or increases";
    
    return {
      subject: top.source,
      action,
      target: top.target,
      confidence: Math.round(top.confidence * 100),
      quote: top.quote,
    };
  };
  
  const keyInsight = getKeyInsight();
  
  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
        onClick={onClose}
      >
        <motion.div
          initial={{ scale: 0.95, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.95, opacity: 0 }}
          className="glass-card safe-top relative max-h-[90vh] w-full max-w-2xl overflow-auto rounded-3xl p-5 sm:p-8"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Close button */}
          <button
            onClick={onClose}
            className="absolute top-4 right-4 p-2 rounded-full hover:bg-secondary transition-colors"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
          
          {/* Header */}
          <div className="mb-8">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-accent/10 text-accent text-xs font-medium mb-4">
              <span>✨</span>
              Simple Explanation
            </div>
            <h2 className="text-2xl font-bold mb-2">What the AI Discovered</h2>
            <p className="text-muted-foreground">
              A beginner-friendly summary of the research findings
            </p>
          </div>
          
          {/* Main summary */}
          <div className="prose prose-sm max-w-none mb-8">
            <div className="p-4 rounded-2xl bg-secondary/50 border border-border">
              <p className="text-base leading-relaxed m-0">
                {generateSummary()}
              </p>
            </div>
          </div>
          
          {/* Key insight */}
          {keyInsight && (
            <div className="mb-8">
              <h3 className="text-sm font-semibold text-muted-foreground mb-3 uppercase tracking-wide">
                Key Mechanism
              </h3>
              <div className="p-5 rounded-2xl bg-gradient-to-br from-accent/5 to-transparent border border-accent/20">
                <div className="flex items-center gap-3 mb-3">
                  <div className="flex-1 text-center">
                    <div className="text-lg font-bold">{keyInsight.subject}</div>
                    <div className="text-xs text-muted-foreground">Biological element</div>
                  </div>
                  <div className="flex flex-col items-center">
                    <div className="w-12 h-0.5 bg-foreground/20 mb-1" />
                    <span className="text-xs font-medium text-accent">{keyInsight.action}</span>
                    <div className="w-12 h-0.5 bg-foreground/20 mt-1" />
                  </div>
                  <div className="flex-1 text-center">
                    <div className="text-lg font-bold">{keyInsight.target}</div>
                    <div className="text-xs text-muted-foreground">Target effect</div>
                  </div>
                </div>
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Confidence: {keyInsight.confidence}%</span>
                </div>
              </div>
            </div>
          )}
          
          {/* Drug candidates */}
          {hypotheses.length > 0 && (
            <div className="mb-8">
              <h3 className="text-sm font-semibold text-muted-foreground mb-3 uppercase tracking-wide">
                Potential Treatments
              </h3>
              <div className="space-y-3">
                {hypotheses.slice(0, 3).map((h, i) => (
                  <div 
                    key={h.id}
                    className="flex items-center gap-4 p-4 rounded-xl bg-secondary/30 border border-border"
                  >
                    <div className="h-8 w-8 rounded-full bg-accent/10 flex items-center justify-center text-sm font-bold text-accent">
                      {i + 1}
                    </div>
                    <div className="flex-1">
                      <div className="font-medium">{h.drug}</div>
                      <div className="text-sm text-muted-foreground">
                        May help with {h.endpoint}
                      </div>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {h.hops} steps
                    </div>
                  </div>
                ))}
              </div>
              {hypotheses.length > 3 && (
                <p className="text-xs text-muted-foreground mt-3 text-center">
                  + {hypotheses.length - 3} more treatment suggestions
                </p>
              )}
            </div>
          )}
          
          {/* What this means for patients */}
          <div className="p-5 rounded-2xl bg-gradient-to-br from-success/5 to-transparent border border-success/20">
            <h3 className="text-sm font-semibold mb-2 flex items-center gap-2">
              <span className="text-success">💡</span>
              What This Means
            </h3>
            <p className="text-sm text-muted-foreground leading-relaxed">
              This analysis reveals how {keyFindings.mainEntity} works at the molecular level. 
              {keyFindings.drugCandidates > 0 
                ? ` The identified treatment approaches are based on scientific research, but would need clinical trials to prove they're safe and effective for patients.` 
                : " More research is needed to identify potential treatments."}
              This tool helps researchers quickly understand complex biology and discover new research directions.
            </p>
          </div>
          
          {/* Footer */}
          <div className="mt-8 pt-6 border-t border-border text-center">
            <button
              onClick={onClose}
              className="btn-primary"
            >
              Back to Detailed View
            </button>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
