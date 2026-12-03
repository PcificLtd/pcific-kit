import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { createUi, redactSecrets } from "./ui.js";

function createMemoryStream(isTTY: boolean) {
  const chunks: string[] = [];

  // SAFETY: Extending a PassThrough stream instance with TTY properties for unit testing createUi.
  const stream = new PassThrough() as PassThrough & {
    isTTY?: boolean;
    columns?: number;
    isRaw?: boolean;
    setRawMode?: (mode: boolean) => void;
  };

  stream.isTTY = isTTY;
  stream.columns = 80;
  stream.isRaw = false;
  stream.setRawMode = (mode: boolean) => {
    stream.isRaw = mode;
  };

  stream.on("data", (chunk: Buffer) => {
    chunks.push(chunk.toString("utf8"));
  });

  return {
    stream,
    read: () => chunks.join(""),
  };
}

describe("ui", () => {
  it("redacts test keys, live keys, and webhook secrets anywhere in strings", () => {
    const raw =
      "Authorization: Bearer pcific_test_9911aaBB_cc and pcific_live_SUPERSECRET-99 and whsec_9f8e7d6c_ABC-123";

    const redacted = redactSecrets(raw);
    expect(redacted).not.toContain("9911aaBB_cc");
    expect(redacted).not.toContain("SUPERSECRET-99");
    expect(redacted).not.toContain("9f8e7d6c_ABC-123");
    expect(redacted).toContain("pcific_test_[REDACTED]");
    expect(redacted).toContain("pcific_live_[REDACTED]");
    expect(redacted).toContain("whsec_[REDACTED]");
  });

  it("produces zero ANSI codes or spinner redraws in plain/CI mode and redacts secrets", async () => {
    const out = createMemoryStream(false);
    const err = createMemoryStream(false);

    const ui = createUi({
      stdout: out.stream,
      stderr: err.stream,
      env: { CI: "true" },
    });

    expect(ui.plain).toBe(true);
    expect(ui.interactive).toBe(false);

    ui.header("Init", "Testing plain output");
    ui.step("Checking pcific_test_secretvalue123");
    const spin = ui.spinner("Waiting");
    spin.succeed("Done");
    ui.box("Code", ["ABCD-EFGH"]);
    ui.error("Boom pcific_live_do_not_show", "Try again");

    const choice = await ui.select("Pick mode", [
      { value: "copy", label: "Copy" },
      { value: "package", label: "Package" },
    ]);

    expect(choice).toBe("copy");

    const stdoutText = out.read();
    const stderrText = err.read();
    expect(stdoutText).not.toContain(`${String.fromCharCode(0x1b)}[`);
    expect(stdoutText).not.toContain("\r");
    expect(stdoutText).not.toContain("secretvalue123");
    expect(stdoutText).toContain("[ok] Done");
    expect(stderrText).not.toContain("do_not_show");
    expect(stderrText).toContain("[error]");
  });

  it("emits redacted JSON cleanly in --json mode", () => {
    const out = createMemoryStream(true);
    const ui = createUi({ stdout: out.stream, json: true });

    ui.header("Hidden in JSON");
    ui.ok("Also hidden");
    ui.emitJson({
      ok: true,
      leaked: "pcific_test_verysecret99",
      nested: [{ key: "pcific_live_abc123" }],
    });

    const parsed = JSON.parse(out.read());
    expect(parsed).toEqual({
      ok: true,
      leaked: "pcific_test_[REDACTED]",
      nested: [{ key: "pcific_live_[REDACTED]" }],
    });
  });

  it("restores terminal raw mode and cursor after interactive arrow+enter select", async () => {
    const input = createMemoryStream(true);
    const out = createMemoryStream(true);

    const ui = createUi({
      stdin: input.stream,
      stdout: out.stream,
      env: {},
    });

    expect(ui.interactive).toBe(true);

    const pending = ui.select("Mode", [
      { value: "copy", label: "Copy" },
      { value: "package", label: "Package" },
    ]);

    // Move down once to "package", then press Enter.
    input.stream.write("\x1b[B");
    input.stream.write("\r");

    const picked = await pending;
    expect(picked).toBe("package");
    expect(input.stream.isRaw).toBe(false);
    expect(out.read()).toContain("\x1b[?25h");
  });
});
