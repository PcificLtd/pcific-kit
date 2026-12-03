/**
 * Starts a tool frame. It waits for the tag on the page that holds it, then
 * mounts the Svelte 5 tool frame. Any page may hold a frame; without a live
 * session it only shows recorded answers.
 */

import { mount, type Component } from "svelte";
import { parentMessageSchema } from "../../shared/embed/protocol";
import { postToParent, setHostOrigin } from "./frameContext.svelte";
import Host from "./host.svelte";
import "../../shared/frame/frame.css";

export function mountTool(tool: string, toolName: string, Tool: Component): void {
  const container = document.getElementById("tool");

  if (!container || window.parent === window) return;

  const connect = (event: MessageEvent) => {
    if (event.source !== window.parent) return;
    const parsed = parentMessageSchema.safeParse(event.data);

    if (!parsed.success || parsed.data.type !== "pcific:init") return;
    window.removeEventListener("message", connect);
    setHostOrigin(event.origin);
    mount(Host, {
      target: container,
      props: { init: parsed.data, tool, toolName, Tool },
    });
    postToParent({ type: "pcific:connected" });
  };

  window.addEventListener("message", connect);
  // This first message carries nothing about the shop, so it may go to whichever page holds the frame.
  window.parent.postMessage({ type: "pcific:ready" }, "*");
}
