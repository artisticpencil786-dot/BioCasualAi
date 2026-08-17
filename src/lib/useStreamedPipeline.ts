"use client";

import { useCallback, useRef, useState } from "react";
import type { ProgressStep } from "@/components/PipelineProgress";
import type { RunDetail } from "@/lib/runs";

type StreamEvent =
  | {
      type: "step";
      key: string;
      status: "start" | "done" | "warn" | "info";
      title: string;
      detail: string;
      meta?: Record<string, unknown>;
      elapsed: number;
    }
  | { type: "complete"; runId: number; elapsed: number }
  | { type: "detail"; detail: RunDetail | null }
  | { type: "error"; message: string; elapsed: number };

export type StreamResult = {
  detail: RunDetail | null;
  runId: number | null;
};

export function useStreamedPipeline() {
  const [steps, setSteps] = useState<ProgressStep[]>([]);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const reset = useCallback(() => {
    setSteps([]);
    setElapsed(0);
    setError(null);
  }, []);

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    setRunning(false);
  }, []);

  const start = useCallback(
    async (query: string, options: { inputMode?: string; transcript?: string } = {}): Promise<StreamResult> => {
      reset();
      setRunning(true);
      const controller = new AbortController();
      abortRef.current = controller;

      const result: StreamResult = { detail: null, runId: null };

      try {
        const res = await fetch("/api/analyze/stream", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query, ...options }),
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          const text = await res.text();
          throw new Error(text || `HTTP ${res.status}`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          let sepIndex: number;
          while ((sepIndex = buffer.indexOf("\n\n")) !== -1) {
            const chunk = buffer.slice(0, sepIndex);
            buffer = buffer.slice(sepIndex + 2);

            const dataLine = chunk
              .split("\n")
              .find((l) => l.startsWith("data:"));
            if (!dataLine) continue;
            const payload = dataLine.replace(/^data:\s*/, "").trim();
            if (!payload) continue;

            let event: StreamEvent;
            try {
              event = JSON.parse(payload) as StreamEvent;
            } catch {
              continue;
            }
            handleEvent(event, result, setSteps, setElapsed, setError);
          }
        }
        return result;
      } catch (err) {
        if (controller.signal.aborted) {
          setError("Cancelled");
        } else {
          setError(err instanceof Error ? err.message : "Pipeline failed");
        }
        return result;
      } finally {
        setRunning(false);
        abortRef.current = null;
      }
    },
    [reset],
  );

  return { steps, elapsed, error, running, start, cancel, reset };
}

function handleEvent(
  event: StreamEvent,
  result: StreamResult,
  setSteps: React.Dispatch<React.SetStateAction<ProgressStep[]>>,
  setElapsed: React.Dispatch<React.SetStateAction<number>>,
  setError: React.Dispatch<React.SetStateAction<string | null>>,
) {
  if (event.type === "detail") {
    result.detail = event.detail;
    return;
  }
  if (event.type === "complete") {
    result.runId = event.runId;
    setElapsed(event.elapsed);
    return;
  }
  if (event.type === "error") {
    setError(event.message);
    setElapsed(event.elapsed);
    return;
  }
  setElapsed(event.elapsed);

  const status: ProgressStep["status"] =
    event.status === "start"
      ? "active"
      : event.status === "done"
        ? "done"
        : event.status === "warn"
          ? "warn"
          : "info";

  setSteps((prev) => {
    const next = [...prev];
    const idx = next.findIndex((s) => s.key === event.key);
    const merged: ProgressStep = {
      key: event.key,
      status,
      title: event.title,
      detail: event.detail,
      meta: event.meta,
    };
    if (idx === -1) next.push(merged);
    else next[idx] = { ...next[idx], ...merged };
    return next;
  });
}
