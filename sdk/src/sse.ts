import { parseJsonValue, type JsonValue } from "./json.js";

export interface SseFrame<T extends JsonValue = JsonValue> {
  event: string;
  data: T;
  rawData: string;
  id?: string;
}

function tryParseFrameData(raw: string): JsonValue {
  try {
    return parseJsonValue(raw);
  } catch {
    return raw;
  }
}

/**
 * Decodes a Server-Sent Events (text/event-stream) ReadableStream into structured frames,
 * handling arbitrary chunk splits, multi-byte UTF-8 sequences, CRLF/LF line endings, and comments.
 */
export async function* parseSseStream<T extends JsonValue = JsonValue>(
  stream: ReadableStream<Uint8Array>,
): AsyncGenerator<SseFrame<T>, void, undefined> {
  const reader = stream.getReader();
  const decoder = new TextDecoder("utf-8");

  let buffer = "";
  let eventName = "message";
  let dataLines: string[] = [];
  let lastEventId: string | undefined;

  const flushFrame = (): SseFrame<T> | null => {
    if (dataLines.length === 0) {
      eventName = "message";

      return null;
    }

    const rawData = dataLines.join("\n");
    // SAFETY: Caller supplies T matching the endpoint's SSE JSON contract; non-JSON frames retain their raw string.
    const data = tryParseFrameData(rawData) as T;

    const frame: SseFrame<T> = {
      event: eventName,
      data,
      rawData,
    };

    if (lastEventId !== undefined) {
      frame.id = lastEventId;
    }

    eventName = "message";
    dataLines = [];

    return frame;
  };

  const processLine = (line: string): SseFrame<T> | null => {
    if (line === "") {
      return flushFrame();
    }

    if (line.startsWith(":")) {
      return null;
    }

    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);

    if (value.startsWith(" ")) {
      value = value.slice(1);
    }

    if (field === "event") {
      eventName = value || "message";
    } else if (field === "data") {
      dataLines.push(value);
    } else if (field === "id" && !value.includes("\0")) {
      lastEventId = value;
    }

    return null;
  };

  try {
    while (true) {
      const { value, done } = await reader.read();

      if (done) {
        buffer += decoder.decode();
        break;
      }

      buffer += decoder.decode(value, { stream: true });

      let newlineIndex = buffer.indexOf("\n");

      while (newlineIndex !== -1) {
        let line = buffer.slice(0, newlineIndex);

        if (line.endsWith("\r")) {
          line = line.slice(0, -1);
        }

        buffer = buffer.slice(newlineIndex + 1);

        const frame = processLine(line);

        if (frame) yield frame;

        newlineIndex = buffer.indexOf("\n");
      }
    }

    if (buffer.length > 0) {
      const trailing = buffer.endsWith("\r") ? buffer.slice(0, -1) : buffer;
      const frame = processLine(trailing);

      if (frame) yield frame;
    }

    const finalFrame = flushFrame();

    if (finalFrame) yield finalFrame;
  } finally {
    reader.releaseLock();
  }
}
