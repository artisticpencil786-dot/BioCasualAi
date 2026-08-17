import { runPipeline, type ProgressEvent } from "@/lib/pipeline";
import { getRunDetail } from "@/lib/runs";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Server-Sent Events endpoint so the client can render each pipeline stage
 * as it happens (search → recognise → extract → reason → persist), instead
 * of staring at a spinner.
 */
export async function POST(request: Request) {
  let body: { query?: unknown; inputMode?: unknown; transcript?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const query = typeof body.query === "string" ? body.query.trim() : "";
  if (query.length < 2) {
    return Response.json(
      { error: "Provide a disease, gene or pathway query." },
      { status: 400 },
    );
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (event: ProgressEvent | { type: "detail"; detail: unknown }) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          closed = true;
        }
      };

      // Heartbeat so proxies don't kill the socket during long PubMed waits.
      const heartbeat = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`: keep-alive\n\n`));
        } catch {
          closed = true;
        }
      }, 12_000);

      try {
        const { runId } = await runPipeline(
          {
            query,
            inputMode: typeof body.inputMode === "string" ? body.inputMode : "text",
            transcript: typeof body.transcript === "string" ? body.transcript : null,
          },
          send,
        );

        const detail = await getRunDetail(runId);
        send({ type: "detail", detail });
      } catch (err) {
        send({
          type: "error",
          message: err instanceof Error ? err.message : "Pipeline failed",
          elapsed: 0,
        });
      } finally {
        clearInterval(heartbeat);
        closed = true;
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
