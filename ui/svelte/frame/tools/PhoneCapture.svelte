<script lang="ts">
  import { untrack } from "svelte";
  import { BadgeCheck, Camera, CheckCircle2, Smartphone } from "@lucide/svelte";
  import * as z from "zod/mini";
  import { SPRINGS, motionFade } from "../../lib/motion";
  import QrCode from "../../lib/QrCode.svelte";
  import { demoClient, failureText } from "../../../shared/lib/pixelTraceClient";
  import { captureViewSchema, type CaptureView } from "../../../shared/lib/pixelTraceContract";
  import { asRefusal, isAbort, pause, Refusal, type Api } from "../../../shared/frame/api";
  import { getFrame } from "../frameContext.svelte";
  import { RECORDED_PIXEL_TRACE_CODE, WATCH_PHOTOS } from "../../../shared/frame/recorded";
  import { Actions, Button, Photos, ProblemNote, Steps, type Photo, type StepItem } from "../ui/index";
  import type { Captured, Jump } from "./pixelTraceTypes";
  import css from "../../../shared/frame/tools/tools.module.css";

  const liveStartSchema = z.object({
    id: z.string(),
    code: z.string(),
    cameraUrl: z.string(),
    expiresAt: z.nullable(z.string()),
  });

  type Session = {
    id: string;
    code: string;
    cameraUrl: string;
    expiresAt: string | null;
    viewer: string | null;
  };

  type View =
    | { step: "start" }
    | { step: "waiting"; session: Session; photos: Photo[]; opened: boolean; ready: boolean }
    | { step: "attaching"; session: Session; photos: Photo[] }
    | { step: "done"; code: string; photos: Photo[] }
    | { step: "ended"; problem: Refusal };

  let {
    reference,
    onCaptured,
    jump,
    report = true,
  }: {
    reference: string;
    onCaptured: (captured: Captured) => void;
    jump: Jump | null;
    report?: boolean;
  } = $props();

  const frame = getFrame();

  let view = $state<View>({ step: "start" });
  let busy = $state(false);
  let run: AbortController | null = null;

  /** Each photo as the data address the shop's form keeps. */
  async function asDataAddresses(sources: string[], signal: AbortSignal): Promise<string[]> {
    return Promise.all(
      sources.map(async (source) => {
        const url = new URL(source, location.origin);
        const storage = url.protocol === "https:" && url.hostname.endsWith(".r2.cloudflarestorage.com");

        if (url.origin !== location.origin && !storage) {
          throw new Refusal(
            "A photo's address is not on PCIFIC's storage.",
            "Start a new camera session.",
            "PHOTO_ADDRESS",
            0,
          );
        }

        let response: Response;

        try {
          response = await fetch(url, { signal, credentials: "omit" });
        } catch (failure) {
          if (failure instanceof Error && isAbort(failure)) throw failure;

          throw new Refusal(
            "A photo could not be downloaded.",
            "Try attaching the photos again.",
            "PHOTO_DOWNLOAD",
            0,
          );
        }

        if (!response.ok) {
          throw new Refusal(
            "A photo could not be downloaded.",
            "Try attaching the photos again.",
            "PHOTO_DOWNLOAD",
            response.status,
          );
        }

        const blob = await response.blob();

        return new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () =>
            reject(new Refusal("A photo could not be read.", "Try attaching the photos again.", "PHOTO_READ", 0));
          reader.readAsDataURL(blob);
        });
      }),
    );
  }

  function previews(captureView: CaptureView): Photo[] {
    return captureView.photos.map((photo, index) => ({
      id: photo.id,
      src: photo.files.preview ?? "",
      alt: `Camera photo ${index + 1}`,
    }));
  }

  async function startSession(api: Api | null, ref: string, signal: AbortSignal): Promise<Session> {
    if (api) {
      const started = await api.json(
        "POST",
        "pixel-trace/captures",
        liveStartSchema,
        { listingId: ref || `listing-${Date.now()}` },
        signal,
      );

      return { ...started, viewer: null };
    }

    try {
      const created = await demoClient.create(signal);

      return {
        id: created.id,
        code: created.code,
        cameraUrl: created.cameraUrl,
        expiresAt: created.expiresAt,
        viewer: created.viewer,
      };
    } catch (failure) {
      if (failure instanceof Error && isAbort(failure)) throw failure;

      throw new Refusal(
        failureText(
          failure instanceof Error ? failure : new Error(),
          "The PixelTrace camera session could not start.",
        ),
        "Try again in a moment.",
        "PIXEL_TRACE_START",
        0,
      );
    }
  }

  async function readSession(api: Api | null, session: Session, signal: AbortSignal): Promise<CaptureView> {
    if (api) return api.json("GET", `pixel-trace/captures/${session.id}`, captureViewSchema, undefined, signal);

    return demoClient.read(
      {
        id: session.id,
        code: session.code,
        cameraUrl: session.cameraUrl,
        viewer: session.viewer ?? "",
        expiresAt: session.expiresAt ?? "",
      },
      signal,
    );
  }

  $effect(() => {
    return () => {
      run?.abort();
    };
  });

  $effect(() => {
    if (!report) return;
    const label = {
      start: "Ready to take photos",
      waiting: view.step === "waiting" && view.ready ? "Photos confirmed" : "Waiting for the phone",
      attaching: "Attaching photos",
      done: "Photos attached",
      ended: "Camera session ended",
    }[view.step];
    frame.state(
      view.step === "waiting" && view.ready ? "ready" : view.step,
      label,
      view.step === "waiting" ? view.session.cameraUrl : undefined,
    );
  });

  async function follow(session: Session, signal: AbortSignal) {
    for (;;) {
      const current = await readSession(frame.api, session, signal);

      if (current.status === "retracted") {
        view = {
          step: "ended",
          problem: new Refusal(
            "This camera session was cancelled.",
            "Start a new camera session to take the photos.",
            "RETRACTED",
            0,
          ),
        };

        return;
      }

      if (
        session.expiresAt &&
        new Date(session.expiresAt).getTime() <= Date.now() &&
        current.status === "capturing"
      ) {
        view = {
          step: "ended",
          problem: new Refusal(
            "This camera session has expired.",
            "Start a new camera session and take the photos again.",
            "EXPIRED",
            0,
          ),
        };

        return;
      }

      const ready = current.status === "ready" || current.status === "completed";
      view = { step: "waiting", session, photos: previews(current), opened: current.camera.opened, ready };

      if (ready) return;
      await pause(1500, signal);
    }
  }

  async function start() {
    run?.abort();
    const controller = new AbortController();
    run = controller;
    busy = true;

    try {
      const session = await startSession(frame.api, reference, controller.signal);
      view = { step: "waiting", session, photos: [], opened: false, ready: false };
      await follow(session, controller.signal);
    } catch (failure) {
      if (failure instanceof Error && isAbort(failure)) return;
      view = {
        step: "ended",
        problem: asRefusal(
          failure instanceof Error ? failure : new Error(),
          "The PixelTrace camera session could not start.",
        ),
      };
    } finally {
      busy = false;
    }
  }

  async function cancel() {
    if (view.step !== "waiting") return;
    run?.abort();

    if (frame.api) {
      await frame.api
        .json("POST", `pixel-trace/captures/${view.session.id}/retract`, z.looseObject({}), {})
        .catch(() => undefined);
    }

    view = {
      step: "ended",
      problem: new Refusal(
        "You cancelled the camera session.",
        "Start a new one whenever you are ready.",
        "CANCELLED",
        0,
      ),
    };
  }

  async function attach() {
    if (view.step !== "waiting") return;
    const { session } = view;
    const controller = new AbortController();
    run = controller;
    const currentPhotos = view.photos;
    view = { step: "attaching", session, photos: currentPhotos };

    // The studio's recorded session has its photos here already.
    if (session.id === "recorded") {
      const recorded = currentPhotos.length ? currentPhotos : WATCH_PHOTOS;

      try {
        const photos = await asDataAddresses(
          recorded.map((photo) => photo.src),
          controller.signal,
        );
        onCaptured({ photos, code: RECORDED_PIXEL_TRACE_CODE, previews: recorded });
        view = { step: "done", code: RECORDED_PIXEL_TRACE_CODE, photos: recorded };
      } catch (failure) {
        if (!(failure instanceof Error && isAbort(failure))) {
          view = {
            step: "ended",
            problem: asRefusal(
              failure instanceof Error ? failure : new Error(),
              "The photos could not be attached.",
            ),
          };
        }
      }

      return;
    }

    try {
      let current = await readSession(frame.api, session, controller.signal);

      // Publishing gives the code its certificate, so buyers can check it.
      if (frame.api && current.status === "ready") {
        current = await frame.api.json(
          "POST",
          `pixel-trace/captures/${session.id}/complete`,
          captureViewSchema,
          {},
          controller.signal,
        );
      }

      const files: string[] = [];

      for (const photo of current.photos) {
        if (photo.files.photo) files.push(photo.files.photo);
      }

      const photos = await asDataAddresses(files, controller.signal);
      onCaptured({ photos, code: current.code, previews: previews(current) });
      view = { step: "done", code: current.code, photos: previews(current) };
    } catch (failure) {
      if (failure instanceof Error && isAbort(failure)) return;
      view = {
        step: "ended",
        problem: asRefusal(
          failure instanceof Error ? failure : new Error(),
          "The photos could not be attached.",
        ),
      };
    }
  }

  // The studio jumps straight to a step with the recorded photos.
  $effect(() => {
    const currentJump = jump;

    if (!currentJump) return;

    untrack(() => {
      const name = currentJump.name;
      run?.abort();
      const session: Session = {
        id: "recorded",
        code: RECORDED_PIXEL_TRACE_CODE,
        cameraUrl: `${location.origin}/pixel-trace/capture`,
        expiresAt: null,
        viewer: null,
      };

      if (name === "start") view = { step: "start" };
      else if (name === "waiting") view = { step: "waiting", session, photos: [], opened: true, ready: false };
      else if (name === "photos") {
        view = { step: "waiting", session, photos: WATCH_PHOTOS.slice(0, 2), opened: true, ready: false };
      } else if (name.startsWith("phone-")) {
        // The studio's phone took another photo, or the seller confirmed them all.
        const confirmed = name.startsWith("phone-confirmed-");
        const count = Number(name.slice(confirmed ? "phone-confirmed-".length : "phone-".length)) || 0;
        view = {
          step: "waiting",
          session,
          photos: Array.from({ length: count }, (_, index) => ({
            ...WATCH_PHOTOS[index % WATCH_PHOTOS.length],
            id: `phone-${index}`,
          })),
          opened: true,
          ready: confirmed,
        };
      } else if (name === "ready") {
        view = { step: "waiting", session, photos: WATCH_PHOTOS, opened: true, ready: true };
      } else if (name === "done") {
        view = { step: "done", code: RECORDED_PIXEL_TRACE_CODE, photos: WATCH_PHOTOS };
      } else if (name === "expired") {
        view = {
          step: "ended",
          problem: new Refusal(
            "This camera session has expired.",
            "Start a new camera session and take the photos again.",
            "EXPIRED",
            0,
          ),
        };
      } else if (name === "start-session") void start();
      else if (name === "attach") void attach();
    });
  });

  let steps = $derived<StepItem[]>(
    view.step === "waiting" || view.step === "attaching"
      ? [
          {
            id: "scan",
            label: "Scan the code with your phone",
            status: view.step === "waiting" && !view.opened ? "active" : "done",
          },
          {
            id: "take",
            label: "Take the photos in the PixelTrace camera",
            detail: view.photos.length ? `${view.photos.length} received` : undefined,
            status:
              view.step === "waiting" && view.opened && !view.ready
                ? "active"
                : view.step === "waiting" && !view.opened
                  ? "waiting"
                  : "done",
          },
          {
            id: "confirm",
            label: "Confirm them on the phone",
            status: view.step === "waiting" && view.ready ? "done" : "waiting",
          },
        ]
      : [],
  );
</script>

{#if view.step === "start"}
  <Actions>
    <Button pending={busy} onclick={() => void start()}>
      {#snippet icon()}
        <Camera size={18} aria-hidden="true" />
      {/snippet}
      Take photos on your phone
    </Button>
  </Actions>
{:else if view.step === "ended"}
  <ProblemNote
    problem={{ message: view.problem.message, tryThis: view.problem.tryThis }}
    onRetry={() => void start()}
    retryLabel="Start a new camera session"
  />
{:else if view.step === "done"}
  <div
    class={css.captured}
    in:motionFade={{ spring: SPRINGS.frame, y: 6, opacity: 0, systemOnly: true }}
  >
    <Photos photos={view.photos} label="Attached photos" />
    <p class={css.saved} role="status">
      <BadgeCheck size={18} aria-hidden="true" /> {view.photos.length} PixelTrace photos attached. Code {view.code}
    </p>
  </div>
{:else}
  <div class={css.phoneCapture}>
    <div class={css.qr}>
      <QrCode
        value={view.session.cameraUrl}
        alt="Scan to open the PixelTrace camera on your phone"
        size={156}
        margin={0}
      />
      <p class={css.qrCaption}>Scan with your phone's camera</p>
      <a class={css.qrLink} href={view.session.cameraUrl} target="_blank" rel="noreferrer">
        <Smartphone size={15} aria-hidden="true" /> Open on this phone
      </a>
    </div>
    <div class={css.phoneProgress}>
      <Steps {steps} label="Camera session progress" />
      <Photos photos={view.photos} label="Photos received" />
      <Actions>
        {#if view.step === "waiting" && view.ready}
          <Button onclick={() => void attach()}>
            {#snippet icon()}
              <CheckCircle2 size={18} aria-hidden="true" />
            {/snippet}
            Use these photos
          </Button>
        {:else if view.step === "attaching"}
          <Button pending>Attaching photos</Button>
        {/if}
        <Button variant="ghost" onclick={() => void cancel()}>Cancel</Button>
      </Actions>
    </div>
  </div>
{/if}
