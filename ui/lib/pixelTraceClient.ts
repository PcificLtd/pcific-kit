import "./zodConfig";
import * as z from "zod/mini";
import {
  cameraPhotoSchema,
  cameraStateSchema,
  captureViewSchema,
  checkResultSchema,
  confirmedSchema,
  demoCreatedSchema,
  SHOT_CODE_HEADER,
  SHOT_HEADER,
  SIGNATURE_HEADER,
  signingText,
  VIEWER_HEADER,
  type CameraPhoto,
  type CameraState,
  type CaptureView,
  type CheckResult,
  type Confirmed,
  type DemoCreated,
} from "./pixelTraceContract";
import type { Evidence } from "./liveSignals";

const problemSchema = z.object({ error: z.string(), tryThis: z.optional(z.string()), code: z.optional(z.string()) });

type SchemaParser<T> = z.ZodMiniType<T>;

/** A refusal from PixelTrace: what went wrong and what to try next, as the server said it. */
export class PixelTraceProblem extends Error {
  constructor(message: string, readonly tryThis: string, readonly code: string) {
    super(message);
  }
}

/** Call PixelTrace and read its answer with `schema`, or throw its refusal. */
async function send<T>(path: string, init: RequestInit, schema: SchemaParser<T>): Promise<T> {
  const response = await fetch(path, { credentials: "same-origin", ...init });
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const problem = problemSchema.safeParse(body);

    throw problem.success
      ? new PixelTraceProblem(problem.data.error, problem.data.tryThis ?? "", problem.data.code ?? "")
      : new PixelTraceProblem("PixelTrace could not finish this.", "Check your signal and try again.", "");
  }

  return schema.parse(body);
}

/** The JSON bodies the camera and demo send. */
type RequestBody =
  | { ticket: string }
  | { ticket: string; deviceKey: JsonWebKey; device: Evidence["device"] }
  | { ticket: string; moveCode: string; deviceKey: JsonWebKey; device: Evidence["device"] }
  | { shotId: string; signature: string }
  | { photoIds: string[]; signature: string }
  | Record<string, never>;

function postJson<T>(path: string, body: RequestBody, schema: SchemaParser<T>, signal: AbortSignal, headers: Record<string, string> = {}): Promise<T> {
  return send(path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal }, schema);
}

/** The words to show for a failure: the server's own, with its next step, or `fallback`. */
export function failureText(failure: Error, fallback: string): string {
  if (failure instanceof PixelTraceProblem) return failure.tryThis ? `${failure.message} ${failure.tryThis}` : failure.message;

  return fallback;
}

const SIGNING = { name: "ECDSA", namedCurve: "P-256" } as const;

const KEY_DATABASE = "pixel-trace";

const KEY_STORE = "camera-keys";

/** Photos taken but not yet saved by PixelTrace, so a reload or a lost signal does not lose them. */
const PENDING_STORE = "pending-photos";

/** Keys and unsent photos older than this are from links long finished, and are deleted. */
const KEY_LIFETIME_MS = 2 * 24 * 60 * 60 * 1000;

type StoredKey = { privateKey: CryptoKey; publicKey: JsonWebKey; createdAt: number };

/** A photo kept on the phone until PixelTrace has saved it. Keyed by its shot id. */
export type PendingPhoto = { captureId: string; key: string; photo: Blob; evidence: Evidence; createdAt: number };

function keyDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open(KEY_DATABASE, 2);
    opening.onupgradeneeded = () => {
      for (const name of [KEY_STORE, PENDING_STORE]) {
        if (!opening.result.objectStoreNames.contains(name)) opening.result.createObjectStore(name);
      }
    };

    opening.onsuccess = () => resolve(opening.result);
    opening.onerror = () => reject(opening.error ?? new Error("This browser's storage could not be opened."));
  });
}

async function keyStore<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>, name = KEY_STORE): Promise<T> {
  const database = await keyDatabase();

  try {
    return await new Promise((resolve, reject) => {
      const request = work(database.transaction(name, mode).objectStore(name));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("This browser's storage could not be used."));
    });
  } finally {
    database.close();
  }
}

const making = new Map<string, Promise<StoredKey>>();

/**
 * This phone's key for one camera link. Made the first time with the private
 * half marked non-extractable, so the browser will use it to sign but never
 * hands it out, not even to this page. Kept in the browser's own storage so a
 * reload on the same phone signs with the same key.
 */
async function deviceKey(captureId: string): Promise<StoredKey> {
  const saved = await keyStore<StoredKey | undefined>("readonly", (store) => store.get(captureId));

  if (saved) return saved;

  const pending = making.get(captureId);

  if (pending) return pending;

  const made = (async () => {
    const pair = await crypto.subtle.generateKey(SIGNING, false, ["sign", "verify"]);
    const { kty, crv, x, y } = await crypto.subtle.exportKey("jwk", pair.publicKey);
    const stored: StoredKey = { privateKey: pair.privateKey, publicKey: { kty, crv, x, y }, createdAt: Date.now() };
    await keyStore("readwrite", (store) => store.put(stored, captureId));

    return stored;
  })();

  making.set(captureId, made);

  try {
    return await made;
  } finally {
    making.delete(captureId);
  }
}

/** Delete this link's key and unsent photos once its photos are confirmed, and any from links long finished. */
export async function forgetDeviceKeys(captureId?: string): Promise<void> {
  try {
    if (captureId) {
      await keyStore("readwrite", (store) => store.delete(captureId));

      for (const pending of await pendingPhotos(captureId)) await forgetPendingPhoto(pending.key);
    }

    for (const name of [KEY_STORE, PENDING_STORE]) {
      const keys = await keyStore<IDBValidKey[]>("readonly", (store) => store.getAllKeys(), name);

      for (const key of keys) {
        const saved = await keyStore<{ createdAt: number } | undefined>("readonly", (store) => store.get(key), name);

        if (saved && Date.now() - saved.createdAt > KEY_LIFETIME_MS) await keyStore("readwrite", (store) => store.delete(key), name);
      }
    }
  } catch {
    // Storage the browser will not open has nothing to tidy.
  }
}

/** Keep a photo on the phone until PixelTrace has saved it. A browser that will not store it still sends it, it is just not kept over a reload. */
export async function keepPendingPhoto(pending: PendingPhoto): Promise<void> {
  try {
    await keyStore("readwrite", (store) => store.put(pending, pending.key), PENDING_STORE);
  } catch {
    // Kept in the page only.
  }
}

export async function forgetPendingPhoto(key: string): Promise<void> {
  try {
    await keyStore("readwrite", (store) => store.delete(key), PENDING_STORE);
  } catch {
    // Nothing was kept.
  }
}

/** This link's photos taken on this phone but not yet saved by PixelTrace, oldest first. */
export async function pendingPhotos(captureId: string): Promise<PendingPhoto[]> {
  try {
    const all = await keyStore<PendingPhoto[]>("readonly", (store) => store.getAll(), PENDING_STORE);

    return all.filter((pending) => pending.captureId === captureId).sort((a, b) => a.createdAt - b.createdAt);
  } catch {
    return [];
  }
}

function base64url(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

/** The phone's signature over `text`: ECDSA P-256 with SHA-256, 64 bytes of r and s, base64url. */
async function sign(captureId: string, text: string): Promise<string> {
  const { privateKey } = await deviceKey(captureId);

  return base64url(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, new TextEncoder().encode(text)));
}

async function sha256Hex(data: BufferSource): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data);

  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

const shotCodeSchema = z.object({ shotCode: z.string() });

const camera = (captureId: string) => `/api/v1/pixel-trace/camera/${encodeURIComponent(captureId)}`;

/** What the camera page needs from PixelTrace. A fake can stand in for tests. */
export type CameraClient = {
  checkLink: (captureId: string, ticket: string, signal: AbortSignal) => Promise<{ valid: true } | { valid: false; message: string; tryThis: string }>;
  open: (captureId: string, ticket: string, device: Evidence["device"], signal: AbortSignal) => Promise<CameraState>;
  /** Carry on in this browser, with the code the browser that first opened the link shows. */
  move: (captureId: string, ticket: string, moveCode: string, device: Evidence["device"], signal: AbortSignal) => Promise<CameraState>;
  shot: (captureId: string, shotId: string, signal: AbortSignal) => Promise<string>;
  upload: (captureId: string, shotId: string, shotCode: string, photo: Blob, evidence: Evidence, signal: AbortSignal) => Promise<CameraPhoto>;
  remove: (captureId: string, photoId: string, signal: AbortSignal) => Promise<CameraState>;
  cancel: (captureId: string, signal: AbortSignal) => Promise<{ status: "retracted" }>;
  confirm: (captureId: string, photoIds: string[], signal: AbortSignal) => Promise<Confirmed>;
};

export const cameraClient: CameraClient = {
  checkLink: (captureId, ticket, signal) => postJson(`${camera(captureId)}/link`, { ticket }, z.discriminatedUnion("valid", [z.object({ valid: z.literal(true) }), z.object({ valid: z.literal(false), message: z.string(), tryThis: z.string() })]), signal),
  open: async (captureId, ticket, device, signal) => {
    const { publicKey } = await deviceKey(captureId);

    return postJson(`${camera(captureId)}/open`, { ticket, deviceKey: publicKey, device }, cameraStateSchema, signal);
  },
  move: async (captureId, ticket, moveCode, device, signal) => {
    const { publicKey } = await deviceKey(captureId);

    return postJson(`${camera(captureId)}/move`, { ticket, moveCode, deviceKey: publicKey, device }, cameraStateSchema, signal);
  },
  shot: async (captureId, shotId, signal) =>
    (await postJson(`${camera(captureId)}/shots`, { shotId, signature: await sign(captureId, signingText.shot(captureId, shotId)) }, shotCodeSchema, signal)).shotCode,
  upload: async (captureId, shotId, shotCode, photo, evidence, signal) => {
    const evidenceText = new TextEncoder().encode(JSON.stringify(evidence));
    const text = signingText.photo(captureId, shotId, shotCode, await sha256Hex(await photo.arrayBuffer()), await sha256Hex(evidenceText));
    const form = new FormData();
    form.append("evidence", new Blob([evidenceText], { type: "application/json" }), "evidence.json");
    form.append("photo", photo, "photo.jpg");

    return send(`${camera(captureId)}/photos`, {
      method: "POST",
      headers: { [SHOT_HEADER]: shotId, [SHOT_CODE_HEADER]: shotCode, [SIGNATURE_HEADER]: await sign(captureId, text) },
      body: form,
      signal,
    }, cameraPhotoSchema);
  },
  remove: async (captureId, photoId, signal) =>
    send(`${camera(captureId)}/photos/${encodeURIComponent(photoId)}`, { method: "DELETE", signal }, cameraStateSchema),
  cancel: async (captureId, signal) =>
    postJson(`${camera(captureId)}/cancel`, {}, z.object({ status: z.literal("retracted") }), signal),
  confirm: async (captureId, photoIds, signal) =>
    postJson(`${camera(captureId)}/confirm`, { photoIds, signature: await sign(captureId, signingText.confirm(captureId, photoIds)) }, confirmedSchema, signal),
};

const demo = "/api/tool-demo/pixel-trace-capture";

/** What PCIFIC's own demo page needs. */
export type DemoClient = {
  create: (signal: AbortSignal) => Promise<DemoCreated>;
  read: (created: DemoCreated, signal: AbortSignal) => Promise<CaptureView>;
  complete: (created: DemoCreated, signal: AbortSignal) => Promise<CaptureView>;
  check: (photo: Blob, signal: AbortSignal) => Promise<CheckResult>;
};

export type PhotoKeeper = {
  keep: (pending: PendingPhoto) => Promise<void>;
  forget: (key: string) => Promise<void>;
  list: (captureId: string) => Promise<PendingPhoto[]>;
};

export const demoClient: DemoClient = {
  create: (signal) => postJson(demo, {}, demoCreatedSchema, signal),
  read: (created, signal) => send(`${demo}/${created.id}`, { headers: { [VIEWER_HEADER]: created.viewer }, signal }, captureViewSchema),
  complete: (created, signal) => postJson(`${demo}/${created.id}/complete`, {}, captureViewSchema, signal, { [VIEWER_HEADER]: created.viewer }),
  check: (photo, signal) => send("/api/tool-demo/pixel-trace", { method: "POST", headers: { "content-type": photo.type || "image/jpeg" }, body: photo, signal }, checkResultSchema),
};
