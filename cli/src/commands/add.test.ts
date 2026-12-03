import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";
import { runCli } from "../bin.js";
import { resolveUiTemplatesDir } from "./add.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "pcific-add-test-"));
  tempDirs.push(dir);

  return dir;
}

function captureStreams() {
  const outChunks: string[] = [];
  const errChunks: string[] = [];
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  stdout.on("data", (chunk: Buffer) => outChunks.push(chunk.toString("utf8")));
  stderr.on("data", (chunk: Buffer) => errChunks.push(chunk.toString("utf8")));

  return {
    stdout,
    stderr,
    out: () => outChunks.join(""),
    err: () => errChunks.join(""),
  };
}

function collectFilesRecursively(dir: string, relBase = ""): string[] {
  const out: string[] = [];

  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = relBase ? `${relBase}/${entry.name}` : entry.name;

    if (entry.isDirectory()) {
      out.push(...collectFilesRecursively(path.join(dir, entry.name), rel));
    } else {
      out.push(rel);
    }
  }

  return out;
}

function assertAllLocalImportsResolve(rootDir: string, filesWritten: string[], label: string): void {
  for (const relFile of filesWritten) {
    if (!relFile.endsWith(".ts") && !relFile.endsWith(".tsx") && !relFile.endsWith(".svelte")) {
      continue;
    }

    const absFile = path.join(rootDir, relFile);
    const content = readFileSync(absFile, "utf8");

    for (const match of content.matchAll(/(?:from|import)\s+["'](\.\.?\/[^"']+)["']/g)) {
      const spec = match[1]!;
      const resolvedBase = path.resolve(path.dirname(absFile), spec);

      const candidates = [
        resolvedBase,
        `${resolvedBase}.ts`,
        `${resolvedBase}.tsx`,
        `${resolvedBase}.svelte`,
        path.join(resolvedBase, "index.ts"),
        path.join(resolvedBase, "index.tsx"),
      ];

      const found = candidates.some((candidate) => existsSync(candidate));
      expect(found, `Missing local import "${spec}" from ${relFile} (${label})`).toBe(true);
    }
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("pcific add <tool...>", () => {
  it("bundles ui/shared, ui/svelte, and ui/react cleanly without node_modules, dist, tests, or lockfiles", () => {
    const uiDir = resolveUiTemplatesDir();
    expect(existsSync(path.join(uiDir, "shared/theme.ts"))).toBe(true);
    expect(existsSync(path.join(uiDir, "shared/emails.ts"))).toBe(true);
    expect(existsSync(path.join(uiDir, "svelte/frame/tools/Safeguard.svelte"))).toBe(true);
    expect(existsSync(path.join(uiDir, "react/frame/tools/Safeguard.tsx"))).toBe(true);

    const bundledFiles = collectFilesRecursively(uiDir);

    for (const rel of bundledFiles) {
      expect(rel).not.toContain("node_modules/");
      expect(rel).not.toContain("dist/");
      expect(rel).not.toContain("package-lock.json");
      expect(rel).not.toMatch(/\.test\.(ts|tsx|js|jsx)$/);
      expect(rel).not.toMatch(/\.spec\.(ts|tsx|js|jsx)$/);
    }
  });

  it("copies only selected Svelte tool + shared helpers + required primitives, installs qrcode ONLY for pixel-trace/orbit, and respects tsconfig path aliases", async () => {
    const dir = makeTempDir();
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({
        name: "svelte-shop",
        devDependencies: { "@sveltejs/kit": "2.0.0", svelte: "5.0.0", typescript: "5.8.0" },
      }),
    );
    writeFileSync(
      path.join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          paths: {
            "$components/*": ["src/components/*"],
          },
        },
      }),
    );
    mkdirSync(path.join(dir, "src"), { recursive: true });

    const installedPackages: string[][] = [];
    const sgStreams = captureStreams();

    const sgCode = await runCli(["add", "safeguard", "--json"], {
      cwd: dir,
      env: {},
      uiOptions: { stdout: sgStreams.stdout, stderr: sgStreams.stderr },
      runPackageManager: async (_cwd, _cmd, args) => {
        installedPackages.push(args);
      },
    });

    expect(sgCode).toBe(0);

    // SAFETY: pcific add --json emits structured JSON output.
    const sgJson = JSON.parse(sgStreams.out()) as {
      ok: boolean;
      target: string;
      filesWritten: string[];
      peerDependencies: string[];
    };

    expect(sgJson.ok).toBe(true);
    expect(sgJson.target).toBe("svelte");
    expect(existsSync(path.join(dir, "src/components/pcific/svelte/frame/tools/Safeguard.svelte"))).toBe(true);
    expect(existsSync(path.join(dir, "src/components/pcific/svelte/frame/tools/CheckingSteps.svelte"))).toBe(true);
    expect(existsSync(path.join(dir, "src/components/pcific/shared/theme.ts"))).toBe(true);
    expect(existsSync(path.join(dir, "src/components/pcific/svelte/frame/ui/ScoreRing.svelte"))).toBe(true);
    expect(existsSync(path.join(dir, "src/components/pcific/PcificFrame.svelte"))).toBe(true);
    expect(existsSync(path.join(dir, "src/components/pcific/PcificSafeguard.svelte"))).toBe(true);
    // Unrequested tools and qrcode helpers must NOT be copied
    expect(existsSync(path.join(dir, "src/components/pcific/svelte/frame/tools/Ask.svelte"))).toBe(false);
    expect(existsSync(path.join(dir, "src/components/pcific/svelte/lib/QrCode.svelte"))).toBe(false);
    expect(sgJson.peerDependencies).not.toContain("qrcode");
    expect(installedPackages.flat()).not.toContain("qrcode");

    // Path alias rewritten cleanly when tsconfig has matching alias
    const sgSource = readFileSync(
      path.join(dir, "src/components/pcific/svelte/frame/tools/Safeguard.svelte"),
      "utf8",
    );

    expect(sgSource).toContain("@pcific-generated");
    expect(sgSource).toContain("$components/pcific/");

    // Adding pixel-trace DOES copy QrCode.svelte and installs qrcode
    const ptStreams = captureStreams();

    const ptCode = await runCli(["add", "pixel-trace", "--json"], {
      cwd: dir,
      env: {},
      uiOptions: { stdout: ptStreams.stdout, stderr: ptStreams.stderr },
      runPackageManager: async (_cwd, _cmd, args) => {
        installedPackages.push(args);
      },
    });

    expect(ptCode).toBe(0);
    // SAFETY: pcific add --json emits structured JSON output.
    const ptJson = JSON.parse(ptStreams.out()) as { peerDependencies: string[] };
    expect(existsSync(path.join(dir, "src/components/pcific/svelte/frame/tools/PixelTrace.svelte"))).toBe(true);
    expect(existsSync(path.join(dir, "src/components/pcific/svelte/frame/tools/PhoneCapture.svelte"))).toBe(true);
    expect(existsSync(path.join(dir, "src/components/pcific/svelte/lib/QrCode.svelte"))).toBe(true);
    expect(ptJson.peerDependencies).toContain("qrcode");
    expect(installedPackages.flat()).toContain("qrcode");
  });

  it("copies real native React 18/19 components from ui/react + ui/shared for Next.js/React repos, installs qrcode ONLY for pixel-trace/orbit, and resolves all imports", async () => {
    const dir = makeTempDir();
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({
        name: "next-shop",
        dependencies: { next: "15.0.0", react: "19.0.0", "react-dom": "19.0.0" },
        devDependencies: { typescript: "5.8.0" },
      }),
    );
    writeFileSync(path.join(dir, "tsconfig.json"), "{}");
    mkdirSync(path.join(dir, "src", "app"), { recursive: true });

    let pmCalled = false;
    const sgStreams = captureStreams();

    const sgCode = await runCli(["add", "safeguard", "emails", "--skip-install", "--json"], {
      cwd: dir,
      env: {},
      uiOptions: { stdout: sgStreams.stdout, stderr: sgStreams.stderr },
      runPackageManager: async () => {
        pmCalled = true;
      },
    });

    expect(sgCode).toBe(0);
    expect(pmCalled).toBe(false);

    // SAFETY: pcific add --json emits structured JSON output.
    const sgJson = JSON.parse(sgStreams.out()) as {
      ok: boolean;
      target: string;
      filesWritten: string[];
      peerDependencies: string[];
    };

    expect(sgJson.ok).toBe(true);
    expect(sgJson.target).toBe("react");
    expect(sgJson.peerDependencies).toContain("lucide-react");
    expect(sgJson.peerDependencies).toContain("zod");
    expect(sgJson.peerDependencies).toContain("classnames");
    expect(sgJson.peerDependencies).toContain("motion");
    expect(sgJson.peerDependencies).not.toContain("qrcode");

    const frameHostPath = path.join(dir, "src/components/pcific/PcificFrame.tsx");
    const sgWrapperPath = path.join(dir, "src/components/pcific/PcificSafeguard.tsx");
    const sgToolPath = path.join(dir, "src/components/pcific/react/frame/tools/Safeguard.tsx");
    const sharedThemePath = path.join(dir, "src/components/pcific/shared/theme.ts");
    const emailsEntryPath = path.join(dir, "src/components/pcific/emails.ts");
    const sharedEmailsPath = path.join(dir, "src/components/pcific/shared/emails.ts");

    expect(existsSync(frameHostPath)).toBe(true);
    expect(existsSync(sgWrapperPath)).toBe(true);
    expect(existsSync(sgToolPath)).toBe(true);
    expect(existsSync(sharedThemePath)).toBe(true);
    expect(existsSync(emailsEntryPath)).toBe(true);
    expect(existsSync(sharedEmailsPath)).toBe(true);
    // Unrequested tools and QrCode must NOT be copied for safeguard alone
    expect(existsSync(path.join(dir, "src/components/pcific/react/frame/tools/Ask.tsx"))).toBe(false);
    expect(existsSync(path.join(dir, "src/components/pcific/react/lib/QrCode.tsx"))).toBe(false);

    const sgWrapperText = readFileSync(sgWrapperPath, "utf8");
    expect(sgWrapperText).toContain('"use client"');
    expect(sgWrapperText).toContain("./PcificFrame");
    expect(sgWrapperText).toContain("./react/frame/tools/Safeguard");

    const frameHostText = readFileSync(frameHostPath, "utf8");
    expect(frameHostText).toContain('"use client"');
    expect(frameHostText).toContain("FrameContext.Provider");
    expect(frameHostText).toContain("resolveTheme");

    const sharedEmailsText = readFileSync(sharedEmailsPath, "utf8");
    expect(sharedEmailsText).toContain("claim-photos");

    // Adding orbit DOES copy QrCode.tsx and requests qrcode peer dep
    const orbitStreams = captureStreams();

    const orbitCode = await runCli(["add", "orbit", "--skip-install", "--json"], {
      cwd: dir,
      env: {},
      uiOptions: { stdout: orbitStreams.stdout, stderr: orbitStreams.stderr },
    });

    expect(orbitCode).toBe(0);
    // SAFETY: pcific add --json emits structured JSON output.
    const orbitJson = JSON.parse(orbitStreams.out()) as { peerDependencies: string[] };
    expect(orbitJson.peerDependencies).toContain("qrcode");
    expect(existsSync(path.join(dir, "src/components/pcific/PcificOrbit.tsx"))).toBe(true);
    expect(existsSync(path.join(dir, "src/components/pcific/react/frame/tools/Orbit.tsx"))).toBe(true);
    expect(existsSync(path.join(dir, "src/components/pcific/react/lib/QrCode.tsx"))).toBe(true);

    // Every relative import in every file copied for every single React tool must resolve on disk
    for (const tool of ["safeguard", "orbit", "ask", "pixel-trace", "trust", "chat"] as const) {
      const toolDir = makeTempDir();
      writeFileSync(
        path.join(toolDir, "package.json"),
        JSON.stringify({ name: `react-${tool}`, dependencies: { react: "19.0.0", "react-dom": "19.0.0" } }),
      );
      const streams = captureStreams();

      const code = await runCli(["add", tool, "--skip-install", "--json"], {
        cwd: toolDir,
        env: {},
        uiOptions: { stdout: streams.stdout, stderr: streams.stderr },
      });

      expect(code).toBe(0);
      // SAFETY: pcific add --json emits structured JSON output.
      const json = JSON.parse(streams.out()) as { filesWritten: string[]; target: string };
      expect(json.target).toBe("react");
      assertAllLocalImportsResolve(toolDir, json.filesWritten, `react:${tool}`);
    }
  });

  it("refuses to overwrite hand-written files without @pcific-generated unless --force is passed", async () => {
    const dir = makeTempDir();
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "react-safe", dependencies: { react: "19.0.0" } }),
    );
    writeFileSync(path.join(dir, "tsconfig.json"), "{}");
    mkdirSync(path.join(dir, "components", "pcific"), { recursive: true });

    const custom = "// custom hand-written component\nexport const Custom = () => null;\n";
    writeFileSync(path.join(dir, "components/pcific/PcificSafeguard.tsx"), custom, "utf8");

    const skipStreams = captureStreams();

    const skipCode = await runCli(["add", "safeguard", "--skip-install", "--json"], {
      cwd: dir,
      env: {},
      uiOptions: { stdout: skipStreams.stdout, stderr: skipStreams.stderr },
    });

    expect(skipCode).toBe(0);
    // SAFETY: pcific add --json emits structured JSON output.
    const skipJson = JSON.parse(skipStreams.out()) as { filesSkipped: string[] };
    expect(skipJson.filesSkipped).toContain("components/pcific/PcificSafeguard.tsx");
    expect(readFileSync(path.join(dir, "components/pcific/PcificSafeguard.tsx"), "utf8")).toBe(
      custom,
    );

    const forceStreams = captureStreams();

    const forceCode = await runCli(["add", "safeguard", "--skip-install", "--force", "--json"], {
      cwd: dir,
      env: {},
      uiOptions: { stdout: forceStreams.stdout, stderr: forceStreams.stderr },
    });

    expect(forceCode).toBe(0);
    expect(readFileSync(path.join(dir, "components/pcific/PcificSafeguard.tsx"), "utf8")).toContain(
      "@pcific-generated",
    );
  });

  it("generates Svelte 5 frame host + entry wrappers with working imports for all 6 tools and copies shared theme files for standalone emails", async () => {
    const dir = makeTempDir();
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({
        name: "svelte-trust-shop",
        devDependencies: { "@sveltejs/kit": "2.0.0", svelte: "5.0.0", typescript: "5.8.0" },
      }),
    );
    mkdirSync(path.join(dir, "src"), { recursive: true });

    const trustStreams = captureStreams();

    const trustCode = await runCli(["add", "trust", "--skip-install", "--json"], {
      cwd: dir,
      env: {},
      uiOptions: { stdout: trustStreams.stdout, stderr: trustStreams.stderr },
    });

    expect(trustCode).toBe(0);

    // Frame context provider + ready-to-render wrapper + barrel must be generated
    const frameHostPath = path.join(dir, "src/components/pcific/PcificFrame.svelte");
    const trustWrapperPath = path.join(dir, "src/components/pcific/PcificTrust.svelte");
    const barrelPath = path.join(dir, "src/components/pcific/index.ts");

    expect(existsSync(frameHostPath)).toBe(true);
    expect(existsSync(trustWrapperPath)).toBe(true);
    expect(existsSync(barrelPath)).toBe(true);

    const frameHostSource = readFileSync(frameHostPath, "utf8");
    expect(frameHostSource).toContain("setFrameContext");
    expect(frameHostSource).toContain("resolveTheme");

    const trustWrapperSource = readFileSync(trustWrapperPath, "utf8");
    expect(trustWrapperSource).toContain("PcificFrame.svelte");
    expect(trustWrapperSource).toContain("svelte/frame/tools/Trust.svelte");

    const barrelSource = readFileSync(barrelPath, "utf8");
    expect(barrelSource).toContain("PcificFrame");
    expect(barrelSource).toContain("PcificTrust");

    // Transitive local imports required by embed/protocol.ts & theme.ts must exist
    expect(existsSync(path.join(dir, "src/components/pcific/shared/embed/fields.ts"))).toBe(true);
    expect(existsSync(path.join(dir, "src/components/pcific/shared/lib/zodConfig.ts"))).toBe(true);

    // Adding orbit must include qrcode peer dep because PhoneCapture uses QrCode.svelte
    const orbitStreams = captureStreams();

    const orbitCode = await runCli(["add", "orbit", "--skip-install", "--json"], {
      cwd: dir,
      env: {},
      uiOptions: { stdout: orbitStreams.stdout, stderr: orbitStreams.stderr },
    });

    expect(orbitCode).toBe(0);
    // SAFETY: pcific add --json emits structured JSON output.
    const orbitJson = JSON.parse(orbitStreams.out()) as { peerDependencies: string[] };
    expect(orbitJson.peerDependencies).toContain("qrcode");
    expect(existsSync(path.join(dir, "src/components/pcific/PcificOrbit.svelte"))).toBe(true);

    // Standalone `pcific add emails` must copy emails.ts + shared/emails.ts + shared/theme.ts + shared/embed/fields.ts
    const emailDir = makeTempDir();
    writeFileSync(
      path.join(emailDir, "package.json"),
      JSON.stringify({ name: "email-only-shop", dependencies: { express: "5.0.0" } }),
    );
    const emailStreams = captureStreams();

    const emailCode = await runCli(["add", "emails", "--skip-install", "--json"], {
      cwd: emailDir,
      env: {},
      uiOptions: { stdout: emailStreams.stdout, stderr: emailStreams.stderr },
    });

    expect(emailCode).toBe(0);
    // SAFETY: pcific add --json emits structured JSON output.
    const emailJson = JSON.parse(emailStreams.out()) as { filesWritten: string[]; peerDependencies: string[] };
    expect(emailJson.peerDependencies).toContain("zod");
    expect(existsSync(path.join(emailDir, "components/pcific/emails.ts"))).toBe(true);
    expect(existsSync(path.join(emailDir, "components/pcific/shared/emails.ts"))).toBe(true);
    expect(existsSync(path.join(emailDir, "components/pcific/shared/theme.ts"))).toBe(true);
    expect(existsSync(path.join(emailDir, "components/pcific/shared/embed/fields.ts"))).toBe(true);
    assertAllLocalImportsResolve(emailDir, emailJson.filesWritten, "emails");

    // Every relative import in every file copied for every single Svelte tool must resolve on disk
    for (const tool of ["safeguard", "orbit", "ask", "pixel-trace", "trust", "chat"] as const) {
      const toolDir = makeTempDir();
      writeFileSync(
        path.join(toolDir, "package.json"),
        JSON.stringify({ name: `svelte-${tool}`, devDependencies: { svelte: "5.0.0" } }),
      );
      const streams = captureStreams();

      const code = await runCli(["add", tool, "--skip-install", "--json"], {
        cwd: toolDir,
        env: {},
        uiOptions: { stdout: streams.stdout, stderr: streams.stderr },
      });

      expect(code).toBe(0);
      // SAFETY: pcific add --json emits structured JSON output.
      const json = JSON.parse(streams.out()) as { filesWritten: string[]; target: string };
      expect(json.target).toBe("svelte");
      assertAllLocalImportsResolve(toolDir, json.filesWritten, `svelte:${tool}`);
    }
  });

  it("generates <pcific-*> web-component wrappers for plain non-React/non-Svelte repos", async () => {
    const dir = makeTempDir();
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: "plain-shop", dependencies: { express: "5.0.0" } }),
    );
    writeFileSync(path.join(dir, "tsconfig.json"), "{}");

    const streams = captureStreams();

    const code = await runCli(["add", "safeguard", "--skip-install", "--json"], {
      cwd: dir,
      env: {},
      uiOptions: { stdout: streams.stdout, stderr: streams.stderr },
    });

    expect(code).toBe(0);
    // SAFETY: pcific add --json emits structured JSON output.
    const json = JSON.parse(streams.out()) as { target: string; peerDependencies: string[] };
    expect(json.target).toBe("plain");
    expect(json.peerDependencies).toContain("@pcific/sdk");
    const sgPath = path.join(dir, "components/pcific/PcificSafeguard.tsx");
    expect(existsSync(sgPath)).toBe(true);
    expect(readFileSync(sgPath, "utf8")).toContain("<pcific-safeguard");
  });
});
