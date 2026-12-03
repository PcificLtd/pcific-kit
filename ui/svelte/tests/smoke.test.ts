/** @vitest-environment jsdom */
import { mount, tick, unmount, type Component } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InitMessage } from "../../shared/embed/protocol";
import { resolveTheme } from "../../shared/theme";
import { FRAME_CONTEXT_KEY, type FrameApi } from "../frame/frameContext.svelte";
import Ask from "../frame/tools/Ask.svelte";
import MessageCheck from "../frame/tools/MessageCheck.svelte";
import Orbit from "../frame/tools/Orbit.svelte";
import PixelTrace from "../frame/tools/PixelTrace.svelte";
import Safeguard from "../frame/tools/Safeguard.svelte";
import Trust from "../frame/tools/Trust.svelte";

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
let mounted: Record<string, unknown> | null = null;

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

afterEach(async () => {
  if (mounted) {
    await unmount(mounted);
    mounted = null;
  }

  container?.remove();
  container = null;
});

describe("Svelte 5 UI templates smoke test", () => {
  it.each<[string, Component]>([
    ["Safeguard", Safeguard],
    ["Orbit", Orbit],
    ["Ask", Ask],
    ["PixelTrace", PixelTrace],
    ["Trust", Trust],
    ["MessageCheck", MessageCheck],
  ])("mounts %s cleanly in demo mode", async (_name, ToolComponent) => {
    container = document.createElement("div");
    document.body.appendChild(container);
    mounted = mount(ToolComponent, {
      target: container,
      context: new Map([[FRAME_CONTEXT_KEY, makeFrame()]]),
    });
    await Promise.resolve();
    await tick();

    expect(container.textContent?.trim().length).toBeGreaterThan(0);
  });
});
