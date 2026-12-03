/** @vitest-environment jsdom */
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InitMessage } from "../../shared/embed/protocol";
import { resolveTheme } from "../../shared/theme";
import { FrameContext, type FrameApi } from "../frame/host";
import { Ask } from "../frame/tools/Ask";
import { MessageCheck } from "../frame/tools/MessageCheck";
import { Orbit } from "../frame/tools/Orbit";
import { PixelTrace } from "../frame/tools/PixelTrace";
import { Safeguard } from "../frame/tools/Safeguard";
import { Trust } from "../frame/tools/Trust";

const INIT: InitMessage = {
  type: "pcific:init",
  theme: {},
  logo: "",
  session: "",
  title: "",
  orbit: {},
  launcher: false,
  simulate: true,
  inheritedFont: "",
  item: { id: "listing-1" },
  chat: { hasMessagesUrl: false, hasSendUrl: false, pollSeconds: 5 },
};

function makeFrame(): FrameApi {
  return {
    init: INIT,
    api: null,
    theme: resolveTheme({}, false),
    chatSession: null,
    read: vi.fn().mockResolvedValue({ title: "Omega Seamaster 300M", description: "Box and papers included." }),
    fill: vi.fn().mockResolvedValue(undefined),
    chatLoad: vi.fn().mockResolvedValue([]),
    chatSend: vi.fn().mockResolvedValue(null),
    chatBlocked: vi.fn(),
    problem: vi.fn(),
    onChatPush: vi.fn(() => () => {}),
    onChatRefresh: vi.fn(() => () => {}),
    state: vi.fn(),
    close: vi.fn(),
  };
}

let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockReturnValue({
      matches: false,
      media: "",
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }),
  });
  HTMLElement.prototype.scrollTo = vi.fn();
});

afterEach(() => {
  if (root) {
    act(() => {
      root?.unmount();
    });
    root = null;
  }

  container?.remove();
  container = null;
});

async function renderTool(element: ReactElement): Promise<HTMLDivElement> {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);

  await act(async () => {
    root?.render(<FrameContext.Provider value={makeFrame()}>{element}</FrameContext.Provider>);
    await Promise.resolve();
  });

  return container;
}

describe("React UI templates smoke test", () => {
  it.each<[string, () => ReactElement]>([
    ["Safeguard", () => <Safeguard />],
    ["Orbit", () => <Orbit />],
    ["Ask", () => <Ask />],
    ["PixelTrace", () => <PixelTrace />],
    ["Trust", () => <Trust />],
    ["MessageCheck", () => <MessageCheck />],
  ])("mounts %s cleanly in demo mode", async (_name, factory) => {
    const host = await renderTool(factory());
    expect(host.textContent?.trim().length).toBeGreaterThan(0);
  });
});
