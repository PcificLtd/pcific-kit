import type { TransitionConfig } from "svelte/transition";
import { isMotionActive } from "./motionPreference";

/**
 * Exact animation primitives matching the original `motion/react` timings,
 * cubic-bezier curves, and spring physics across PCIFIC Business.
 *
 * Every transition respects `isMotionActive()` (the footer pause toggle, OS
 * `prefers-reduced-motion`, and tab visibility) and collapses cleanly to 0ms
 * when motion is off.
 */

export type SpringConfig = {
  readonly stiffness: number;
  readonly damping: number;
  readonly mass?: number;
};

export type PerceptualSpringConfig = {
  /** Perceptual settle duration in seconds (matches `motion/react` `duration`). */
  readonly duration: number;
  /** Overshoot in [0, 1). 0 is critically damped. */
  readonly bounce: number;
};

export type CubicBezierTuple = readonly [number, number, number, number];

/** Named spring presets taken verbatim from the original `motion/react` components. */
export const SPRINGS = {
  /** ChipBar, DashboardRail, StaffShell active pill, and OnboardingFlow card transitions. */
  chip: { stiffness: 420, damping: 38, mass: 0.9 },
  /** ModalCards tile/frame/icon layout spring. */
  modal: { stiffness: 360, damping: 36, mass: 1 },
  /** Hosted template embed frame default (`MotionConfig` in `templates/frame/host.tsx`). */
  frame: { stiffness: 380, damping: 34, mass: 0.9 },
  /** HoverPreview smooth cursor follower. */
  hoverCursor: { stiffness: 250, damping: 25, mass: 1 },
  /** HoverPreview smooth tilt and parallax offset. */
  hoverTilt: { stiffness: 150, damping: 20, mass: 1 },
} as const satisfies Record<string, SpringConfig>;

/** Named cubic-bezier curves taken verbatim from the original `motion/react` components. */
export const EASING_CURVES = {
  /** ModalCards backdrop/page, OnboardingFlow opener title, template Reveal. */
  outExpo: [0.16, 1, 0.3, 1],
  /** CodeSlots wash in/out and check fade out. */
  outQuint: [0.23, 1, 0.32, 1],
  /** Template StepMark ring and tick stroke draw. */
  outCubicAlt: [0.22, 1, 0.36, 1],
  /** Template ScoreRing count-up, Stage transition, and Accordion body. */
  frameSmooth: [0.2, 0.8, 0.2, 1],
} as const satisfies Record<string, CubicBezierTuple>;

function sampleBezier(a: number, b: number, t: number): number {
  return ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t;
}

function sampleBezierSlope(a: number, b: number, t: number): number {
  return 3 * (1 - 3 * b + 3 * a) * t * t + 2 * (3 * b - 6 * a) * t + 3 * a;
}

/** Exact cubic-bezier easing function matching CSS / `motion/react` `[x1, y1, x2, y2]`. */
export function cubicBezier(curve: CubicBezierTuple): (t: number) => number {
  const [x1, y1, x2, y2] = curve;

  if (x1 === y1 && x2 === y2) return (t) => t;

  return (x: number) => {
    if (x <= 0) return 0;

    if (x >= 1) return 1;

    let guess = x;

    for (let i = 0; i < 6; i += 1) {
      const slope = sampleBezierSlope(x1, x2, guess);

      if (Math.abs(slope) < 1e-6) break;
      const err = sampleBezier(x1, x2, guess) - x;
      guess -= err / slope;
    }

    let lo = 0;
    let hi = 1;

    if (guess < 0 || guess > 1 || Math.abs(sampleBezier(x1, x2, guess) - x) > 1e-4) {
      guess = x;

      for (let i = 0; i < 12; i += 1) {
        const val = sampleBezier(x1, x2, guess);

        if (Math.abs(val - x) < 1e-5) break;

        if (x > val) lo = guess;
        else hi = guess;
        guess = (lo + hi) * 0.5;
      }
    }

    return sampleBezier(y1, y2, guess);
  };
}

export const EASINGS = {
  outExpo: cubicBezier(EASING_CURVES.outExpo),
  outQuint: cubicBezier(EASING_CURVES.outQuint),
  outCubicAlt: cubicBezier(EASING_CURVES.outCubicAlt),
  frameSmooth: cubicBezier(EASING_CURVES.frameSmooth),
} as const;

/**
 * Converts `motion/react` perceptual spring parameters (`duration` in seconds,
 * `bounce` in [0, 1)) into physical `(stiffness, damping, mass)`.
 */
export function perceptualToPhysicalSpring(config: PerceptualSpringConfig): Required<SpringConfig> {
  const duration = Math.max(0.05, config.duration);
  const bounce = Math.max(-0.95, Math.min(0.95, config.bounce));
  const dampingRatio = bounce >= 0 ? Math.max(0.05, 1 - bounce) : 1 / (1 + bounce);
  const omega = (2 * Math.PI) / duration;

  return {
    stiffness: omega * omega,
    damping: 2 * dampingRatio * omega,
    mass: 1,
  };
}

export type SvelteSpringOptions = {
  stiffness: number;
  damping: number;
};

/**
 * Converts continuous-time `motion/react` spring physics into Svelte's
 * `svelte/motion` `Spring` discrete 60Hz `{ stiffness, damping }` options,
 * preserving the exact damping ratio and natural frequency.
 */
export function toSvelteSpringOptions(config: SpringConfig): SvelteSpringOptions {
  const mass = config.mass ?? 1;

  return {
    stiffness: Math.min(1, config.stiffness / mass / 3600),
    damping: Math.min(1, config.damping / mass / 60),
  };
}

/**
 * Analytical closed-form displacement of a unit step (0 -> 1) damped harmonic
 * oscillator at time `tSec` (seconds). Frame-rate independent.
 */
export function evaluateSpringStep(tSec: number, config: SpringConfig): number {
  if (tSec <= 0) return 0;

  const mass = config.mass ?? 1;
  const omega0 = Math.sqrt(config.stiffness / mass);
  const zeta = config.damping / (2 * Math.sqrt(config.stiffness * mass));

  if (zeta < 1 - 1e-4) {
    const omegaD = omega0 * Math.sqrt(1 - zeta * zeta);
    const envelope = Math.exp(-zeta * omega0 * tSec);
    const cos = Math.cos(omegaD * tSec);
    const sin = Math.sin(omegaD * tSec);

    return 1 - envelope * (cos + ((zeta * omega0) / omegaD) * sin);
  }

  if (Math.abs(zeta - 1) <= 1e-4) {
    return 1 - (1 + omega0 * tSec) * Math.exp(-omega0 * tSec);
  }

  const root = Math.sqrt(zeta * zeta - 1);
  const r1 = -omega0 * (zeta - root);
  const r2 = -omega0 * (zeta + root);
  const c1 = r2 / (r2 - r1);
  const c2 = -r1 / (r2 - r1);

  return 1 - (c1 * Math.exp(r1 * tSec) + c2 * Math.exp(r2 * tSec));
}

/**
 * Analytical velocity of a unit step (0 -> 1) spring at time `tSec` (seconds).
 */
function evaluateSpringVelocity(tSec: number, config: SpringConfig): number {
  const dt = 0.0005;
  const a = evaluateSpringStep(Math.max(0, tSec - dt), config);
  const b = evaluateSpringStep(tSec + dt, config);

  return (b - a) / (2 * dt);
}

/**
 * Computes the settling duration (ms) where a spring stays within 0.1% of 1.
 */
export function springSettleMs(config: SpringConfig): number {
  const maxMs = 2400;
  const stepMs = 8;
  let lastOutside = 0;

  for (let ms = 0; ms <= maxMs; ms += stepMs) {
    const val = evaluateSpringStep(ms / 1000, config);
    const vel = evaluateSpringVelocity(ms / 1000, config);

    if (Math.abs(1 - val) > 0.001 || Math.abs(vel) > 0.01) {
      lastOutside = ms;
    }
  }

  return Math.max(120, lastOutside + stepMs);
}

/** True when reduced-motion is requested by the OS (used by embed frames). */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;

  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

/**
 * Checks whether an animation should run. By default honours the full site
 * motion budget (`isMotionActive()`); embed frames pass `systemOnly: true` to
 * match `MotionConfig reducedMotion="user"`.
 */
export function shouldAnimate(systemOnly = false): boolean {
  if (systemOnly) return !prefersReducedMotion();

  return isMotionActive();
}

export type MotionTransitionParams = {
  duration?: number;
  delay?: number;
  easing?: (t: number) => number;
  spring?: SpringConfig;
  x?: number;
  y?: number;
  scale?: number;
  blur?: number;
  opacity?: number;
  /** When true, only OS `prefers-reduced-motion` pauses this transition (for iframe embeds). */
  systemOnly?: boolean;
};

/**
 * General Svelte 5 enter/exit transition supporting exact cubic-bezier curves
 * OR physical spring curves (`stiffness`, `damping`, `mass`), plus `x`, `y`,
 * `scale`, `blur`, and `opacity`. Collapses to 0ms when motion is off.
 */
export function motionFade(
  node: Element,
  params: MotionTransitionParams = {},
): TransitionConfig {
  const {
    duration = 250,
    delay = 0,
    easing = EASINGS.outExpo,
    spring,
    x = 0,
    y = 0,
    scale = 1,
    blur = 0,
    opacity = 0,
    systemOnly = false,
  } = params;

  if (!shouldAnimate(systemOnly)) {
    return { duration: 0, delay: 0 };
  }

  const style = getComputedStyle(node);
  const targetOpacity = Number(style.opacity) || 1;
  const baseTransform = style.transform === "none" ? "" : style.transform;
  const totalDuration = spring ? springSettleMs(spring) : duration;

  return {
    delay,
    duration: totalDuration,
    easing: spring ? (t: number) => t : easing,
    css: (t: number) => {
      const p = spring ? evaluateSpringStep((t * totalDuration) / 1000, spring) : t;
      const u = 1 - p;
      const transforms: string[] = [];

      if (baseTransform) transforms.push(baseTransform);

      if (x !== 0 || y !== 0) transforms.push(`translate3d(${(x * u).toFixed(2)}px, ${(y * u).toFixed(2)}px, 0)`);

      if (scale !== 1) transforms.push(`scale(${(scale + (1 - scale) * p).toFixed(4)})`);

      const currentOpacity = Math.max(0, Math.min(1, opacity + (targetOpacity - opacity) * p));
      const parts = [`opacity: ${currentOpacity.toFixed(4)}`];

      if (transforms.length > 0) parts.push(`transform: ${transforms.join(" ")}`);

      if (blur > 0) parts.push(`filter: blur(${Math.max(0, blur * u).toFixed(2)}px)`);

      return parts.join("; ");
    },
  };
}

export type SlideHeightParams = {
  duration?: number;
  delay?: number;
  easing?: (t: number) => number;
  systemOnly?: boolean;
};

/**
 * Smooth `height: 0 <-> auto` + opacity transition matching `motion`'s
 * `initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }}`.
 */
export function motionSlideHeight(
  node: Element,
  params: SlideHeightParams = {},
): TransitionConfig {
  const {
    duration = 300,
    delay = 0,
    easing = EASINGS.frameSmooth,
    systemOnly = false,
  } = params;

  if (!shouldAnimate(systemOnly)) {
    return { duration: 0, delay: 0 };
  }

  const style = getComputedStyle(node);
  const height = Number.parseFloat(style.height) || 0;
  const paddingTop = Number.parseFloat(style.paddingTop) || 0;
  const paddingBottom = Number.parseFloat(style.paddingBottom) || 0;
  const marginTop = Number.parseFloat(style.marginTop) || 0;
  const marginBottom = Number.parseFloat(style.marginBottom) || 0;
  const opacity = Number(style.opacity) || 1;

  return {
    delay,
    duration,
    easing,
    css: (t: number) =>
      `overflow: hidden; ` +
      `opacity: ${(t * opacity).toFixed(4)}; ` +
      `height: ${(t * height).toFixed(2)}px; ` +
      `padding-top: ${(t * paddingTop).toFixed(2)}px; ` +
      `padding-bottom: ${(t * paddingBottom).toFixed(2)}px; ` +
      `margin-top: ${(t * marginTop).toFixed(2)}px; ` +
      `margin-bottom: ${(t * marginBottom).toFixed(2)}px;`,
  };
}

/**
 * Runs a compositor-accelerated FLIP spring animation on a shared pill element
 * (replaces `motion`'s `layoutId` for `ChipBar`, `DashboardRail`, `StaffShell`,
 * and `Orbit` segmented controls) using exact sampled spring keyframes.
 */
export function animateSharedPill(
  element: HTMLElement,
  fromRect: DOMRect,
  toRect: DOMRect,
  spring: SpringConfig = SPRINGS.chip,
  systemOnly = false,
): Animation | null {
  if (!shouldAnimate(systemOnly) || !(element.animate instanceof Function)) return null;

  const dx = fromRect.left - toRect.left;
  const dy = fromRect.top - toRect.top;
  const sx = toRect.width > 0 ? fromRect.width / toRect.width : 1;
  const sy = toRect.height > 0 ? fromRect.height / toRect.height : 1;

  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(1 - sx) < 0.005 && Math.abs(1 - sy) < 0.005) {
    return null;
  }

  const duration = springSettleMs(spring);
  const steps = Math.max(24, Math.min(60, Math.round(duration / 10)));
  const keyframes: Keyframe[] = [];

  for (let i = 0; i <= steps; i += 1) {
    const tSec = ((i / steps) * duration) / 1000;
    const p = i === steps ? 1 : evaluateSpringStep(tSec, spring);
    const u = 1 - p;
    const tx = dx * u;
    const ty = dy * u;
    const scaleX = sx + (1 - sx) * p;
    const scaleY = sy + (1 - sy) * p;

    keyframes.push({
      transform: `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${scaleX.toFixed(4)}, ${scaleY.toFixed(4)})`,
      transformOrigin: "top left",
    });
  }

  return element.animate(keyframes, {
    duration,
    easing: "linear",
    fill: "none",
  });
}

type StoredPillRect = {
  rect: DOMRect;
  at: number;
};

const pillRects = new Map<string, StoredPillRect>();

const activePillNodes = new Map<string, HTMLElement>();

let pillSnapshotInstalled = false;

function snapshotActivePills(): void {
  const now = performance.now();

  for (const [id, node] of activePillNodes) {
    if (!node.isConnected) continue;
    const rect = node.getBoundingClientRect();

    if (rect.width > 0 && rect.height > 0) {
      pillRects.set(id, { rect, at: now });
    }
  }
}

function ensurePillSnapshotListeners(): void {
  if (pillSnapshotInstalled || typeof window === "undefined") return;
  pillSnapshotInstalled = true;
  // Capture phase runs before Svelte's click/key handlers unmount the old pill.
  window.addEventListener("pointerdown", snapshotActivePills, { capture: true, passive: true });
  window.addEventListener("click", snapshotActivePills, { capture: true, passive: true });
  window.addEventListener("keydown", snapshotActivePills, { capture: true, passive: true });
}

export type SharedPillParams = {
  id: string;
  spring?: SpringConfig;
  systemOnly?: boolean;
};

export type SharedPillAction = {
  update: (next: SharedPillParams) => void;
  destroy: () => void;
};

/**
 * Svelte action reproducing `motion/react`'s `layoutId` shared-element pill
 * slide (`ChipBar`, `DashboardRail`, `StaffShell`, `Orbit`). Handles both
 * destroy-before-mount and mount-before-destroy DOM update orders.
 *
 * Usage: `<span class={css.chip} use:sharedPill={{ id: layoutId }} />`
 */
export function sharedPill(
  node: HTMLElement,
  params: SharedPillParams,
): SharedPillAction {
  ensurePillSnapshotListeners();
  let current = params;
  let activeAnim: Animation | null = null;

  let prevRect: DOMRect | null = null;
  const previous = pillRects.get(current.id);
  const now = performance.now();

  if (previous && now - previous.at < 500) {
    pillRects.delete(current.id);
    prevRect = previous.rect;
  } else {
    const existingNode = activePillNodes.get(current.id);

    if (existingNode && existingNode !== node && existingNode.isConnected) {
      const rect = existingNode.getBoundingClientRect();

      if (rect.width > 0 && rect.height > 0) prevRect = rect;
    }
  }

  activePillNodes.set(current.id, node);

  if (prevRect) {
    const nextRect = node.getBoundingClientRect();
    activeAnim = animateSharedPill(
      node,
      prevRect,
      nextRect,
      current.spring ?? SPRINGS.chip,
      current.systemOnly ?? false,
    );
  }

  return {
    update(next: SharedPillParams) {
      if (next.id !== current.id && activePillNodes.get(current.id) === node) {
        activePillNodes.delete(current.id);
        activePillNodes.set(next.id, node);
      }

      current = next;
    },
    destroy() {
      if (activePillNodes.get(current.id) === node) {
        const rect = node.getBoundingClientRect();

        if (rect.width > 0 && rect.height > 0) {
          pillRects.set(current.id, { rect, at: performance.now() });
        }

        activePillNodes.delete(current.id);
      }

      activeAnim?.cancel();
      activeAnim = null;
    },
  };
}

export type TrackAnimationOptions =
  | { type: "spring"; stiffness: number; damping: number; mass?: number; delay?: number }
  | { type: "perceptual"; duration: number; bounce: number; delay?: number }
  | { type: "tween"; duration: number; easing?: (t: number) => number; delay?: number };

export type MotionTrack = {
  get: () => number;
  jump: (value: number) => void;
  animateTo: (target: number, options: TrackAnimationOptions) => Promise<void>;
  subscribe: (listener: (value: number) => void) => () => void;
  stop: () => void;
};

/**
 * Lightweight frame-rate independent animated number driver (drop-in for
 * `motionValue` + `animate()` in `CodeSlots` and `ScoreRing`). Uses real-time
 * physics and resolves its Promise when the animation completes.
 */
export function createMotionTrack(initial: number): MotionTrack {
  let current = initial;
  let velocity = 0;
  let rafId: number | null = null;
  let delayTimer: ReturnType<typeof setTimeout> | null = null;
  let resolveCurrent: (() => void) | null = null;
  const subscribers = new Set<(value: number) => void>();

  function emit(value: number): void {
    current = value;

    for (const listener of subscribers) listener(value);
  }

  function stop(): void {
    if (delayTimer !== null) {
      clearTimeout(delayTimer);
      delayTimer = null;
    }

    if (rafId !== null && "cancelAnimationFrame" in globalThis) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }

    if (resolveCurrent) {
      const done = resolveCurrent;
      resolveCurrent = null;
      done();
    }
  }

  function jump(value: number): void {
    stop();
    velocity = 0;
    emit(value);
  }

  function animateTo(target: number, options: TrackAnimationOptions): Promise<void> {
    stop();

    return new Promise((resolve) => {
      resolveCurrent = resolve;
      const delayMs = Math.max(0, (options.delay ?? 0) * 1000);

      const finish = () => {
        rafId = null;
        delayTimer = null;
        velocity = 0;
        emit(target);

        if (resolveCurrent) {
          const done = resolveCurrent;
          resolveCurrent = null;
          done();
        }
      };

      const start = () => {
        delayTimer = null;

        if (!("requestAnimationFrame" in globalThis)) {
          finish();

          return;
        }

        if (options.type === "tween") {
          const durationMs = Math.max(0, options.duration * 1000);

          if (durationMs === 0) {
            finish();

            return;
          }

          const from = current;
          const ease = options.easing ?? EASINGS.outQuint;
          const startedAt = performance.now();

          const step = (now: number) => {
            const raw = Math.min(1, (now - startedAt) / durationMs);
            emit(from + (target - from) * ease(raw));

            if (raw >= 1) finish();
            else rafId = requestAnimationFrame(step);
          };

          rafId = requestAnimationFrame(step);

          return;
        }

        const physical =
          options.type === "perceptual"
            ? perceptualToPhysicalSpring({ duration: options.duration, bounce: options.bounce })
            : { stiffness: options.stiffness, damping: options.damping, mass: options.mass ?? 1 };

        let lastTime = performance.now();

        const step = (now: number) => {
          // Sub-step physics at <= 4ms for unconditional numerical stability at any refresh rate.
          const frameDt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
          lastTime = now;
          const subSteps = Math.max(1, Math.ceil(frameDt / 0.004));
          const dt = frameDt / subSteps;

          for (let s = 0; s < subSteps; s += 1) {
            const force = -physical.stiffness * (current - target) - physical.damping * velocity;
            const accel = force / physical.mass;
            velocity += accel * dt;
            current += velocity * dt;
          }

          emit(current);

          if (Math.abs(target - current) < 0.0005 && Math.abs(velocity) < 0.005) {
            finish();
          } else {
            rafId = requestAnimationFrame(step);
          }
        };

        rafId = requestAnimationFrame(step);
      };

      if (delayMs > 0) {
        delayTimer = setTimeout(start, delayMs);
      } else {
        start();
      }
    });
  }

  function subscribe(listener: (value: number) => void): () => void {
    subscribers.add(listener);

    return () => {
      subscribers.delete(listener);
    };
  }

  return {
    get: () => current,
    jump,
    animateTo,
    subscribe,
    stop,
  };
}
