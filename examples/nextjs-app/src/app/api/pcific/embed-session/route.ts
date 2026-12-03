import { getPcific, PcificApiError } from "@/lib/pcific";

type EmbedTool = "orbit" | "safeguard" | "ask-pcific" | "pixel-trace" | "message-check";

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

const ALLOWED_TOOLS = new Set<string>([
  "orbit",
  "safeguard",
  "ask-pcific",
  "pixel-trace",
  "message-check",
]);

const DEFAULT_TOOLS: EmbedTool[] = ["safeguard"];

function isAllowedTool(value: JsonValue): value is EmbedTool {
  return typeof value === "string" && ALLOWED_TOOLS.has(value);
}

function parseRequestedTools(raw: JsonValue | undefined): EmbedTool[] | null {
  if (raw === undefined) return [...DEFAULT_TOOLS];

  if (!Array.isArray(raw) || raw.length === 0) return null;

  const tools: EmbedTool[] = [];

  for (const item of raw) {
    if (!isAllowedTool(item)) {
      return null;
    }

    if (!tools.includes(item)) {
      tools.push(item);
    }
  }

  return tools;
}

export async function POST(request: Request) {
  // Verify your signed-in user session here before minting a PCIFIC embed session.
  try {
    const trustedOrigin = process.env.APP_ORIGIN?.trim() || new URL(request.url).origin;
    const secFetchSite = request.headers.get("sec-fetch-site");
    const requestOrigin = request.headers.get("origin");

    if (secFetchSite === "cross-site" || (requestOrigin && requestOrigin !== trustedOrigin)) {
      return Response.json(
        {
          error: "Cross-site embed session requests are not allowed.",
          tryThis: "Call this route from your own app origin and set APP_ORIGIN on the server.",
        },
        { status: 403 },
      );
    }

    // SAFETY: request.json() returns JSON values matching JsonValue; fallback is empty object.
    const body = (await request.json().catch(() => ({}))) as { tools?: JsonValue };
    const tools = parseRequestedTools(body.tools);

    if (!tools) {
      return Response.json(
        {
          error: "One or more requested tools are not allowed.",
          tryThis: "Request only tools listed in ALLOWED_TOOLS.",
        },
        { status: 400 },
      );
    }

    const session = await getPcific().embed.createSession({ origin: trustedOrigin, tools });

    return Response.json(session, { status: 201 });
  } catch (failure) {
    if (failure instanceof PcificApiError) {
      return Response.json(
        { error: failure.error, code: failure.code, tryThis: failure.tryThis },
        { status: failure.status },
      );
    }

    return Response.json(
      {
        error: "Could not create a PCIFIC embed session.",
        tryThis: "Check PCIFIC_TEST_KEY in .env and run npx pcific doctor.",
      },
      { status: 500 },
    );
  }
}
