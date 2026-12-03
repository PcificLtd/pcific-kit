import { afterEach, describe, expect, it } from "vitest";
import { PcificConfigError } from "./errors.js";
import {
  createPcificKit,
  DEFAULT_PCIFIC_KIT_BASE_URL,
  getPcificKitScriptUrl,
  loadPcificKit,
  onPcificEvent,
  PCIFIC_KIT_TOOLS,
  resetPcificKitLoader,
  type KitCustomElementsLike,
  type KitDocumentLike,
  type PcificKitElementMap,
  type PcificKitEventDetailMap,
  type PcificTagAttributes,
} from "./kit.js";

class FakeScriptElement extends EventTarget {
  type = "";
  src = "";
  private readonly attrs = new Map<string, string>();

  getAttribute(name: string): string | null {
    if (name === "src") return this.src || this.attrs.get("src") || null;

    return this.attrs.get(name) ?? null;
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);

    if (name === "src") this.src = value;
  }
}

interface FakeBrowserEnv {
  scripts: FakeScriptElement[];
  defined: Set<string>;
  restore(): void;
}

interface MutableBrowserGlobals {
  document?: KitDocumentLike;
  customElements?: KitCustomElementsLike;
}

function installFakeBrowser(): FakeBrowserEnv {
  // SAFETY: Test harness temporarily installs minimal DOM globals and restores them in cleanup.
  const globals = globalThis as MutableBrowserGlobals;
  const previousDocument = globals.document;
  const previousCustomElements = globals.customElements;
  const scripts: FakeScriptElement[] = [];
  const defined = new Set<string>();

  const fakeHead = {
    appendChild(node: FakeScriptElement) {
      scripts.push(node);

      return node;
    },
  };

  const fakeDocument: KitDocumentLike = {
    head: fakeHead,
    documentElement: fakeHead,
    createElement(tag: "script") {
      if (tag !== "script") {
        throw new Error(`Unexpected tag: ${tag}`);
      }

      return new FakeScriptElement();
    },
    querySelectorAll(selector: string) {
      if (selector === "script[src]") {
        return scripts;
      }

      return [];
    },
  };

  const fakeCustomElements: KitCustomElementsLike = {
    get(name: string) {
      // SAFETY: Empty class constructor satisfies CustomElementConstructor for test registry presence checks.
      return defined.has(name) ? (class {} as CustomElementConstructor) : undefined;
    },
    whenDefined(name: string) {
      defined.add(name);

      // SAFETY: Empty class constructor satisfies CustomElementConstructor for test registry resolution.
      return Promise.resolve(class {} as CustomElementConstructor);
    },
  };

  globals.document = fakeDocument;
  globals.customElements = fakeCustomElements;

  return {
    scripts,
    defined,
    restore() {
      globals.document = previousDocument;
      globals.customElements = previousCustomElements;
    },
  };
}

let activeBrowser: FakeBrowserEnv | null = null;

afterEach(() => {
  resetPcificKitLoader();

  if (activeBrowser) {
    activeBrowser.restore();
    activeBrowser = null;
  }
});

describe("kit", () => {
  it("normalizes script URLs and defaults to business.pcific.ai", () => {
    expect(getPcificKitScriptUrl()).toBe(`${DEFAULT_PCIFIC_KIT_BASE_URL}/static/templates/kit.js`);
    expect(getPcificKitScriptUrl("https://staging.pcific.ai///")).toBe(
      "https://staging.pcific.ai/static/templates/kit.js",
    );
    expect(() => getPcificKitScriptUrl("javascript:alert(1)")).toThrow(PcificConfigError);
    expect(() => getPcificKitScriptUrl("   ")).toThrow(PcificConfigError);
  });

  it("handles SSR safely by rejecting by default and no-oping with ignoreSsr", async () => {
    await expect(loadPcificKit()).rejects.toMatchObject({
      name: "PcificConfigError",
      code: "PCIFIC_KIT_BROWSER_ONLY",
    });

    await expect(loadPcificKit({ ignoreSsr: true })).resolves.toBeUndefined();
  });

  it("injects the module script once and deduplicates concurrent loads", async () => {
    activeBrowser = installFakeBrowser();

    const first = loadPcificKit({ baseUrl: "https://business.pcific.ai" });
    const second = loadPcificKit({ baseUrl: "https://business.pcific.ai/" });

    expect(activeBrowser.scripts).toHaveLength(1);
    const script = activeBrowser.scripts[0]!;
    expect(script.type).toBe("module");
    expect(script.src).toBe("https://business.pcific.ai/static/templates/kit.js");
    expect(script.getAttribute("data-pcific-kit")).toBe("true");

    script.dispatchEvent(new Event("load"));

    await expect(Promise.all([first, second])).resolves.toEqual([undefined, undefined]);
    expect(script.getAttribute("data-pcific-kit-loaded")).toBe("true");

    // Subsequent call short-circuits without injecting a second script.
    await expect(loadPcificKit()).resolves.toBeUndefined();
    expect(activeBrowser.scripts).toHaveLength(1);
  });

  it("resolves immediately when pcific-orbit is already defined", async () => {
    activeBrowser = installFakeBrowser();
    activeBrowser.defined.add("pcific-orbit");

    await expect(loadPcificKit()).resolves.toBeUndefined();
    expect(activeBrowser.scripts).toHaveLength(0);
  });

  it("rejects on script load error and allows a clean retry", async () => {
    activeBrowser = installFakeBrowser();

    const failed = loadPcificKit();
    expect(activeBrowser.scripts).toHaveLength(1);
    activeBrowser.scripts[0]!.dispatchEvent(new Event("error"));

    await expect(failed).rejects.toMatchObject({
      name: "PcificConfigError",
      code: "PCIFIC_KIT_LOAD_FAILED",
    });

    // Retry reuses existing script element and resolves when load fires.
    const retried = loadPcificKit();
    activeBrowser.scripts[0]!.dispatchEvent(new Event("load"));
    await expect(retried).resolves.toBeUndefined();
  });

  it("rejects on timeout with PCIFIC_KIT_LOAD_TIMEOUT", async () => {
    activeBrowser = installFakeBrowser();

    await expect(loadPcificKit({ timeoutMs: 25 })).rejects.toMatchObject({
      name: "PcificConfigError",
      code: "PCIFIC_KIT_LOAD_TIMEOUT",
    });
  });

  it("wires typed custom events via onPcificEvent and supports cleanup", () => {
    const target = new EventTarget();
    const receivedResults: Array<PcificKitEventDetailMap["pcific:result"]> = [];
    const receivedStates: Array<PcificKitEventDetailMap["pcific:state"]> = [];
    const receivedProblems: Array<PcificKitEventDetailMap["pcific:problem"]> = [];

    const offResult = onPcificEvent(target, "pcific:result", (detail) => {
      receivedResults.push(detail);
    });

    const offState = onPcificEvent(target, "pcific:state", (detail) => {
      receivedStates.push(detail);
    });

    const offProblem = onPcificEvent(target, "pcific:problem", (detail) => {
      receivedProblems.push(detail);
    });

    target.dispatchEvent(new CustomEvent("pcific:result", { detail: { title: "Vintage bike" } }));
    target.dispatchEvent(
      new CustomEvent("pcific:state", {
        detail: { type: "pcific:state", state: "ready", label: "Ready" },
      }),
    );
    target.dispatchEvent(
      new CustomEvent("pcific:problem", { detail: { message: "Check session token." } }),
    );

    offResult();
    offState();
    offProblem();

    target.dispatchEvent(new CustomEvent("pcific:result", { detail: { title: "Ignored" } }));

    expect(receivedResults).toEqual([{ title: "Vintage bike" }]);
    expect(receivedStates).toEqual([{ type: "pcific:state", state: "ready", label: "Ready" }]);
    expect(receivedProblems).toEqual([{ message: "Check session token." }]);
  });

  it("exposes createPcificKit handle and covers all six web component tools", () => {
    const kit = createPcificKit({ baseUrl: "http://localhost:3000" });
    expect(kit.baseUrl).toBe("http://localhost:3000");
    expect(kit.scriptUrl).toBe("http://localhost:3000/static/templates/kit.js");
    expect(PCIFIC_KIT_TOOLS).toEqual([
      "orbit",
      "safeguard",
      "ask",
      "pixel-trace",
      "trust",
      "chat",
    ]);

    const attrs: PcificTagAttributes = {
      session: "pes_abc",
      read: "title:#title",
      fill: "description:#desc",
      form: "#listing-form",
      accent: "#e11d48",
      mode: "auto",
      radius: 12,
      font: "Inter",
      theme: "{}",
      logo: "https://example.com/logo.png",
      launcher: "bottom-right",
      "item-id": "item_1",
      "pixel-trace": "on",
      safeguard: "on",
      faq: "off",
      price: "on",
      "edit-chat": "on",
      "messages-url": "/chat/1/messages",
      "send-url": "/chat/1/send",
      "session-url": "/chat/1/session",
      "poll-seconds": 5,
      simulate: true,
      title: "Sell faster",
    };

    expect(attrs.session).toBe("pes_abc");

    const tagCheck: Record<keyof PcificKitElementMap, true> = {
      "pcific-orbit": true,
      "pcific-safeguard": true,
      "pcific-ask": true,
      "pcific-pixel-trace": true,
      "pcific-trust": true,
      "pcific-chat": true,
    };

    expect(Object.keys(tagCheck)).toHaveLength(6);
  });
});
