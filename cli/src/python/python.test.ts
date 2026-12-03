import { execFile, execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { signWebhookPayload } from "../webhooks/events.js";
import { renderPythonClient } from "./template.js";

const execFileAsync = promisify(execFile);

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "pcific-python-test-"));
  tempDirs.push(dir);

  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

function isAddressInfo(address: string | AddressInfo | null): address is AddressInfo {
  return address !== null && typeof address === "object";
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

describe("renderPythonClient", () => {
  it("renders a valid zero-dependency Python 3.10+ module with the required generation header", () => {
    const source = renderPythonClient({
      generatedDate: "2026-12-03",
      defaultBaseUrl: "https://business.pcific.ai",
    });

    expect(source.startsWith("# @pcific-generated 2026-12-03 mode=copy lang=python\n")).toBe(true);

    const dir = makeTempDir();
    const pyPath = join(dir, "pcific_client.py");
    writeFileSync(pyPath, source, "utf8");

    // Syntax check via python3 -m py_compile
    execFileSync("python3", ["-m", "py_compile", pyPath], { stdio: "pipe" });
  });

  it("executes real Python tests against a local mock HTTP server covering auth, retries with identical bytes + Idempotency-Key, error parsing, tools, and cross-language webhook HMAC verification", async () => {
    const dir = makeTempDir();
    const pyPath = join(dir, "pcific_client.py");
    writeFileSync(pyPath, renderPythonClient({ generatedDate: "2026-12-03" }), "utf8");

    const askAttempts: Array<{ idempotencyKey: string | undefined; rawBody: string }> = [];
    let safeguardPolls = 0;
    let orbitPolls = 0;
    let multipartSeen = "";

    const server = createServer(async (req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const rawBuf = await readBody(req);
      const rawText = rawBuf.toString("utf8");

      if (url.pathname === "/api/v1/key") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ kind: "test", marketplace: { id: url.searchParams.get("marketplaceId") } }));

        return;
      }

      if (url.pathname === "/api/v1/ask-pcific") {
        const rawIdempotency = req.headers["idempotency-key"];
        askAttempts.push({
          idempotencyKey: Array.isArray(rawIdempotency) ? rawIdempotency[0] : rawIdempotency,
          rawBody: rawText,
        });

        if (askAttempts.length === 1) {
          res.writeHead(429, { "content-type": "application/json", "retry-after": "0" });
          res.end(JSON.stringify({ code: "RATE_LIMITED", error: "Slow down", tryThis: "Retry shortly." }));

          return;
        }

        if (askAttempts.length === 2) {
          res.writeHead(503, { "content-type": "application/json" });
          res.end(JSON.stringify({ code: "TEMPORARILY_UNAVAILABLE", error: "Retry" }));

          return;
        }

        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ answer: "Ships within 2 business days." }));

        return;
      }

      if (url.pathname === "/api/v1/message-check") {
        res.writeHead(422, { "content-type": "application/json", "x-request-id": "req_py_422" });
        res.end(
          JSON.stringify({
            code: "INVALID_FIELD",
            error: "text must not be empty.",
            tryThis: "Provide a non-empty message string.",
            problems: [{ path: "/text", problem: "Empty string", tryThis: "Pass message text." }],
          }),
        );

        return;
      }

      if (req.method === "POST" && url.pathname === "/api/v1/safeguard/reviews") {
        res.writeHead(202, { "content-type": "application/json" });
        res.end(JSON.stringify({ reviewId: "sg_py_1", status: "queued" }));

        return;
      }

      if (req.method === "GET" && url.pathname === "/api/v1/safeguard/reviews/sg_py_1") {
        safeguardPolls += 1;
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            reviewId: "sg_py_1",
            status: safeguardPolls >= 2 ? "done" : "running",
            verdict: "allow",
          }),
        );

        return;
      }

      if (req.method === "POST" && url.pathname === "/api/v1/listings") {
        res.writeHead(202, { "content-type": "application/json" });
        res.end(JSON.stringify({ runId: "orb_py_1", status: "queued" }));

        return;
      }

      if (req.method === "GET" && url.pathname === "/api/v1/listings/orb_py_1") {
        orbitPolls += 1;
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            runId: "orb_py_1",
            status: orbitPolls >= 2 ? "listing" : "running",
            processing: orbitPolls < 2,
          }),
        );

        return;
      }

      if (req.method === "POST" && url.pathname === "/api/v1/dispute-pack/listings") {
        multipartSeen = `${req.headers["content-type"] ?? ""}::${rawText}`;
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ stored: true }));

        return;
      }

      if (req.method === "PUT" && url.pathname === "/api/v1/schema-draft/categories/Phones") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ category: "Phones", parent: url.searchParams.get("parent"), fieldCount: 1 }));

        return;
      }

      if (req.method === "POST" && url.pathname === "/api/v1/schema-versions") {
        res.writeHead(201, { "content-type": "application/json" });
        res.end(JSON.stringify({ version: 5 }));

        return;
      }

      if (req.method === "GET" && url.pathname === "/api/v1/webhooks") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ endpoints: [], eventTypes: ["orbit.finished"] }));

        return;
      }

      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ code: "NOT_FOUND", error: "unknown route" }));
    });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });

    const address = server.address();

    if (!isAddressInfo(address)) {
      throw new Error("Expected TCP AddressInfo from local mock server.");
    }

    const port = address.port;
    const baseUrl = `http://127.0.0.1:${port}`;

    // Cross-language webhook signature generated in Node and verified in Python
    const webhookSecret = "whsec_cross_lang_test_secret";
    const webhookBody = JSON.stringify({ id: "evt_1", type: "dispute_pack.ready", test: true });
    const webhookTimestamp = 1_700_000_000;
    const nodeSignature = signWebhookPayload(webhookBody, webhookSecret, webhookTimestamp);

    const runnerPath = join(dir, "run_checks.py");
    writeFileSync(
      runnerPath,
      `
import json
import sys
sys.path.insert(0, ${JSON.stringify(dir)})

import pcific_client as pc

# 1. Auth resolution & live-outside-prod warning
warnings_seen = []
auth_live = pc.resolve_pcific_auth(
    env={"PCIFIC_MODE": "live", "PCIFIC_LIVE_KEY": "pcific_live_abc", "NODE_ENV": "development"},
    warn=warnings_seen.append,
)
assert auth_live.mode == "live"
assert len(warnings_seen) == 1

try:
    pc.resolve_pcific_auth(env={"PCIFIC_MODE": "staging"})
    raise AssertionError("expected PcificConfigError")
except pc.PcificConfigError as err:
    assert err.code == "INVALID_PCIFIC_MODE"

# 2. Client calls, retries, polling, multipart, schemas, webhooks
client = pc.create_pcific_client(
    test_key="pcific_test_py_123",
    marketplace_id="shop_py_7",
    base_url=${JSON.stringify(baseUrl)},
    base_delay=0.001,
    max_delay=0.002,
    sleep=lambda _s: None,
)

key_info = client.account_get_key()
assert key_info["marketplace"]["id"] == "shop_py_7"

ask_res = client.ask_pcific({"question": "How fast is shipping?"})
assert ask_res["answer"] == "Ships within 2 business days."

# 3. Structured API error parsing
try:
    client.message_check({"text": ""})
    raise AssertionError("expected PcificApiError")
except pc.PcificApiError as err:
    assert err.status == 422
    assert err.code == "INVALID_FIELD"
    assert err.request_id == "req_py_422"
    assert len(err.problems) == 1
    assert "Next step:" in str(err)

# 4. Polling helpers
sg = client.safeguard_wait_for_review({"listing": {"title": "Watch"}}, poll_interval=0.001)
assert sg["status"] == "done"

orb = client.orbit_wait_for_listing({"notes": "Mint watch"}, poll_interval=0.001)
assert orb["status"] == "listing"

# 5. Multipart dispute pack upload
dp = client.dispute_pack_push_listing(
    listing_ref="lst_1",
    listing={"title": "Watch"},
    photos=[("front.jpg", b"FAKEJPEG", "image/jpeg")],
)
assert dp["stored"] is True

# 6. Schema & webhooks helpers
put_res = client.schema_put_category("Phones", {"type": "object"}, parent="Electronics")
assert put_res["parent"] == "Electronics"
pub_res = client.schema_publish(about="Phones shop")
assert pub_res["version"] == 5
wh = client.webhooks_list()
assert "orbit.finished" in wh["eventTypes"]

# 7. Cross-language webhook HMAC verification
ok = pc.verify_webhook_signature(
    ${JSON.stringify(webhookBody)},
    ${JSON.stringify(nodeSignature)},
    ${JSON.stringify(webhookSecret)},
    now=${webhookTimestamp + 10},
)
assert bool(ok) is True and ok.valid is True and ok.timestamp == ${webhookTimestamp}

tampered = pc.verify_webhook_signature(
    ${JSON.stringify(webhookBody + " ")},
    ${JSON.stringify(nodeSignature)},
    ${JSON.stringify(webhookSecret)},
    now=${webhookTimestamp + 10},
)
assert bool(tampered) is False and tampered.reason == "signature_mismatch"

expired = pc.verify_webhook_signature(
    ${JSON.stringify(webhookBody)},
    ${JSON.stringify(nodeSignature)},
    ${JSON.stringify(webhookSecret)},
    now=${webhookTimestamp + 500},
)
assert bool(expired) is False and expired.reason == "timestamp_out_of_range"

bad_hdr = pc.verify_webhook_signature(
    ${JSON.stringify(webhookBody)},
    "t=notanumber,v1=bad",
    ${JSON.stringify(webhookSecret)},
    now=${webhookTimestamp},
)
assert bool(bad_hdr) is False and bad_hdr.reason == "invalid_header"

print("PYTHON_OK")
`,
      "utf8",
    );

    try {
      const { stdout: output } = await execFileAsync("python3", [runnerPath], { encoding: "utf8" });
      expect(output.trim()).toBe("PYTHON_OK");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    // Verify retries reused the EXACT same Idempotency-Key and EXACT same raw bytes
    expect(askAttempts).toHaveLength(3);
    expect(askAttempts[0].idempotencyKey).toBeTruthy();
    expect(askAttempts[1].idempotencyKey).toBe(askAttempts[0].idempotencyKey);
    expect(askAttempts[2].idempotencyKey).toBe(askAttempts[0].idempotencyKey);
    expect(askAttempts[1].rawBody).toBe(askAttempts[0].rawBody);
    expect(askAttempts[2].rawBody).toBe(askAttempts[0].rawBody);
    expect(multipartSeen).toContain("multipart/form-data; boundary=");
    expect(multipartSeen).toContain("FAKEJPEG");
  });
});
