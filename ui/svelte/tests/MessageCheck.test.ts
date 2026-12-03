/** @vitest-environment jsdom */
import { mount, tick, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage, ChatSendPayload, InitMessage } from "../../shared/embed/protocol";
import { resolveTheme } from "../../shared/theme";
import { liveApi, Refusal, type Api, type Json } from "../../shared/frame/api";
import { FRAME_CONTEXT_KEY, type FrameApi } from "../frame/frameContext.svelte";
import MessageCheck from "../frame/tools/MessageCheck.svelte";

/** A promise the test answers when it chooses, like a slow messages-url. */
type Deferred = { promise: Promise<ChatMessage[]>; resolve: (messages: ChatMessage[]) => void };

function deferred(): Deferred {
  let resolve: (messages: ChatMessage[]) => void = () => {};

  const promise = new Promise<ChatMessage[]>((done) => {
    resolve = done;
  });

  return { promise, resolve };
}

const READER_WARNING = {
  title: "Keep your payment safe",
  body: "Contact details were hidden.",
  label: "Contact detail hidden",
};

const INIT: InitMessage = {
  type: "pcific:init",
  theme: {},
  logo: "",
  session: "pes_test",
  title: "",
  orbit: {},
  launcher: false,
  simulate: false,
  inheritedFont: "",
  item: {},
  chat: { hasMessagesUrl: true, hasSendUrl: true, pollSeconds: 1 },
};

/** What PCIFIC answers each path with, parsed by the frame's own schema as the live API does. */
type Answer = (path: string, body: Json | undefined) => Promise<Json>;

/** The frame's link to the shop page and PCIFIC, as Shell gives it, with each side faked. */
function fakeFrame(answer: Answer) {
  const paths: string[] = [];
  const refreshes = new Set<() => void>();
  const chatLoad = vi.fn<() => Promise<ChatMessage[]>>();
  const chatSend = vi.fn<(payload: ChatSendPayload) => Promise<ChatMessage | null>>();
  const problem = vi.fn<(message: string) => void>();

  const api: Api = {
    json: async (_method, path, schema, body) => {
      paths.push(path);

      return schema.parse(await answer(path, body));
    },
    upload: () => Promise.reject(new Error("The chat uploads nothing.")),
    stream: () => Promise.reject(new Error("The chat streams nothing.")),
  };

  const frame: FrameApi = {
    init: INIT,
    api,
    theme: resolveTheme({}, false),
    chatSession: {
      conversationId: "conv_1",
      senderId: "buyer_1",
      orderPlaced: false,
      readerWarning: READER_WARNING,
    },
    read: async () => ({}),
    fill: async () => {},
    chatLoad,
    chatSend,
    chatBlocked: () => {},
    problem,
    onChatPush: () => () => {},
    onChatRefresh: (handler) => {
      refreshes.add(handler);

      return () => {
        refreshes.delete(handler);
      };
    },
    state: () => {},
    close: () => {},
  };

  return {
    frame,
    paths,
    chatLoad,
    chatSend,
    problem,
    refresh: () => refreshes.forEach((handler) => handler()),
  };
}

let container: HTMLDivElement;

let mounted: ReturnType<typeof mount> | null = null;

async function flush() {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  await tick();
}

async function mountChat(frame: FrameApi) {
  mounted = mount(MessageCheck, {
    target: container,
    context: new Map([[FRAME_CONTEXT_KEY, frame]]),
  });
  await flush();
}

function bubbles(): string[] {
  return Array.from(container.querySelectorAll("article")).map(
    (article) => article.querySelector("p")?.textContent ?? "",
  );
}

async function send(text: string) {
  const input = container.querySelector("textarea");
  const form = container.querySelector("form");

  if (!input || !form) throw new Error("Expected the composer");

  input.value = text;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await tick();
  form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  await flush();
}

const SELLER_MASKED: ChatMessage = {
  id: "m1",
  senderId: "seller_9",
  senderName: "Hannah",
  text: "Text me on [phone hidden]",
  warn: true,
};

const OWN_RAW: ChatMessage = {
  id: "m2",
  senderId: "buyer_1",
  senderName: "Alex",
  text: "My number is 07700 900456",
};

const noAnswer: Answer = (path) => Promise.reject(new Error(`No answer for ${path} in this test.`));

beforeEach(() => {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
  });
  Element.prototype.scrollTo = () => {};

  window.sessionStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  mounted = null;
});

afterEach(async () => {
  if (mounted) await unmount(mounted);
  mounted = null;
  container.remove();
  vi.useRealTimers();
});

describe("<pcific-chat> frame (Svelte 5)", () => {
  it("shows what messages-url returns: the viewer's own message as written and someone else's masked, and never calls present", async () => {
    const fake = fakeFrame(noAnswer);
    fake.chatLoad.mockResolvedValue([SELLER_MASKED, OWN_RAW]);
    await mountChat(fake.frame);

    expect(bubbles()).toEqual(["Text me on phone hidden", "My number is 07700 900456"]);
    expect(container.querySelector("article[data-sender='other']")?.textContent).toContain(
      "Contact detail hidden",
    );
    expect(container.querySelector("article[data-sender='self']")?.textContent).not.toContain(
      "Contact detail hidden",
    );
    expect(container.querySelector("[role='dialog']")?.textContent).toContain(
      "Keep your payment safe",
    );
    expect(fake.paths).not.toContain("message-check/present");
  });

  it("shows a warned message's label once, without a second warning sign next to the frame's own shield", async () => {
    const fake = fakeFrame(noAnswer);
    fake.chatLoad.mockResolvedValue([
      { ...SELLER_MASKED, label: "⚠ Keep payment and contact on Threadloop." },
    ]);
    await mountChat(fake.frame);

    const tag = container.querySelector("article[data-sender='other'] svg + span");
    expect(tag?.textContent).toBe("Keep payment and contact on Threadloop.");
    expect(container.querySelector("article[data-sender='other']")?.textContent).not.toContain("⚠");
  });

  it("shows the sender their own just-sent message as written, even when the reader sees it masked", async () => {
    const fake = fakeFrame(async () => ({
      id: "flag_1",
      checkId: "chk_1",
      verdict: "mask_warn",
      shadow: false,
      enforce: true,
      maskedText: "Email me at [email hidden]",
      readerWarning: READER_WARNING,
      senderWarning: { title: "Contact details were hidden", body: "Keep chatting here." },
      receipt: "mcr1.x",
    }));

    fake.chatLoad.mockResolvedValue([]);
    fake.chatSend.mockImplementation(async (payload) => ({
      id: "m_9",
      senderId: "buyer_1",
      text: payload.text,
    }));
    await mountChat(fake.frame);

    await send("Email me at alex@example.com");

    expect(fake.chatSend).toHaveBeenCalledWith(
      expect.objectContaining({
        text: "Email me at alex@example.com",
        maskedText: "Email me at [email hidden]",
      }),
    );
    expect(bubbles()).toEqual(["Email me at alex@example.com"]);
    expect(container.textContent).toContain("Contact details were hidden");
  });

  it("shows the buyer a neutral line when PCIFIC refuses, and sends the shop's developer the detail", async () => {
    const fake = fakeFrame(() =>
      Promise.reject(
        new Refusal(
          "Your test keys have made today's 1 AI requests.",
          "Wait until tomorrow, or restore PCIFIC's ceiling under API keys.",
          "TEST_LIMIT",
          429,
        ),
      ),
    );

    fake.chatLoad.mockResolvedValue([]);
    await mountChat(fake.frame);

    await send("Is it still available?");

    expect(container.querySelector("[role='alert']")?.textContent).toContain(
      "Messages can't be sent right now.",
    );
    expect(container.textContent).not.toContain("AI requests");
    expect(container.textContent).not.toContain("API keys");
    expect(fake.problem).toHaveBeenCalledWith(
      expect.stringContaining("Your test keys have made today's 1 AI requests."),
    );
    expect(fake.chatSend).not.toHaveBeenCalled();
  });

  it("shows a neutral line when messages-url fails, and sends the detail to pcific:problem", async () => {
    const fake = fakeFrame(noAnswer);
    fake.chatLoad.mockRejectedValue(
      new Error(
        "Your messages-url answered with status 500. Check /chat/conv_1/messages returns JSON messages for this conversation.",
      ),
    );
    await mountChat(fake.frame);

    expect(container.querySelector("[role='alert']")?.textContent).toContain(
      "Messages can't be loaded right now.",
    );
    expect(container.textContent).not.toContain("status 500");
    expect(fake.problem).toHaveBeenCalledWith(expect.stringContaining("status 500"));
  });

  it("waits while a poll is still running, and never lets an older load hide a newer one or a just-sent message", async () => {
    vi.useFakeTimers();

    const fake = fakeFrame(async () => ({
      id: null,
      checkId: "chk_allow",
      verdict: "allow",
      shadow: false,
      enforce: true,
      maskedText: "Is it boxed?",
      readerWarning: null,
      senderWarning: null,
      receipt: "mcr1.y",
    }));

    fake.chatLoad.mockResolvedValueOnce([SELLER_MASKED]);
    await mountChat(fake.frame);
    expect(bubbles()).toEqual(["Text me on phone hidden"]);

    const slowPoll = deferred();
    fake.chatLoad.mockReturnValueOnce(slowPoll.promise);
    vi.advanceTimersByTime(1000);
    await flush();
    expect(fake.chatLoad).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(3000);
    await flush();
    expect(fake.chatLoad).toHaveBeenCalledTimes(2);

    fake.chatSend.mockResolvedValue({ id: "m_new", senderId: "buyer_1", text: "Is it boxed?" });
    await send("Is it boxed?");
    expect(bubbles()).toEqual(["Text me on phone hidden", "Is it boxed?"]);
    expect(fake.chatSend).toHaveBeenCalledWith(
      expect.objectContaining({ checkId: "chk_allow", maskedText: "Is it boxed?" }),
    );

    slowPoll.resolve([SELLER_MASKED]);
    await flush();
    expect(bubbles()).toEqual(["Text me on phone hidden", "Is it boxed?"]);

    const older = deferred();
    const newer = deferred();
    fake.chatLoad.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    fake.refresh();
    fake.refresh();
    newer.resolve([
      SELLER_MASKED,
      { id: "m_new", senderId: "buyer_1", text: "Is it boxed?" },
      { id: "m_reply", senderId: "seller_9", text: "Yes, boxed." },
    ]);
    older.resolve([SELLER_MASKED]);
    await flush();
    expect(bubbles()).toEqual(["Text me on phone hidden", "Is it boxed?", "Yes, boxed."]);
  });

  it("recovers seamlessly when an open chat session is refused on switch to True ZDR, retrying once on a fresh session with no error banner", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const auth = new Headers(init?.headers).get("authorization");

      if (auth === "Bearer pes_old_non_zdr") {
        return new Response(
          JSON.stringify({
            error: "The embed session in the Authorization header is not recognised.",
            code: "EMBED_SESSION_UNKNOWN",
            tryThis: "Have your shop's server make a new embed session.",
          }),
          { status: 401, headers: { "content-type": "application/json" } },
        );
      }

      return new Response(
        JSON.stringify({
          id: null,
          checkId: "chk_zdr_1",
          verdict: "allow",
          shadow: false,
          enforce: true,
          maskedText: "Is the battery health over 90%?",
          readerWarning: null,
          senderWarning: null,
          receipt: "mcr1.zdr",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });

    vi.stubGlobal("fetch", fetchMock);

    const refreshSession = vi.fn(async () => "pes_fresh_true_zdr");
    const fake = fakeFrame(noAnswer);
    fake.frame.api = liveApi("pes_old_non_zdr", "https://shop.example", refreshSession);
    fake.chatLoad.mockResolvedValue([SELLER_MASKED]);
    fake.chatSend.mockImplementation(async (payload) => ({
      id: "m_zdr",
      senderId: "buyer_1",
      text: payload.text,
    }));

    try {
      await mountChat(fake.frame);
      await send("Is the battery health over 90%?");
      await flush();

      expect(refreshSession).toHaveBeenCalledTimes(1);
      expect(fake.chatSend).toHaveBeenCalledWith(
        expect.objectContaining({
          text: "Is the battery health over 90%?",
          checkId: "chk_zdr_1",
          receipt: "mcr1.zdr",
        }),
      );
      expect(bubbles()).toEqual([
        "Text me on phone hidden",
        "Is the battery health over 90%?",
      ]);
      expect(container.querySelector("[role='alert']")).toBeNull();
      expect(fake.problem).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps the buyer's draft and tells them to reload the page to reconnect when a shop has no session-url and the session is refused", async () => {
    const fake = fakeFrame(() =>
      Promise.reject(
        new Refusal(
          "The embed session in the Authorization header is not recognised.",
          "Have your shop's server make a new embed session.",
          "EMBED_SESSION_UNKNOWN",
          401,
        ),
      ),
    );

    fake.chatLoad.mockResolvedValue([SELLER_MASKED]);
    await mountChat(fake.frame);

    await send("Is the battery health over 90%?");

    const alert = container.querySelector("[role='alert']")?.textContent ?? "";
    expect(alert).toContain("Messages can't be sent right now.");
    expect(alert).toContain("Reload the page to reconnect");
    expect(container.querySelector("textarea")?.value).toBe("Is the battery health over 90%?");
    expect(fake.chatSend).not.toHaveBeenCalled();
    expect(fake.problem).toHaveBeenCalledWith(expect.stringContaining("not recognised"));
  });
});
