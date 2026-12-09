/**
 * Workaround for duplicated streaming text with some Workers AI models.
 *
 * Llama 3.3 on Workers AI sends each streamed SSE chunk in two shapes at once:
 * the native `response` (and `tool_calls`) fields and the OpenAI-style
 * `choices[0].delta`. workers-ai-provider (3.3.x and 4.0.x) emits a text delta
 * for both, so every token shows up twice ("TheThe L10 to L10 to ...").
 *
 * This wraps the AI binding so that, when a chunk carries `choices[0].delta`,
 * the duplicate top-level `response` and `tool_calls` fields are removed
 * before the provider parses it. Everything else passes through unchanged.
 */

type SSEChunk = {
  response?: unknown;
  tool_calls?: unknown;
  choices?: Array<{ delta?: unknown }>;
};

function dedupeLine(line: string): string {
  if (!line.startsWith("data:")) return line;
  const payload = line.slice(5).trim();
  if (!payload || payload === "[DONE]") return line;
  try {
    const chunk = JSON.parse(payload) as SSEChunk;
    if (chunk.choices?.[0]?.delta) {
      delete chunk.response;
      delete chunk.tool_calls;
      return `data: ${JSON.stringify(chunk)}`;
    }
  } catch {
    // Not JSON: leave the line as-is.
  }
  return line;
}

export function dedupeSSEStream(): TransformStream<Uint8Array, Uint8Array> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  let buffer = "";
  return new TransformStream({
    transform(bytes, controller) {
      buffer += decoder.decode(bytes, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        controller.enqueue(encoder.encode(`${dedupeLine(line)}\n`));
      }
    },
    flush(controller) {
      buffer += decoder.decode();
      if (buffer) controller.enqueue(encoder.encode(dedupeLine(buffer)));
    }
  });
}

/** Returns a proxy of the AI binding whose streamed responses are de-duplicated. */
export function withDedupedStreams(ai: Ai): Ai {
  return new Proxy(ai, {
    get(target, prop, receiver) {
      if (prop === "run") {
        return async (...args: Parameters<Ai["run"]>) => {
          const result = await (target.run as (...a: unknown[]) => unknown)(
            ...args
          );
          return result instanceof ReadableStream
            ? result.pipeThrough(dedupeSSEStream())
            : result;
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    }
  });
}
