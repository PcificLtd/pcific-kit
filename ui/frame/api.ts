/**
 * The tool frame's calls to PCIFIC's public API, with the shop's embed
 * session instead of a secret key. Every call names the shop page the frame
 * sits on, as the browser reported it, and the Rust server refuses a session
 * used anywhere else (PCIFIC API server). Refusals keep the server's own
 * words: what went wrong and what to try next.
 */

import type { ZodType } from "zod";
import * as z from "zod/mini";
import { $ZodError } from "zod/v4/core";

export const refusalSchema = z.object({ error: z.string(), tryThis: z.optional(z.string()), code: z.optional(z.string()) });

export class Refusal extends Error {
  constructor(message: string, readonly tryThis: string, readonly code: string, readonly status: number) {
    super(message);
  }
}

/** What the tools send: plain JSON. */
export type Json = string | number | boolean | null | Json[] | { [field: string]: Json | undefined };

export const OFFLINE = new Refusal("PCIFIC could not be reached.", "Check your connection, then try again.", "OFFLINE", 0);

export type ResponseSchema<T> = z.ZodMiniType<T> | ZodType<T>;

export type Api = {
  json: <T>(method: "GET" | "POST" | "DELETE", path: string, schema: ResponseSchema<T>, body?: Json, signal?: AbortSignal) => Promise<T>;
  upload: <T>(path: string, form: FormData, schema: ResponseSchema<T>, signal?: AbortSignal) => Promise<T>;
  /** A text/event-stream answer, one event at a time. */
  stream: (path: string, body: Json, onEvent: (event: string, data: string) => void, signal?: AbortSignal) => Promise<void>;
};

async function refusal(response: Response): Promise<Refusal> {
  const parsed = refusalSchema.safeParse(await response.json().catch(() => null));

  return parsed.success
    ? new Refusal(parsed.data.error, parsed.data.tryThis ?? "Try again in a moment.", parsed.data.code ?? "ERROR", response.status)
    : new Refusal(`PCIFIC answered with status ${response.status}.`, "Try again in a moment. If it keeps happening, contact the shop.", "ERROR", response.status);
}

const SESSION_REFUSED_CODES = new Set(["EMBED_SESSION_UNKNOWN", "EMBED_SESSION_EXPIRED"]);

export function isSessionRefused(failure: unknown): failure is Refusal {
  return failure instanceof Refusal && failure.status === 401 && SESSION_REFUSED_CODES.has(failure.code);
}

export function liveApi(session: string, hostOrigin: string, refreshSession?: () => Promise<string>): Api {
  let currentSession = session;
  let pendingRefresh: Promise<string> | null = null;

  const refresh = (fetchSession: () => Promise<string>): Promise<string> => {
    if (!pendingRefresh) {
      const promise = fetchSession()
        .then((fresh) => {
          currentSession = fresh;

          return fresh;
        })
        .finally(() => {
          if (pendingRefresh === promise) pendingRefresh = null;
        });

      pendingRefresh = promise;
    }

    return pendingRefresh;
  };

  const attempt = async (path: string, init: RequestInit): Promise<Response> => {
    const headers = { authorization: `Bearer ${currentSession}`, "x-pcific-embed-origin": hostOrigin };
    let response: Response;

    try {
      response = await fetch(`/api/v1/${path}`, { ...init, headers: { ...headers, ...init.headers }, credentials: "omit" });
    } catch (failure) {
      if (failure instanceof DOMException && failure.name === "AbortError") throw failure;

      throw OFFLINE;
    }

    if (!response.ok) throw await refusal(response);

    return response;
  };

  const send = async (path: string, init: RequestInit): Promise<Response> => {
    const usedSession = currentSession;

    try {
      return await attempt(path, init);
    } catch (failure) {
      if (!refreshSession || !isSessionRefused(failure)) throw failure;

      if (currentSession === usedSession) await refresh(refreshSession);

      if (init.signal?.aborted) throw new DOMException("Stopped", "AbortError");

      return attempt(path, init);
    }
  };

  return {
    async json(method, path, schema, body, signal) {
      const response = await send(path, { method, signal, body: body === undefined ? undefined : JSON.stringify(body), headers: body === undefined ? {} : { "content-type": "application/json" } });

      return schema.parse(await response.json());
    },
    async upload(path, form, schema, signal) {
      const response = await send(path, { method: "POST", body: form, signal });

      return schema.parse(await response.json());
    },
    async stream(path, body, onEvent, signal) {
      const response = await send(path, { method: "POST", signal, body: JSON.stringify(body), headers: { "content-type": "application/json", accept: "text/event-stream" } });

      if (!response.body) throw OFFLINE;
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";

      for (;;) {
        const { value, done } = await reader.read();

        if (done) break;
        buffer += value;
        let end = buffer.indexOf("\n\n");

        while (end >= 0) {
          const chunk = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          end = buffer.indexOf("\n\n");
          let event = "message";
          const data: string[] = [];

          for (const line of chunk.split("\n")) {
            if (line.startsWith("event:")) event = line.slice(6).trim();
            else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
          }

          if (data.length) onEvent(event, data.join("\n"));
        }
      }
    },
  };
}

/** Waits, or stops early when the tool is closed or the step changes. */
export function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      window.clearTimeout(timer);
      reject(new DOMException("Stopped", "AbortError"));
    }, { once: true });
  });
}

export function isAbort(failure: Error): boolean {
  return failure instanceof DOMException && failure.name === "AbortError";
}

/** A refusal in the server's words, or the closest plain words for anything else. */
export function asRefusal(failure: Error, fallback: string): Refusal {
  if (failure instanceof Refusal) return failure;

  if (failure instanceof $ZodError) return new Refusal(`${fallback} PCIFIC's answer was not in the expected shape.`, "Try again. If it keeps happening, contact the shop.", "UNEXPECTED", 0);

  return new Refusal(fallback, "Try again in a moment.", "ERROR", 0);
}
