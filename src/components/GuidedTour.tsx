"use client";

import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";

interface TourStep {
  target: string;
  title: string;
  content: string;
  position: "top" | "bottom" | "left" | "right";
}

const TOUR_STEPS: TourStep[] = [
  {
    target: "search-box",
    title: "Start your discovery",
    content:
      "Type any disease, gene or pathway. BioCausal AI searches live PubMed literature and maps the cause-and-effect relationships it finds.",
    position: "bottom",
  },
  {
    target: "explain",
    title: "Explain simply",
    content:
      "Not a computational biologist? This turns the whole graph into a plain-language summary with the key mechanism and any treatment leads.",
    position: "bottom",
  },
  {
    target: "graph",
    title: "Explore the network",
    content:
      "Drag nodes, scroll to zoom, click to isolate a neighbourhood. Switch between 2D force layout and a rotating 3D orbit.",
    position: "top",
  },
  {
    target: "export",
    title: "Export & share",
    content:
      "Download the graph as PNG, a full PDF report, an evidence CSV or graph JSON. Share a permanent link to any analysis, or bookmark it.",
    position: "top",
  },
  {
    target: "method",
    title: "How it actually works",
    content:
      "See the exact PubMed query used, the entity-recognition and relation-extraction steps, and the measured timings for your run.",
    position: "top",
  },
];

export default function GuidedTour() {
  const [isVisible, setIsVisible] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const [hasSeenTour, setHasSeenTour] = useState(true);

  useEffect(() => {
    const seen = localStorage.getItem("biocausal-tour-seen");
    if (!seen) {
      setHasSeenTour(false);
      setTimeout(() => setIsVisible(true), 1000);
    }
  }, []);

  const handleNext = () => {
    if (currentStep < TOUR_STEPS.length - 1) {
      setCurrentStep(currentStep + 1);
    } else {
      handleComplete();
    }
  };

  const handleSkip = () => {
    setIsVisible(false);
  };

  const handleComplete = () => {
    localStorage.setItem("biocausal-tour-seen", "true");
    setIsVisible(false);
  };

  const handleRestart = () => {
    setCurrentStep(0);
    setIsVisible(true);
  };

  if (hasSeenTour && !isVisible) {
    return (
      <button
        onClick={handleRestart}
        className="fixed bottom-6 right-6 z-40 px-4 py-2 rounded-full bg-accent/10 text-accent text-sm font-medium hover:bg-accent/20 transition-colors"
      >
        🎯 Restart Tour
      </button>
    );
  }

  if (!isVisible) return null;

  const step = TOUR_STEPS[currentStep];

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50"
      >
        {/* Overlay */}
        <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={handleSkip} />
        
        {/* Spotlight (simplified - in production would use react-spotlight or similar) */}
        <div className="absolute inset-0 pointer-events-none" />
        
        {/* Tooltip */}
        <motion.div
          initial={{ scale: 0.95, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full max-w-md px-4"
        >
          <div className="glass-card rounded-3xl p-6 shadow-2xl">
            {/* Progress */}
            <div className="flex items-center gap-2 mb-6">
              {TOUR_STEPS.map((_, i) => (
                <div
                  key={i}
                  className={`h-1 flex-1 rounded-full transition-colors ${
                    i <= currentStep ? "bg-accent" : "bg-secondary"
                  }`}
                />
              ))}
            </div>
            
            {/* Content */}
            <div className="text-center mb-6">
              <div className="h-12 w-12 rounded-2xl bg-accent/10 flex items-center justify-center text-2xl mx-auto mb-4">
                {currentStep + 1}
              </div>
              <h3 className="text-xl font-bold mb-2">{step.title}</h3>
              <p className="text-muted-foreground">{step.content}</p>
            </div>
            
            {/* Actions */}
            <div className="flex items-center justify-between">
              <button
                onClick={handleSkip}
                className="text-sm text-muted-foreground hover:text-foreground transition-colors"
              >
                Skip tour
              </button>
              <div className="flex items-center gap-3">
                {currentStep > 0 && (
                  <button
                    onClick={() => setCurrentStep(currentStep - 1)}
                    className="px-4 py-2 rounded-full text-sm font-medium hover:bg-secondary transition-colors"
                  >
                    Back
                  </button>
                )}
                <button
                  onClick={handleNext}
                  className="btn-primary"
                >
                  {currentStep === TOUR_STEPS.length - 1 ? "Finish" : "Next"}
                </button>
              </div>
            </div>
          </div>
        </motion.div>
        
        {/* Step counter */}
        <div className="absolute bottom-8 left-1/2 -translate-x-1/2 text-white/80 text-sm">
          Step {currentStep + 1} of {TOUR_STEPS.length}
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
