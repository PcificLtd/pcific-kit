import { PcificConfigError } from "./errors.js";

export const DEFAULT_PCIFIC_KIT_BASE_URL = "https://business.pcific.ai";

const DEFAULT_LOAD_TIMEOUT_MS = 15_000;

const KIT_SCRIPT_PATH = "/static/templates/kit.js";

export const PCIFIC_KIT_TOOLS = [
  "orbit",
  "safeguard",
  "ask",
  "pixel-trace",
  "trust",
  "chat",
] as const;

export type PcificKitTool = (typeof PCIFIC_KIT_TOOLS)[number];

export type PcificKitTagName = `pcific-${PcificKitTool}`;

export type PcificKitLauncherCorner = "bottom-right" | "bottom-left" | "top-right" | "top-left";

export type PcificKitLauncher = PcificKitLauncherCorner | "inline";

export type PcificKitThemeMode = "auto" | "light" | "dark";

export type PcificKitOnOff = "on" | "off";

export const PCIFIC_KIT_FONTS = [
  "business",
  "inherit",
  "Inter",
  "Work Sans",
  "Georgia",
  "Arial",
  "Verdana",
  "Times New Roman",
  "Courier New",
  "system-ui",
  "sans-serif",
  "serif",
  "monospace",
] as const;

export type PcificKitFont = (typeof PCIFIC_KIT_FONTS)[number];

export interface PcificKitTheme {
  accent?: string;
  background?: string;
  surface?: string;
  text?: string;
  mutedText?: string;
  border?: string;
  mode?: PcificKitThemeMode;
  radius?: number;
  font?: PcificKitFont;
  density?: "comfortable" | "compact";
  launcher?: {
    corner?: PcificKitLauncherCorner;
    offset?: number;
    label?: string;
  };
}

export interface PcificChatMessage {
  id: string;
  text: string;
  senderId: string;
  senderName?: string;
  createdAt?: string;
  warn?: boolean;
  label?: string | null;
}

export interface PcificChatSendPayload {
  text: string;
  maskedText: string;
  verdict: string;
  enforce: boolean;
  checkId: string;
  receipt: string | null;
}

export type PcificResultEventDetail = Record<string, string | string[]>;

export interface PcificStateEventDetail {
  type: "pcific:state";
  state: string;
  label: string;
  link?: string;
}

export interface PcificProblemEventDetail {
  message: string;
}

export interface PcificCapabilitiesEventDetail {
  type: "pcific:capabilities";
  states: Array<{ id: string; label: string }>;
  acts: Array<{ id: string; label: string }>;
}

export interface PcificMessageSentEventDetail extends PcificChatSendPayload {
  message: PcificChatMessage | null;
}

export interface PcificMessageBlockedEventDetail {
  verdict: string;
}

export interface PcificKitEventDetailMap {
  "pcific:result": PcificResultEventDetail;
  "pcific:state": PcificStateEventDetail;
  "pcific:problem": PcificProblemEventDetail;
  "pcific:capabilities": PcificCapabilitiesEventDetail;
  "pcific:message-sent": PcificMessageSentEventDetail;
  "pcific:message-blocked": PcificMessageBlockedEventDetail;
}

export type PcificKitEventMap = {
  [K in keyof PcificKitEventDetailMap]: CustomEvent<PcificKitEventDetailMap[K]>;
};

export type PcificKitEventName = keyof PcificKitEventMap;

export interface PcificTagCommonAttributes {
  session?: string;
  read?: string;
  fill?: string;
  form?: string;
  accent?: string;
  mode?: PcificKitThemeMode;
  radius?: number | string;
  font?: PcificKitFont;
  theme?: string;
  logo?: string;
  launcher?: PcificKitLauncher;
  simulate?: boolean | "";
  title?: string;
}

export interface PcificOrbitAttributes extends PcificTagCommonAttributes {
  "pixel-trace"?: PcificKitOnOff;
  safeguard?: PcificKitOnOff;
  faq?: PcificKitOnOff;
  price?: PcificKitOnOff;
  "edit-chat"?: PcificKitOnOff;
}

export interface PcificSafeguardAttributes extends PcificTagCommonAttributes {}

export interface PcificAskAttributes extends PcificTagCommonAttributes {
  "item-id"?: string;
}

export interface PcificPixelTraceAttributes extends PcificTagCommonAttributes {}

export interface PcificTrustAttributes extends PcificTagCommonAttributes {}

export interface PcificChatAttributes extends PcificTagCommonAttributes {
  "messages-url"?: string;
  "send-url"?: string;
  "session-url"?: string;
  "poll-seconds"?: number | string;
}

export interface PcificTagAttributes
  extends PcificOrbitAttributes,
    PcificAskAttributes,
    PcificChatAttributes {}

export interface PcificKitElement extends HTMLElement {
  simulate(action: string): void;
}

export interface PcificChatElement extends PcificKitElement {
  pushMessage(message: PcificChatMessage): void;
  refresh(): void;
}

export interface PcificKitElementMap {
  "pcific-orbit": PcificKitElement;
  "pcific-safeguard": PcificKitElement;
  "pcific-ask": PcificKitElement;
  "pcific-pixel-trace": PcificKitElement;
  "pcific-trust": PcificKitElement;
  "pcific-chat": PcificChatElement;
}

export interface LoadPcificKitOptions {
  /** Base origin serving `/static/templates/kit.js`. Defaults to `https://business.pcific.ai`. */
  baseUrl?: string;
  /** Maximum milliseconds to wait for the Kit script to load. Defaults to 15000. */
  timeoutMs?: number;
  /** When true, resolves as a no-op during SSR instead of throwing `PcificConfigError`. */
  ignoreSsr?: boolean;
}

export interface PcificKitHandle {
  readonly baseUrl: string;
  readonly scriptUrl: string;
  load(): Promise<void>;
  onEvent: typeof onPcificEvent;
}

export interface KitScriptNode extends EventTarget {
  type: string;
  src: string;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
}

export interface KitDocumentLike {
  readonly head: { appendChild(node: KitScriptNode): KitScriptNode } | null;
  readonly documentElement: { appendChild(node: KitScriptNode): KitScriptNode } | null;
  createElement(tagName: "script"): KitScriptNode;
  querySelectorAll(selector: string): ArrayLike<KitScriptNode>;
}

export interface KitCustomElementsLike {
  get(name: string): CustomElementConstructor | undefined;
  whenDefined?(name: string): Promise<CustomElementConstructor>;
}

interface BrowserGlobals {
  document?: KitDocumentLike;
  customElements?: KitCustomElementsLike;
}

const inflightLoads = new Map<string, Promise<void>>();

function readBrowserGlobals(): BrowserGlobals {
  // SAFETY: globalThis may provide document and customElements in browser runtimes and omit them in SSR/Node.
  return globalThis as BrowserGlobals;
}

function normalizeBaseUrl(rawBaseUrl: string | undefined): string {
  const candidate = (rawBaseUrl ?? DEFAULT_PCIFIC_KIT_BASE_URL).trim();

  if (!candidate) {
    throw new PcificConfigError("PCIFIC Kit baseUrl cannot be empty.", {
      code: "INVALID_KIT_BASE_URL",
      tryThis: `Pass a valid http(s) baseUrl or omit it to use ${DEFAULT_PCIFIC_KIT_BASE_URL}.`,
    });
  }

  let parsed: URL;

  try {
    parsed = new URL(candidate);
  } catch {
    throw new PcificConfigError(`Invalid PCIFIC Kit baseUrl "${candidate}".`, {
      code: "INVALID_KIT_BASE_URL",
      tryThis: `Pass a valid http(s) origin such as "${DEFAULT_PCIFIC_KIT_BASE_URL}".`,
    });
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new PcificConfigError(
      `Unsupported PCIFIC Kit baseUrl protocol "${parsed.protocol}".`,
      {
        code: "INVALID_KIT_BASE_URL",
        tryThis: `Use an https:// or http:// origin such as "${DEFAULT_PCIFIC_KIT_BASE_URL}".`,
      },
    );
  }

  return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "");
}

export function getPcificKitScriptUrl(baseUrl?: string): string {
  return `${normalizeBaseUrl(baseUrl)}${KIT_SCRIPT_PATH}`;
}

function findExistingKitScript(doc: KitDocumentLike, scriptUrl: string): KitScriptNode | null {
  const scripts = doc.querySelectorAll("script[src]");

  for (const node of Array.from(scripts)) {
    const attrSrc = node.getAttribute("src");

    if (attrSrc === scriptUrl || node.src === scriptUrl) {
      return node;
    }
  }

  return null;
}

/**
 * Idempotently loads the PCIFIC Kit web components script in browser environments.
 * Safe against concurrent calls and duplicate script tags.
 */
export function loadPcificKit(options: LoadPcificKitOptions = {}): Promise<void> {
  const scriptUrl = getPcificKitScriptUrl(options.baseUrl);
  const timeoutMs = options.timeoutMs ?? DEFAULT_LOAD_TIMEOUT_MS;

  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return Promise.reject(
      new PcificConfigError("PCIFIC Kit timeoutMs must be a positive number.", {
        code: "INVALID_KIT_TIMEOUT",
        tryThis: "Pass a positive number of milliseconds for timeoutMs, or omit it to use 15000.",
      }),
    );
  }

  const globals = readBrowserGlobals();
  const doc = globals.document;
  const registry = globals.customElements;

  if (!doc || !registry) {
    if (options.ignoreSsr) {
      return Promise.resolve();
    }

    return Promise.reject(
      new PcificConfigError(
        "loadPcificKit() can only run in a browser environment with document and customElements.",
        {
          code: "PCIFIC_KIT_BROWSER_ONLY",
          tryThis:
            "Call loadPcificKit() inside a client-side effect (such as useEffect or onMount), or pass { ignoreSsr: true } if calling during SSR.",
        },
      ),
    );
  }

  if (registry.get("pcific-orbit")) {
    return Promise.resolve();
  }

  const inflight = inflightLoads.get(scriptUrl);

  if (inflight) {
    return inflight;
  }

  const existing = findExistingKitScript(doc, scriptUrl);

  if (existing?.getAttribute("data-pcific-kit-loaded") === "true") {
    return Promise.resolve();
  }

  const loadPromise = new Promise<void>((resolve, reject) => {
    const script = existing ?? doc.createElement("script");
    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      script.removeEventListener("load", onLoad);
      script.removeEventListener("error", onError);
    };

    const fail = (error: PcificConfigError) => {
      if (settled) return;
      settled = true;
      cleanup();
      inflightLoads.delete(scriptUrl);
      reject(error);
    };

    const succeed = () => {
      if (settled) return;
      settled = true;
      cleanup();
      script.setAttribute("data-pcific-kit-loaded", "true");
      inflightLoads.delete(scriptUrl);
      resolve();
    };

    const onLoad = () => {
      if (registry.get("pcific-orbit")) {
        succeed();

        return;
      }

      if (registry.whenDefined) {
        registry.whenDefined("pcific-orbit").then(
          () => succeed(),
          () => succeed(),
        );

        return;
      }

      succeed();
    };

    const onError = () => {
      fail(
        new PcificConfigError(`Failed to load PCIFIC Kit script from ${scriptUrl}.`, {
          code: "PCIFIC_KIT_LOAD_FAILED",
          tryThis: `Check that ${scriptUrl} is reachable and allowed by your Content-Security-Policy.`,
        }),
      );
    };

    const timer = setTimeout(() => {
      fail(
        new PcificConfigError(
          `Timed out after ${timeoutMs}ms waiting for PCIFIC Kit script (${scriptUrl}).`,
          {
            code: "PCIFIC_KIT_LOAD_TIMEOUT",
            tryThis: "Check network connectivity or raise timeoutMs, then retry loadPcificKit().",
          },
        ),
      );
    }, timeoutMs);

    script.addEventListener("load", onLoad, { once: true });
    script.addEventListener("error", onError, { once: true });

    if (!existing) {
      script.type = "module";
      script.src = scriptUrl;
      script.setAttribute("data-pcific-kit", "true");
      const target = doc.head ?? doc.documentElement;

      if (!target) {
        fail(
          new PcificConfigError("Cannot mount PCIFIC Kit script: document has no head or root element.", {
            code: "PCIFIC_KIT_NO_DOCUMENT_TARGET",
            tryThis: "Call loadPcificKit() after the page document has been initialized.",
          }),
        );

        return;
      }

      target.appendChild(script);
    }
  });

  inflightLoads.set(scriptUrl, loadPromise);

  return loadPromise;
}

/**
 * Attaches a typed listener for any PCIFIC custom event (`pcific:result`, `pcific:state`,
 * `pcific:problem`, etc.) and returns a cleanup function that removes it.
 */
export function onPcificEvent<K extends PcificKitEventName>(
  element: EventTarget,
  eventName: K,
  handler: (detail: PcificKitEventDetailMap[K], event: CustomEvent<PcificKitEventDetailMap[K]>) => void,
  options?: AddEventListenerOptions | boolean,
): () => void {
  const listener = (rawEvent: Event) => {
    // SAFETY: The listener is registered specifically for eventName, which PCIFIC Kit dispatches as CustomEvent<PcificKitEventDetailMap[K]>.
    const customEvent = rawEvent as CustomEvent<PcificKitEventDetailMap[K]>;
    handler(customEvent.detail, customEvent);
  };

  element.addEventListener(eventName, listener, options);

  return () => {
    element.removeEventListener(eventName, listener, options);
  };
}

/**
 * Creates a reusable handle configured with a baseUrl for loading PCIFIC Kit
 * and subscribing to typed web component events.
 */
export function createPcificKit(options: LoadPcificKitOptions = {}): PcificKitHandle {
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const scriptUrl = `${baseUrl}${KIT_SCRIPT_PATH}`;

  return {
    baseUrl,
    scriptUrl,
    load: () => loadPcificKit({ ...options, baseUrl }),
    onEvent: onPcificEvent,
  };
}

/** Clears internal in-flight script cache. Intended for test isolation. */
export function resetPcificKitLoader(): void {
  inflightLoads.clear();
}

export interface PcificIntrinsicElementBase {
  id?: string;
  class?: string;
  className?: string;
  style?: string | Record<string, string | number | undefined>;
  slot?: string;
  hidden?: boolean;
  "aria-label"?: string;
  children?: unknown;
  ref?: unknown;
}

declare global {
  interface HTMLElementTagNameMap {
    "pcific-orbit": PcificKitElement;
    "pcific-safeguard": PcificKitElement;
    "pcific-ask": PcificKitElement;
    "pcific-pixel-trace": PcificKitElement;
    "pcific-trust": PcificKitElement;
    "pcific-chat": PcificChatElement;
  }

  namespace JSX {
    interface IntrinsicElements {
      "pcific-orbit": PcificIntrinsicElementBase & PcificOrbitAttributes;
      "pcific-safeguard": PcificIntrinsicElementBase & PcificSafeguardAttributes;
      "pcific-ask": PcificIntrinsicElementBase & PcificAskAttributes;
      "pcific-pixel-trace": PcificIntrinsicElementBase & PcificPixelTraceAttributes;
      "pcific-trust": PcificIntrinsicElementBase & PcificTrustAttributes;
      "pcific-chat": PcificIntrinsicElementBase & PcificChatAttributes;
    }
  }
}
