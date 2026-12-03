/**
 * Global motion budget.
 *
 * Animations run only when all three hold:
 *   - the user has not asked for them to be paused (footer control, persisted),
 *   - the OS is not set to prefers-reduced-motion: reduce,
 *   - the tab is currently visible.
 *
 * The effective state is mirrored onto <html data-motion="on|off"> so CSS can
 * park keyframes without every component subscribing, and JS render loops
 * (shimmer, rotating text) read the same store.
 */

export type MotionPreference = "auto" | "paused";

export const MOTION_STORAGE_KEY = "pcific:motion";

type Listener = () => void;

const listeners = new Set<Listener>();

let preference: MotionPreference = "auto";

let hydrated = false;

function readStoredPreference(): MotionPreference {
  if (typeof window === "undefined") return "auto";

  try {
    return window.localStorage.getItem(MOTION_STORAGE_KEY) === "paused"
      ? "paused"
      : "auto";
  } catch {
    return "auto";
  }
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;

  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

function tabVisible(): boolean {
  if (typeof document === "undefined") return true;

  return document.visibilityState !== "hidden";
}

export function getMotionPreference(): MotionPreference {
  if (typeof window === "undefined") return "auto";

  if (!hydrated) {
    preference = readStoredPreference();
    hydrated = true;
  }

  return preference;
}

export type MotionBlockers = {
  paused: boolean;
  reduced: boolean;
  hidden: boolean;
};

/** Why motion is currently off — useful for wording the footer control. */
export function getMotionBlockers(): MotionBlockers {
  return {
    paused: getMotionPreference() === "paused",
    reduced: prefersReducedMotion(),
    hidden: !tabVisible(),
  };
}

/** True when animations should be running right now. */
export function isMotionActive(): boolean {
  if (typeof window === "undefined") return false;
  const { paused, reduced, hidden } = getMotionBlockers();

  return !paused && !reduced && !hidden;
}

function applyMotionAttribute(): void {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute(
    "data-motion",
    isMotionActive() ? "on" : "off",
  );
}

function emit(): void {
  applyMotionAttribute();

  for (const listener of listeners) listener();
}

export function setMotionPreference(next: MotionPreference): void {
  preference = next;
  hydrated = true;

  try {
    window.localStorage.setItem(MOTION_STORAGE_KEY, next);
  } catch {
    // Storage unavailable (private mode / blocked) — keep the in-memory value.
  }

  emit();
}

export function toggleMotionPreference(): MotionPreference {
  const next: MotionPreference =
    getMotionPreference() === "paused" ? "auto" : "paused";

  setMotionPreference(next);

  return next;
}

/**
 * Subscribe to any change in the effective motion state (preference, OS
 * setting, or tab visibility). Returns an unsubscribe function.
 */
export function subscribeMotion(listener: Listener): () => void {
  listeners.add(listener);

  if (listeners.size === 1) startWatchers();

  return () => {
    listeners.delete(listener);

    if (listeners.size === 0) stopWatchers();
  };
}

let teardown: (() => void) | null = null;

function startWatchers(): void {
  if (typeof window === "undefined" || teardown) return;

  const onVisibility = () => emit();
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", onVisibility);
  window.addEventListener("pageshow", onVisibility);

  const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  const onMedia = () => emit();
  media?.addEventListener("change", onMedia);

  // Keep tabs of the same site in sync when the footer control is used.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== MOTION_STORAGE_KEY) return;
    preference = event.newValue === "paused" ? "paused" : "auto";
    hydrated = true;
    emit();
  };

  window.addEventListener("storage", onStorage);

  teardown = () => {
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("pagehide", onVisibility);
    window.removeEventListener("pageshow", onVisibility);
    media?.removeEventListener("change", onMedia);
    window.removeEventListener("storage", onStorage);
  };

  applyMotionAttribute();
}

function stopWatchers(): void {
  teardown?.();
  teardown = null;
}

/**
 * Inline bootstrap (runs before paint) so a paused/reduced visitor never sees
 * a frame of animation. Keep in sync with isMotionActive().
 */
export const MOTION_BOOTSTRAP = `(function(){try{var p="auto";try{p=localStorage.getItem("${MOTION_STORAGE_KEY}")==="paused"?"paused":"auto";}catch(e){}var r=window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches;var h=document.visibilityState==="hidden";document.documentElement.setAttribute("data-motion",(p==="auto"&&!r&&!h)?"on":"off");if(document.referrer&&new URL(document.referrer).origin===location.origin){document.documentElement.setAttribute("data-same-origin-nav","1");}}catch(e){}})();`;
