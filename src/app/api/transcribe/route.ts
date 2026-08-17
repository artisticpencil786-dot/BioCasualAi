export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Deepgram Nova speech-to-text for spoken clinical queries.
 * Accepts a raw audio body (audio/webm, audio/wav, audio/mp4...).
 * When no DEEPGRAM_API_KEY is configured the client falls back to the
 * browser's on-device Web Speech API.
 */
export async function POST(request: Request) {
  const apiKey = process.env.DEEPGRAM_API_KEY;
  if (!apiKey) {
    return Response.json(
      {
        error: "DEEPGRAM_API_KEY not configured",
        fallback: "browser-speech",
      },
      { status: 503 },
    );
  }

  const contentType = request.headers.get("content-type") ?? "audio/webm";
  const audio = await request.arrayBuffer();
  if (audio.byteLength < 1000) {
    return Response.json({ error: "Audio clip too short" }, { status: 400 });
  }

  const params = new URLSearchParams({
    model: "nova-2-medical",
    smart_format: "true",
    punctuate: "true",
    language: "en",
  });

  const attempt = async (model: string) => {
    params.set("model", model);
    return fetch(`https://api.deepgram.com/v1/listen?${params.toString()}`, {
      method: "POST",
      headers: {
        Authorization: `Token ${apiKey}`,
        "Content-Type": contentType,
      },
      body: audio,
      cache: "no-store",
    });
  };

  try {
    let res = await attempt("nova-2-medical");
    if (!res.ok) res = await attempt("nova-2");
    if (!res.ok) {
      const text = await res.text();
      return Response.json(
        { error: `Deepgram ${res.status}: ${text.slice(0, 200)}` },
        { status: 502 },
      );
    }
    const json = (await res.json()) as {
      results?: {
        channels?: { alternatives?: { transcript?: string; confidence?: number }[] }[];
      };
    };
    const alt = json.results?.channels?.[0]?.alternatives?.[0];
    return Response.json({
      transcript: alt?.transcript ?? "",
      confidence: alt?.confidence ?? null,
      engine: "deepgram-nova-2",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Transcription failed";
    return Response.json({ error: message }, { status: 500 });
  }
}
