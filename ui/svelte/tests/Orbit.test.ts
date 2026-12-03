/** @vitest-environment jsdom */
import { mount, tick, unmount } from "svelte";
import { expect, it, vi } from "vitest";
import { resolveTheme } from "../../shared/theme";
import { liveApi } from "../../shared/frame/api";
import { FRAME_CONTEXT_KEY, type FrameApi } from "../frame/frameContext.svelte";
import Orbit from "../frame/tools/Orbit.svelte";

it("keeps manual draft fields when the seller accepts a chat change to another field", async () => {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
  });

  const frame: FrameApi = {
    init: {
      type: "pcific:init",
      orbit: { editChat: true },
      theme: {},
      logo: "",
      session: "test",
      title: "",
      launcher: false,
      simulate: false,
      inheritedFont: "",
      item: {},
    },
    api: liveApi("test", "https://shop.example"),
    theme: resolveTheme({}, false),
    chatSession: null,
    read: async () => ({}),
    fill: async () => {},
    chatLoad: async () => [],
    chatSend: async () => null,
    chatBlocked: () => {},
    problem: () => {},
    onChatPush: () => () => {},
    onChatRefresh: () => () => {},
    state: () => {},
    close: () => {},
  };

  vi.stubGlobal("fetch", async (path: string, request: RequestInit) => {
    if (request.method === "GET") {
      return Response.json({
        status: "listing",
        runId: "run",
        item: { title: "Original", condition: "Fair" },
      });
    }

    if (path.endsWith("/chat") && request.body === JSON.stringify({ accept: true })) {
      return Response.json({
        version: { version: 2, item: { title: "Original", condition: "Good" } },
      });
    }

    return Response.json({ reply: "Changed the condition.", changes: { "/condition": "Good" } });
  });

  sessionStorage.setItem("pcific-orbit-run", "run");
  const container = document.createElement("div");
  document.body.append(container);

  const input = (name: string) => {
    const label = [...container.querySelectorAll("label")].find((entry) =>
      entry.textContent?.includes(name),
    );

    const field = label && container.querySelector<HTMLInputElement>(`#${label.htmlFor}`);

    if (!field) throw new Error(`Missing field ${name}: ${container.textContent}`);

    return field;
  };

  const fill = async (name: string, value: string) => {
    const field = input(name);
    field.value = value;
    field.dispatchEvent(new Event("input", { bubbles: true }));
    await tick();
  };

  const click = async (name: string) => {
    const button = [...container.querySelectorAll("button")].find(
      (entry) => entry.textContent?.trim() === name,
    );

    if (!button) throw new Error(`Missing button ${name}`);
    button.click();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await tick();
  };

  const instance = mount(Orbit, {
    target: container,
    context: new Map([[FRAME_CONTEXT_KEY, frame]]),
  });

  try {
    await new Promise((resolve) => setTimeout(resolve, 100));
    await tick();
    await fill("Title", "Seller's manual title");
    await fill("What should change?", "Make the condition Good");
    await click("Ask Orbit");
    await click("Accept change");
    expect(input("Condition").value).toBe("Good");
    expect(input("Title").value).toBe("Seller's manual title");
  } finally {
    await unmount(instance);
    container.remove();
    sessionStorage.clear();
    vi.unstubAllGlobals();
  }
});
