/**
 * The signs of a live photo the camera page sends with each shot (see
 * the PCIFIC API server, which reads them): how the shutter
 * was pressed, the phone's motion around the press, small greyscale copies
 * of the live camera picture from the second before, and when the camera's
 * frames arrived. Nothing here identifies the seller.
 */

/** The small copies of the live picture are this many pixels square (backend FRAME_SIZE). */
export const FRAME_SIZE = 64;

/** Copies of the live picture kept, newest last. */
const FRAMES_KEPT = 8;

/** Motion readings kept: the last three seconds. */
const MOTION_WINDOW_MS = 3000;

export type Tap = { trusted: boolean; pointerType: string; width: number; height: number };

export type Frame = { t: number; grey: string };

export type CameraFacts = { label: string };

export type ShotSignals = { tap: Tap | null; frames: Frame[]; frameTimes: number[]; camera: CameraFacts | null; shotAt: number };

export type MotionPermission = "granted" | "denied" | "unavailable";

export type Evidence = ShotSignals & {
  motion: { permission: MotionPermission; samples: [number, number, number, number][] };
  device: { touchPoints: number; coarsePointer: boolean; screen: [number, number, number]; motion?: MotionPermission };
};

/** What the browser says about its screen. A computer has no touch points and a fine pointer. */
export function deviceFacts(): Evidence["device"] {
  return {
    touchPoints: navigator.maxTouchPoints ?? 0,
    coarsePointer: window.matchMedia?.("(pointer: coarse)").matches ?? false,
    screen: [window.screen.width, window.screen.height, window.devicePixelRatio],
  };
}

/** True when this browser looks like a phone or tablet: touch screen and a finger-sized pointer. */
export function looksLikeAPhone(): boolean {
  const facts = deviceFacts();

  return facts.touchPoints > 0 && facts.coarsePointer;
}

/** iPhone's Safari, which asks the seller before a page may read motion. */
type AskingForMotion = { requestPermission: () => Promise<"granted" | "denied"> };

/** Only iPhone's Safari has requestPermission; the lib types leave it out. */
function asksForMotion(motion: typeof DeviceMotionEvent): motion is typeof DeviceMotionEvent & AskingForMotion {
  return "requestPermission" in motion && motion.requestPermission instanceof Function;
}

/**
 * The phone's rotation speed, read all the time the camera page is open. On
 * iPhone the page must ask first, from a tap, so start() is called from the
 * tap that opens the camera.
 */
export class MotionRecorder {
  permission: MotionPermission = "unavailable";

  private samples: [number, number, number, number][] = [];

  private readonly listen = (event: DeviceMotionEvent) => {
    const rate = event.rotationRate;

    if (!rate || rate.alpha === null || rate.beta === null || rate.gamma === null) return;
    this.permission = "granted";
    const now = performance.now();
    this.samples.push([now, rate.alpha, rate.beta, rate.gamma]);

    while (this.samples.length && now - this.samples[0][0] > MOTION_WINDOW_MS) this.samples.shift();
  };

  async start(): Promise<MotionPermission> {
    if (typeof DeviceMotionEvent === "undefined") return this.permission;

    if (asksForMotion(DeviceMotionEvent)) {
      try {
        if ((await DeviceMotionEvent.requestPermission()) !== "granted") {
          this.permission = "denied";

          return this.permission;
        }
      } catch {
        this.permission = "denied";

        return this.permission;
      }
    }

    window.addEventListener("devicemotion", this.listen);

    return this.permission;
  }

  stop() {
    window.removeEventListener("devicemotion", this.listen);
  }

  read(): Evidence["motion"] {
    return { permission: this.permission, samples: [...this.samples] };
  }
}

/** The live picture's middle square at FRAME_SIZE, greyscale, as base64. */
export function greyFrame(video: HTMLVideoElement, canvas: HTMLCanvasElement): string | null {
  const width = video.videoWidth;
  const height = video.videoHeight;

  if (!width || !height) return null;
  canvas.width = FRAME_SIZE;
  canvas.height = FRAME_SIZE;
  const context = canvas.getContext("2d", { willReadFrequently: true });

  if (!context) return null;
  const side = Math.min(width, height);
  context.drawImage(video, (width - side) / 2, (height - side) / 2, side, side, 0, 0, FRAME_SIZE, FRAME_SIZE);
  const { data } = context.getImageData(0, 0, FRAME_SIZE, FRAME_SIZE);
  let text = "";

  for (let i = 0; i < data.length; i += 4) {
    text += String.fromCharCode(Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]));
  }

  return btoa(text);
}

/** Keeps the latest small copies of the live picture, and when frames arrived. */
export class FrameRecorder {
  private frames: Frame[] = [];

  private frameTimes: number[] = [];

  /** The camera the live picture comes from, as the browser names it. */
  camera: CameraFacts | null = null;

  addFrame(grey: string) {
    this.frames.push({ t: performance.now(), grey });

    if (this.frames.length > FRAMES_KEPT) this.frames.shift();
  }

  addFrameTime(time: number) {
    this.frameTimes.push(time);

    if (this.frameTimes.length > 60) this.frameTimes.shift();
  }

  clear() {
    this.frames = [];
    this.frameTimes = [];
  }

  read(tap: Tap | null): ShotSignals {
    return { tap, frames: [...this.frames], frameTimes: [...this.frameTimes], camera: this.camera, shotAt: performance.now() };
  }
}
