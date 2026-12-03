/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { Orbit } from "../frame/tools/Orbit";

import { FrameContext, type FrameApi } from "../frame/host";
import { liveApi } from "../../shared/frame/api";
import { resolveTheme } from "../../shared/theme";

it("keeps manual draft fields when the seller accepts a chat change to another field", async () => {
  const frame: FrameApi = {
    init: { type: "pcific:init", orbit: { editChat: true }, theme: {}, logo: "", session: "test", title: "", launcher: false, simulate: false, inheritedFont: "", item: {} },
    api: liveApi("test", "https://shop.example"),
    theme: resolveTheme({}, false),
    chatSession: null,
    read: async () => ({}), fill: async () => {},
    chatLoad: async () => [],
    chatSend: async () => null,
    chatBlocked: () => {},
    problem: () => {},
    onChatPush: () => () => {},
    onChatRefresh: () => () => {},
    state: () => {}, close: () => {},
  };

  vi.stubGlobal("fetch", async (path: string, request: RequestInit) => {
    if (request.method === "GET") return Response.json({ status: "listing", runId: "run", item: { title: "Original", condition: "Fair" } });

    if (path.endsWith("/chat") && request.body === JSON.stringify({ accept: true })) return Response.json({ version: { version: 2, item: { title: "Original", condition: "Good" } } });

    return Response.json({ reply: "Changed the condition.", changes: { "/condition": "Good" } });
  });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  sessionStorage.setItem("pcific-orbit-run", "run");
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);

  const input = (name: string) => {
    const label = [...container.querySelectorAll("label")].find((entry) => entry.textContent?.includes(name));
    const field = label && container.querySelector<HTMLInputElement>(`#${label.htmlFor}`);

    if (!field) throw new Error(`Missing field ${name}: ${container.textContent}`);

    return field;
  };

  const fill = async (name: string, value: string) => act(async () => {
    const field = input(name);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });

  const click = async (name: string) => act(async () => {
    const button = [...container.querySelectorAll("button")].find((entry) => entry.textContent === name);

    if (!button) throw new Error(`Missing button ${name}`);
    button.click();
  });

  try {
    await act(async () => root.render(<FrameContext.Provider value={frame}><Orbit /></FrameContext.Provider>));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 400)); });
    await fill("Title", "Seller's manual title");
    await fill("What should change?", "Make the condition Good");
    await click("Ask Orbit");
    await click("Accept change");
    expect(input("Condition").value).toBe("Good");
    expect(input("Title").value).toBe("Seller's manual title");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    sessionStorage.clear();
    vi.unstubAllGlobals();
  }
});
