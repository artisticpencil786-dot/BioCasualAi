export const DEFAULT_MODEL =
  process.env.FEATHERLESS_MODEL ?? "Qwen/Qwen3-8B";

export function featherlessEnabled(): boolean {
  return Boolean(process.env.FEATHERLESS_API_KEY);
}

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

/**
 * Featherless chat wrapper.
 *
 * Handles the Qwen-3 reasoning models specifically: the API returns a separate
 * `reasoning` field and the final `content` can be empty when `max_tokens` is
 * too small to cover both. We ask for enough tokens and, if the model still
 * runs out of budget mid-reason, we fall back to using the reasoning trace so
 * the caller never gets a silent empty string.
 */
export async function featherlessChat(
  messages: ChatMessage[],
  options: { temperature?: number; maxTokens?: number; model?: string } = {},
): Promise<string> {
  const apiKey = process.env.FEATHERLESS_API_KEY;
  if (!apiKey) throw new Error("FEATHERLESS_API_KEY missing");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90_000);
  try {
    const res = await fetch("https://api.featherless.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: options.model ?? DEFAULT_MODEL,
        messages,
        temperature: options.temperature ?? 0.2,
        max_tokens: options.maxTokens ?? 3200,
      }),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Featherless ${res.status}: ${text.slice(0, 240)}`);
    }
    const json = (await res.json()) as {
      choices?: { message?: { content?: string; reasoning?: string } }[];
    };
    const message = json.choices?.[0]?.message;
    const content = (message?.content ?? "").trim();
    if (content.length > 0) return content;
    const reasoning = (message?.reasoning ?? "").trim();
    return reasoning;
  } finally {
    clearTimeout(timer);
  }
}

/** Pull the first balanced JSON object/array out of a chatty LLM response. */
export function extractJson(raw: string): unknown {
  const text = raw.replace(/^```(?:json)?/gim, "").replace(/```/g, "").trim();

  const start = text.search(/[{[]/);
  if (start === -1) throw new Error("No JSON found in model output");
  const open = text[start];
  const close = open === "{" ? "}" : "]";

  let depth = 0;
  let inString = false;
  let escaped = false;
  let end = -1;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === open) depth += 1;
    else if (ch === close) {
      depth -= 1;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }

  if (end !== -1) {
    return JSON.parse(text.slice(start, end + 1));
  }

  // Truncated output: repair by closing the outstanding brackets.
  let repaired = text.slice(start);
  // Drop dangling trailing comma / partial token.
  repaired = repaired.replace(/,\s*$/, "").replace(/:\s*$/, ": null");
  const stack: string[] = [];
  inString = false;
  escaped = false;
  for (let i = 0; i < repaired.length; i += 1) {
    const ch = repaired[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") stack.push("}");
    else if (ch === "[") stack.push("]");
    else if (ch === "}" || ch === "]") stack.pop();
  }
  if (inString) repaired += '"';
  while (stack.length) repaired += stack.pop();
  try {
    return JSON.parse(repaired);
  } catch {
    throw new Error("Unbalanced JSON in model output");
  }
}
