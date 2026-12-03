/**
 * PixelTrace in a shop's form: starts a camera session, shows a QR code the
 * seller scans, shows each photo as the phone sends it, and puts the photos
 * and their PixelTrace code into the shop's fields once the seller confirms.
 *
 * With a live session it uses the shop's own PixelTrace (POST
 * /api/v1/pixel-trace/captures). Without one it uses PCIFIC's demo camera
 * service, so a real phone still works while a shop tries it.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { BadgeCheck, Camera, CheckCircle2, Smartphone } from "lucide-react";
import { motion } from "motion/react";
import { z } from "zod";
import { QrCode } from "../../lib/QrCode";
import { demoClient, failureText } from "../../../shared/lib/pixelTraceClient";
import { captureViewSchema, type CaptureView } from "../../../shared/lib/pixelTraceContract";
import { FormProblem, useFrame, useSimulation } from "../host";
import { asRefusal, isAbort, pause, Refusal, type Api } from "../../../shared/frame/api";
import { RECORDED_PIXEL_TRACE_CODE, WATCH_PHOTOS } from "../../../shared/frame/recorded";
import { Actions, Button, Lead, Photos, ProblemNote, Stage, Steps, type Photo } from "../ui";
import css from "../../../shared/frame/tools/tools.module.css";

const liveStartSchema = z.object({ id: z.string(), code: z.string(), cameraUrl: z.string(), expiresAt: z.string().nullable() });

export type Jump = { name: string; nonce: number };

export type Captured = { photos: string[]; code: string; previews: Photo[] };

type Session = { id: string; code: string; cameraUrl: string; expiresAt: string | null; viewer: string | null };

type View =
  | { step: "start" }
  | { step: "waiting"; session: Session; photos: Photo[]; opened: boolean; ready: boolean }
  | { step: "attaching"; session: Session; photos: Photo[] }
  | { step: "done"; code: string; photos: Photo[] }
  | { step: "ended"; problem: Refusal };

/** Each photo as the data address the shop's form keeps. */
async function asDataAddresses(sources: string[], signal: AbortSignal): Promise<string[]> {
  return Promise.all(sources.map(async (source) => {
    const url = new URL(source, location.origin);
    const storage = url.protocol === "https:" && url.hostname.endsWith(".r2.cloudflarestorage.com");

    if (url.origin !== location.origin && !storage) throw new Refusal("A photo's address is not on PCIFIC's storage.", "Start a new camera session.", "PHOTO_ADDRESS", 0);
    let response: Response;

    try {
      response = await fetch(url, { signal, credentials: "omit" });
    } catch (failure) {
      if (failure instanceof Error && isAbort(failure)) throw failure;

      throw new Refusal("A photo could not be downloaded.", "Try attaching the photos again.", "PHOTO_DOWNLOAD", 0);
    }

    if (!response.ok) throw new Refusal("A photo could not be downloaded.", "Try attaching the photos again.", "PHOTO_DOWNLOAD", response.status);
    const blob = await response.blob();

    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Refusal("A photo could not be read.", "Try attaching the photos again.", "PHOTO_READ", 0));
      reader.readAsDataURL(blob);
    });
  }));
}

function previews(view: CaptureView): Photo[] {
  return view.photos.map((photo, index) => ({ id: photo.id, src: photo.files.preview ?? "", alt: `Camera photo ${index + 1}` }));
}

async function startSession(api: Api | null, reference: string, signal: AbortSignal): Promise<Session> {
  if (api) {
    const started = await api.json("POST", "pixel-trace/captures", liveStartSchema, { listingId: reference || `listing-${Date.now()}` }, signal);

    return { ...started, viewer: null };
  }

  try {
    const created = await demoClient.create(signal);

    return { id: created.id, code: created.code, cameraUrl: created.cameraUrl, expiresAt: created.expiresAt, viewer: created.viewer };
  } catch (failure) {
    if (failure instanceof Error && isAbort(failure)) throw failure;

    throw new Refusal(failureText(failure instanceof Error ? failure : new Error(), "The PixelTrace camera session could not start."), "Try again in a moment.", "PIXEL_TRACE_START", 0);
  }
}

async function readSession(api: Api | null, session: Session, signal: AbortSignal): Promise<CaptureView> {
  if (api) return api.json("GET", `pixel-trace/captures/${session.id}`, captureViewSchema, undefined, signal);

  return demoClient.read({ id: session.id, code: session.code, cameraUrl: session.cameraUrl, viewer: session.viewer ?? "", expiresAt: session.expiresAt ?? "" }, signal);
}

type PhoneCaptureProps = {
  reference: string;
  /** Called with the photos once the seller confirms and they are downloaded. */
  onCaptured: (captured: Captured) => void;
  /** The studio's simulation: a step to jump to or a part to play. A new nonce runs it again. */
  jump: Jump | null;
  /** Off inside Orbit, whose own steps are the ones the page follows. */
  report?: boolean;
};

/**
 * The phone part of PixelTrace, on its own so Orbit can use it to take a
 * listing's photos too.
 */
export function PhoneCapture({ reference, onCaptured, jump, report = true }: PhoneCaptureProps) {
  const frame = useFrame();
  const [view, setView] = useState<View>({ step: "start" });
  const [busy, setBusy] = useState(false);
  const run = useRef<AbortController | null>(null);

  useEffect(() => () => run.current?.abort(), []);

  useEffect(() => {
    if (!report) return;
    const label = { start: "Ready to take photos", waiting: view.step === "waiting" && view.ready ? "Photos confirmed" : "Waiting for the phone", attaching: "Attaching photos", done: "Photos attached", ended: "Camera session ended" }[view.step];
    frame.state(view.step === "waiting" && view.ready ? "ready" : view.step, label, view.step === "waiting" ? view.session.cameraUrl : undefined);
  }, [view, frame, report]);

  const follow = useCallback(async (session: Session, signal: AbortSignal) => {
    for (;;) {
      const current = await readSession(frame.api, session, signal);

      if (current.status === "retracted") {
        setView({ step: "ended", problem: new Refusal("This camera session was cancelled.", "Start a new camera session to take the photos.", "RETRACTED", 0) });

        return;
      }

      if (session.expiresAt && new Date(session.expiresAt).getTime() <= Date.now() && current.status === "capturing") {
        setView({ step: "ended", problem: new Refusal("This camera session has expired.", "Start a new camera session and take the photos again.", "EXPIRED", 0) });

        return;
      }

      const ready = current.status === "ready" || current.status === "completed";
      setView({ step: "waiting", session, photos: previews(current), opened: current.camera.opened, ready });

      if (ready) return;
      await pause(1500, signal);
    }
  }, [frame.api]);

  const start = useCallback(async () => {
    run.current?.abort();
    const controller = new AbortController();
    run.current = controller;
    setBusy(true);

    try {
      const session = await startSession(frame.api, reference, controller.signal);
      setView({ step: "waiting", session, photos: [], opened: false, ready: false });
      await follow(session, controller.signal);
    } catch (failure) {
      if (failure instanceof Error && isAbort(failure)) return;
      setView({ step: "ended", problem: asRefusal(failure instanceof Error ? failure : new Error(), "The PixelTrace camera session could not start.") });
    } finally {
      setBusy(false);
    }
  }, [frame.api, reference, follow]);

  const cancel = useCallback(async () => {
    if (view.step !== "waiting") return;
    run.current?.abort();

    if (frame.api) await frame.api.json("POST", `pixel-trace/captures/${view.session.id}/retract`, z.object({}).loose(), {}).catch(() => undefined);
    setView({ step: "ended", problem: new Refusal("You cancelled the camera session.", "Start a new one whenever you are ready.", "CANCELLED", 0) });
  }, [view, frame.api]);

  const attach = useCallback(async () => {
    if (view.step !== "waiting") return;
    const { session } = view;
    const controller = new AbortController();
    run.current = controller;
    setView({ step: "attaching", session, photos: view.photos });

    // The studio's recorded session has its photos here already.
    if (session.id === "recorded") {
      const recorded = view.photos.length ? view.photos : WATCH_PHOTOS;

      try {
        const photos = await asDataAddresses(recorded.map((photo) => photo.src), controller.signal);
        onCaptured({ photos, code: RECORDED_PIXEL_TRACE_CODE, previews: recorded });
        setView({ step: "done", code: RECORDED_PIXEL_TRACE_CODE, photos: recorded });
      } catch (failure) {
        if (!(failure instanceof Error && isAbort(failure))) setView({ step: "ended", problem: asRefusal(failure instanceof Error ? failure : new Error(), "The photos could not be attached.") });
      }

      return;
    }

    try {
      let current = await readSession(frame.api, session, controller.signal);

      // Publishing gives the code its certificate, so buyers can check it.
      if (frame.api && current.status === "ready") current = await frame.api.json("POST", `pixel-trace/captures/${session.id}/complete`, captureViewSchema, {}, controller.signal);
      const files = current.photos.map((photo) => photo.files.photo).filter((file): file is string => Boolean(file));
      const photos = await asDataAddresses(files, controller.signal);
      onCaptured({ photos, code: current.code, previews: previews(current) });
      setView({ step: "done", code: current.code, photos: previews(current) });
    } catch (failure) {
      if (failure instanceof Error && isAbort(failure)) return;
      setView({ step: "ended", problem: asRefusal(failure instanceof Error ? failure : new Error(), "The photos could not be attached.") });
    }
  }, [view, frame.api, onCaptured]);

  // The studio jumps straight to a step with the recorded photos.
  const latest = useRef({ start, attach });
  latest.current = { start, attach };

  useEffect(() => {
    if (!jump) return;
    const { start, attach } = latest.current;
    const name = jump.name;
    run.current?.abort();
    const session: Session = { id: "recorded", code: RECORDED_PIXEL_TRACE_CODE, cameraUrl: `${location.origin}/pixel-trace/capture`, expiresAt: null, viewer: null };

    if (name === "start") setView({ step: "start" });
    else if (name === "waiting") setView({ step: "waiting", session, photos: [], opened: true, ready: false });
    else if (name === "photos") setView({ step: "waiting", session, photos: WATCH_PHOTOS.slice(0, 2), opened: true, ready: false });
    else if (name.startsWith("phone-")) {
      // The studio's phone took another photo, or the seller confirmed them all.
      const confirmed = name.startsWith("phone-confirmed-");
      const count = Number(name.slice(confirmed ? "phone-confirmed-".length : "phone-".length)) || 0;
      setView({ step: "waiting", session, photos: Array.from({ length: count }, (_, index) => ({ ...WATCH_PHOTOS[index % WATCH_PHOTOS.length], id: `phone-${index}` })), opened: true, ready: confirmed });
    }
    else if (name === "ready") setView({ step: "waiting", session, photos: WATCH_PHOTOS, opened: true, ready: true });
    else if (name === "done") setView({ step: "done", code: RECORDED_PIXEL_TRACE_CODE, photos: WATCH_PHOTOS });
    else if (name === "expired") setView({ step: "ended", problem: new Refusal("This camera session has expired.", "Start a new camera session and take the photos again.", "EXPIRED", 0) });
    else if (name === "start-session") void start();
    else if (name === "attach") void attach();
  }, [jump]);

  if (view.step === "start") {
    return (
      <Actions>
        <Button icon={<Camera size={18} aria-hidden="true" />} pending={busy} onClick={() => void start()}>Take photos on your phone</Button>
      </Actions>
    );
  }

  if (view.step === "ended") {
    return <ProblemNote problem={{ message: view.problem.message, tryThis: view.problem.tryThis }} onRetry={() => void start()} retryLabel="Start a new camera session" />;
  }

  if (view.step === "done") {
    return (
      <motion.div className={css.captured} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
        <Photos photos={view.photos} label="Attached photos" />
        <p className={css.saved} role="status"><BadgeCheck size={18} aria-hidden="true" /> {view.photos.length} PixelTrace photos attached. Code {view.code}</p>
      </motion.div>
    );
  }

  const steps = [
    { id: "scan", label: "Scan the code with your phone", status: view.step === "waiting" && !view.opened ? "active" : "done" },
    { id: "take", label: "Take the photos in the PixelTrace camera", detail: view.photos.length ? `${view.photos.length} received` : undefined, status: view.step === "waiting" && view.opened && !view.ready ? "active" : view.step === "waiting" && !view.opened ? "waiting" : "done" },
    { id: "confirm", label: "Confirm them on the phone", status: view.step === "waiting" && view.ready ? "done" : "waiting" },
  ] as const;

  return (
    <div className={css.phoneCapture}>
      <div className={css.qr}>
        <QrCode value={view.session.cameraUrl} alt="Scan to open the PixelTrace camera on your phone" size={156} margin={0} />
        <p className={css.qrCaption}>Scan with your phone&apos;s camera</p>
        <a className={css.qrLink} href={view.session.cameraUrl} target="_blank" rel="noreferrer">
          <Smartphone size={15} aria-hidden="true" /> Open on this phone
        </a>
      </div>
      <div className={css.phoneProgress}>
        <Steps steps={steps.map((step) => ({ ...step }))} label="Camera session progress" />
        <Photos photos={view.photos} label="Photos received" />
        <Actions>
          {view.step === "waiting" && view.ready ? (
            <Button icon={<CheckCircle2 size={18} aria-hidden="true" />} onClick={() => void attach()}>Use these photos</Button>
          ) : view.step === "attaching" ? (
            <Button pending>Attaching photos</Button>
          ) : null}
          <Button variant="ghost" onClick={() => void cancel()}>Cancel</Button>
        </Actions>
      </div>
    </div>
  );
}

const STATES = [
  { id: "start", label: "Ready to take photos" },
  { id: "waiting", label: "Waiting for the phone" },
  { id: "photos", label: "Photos arriving" },
  { id: "ready", label: "Seller confirmed" },
  { id: "done", label: "Photos attached" },
  { id: "expired", label: "Session expired" },
];

const ACTS = [
  { id: "start-session", label: "Start a camera session" },
  { id: "attach", label: "Use the photos" },
];

export function PixelTrace() {
  const frame = useFrame();
  const [reference, setReference] = useState("");
  const [jump, setJump] = useState<Jump | null>(null);
  const [problem, setProblem] = useState<Refusal | null>(null);
  const counter = useRef(0);

  useEffect(() => {
    frame.read().then((values) => setReference(values.reference ?? ""), (failure) => {
      if (failure instanceof FormProblem) setProblem(new Refusal(failure.message, "", "FORM", 0));
    });
  }, [frame]);

  const captured = useCallback((result: Captured) => {
    frame.fill({ photos: result.photos, pixelTraceCode: result.code }).catch((failure) => {
      setProblem(failure instanceof FormProblem ? new Refusal(failure.message, "", "FORM", 0) : asRefusal(failure instanceof Error ? failure : new Error(), "The photos could not be added to the form."));
    });
  }, [frame]);

  useSimulation(STATES, ACTS, (action) => {
    counter.current += 1;
    const [, name] = action.split(":");
    const nonce = counter.current;

    if (action === "play") setJump({ name: "start-session", nonce });
    else if (action === "reset") setJump({ name: "start", nonce });
    else if (name) setJump({ name, nonce });
  });

  return (
    <Stage id="pixel-trace">
      <Lead>Take the photos live on your phone. PixelTrace fingerprints each one, so a copied photo can be spotted later. No gallery uploads.</Lead>
      {problem ? <ProblemNote problem={{ message: problem.message, tryThis: problem.tryThis }} /> : null}
      <PhoneCapture reference={reference} onCaptured={captured} jump={jump} />
    </Stage>
  );
}
