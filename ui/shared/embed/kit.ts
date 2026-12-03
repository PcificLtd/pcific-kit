/**
 * The one script a shop adds to its page. It defines a tag per tool
 * (<pcific-orbit>, <pcific-safeguard>, <pcific-ask>, <pcific-pixel-trace>,
 * <pcific-trust>) that shows the tool in a frame from PCIFIC, reads the
 * shop's own form fields the tag names, and fills in the result.
 *
 * Attributes, all optional:
 * - session: an embed session from the shop's server (POST /api/v1/embed-sessions).
 *   Without one the tool shows recorded answers, which is how a shop tries it.
 * - read / fill: "field:#selector" pairs. form limits the search to one form.
 * - accent, mode, radius, font: override the shop's saved look on this page.
 * - launcher: "bottom-right", "bottom-left", "top-right" or "top-left" opens
 *   the tool from a floating button; "inline" puts the button where the tag is.
 * - item-id: the listing the page is about, for Ask. Only the id is sent;
 *   PCIFIC reads the listing from the business itself, never from the page.
 * - pixel-trace, safeguard, faq, price: "on" or "off" for Orbit's flow.
 * - title: the tool's heading.
 *
 * The tag fires pcific:result with the values it filled, pcific:state as the
 * tool moves through its steps, and pcific:problem with what went wrong.
 */

import { chatMessageSchema, chatMessagesResponseSchema, chatSaveResponseSchema, chatSessionResponseSchema, chatShopErrorSchema, tagThemeSchema, type ChatMessage, type ChatSendPayload, type TagTheme, toolMessageSchema, type EmbedValues, type ParentMessage } from "./protocol";
import { FIELD_LIMITS, FIELDS, OPEN_FILL, type EmbedTool } from "./fields";

const origin = new URL(import.meta.url).origin;

const SLUGS: Record<EmbedTool, string> = { orbit: "listing-generation", ask: "ask-pcific", safeguard: "safeguard", "pixel-trace": "pixel-trace", trust: "trust", chat: "message-check" };

const NAMES: Record<EmbedTool, string> = { orbit: "Orbit", ask: "Ask PCIFIC", safeguard: "Safeguard", "pixel-trace": "PixelTrace", trust: "Listing checks", chat: "Messages" };

const LOOK_ATTRIBUTES = ["accent", "mode", "radius", "font", "theme", "logo"];

const OPEN_ATTRIBUTES = ["session", "launcher", "pixel-trace", "safeguard", "faq", "price", "edit-chat", "item-id", "messages-url", "send-url", "session-url", "poll-seconds", "simulate"];

const CORNERS = ["bottom-right", "bottom-left", "top-right", "top-left"];

const ASK_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8.5 8.5 0 0 1-12.6 7.4L3 21l1.6-5.4A8.5 8.5 0 1 1 21 12z"/><path d="M9.5 9.5a2.5 2.5 0 0 1 4.9.8c0 1.7-2.4 2.2-2.4 3.7"/><path d="M12 17h.01"/></svg>';

class Problem extends Error {}

/** The look a tag's attributes set. The frame parses it with the full theme rules (theme.ts). */
type TagLook = TagTheme;

function onOff(value: string | null): boolean | undefined {
  return value === "on" ? true : value === "off" ? false : undefined;
}

for (const tool of Object.keys(SLUGS)) {
  if (!(tool in FIELDS)) continue;
  // SAFETY: the loop runs over SLUGS' own keys, which are exactly the EmbedTool names checked above.
  const name = tool as EmbedTool;
  const tag = `pcific-${name}`;

  // Every copy of the script defines the same tags. The first one wins.
  if (customElements.get(tag)) continue;

  customElements.define(tag, class extends HTMLElement {
    static observedAttributes = [...LOOK_ATTRIBUTES, ...OPEN_ATTRIBUTES];
    private shadow = this.attachShadow({ mode: "open" });
    private frame?: HTMLIFrameElement;
    private panel?: HTMLDivElement;
    private launcher?: HTMLButtonElement;
    private notice = document.createElement("p");
    private observer?: IntersectionObserver;
    private timer?: number;
    private connected = false;
    private opened = false;

    connectedCallback() {
      this.render();
    }

    disconnectedCallback() {
      this.teardown();
    }

    attributeChangedCallback(attribute: string, before: string | null, after: string | null) {
      if (!this.isConnected || before === after) return;

      if (LOOK_ATTRIBUTES.includes(attribute)) {
        const theme = this.theme();

        if (theme !== null) {
          this.notice.textContent = "";

          if (!this.frame) this.render();
          else this.send({ type: "pcific:theme", theme, logo: this.logo() });
        }
      } else {
        this.render();
      }
    }

    /** The studio's simulation bar plays the tool through this. Recorded answers only. */
    simulate(action: string) {
      if (this.getAttribute("session")) return;

      // Acting out a buyer's question opens the launcher's panel, as the buyer would.
      if (this.launcherCorner() && !this.opened && action !== "reset") this.openPanel();
      this.send({ type: "pcific:simulate", action });
    }

    /** Push a new message into <pcific-chat> immediately (for shops using WebSockets). */
    pushMessage(message: ChatMessage) {
      if (name !== "chat") return;
      const parsed = chatMessageSchema.safeParse(message);

      if (!parsed.success) {
        this.problem("pushMessage needs {id, text, senderId} with optional senderName, createdAt, warn and label. Pass an object with those fields, then try again.");

        return;
      }

      this.send({ type: "pcific:chat-push", message: parsed.data });
    }

    /** Ask <pcific-chat> to reload messages from messages-url immediately. */
    refresh() {
      if (name !== "chat") return;
      this.send({ type: "pcific:chat-refresh" });
    }

    /** A logo set on the tag: a PNG as a data address, or an https address. */
    private logo(): string {
      const logo = this.getAttribute("logo") || "";

      return logo.startsWith("data:image/png;base64,") || logo.startsWith("https://") ? logo.slice(0, 1_000_000) : "";
    }

    private launcherCorner(): string | null {
      const value = this.getAttribute("launcher");

      return value === "inline" || (value !== null && CORNERS.includes(value)) ? value : null;
    }

    private render() {
      this.teardown();
      const stylesheet = document.createElement("link");
      stylesheet.rel = "stylesheet";
      stylesheet.href = `${origin}/static/template-kit.css`;
      this.shadow.replaceChildren(stylesheet);
      this.notice = document.createElement("p");
      this.notice.setAttribute("role", "alert");
      this.shadow.append(this.notice);

      if (this.getAttribute("launcher") !== null && this.launcherCorner() === null) {
        this.problem("The launcher attribute is invalid. Set launcher to bottom-right, bottom-left, top-right, top-left or inline.");

        return;
      }

      if (this.launcherCorner()) {
        this.makeLauncher();

        // The studio plays the tool straight away, so its panel loads at once.
        if (this.hasAttribute("simulate")) this.preparePanel();

        return;
      }

      // The studio plays the tool straight away, wherever it sits on the page.
      if (this.hasAttribute("simulate")) {
        this.open(this.shadow);

        return;
      }

      // An inline tool opens as it nears the screen, so a long page loads no frame it never shows.
      this.observer = new IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          this.observer?.disconnect();
          this.open(this.shadow);
        }
      }, { rootMargin: "300px" });
      this.observer.observe(this);
    }

    private makeLauncher() {
      const corner = this.launcherCorner() ?? "bottom-right";
      const button = document.createElement("button");
      button.type = "button";
      button.className = corner === "inline" ? "launcher inline" : "launcher";
      button.innerHTML = `${ASK_ICON}<span></span>`;
      button.querySelector("span")!.textContent = this.getAttribute("title") || "Ask a question";
      button.setAttribute("aria-expanded", "false");
      button.setAttribute("aria-haspopup", "dialog");
      this.place(button, corner, 24);
      button.onclick = () => (this.opened ? this.closePanel() : this.openPanel());
      // The frame starts loading when a buyer reaches for the button, so it is ready by the click.
      button.addEventListener("pointerenter", () => this.preparePanel(), { once: true });
      button.addEventListener("focus", () => this.preparePanel(), { once: true });
      this.launcher = button;
      this.shadow.append(button);
    }

    private place(element: HTMLElement, corner: string, offset: number) {
      if (corner === "inline") return;
      const [vertical, horizontal] = corner.split("-");
      element.style.setProperty(vertical, `${offset}px`);
      element.style.setProperty(horizontal, `${offset}px`);
    }

    private preparePanel() {
      if (this.panel) return;
      const panel = document.createElement("div");
      panel.className = "panel";
      panel.setAttribute("role", "dialog");
      panel.setAttribute("aria-label", this.getAttribute("title") || NAMES[name]);
      const corner = this.launcherCorner() === "inline" ? "bottom-right" : this.launcherCorner() ?? "bottom-right";
      const [vertical, horizontal] = corner.split("-");
      panel.style.setProperty("--from", `${vertical} ${horizontal}`);
      panel.style.setProperty(vertical, "88px");
      panel.style.setProperty(horizontal, "24px");
      this.panel = panel;
      this.shadow.append(panel);
      this.open(panel);
      document.addEventListener("keydown", this.escape);
    }

    private openPanel() {
      this.preparePanel();
      this.opened = true;
      this.panel?.classList.add("open");
      this.launcher?.setAttribute("aria-expanded", "true");
      this.send({ type: "pcific:opened" });
      this.frame?.focus();
    }

    private closePanel() {
      this.opened = false;
      this.panel?.classList.remove("open");
      this.launcher?.setAttribute("aria-expanded", "false");
      this.launcher?.focus();
    }

    private escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && this.opened) this.closePanel();
    };

    private teardown() {
      this.observer?.disconnect();
      window.clearTimeout(this.timer);
      window.removeEventListener("message", this.receive);
      document.removeEventListener("keydown", this.escape);
      this.frame?.remove();
      this.frame = undefined;
      this.panel = undefined;
      this.launcher = undefined;
      this.connected = false;
      this.opened = false;
    }

    private problem(message: string) {
      this.notice.textContent = message;
      this.dispatchEvent(new CustomEvent("pcific:problem", { bubbles: true, detail: { message } }));
    }

    /**
     * The look from the tag's own attributes, or null with a problem shown
     * when one is wrong. The frame checks every value again before using it.
     */
    private theme(): TagLook | null {
      const raw = this.getAttribute("theme");
      let theme: TagLook = {};

      if (raw) {
        try {
          const parsed = this.parsedTheme(tagThemeSchema.safeParse(JSON.parse(raw)));

          if (parsed === null) return null;
          theme = parsed;
        } catch {
          this.problem("The theme attribute is not valid JSON. Copy the snippet from PCIFIC again, or remove the theme attribute.");

          return null;
        }
      }

      const accent = this.getAttribute("accent");

      if (accent !== null) {
        if (!/^#[0-9a-f]{6}$/i.test(accent)) {
          this.problem("The accent attribute is not a colour. Set accent to a six-digit colour such as #e11d48.");

          return null;
        }

        theme.accent = accent;
      }

      const mode = this.getAttribute("mode");

      if (mode !== null) {
        if (mode !== "auto" && mode !== "light" && mode !== "dark") {
          this.problem("The mode attribute is invalid. Set mode to auto, light or dark.");

          return null;
        }

        theme.mode = mode;
      }

      const radius = this.getAttribute("radius");

      if (radius !== null) {
        const pixels = Number(radius);

        if (!Number.isInteger(pixels) || pixels < 0 || pixels > 32) {
          this.problem("The radius attribute is invalid. Set radius to a whole number from 0 to 32.");

          return null;
        }

        theme.radius = pixels;
      }

      const font = this.getAttribute("font");

      if (font !== null) {
        const parsed = this.parsedTheme(tagThemeSchema.safeParse({ ...theme, font }));

        if (parsed === null) return null;
        theme = parsed;
      }

      return this.parsedTheme(tagThemeSchema.safeParse(theme));
    }

    private parsedTheme(parsed: ReturnType<typeof tagThemeSchema.safeParse>): TagTheme | null {

      if (parsed.success) return parsed.data;
      const field = parsed.error.issues[0]?.path.join(".") || "attribute";
      this.problem(`The theme ${field} setting is invalid. Copy a supported ${field} value from Dashboard > Templates, or remove that setting, then try again.`);

      return null;
    }

    private open(into: ShadowRoot | HTMLElement) {
      window.clearTimeout(this.timer);
      this.notice.textContent = "";
      this.shadow.querySelector("button.retry")?.remove();

      if (this.theme() === null) return;
      this.frame = document.createElement("iframe");
      this.frame.title = this.getAttribute("title") || `PCIFIC ${NAMES[name]}`;
      this.frame.style.height = this.panel ? "100%" : name === "trust" ? "64px" : name === "chat" ? "460px" : "280px";
      this.frame.src = `${origin}/embed/${SLUGS[name]}`;
      this.frame.referrerPolicy = "no-referrer";
      this.frame.allow = "clipboard-write";
      this.frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms");
      window.addEventListener("message", this.receive);
      into.append(this.frame);
      this.timer = window.setTimeout(() => {
        if (this.connected) return;
        this.problem(`${NAMES[name]} could not open. Check your connection, then try again.`);
        this.frame?.remove();
        const retry = document.createElement("button");
        retry.type = "button";
        retry.className = "retry";
        retry.textContent = "Try again";
        retry.onclick = () => this.open(into);
        this.shadow.append(retry);
      }, 15000);
    }

    private send(message: ParentMessage) {
      this.frame?.contentWindow?.postMessage(message, origin);
    }

    private pairs(attribute: "read" | "fill") {
      const allowed: readonly string[] = FIELDS[name][attribute];
      const scopeSelector = this.getAttribute("form");
      let scope: ParentNode = document;

      if (scopeSelector) {
        let form: Element | null = null;

        try {
          form = document.querySelector(scopeSelector);
        } catch {
          throw new Problem(`The form attribute "${scopeSelector}" is not a valid selector. Set form to your form's selector, such as #listing.`);
        }

        if (!(form instanceof HTMLFormElement)) throw new Problem(`The form attribute "${scopeSelector}" does not point at a form on this page. Set form to your form's selector, such as #listing.`);
        scope = form;
      }

      return (this.getAttribute(attribute) || "").split(",").filter((part) => part.trim()).map((part) => {
        const colon = part.indexOf(":");
        const key = part.slice(0, colon).trim();
        const selector = part.slice(colon + 1).trim();
        const known = allowed.includes(key) || (name === "orbit" && attribute === "fill" && OPEN_FILL.test(key));

        if (colon < 1 || !selector || !known) {
          const example = name === "orbit" && attribute === "fill" ? "title:#title, description:#description" : allowed.map((field) => `${field}:#${field}`).join(", ");

          throw new Problem(`The ${attribute} pair "${part.trim()}" is not one this tool uses. Use pairs like ${example || "none for this tool"}.`);
        }

        let element: Element | null;

        try {
          element = scope.querySelector(selector);
        } catch {
          throw new Problem(`The ${key} selector "${selector}" is not valid CSS. Fix the ${key} pair in ${attribute}.`);
        }

        if (!element) throw new Problem(`The ${key} field could not be found at "${selector}". Fix the ${key} pair in ${attribute}, or add the field to your page.`);

        return { key, element };
      });
    }

    private read() {
      const values: Record<string, string> = {};

      for (const { key, element } of this.pairs("read")) {
        const value = (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement ? element.value : element.textContent || "").trim();
        const limit = Object.entries(FIELD_LIMITS).find(([field]) => field === key)?.[1];

        if (limit !== undefined && value.length > limit) throw new Problem(`The ${key} field is too long. Shorten ${key} to ${limit} characters or fewer, then try again.`);
        values[key] = value;
      }

      // Check every field the result goes into before the tool runs, so no result is lost.
      this.pairs("fill");

      return values;
    }

    private fill(values: EmbedValues) {
      const fields = this.pairs("fill").filter(({ key }) => key in values).map(({ key, element }) => {
        if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) || (element instanceof HTMLInputElement && ["file", "checkbox", "radio", "submit", "button"].includes(element.type))) throw new Problem(`The ${key} field cannot hold this result. Use a text, hidden, select or textarea field for ${key}.`);
        const raw = values[key];
        const value = Array.isArray(raw) ? JSON.stringify(raw) : raw;

        if (element instanceof HTMLSelectElement && !Array.from(element.options).some((option) => option.value === value)) throw new Problem(`The ${key} field has no option for "${value}". Add that option to ${key}, then try again.`);

        if (!(element instanceof HTMLSelectElement) && element.maxLength >= 0 && value.length > element.maxLength) throw new Problem(`The ${key} result is ${value.length} characters, longer than your field allows. Raise ${key}'s maxlength, or shorten the result, then try again.`);

        // A browser silently empties a number or date field given a value it cannot hold, so try a copy first.
        if (element instanceof HTMLInputElement) {
          const candidate = document.createElement("input");
          candidate.type = element.type;
          candidate.value = value;

          if (candidate.value !== value) throw new Problem(`The ${key} result "${value}" does not fit your ${element.type} field. Change ${key} to a text field, or edit the result to match, then try again.`);
        }

        return { element, value };
      });

      for (const { element, value } of fields) {
        const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
        // Frameworks such as React track the value through the prototype's setter, so set it there.
        Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(element, value);
        element.dispatchEvent(new Event("input", { bubbles: true }));
        element.dispatchEvent(new Event("change", { bubbles: true }));
      }

      this.dispatchEvent(new CustomEvent("pcific:result", { bubbles: true, detail: values }));

      return {};
    }

    private sameOriginUrl(attribute: "messages-url" | "send-url" | "session-url"): string {
      const raw = (this.getAttribute(attribute) || "").trim();
      const example = attribute === "session-url" ? "/chat/conv_8812/session" : "/chat/conv_8812/messages";

      if (!raw) throw new Problem(`The ${attribute} attribute is missing. Set ${attribute} to your shop's chat endpoint, such as ${example}.`);
      let resolved: URL;

      try {
        resolved = new URL(raw, window.location.href);
      } catch {
        throw new Problem(`The ${attribute} value "${raw}" is not a valid URL. Set ${attribute} to a path on this site, such as ${example}.`);
      }

      if (resolved.origin !== window.location.origin) {
        throw new Problem(`The ${attribute} address must be on the same site as this page (${window.location.origin}). Use a path such as ${example}.`);
      }

      return resolved.href;
    }

    private pollSeconds(): number {
      const raw = this.getAttribute("poll-seconds");

      if (raw === null || raw.trim() === "") return 5;
      const value = Number(raw);

      if (!Number.isInteger(value) || value < 0 || value > 300) return 5;

      return value;
    }

    private async chatLoad(id: number) {
      try {
        const url = this.sameOriginUrl("messages-url");
        const response = await fetch(url, { credentials: "same-origin", headers: { accept: "application/json" } });

        if (!response.ok) throw new Problem(`Your messages-url answered with status ${response.status}. Check ${url} returns JSON messages for this conversation.`);
        const parsed = chatMessagesResponseSchema.safeParse(await response.json().catch(() => null));

        if (!parsed.success) throw new Problem("Your messages-url must return a JSON array of {id, text, senderId} messages (with optional senderName, createdAt, warn and label) or {\"messages\": [...]}. Fix the endpoint response, then reload.");
        const messages = Array.isArray(parsed.data) ? parsed.data : parsed.data.messages;
        this.notice.textContent = "";
        this.send({ type: "pcific:chat-reply", id, messages });
      } catch (failure) {
        const error = failure instanceof Problem ? failure.message : "Messages could not be loaded from your shop. Check messages-url and try again.";
        this.send({ type: "pcific:chat-reply", id, error });
      }
    }

    private async chatSend(id: number, payload: ChatSendPayload) {
      try {
        const url = this.sameOriginUrl("send-url");

        const response = await fetch(url, {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify(payload),
        });

        const raw: unknown = await response.json().catch(() => null);

        if (!response.ok) {
          const shopError = chatShopErrorSchema.safeParse(raw);

          const shopMessage = shopError.success
            ? shopError.data.error
            : `Your shop could not save this message (status ${response.status}). Try again in a moment.`;

          throw new Problem(shopMessage);
        }

        const parsed = chatSaveResponseSchema.safeParse(raw);
        const saved = parsed.success ? ("message" in parsed.data ? parsed.data.message : parsed.data) : undefined;
        this.notice.textContent = "";
        this.dispatchEvent(new CustomEvent("pcific:message-sent", { bubbles: true, detail: { ...payload, message: saved ?? null } }));
        this.send({ type: "pcific:chat-reply", id, saved });
      } catch (failure) {
        const error = failure instanceof Problem ? failure.message : "Your message could not be saved. Try sending it again.";
        this.send({ type: "pcific:chat-reply", id, error });
      }
    }

    private async chatSession(id: number) {
      try {
        const url = this.sameOriginUrl("session-url");

        const response = await fetch(url, {
          method: "POST",
          credentials: "same-origin",
          redirect: "error",
          headers: { accept: "application/json" },
        });

        if (response.url) {
          const finalOrigin = new URL(response.url, window.location.href).origin;

          if (finalOrigin !== window.location.origin) {
            throw new Problem("The session-url response left this site. Keep session-url on the same site as this page without cross-site redirects, then try again.");
          }
        }

        if (!response.ok) {
          throw new Problem("A fresh chat session could not be loaded from your shop. Check session-url and try again.");
        }

        const raw: unknown = await response.json().catch(() => null);
        const parsed = chatSessionResponseSchema.safeParse(raw);

        if (!parsed.success) {
          throw new Problem("Your session-url must return JSON {\"session\": \"pes_...\"} with a valid embed session from POST /api/v1/embed-sessions. Fix the endpoint response, then reload.");
        }

        this.notice.textContent = "";
        this.send({ type: "pcific:chat-reply", id, session: parsed.data.session });
      } catch (failure) {
        const error = failure instanceof Problem ? failure.message : "A fresh chat session could not be loaded from your shop. Check session-url and try again.";
        this.send({ type: "pcific:chat-reply", id, error });
      }
    }

    private receive = (event: MessageEvent) => {
      if (event.origin !== origin || !this.frame || event.source !== this.frame.contentWindow) return;
      const parsed = toolMessageSchema.safeParse(event.data);

      if (!parsed.success) return;
      const message = parsed.data;

      if (message.type === "pcific:ready") {
        const theme = this.theme() ?? {};
        this.send({
          type: "pcific:init",
          theme,
          logo: this.logo(),
          session: this.getAttribute("session") || "",
          title: (this.getAttribute("title") || "").slice(0, 80),
          orbit: { pixelTrace: onOff(this.getAttribute("pixel-trace")), safeguard: onOff(this.getAttribute("safeguard")), faq: onOff(this.getAttribute("faq")), price: onOff(this.getAttribute("price")), editChat: onOff(this.getAttribute("edit-chat")) },
          launcher: this.panel !== undefined,
          simulate: this.hasAttribute("simulate") && !this.getAttribute("session"),
          inheritedFont: getComputedStyle(this).fontFamily.slice(0, 300),
          // Only the item's id: PCIFIC reads the listing itself from the business, never from the page.
          item: { id: this.getAttribute("item-id")?.slice(0, 128) || undefined },
          chat: name === "chat" ? { hasMessagesUrl: Boolean(this.getAttribute("messages-url")?.trim()), hasSendUrl: Boolean(this.getAttribute("send-url")?.trim()), hasSessionUrl: Boolean(this.getAttribute("session-url")?.trim()), pollSeconds: this.pollSeconds() } : undefined,
        });
      } else if (message.type === "pcific:connected") {
        this.connected = true;
        window.clearTimeout(this.timer);
      } else if (message.type === "pcific:resize") {
        if (this.frame && !this.panel) this.frame.style.height = `${Math.min(4000, Math.max(40, Math.ceil(message.height)))}px`;
      } else if (message.type === "pcific:close") {
        if (this.panel) this.closePanel();
      } else if (message.type === "pcific:look") {
        this.launcher?.style.setProperty("--accent", message.accent);
        this.launcher?.style.setProperty("--on-accent", message.onAccent);

        if (this.launcher && !this.getAttribute("title")) this.launcher.querySelector("span")!.textContent = message.label;

        if (this.launcher && CORNERS.includes(message.corner) && this.getAttribute("launcher") !== "inline") {
          for (const side of ["top", "bottom", "left", "right"]) this.launcher.style.removeProperty(side);
          this.place(this.launcher, message.corner, message.offset);
        }
      } else if (message.type === "pcific:state" || message.type === "pcific:capabilities") {
        this.dispatchEvent(new CustomEvent(message.type, { bubbles: true, detail: message }));
      } else if (message.type === "pcific:chat-load") {
        void this.chatLoad(message.id);
      } else if (message.type === "pcific:chat-send") {
        void this.chatSend(message.id, message.payload);
      } else if (message.type === "pcific:chat-session") {
        void this.chatSession(message.id);
      } else if (message.type === "pcific:chat-blocked") {
        this.dispatchEvent(new CustomEvent("pcific:message-blocked", { bubbles: true, detail: { verdict: message.verdict } }));
      } else if (message.type === "pcific:problem") {
        // For the shop's developer only: the frame already shows the buyer a neutral line, so nothing is written on the page.
        this.dispatchEvent(new CustomEvent("pcific:problem", { bubbles: true, detail: { message: message.message } }));
      } else if (message.type === "pcific:read" || message.type === "pcific:fill") {
        try {
          const values = message.type === "pcific:read" ? this.read() : this.fill(message.values);
          this.notice.textContent = "";
          this.send({ type: "pcific:reply", id: message.id, values });
        } catch (failure) {
          const error = failure instanceof Problem ? failure.message : "The shop's form could not be read. Check the read and fill pairs on the PCIFIC tag, then try again.";
          this.dispatchEvent(new CustomEvent("pcific:problem", { bubbles: true, detail: { message: error } }));
          this.send({ type: "pcific:reply", id: message.id, error });
        }
      }
    };
  });
}

