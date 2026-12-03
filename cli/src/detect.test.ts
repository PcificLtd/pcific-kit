import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { detectProject } from "./detect.js";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "pcific-detect-test-"));
  tempDirs.push(dir);

  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("detectProject", () => {
  it("detects Next.js App Router TypeScript project with pnpm and agent files", () => {
    const dir = makeTempDir();
    writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({
        name: "@acme/vintage-shop",
        dependencies: { next: "15.0.0", react: "19.0.0" },
        devDependencies: { typescript: "5.8.0" },
      }),
    );
    writeFileSync(path.join(dir, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
    writeFileSync(path.join(dir, "tsconfig.json"), "{}");
    mkdirSync(path.join(dir, "src", "app"), { recursive: true });
    writeFileSync(path.join(dir, "CLAUDE.md"), "# Claude\n");
    writeFileSync(path.join(dir, "AGENTS.md"), "# Agents\n");

    const detected = detectProject(dir);
    expect(detected.language).toBe("typescript");
    expect(detected.framework).toBe("nextjs-app");
    expect(detected.packageManager).toBe("pnpm");
    expect(detected.srcDir).toBe("src");
    expect(detected.defaultLibDir).toBe("src/lib");
    expect(detected.existingMode).toBe("none");
    expect(detected.projectName).toBe("vintage-shop");
    expect(detected.agentFiles).toEqual(["CLAUDE.md", "AGENTS.md"]);
  });

  it("detects Astro, SvelteKit, Express, and plain JS with yarn/bun", () => {
    const astroDir = makeTempDir();
    writeFileSync(
      path.join(astroDir, "package.json"),
      JSON.stringify({ name: "astro-store", dependencies: { astro: "5.0.0", "@pcific/sdk": "0.1.0" } }),
    );
    writeFileSync(path.join(astroDir, "yarn.lock"), "");
    const astro = detectProject(astroDir);
    expect(astro.language).toBe("javascript");
    expect(astro.framework).toBe("astro");
    expect(astro.packageManager).toBe("yarn");
    expect(astro.existingMode).toBe("package");

    const svelteDir = makeTempDir();
    writeFileSync(
      path.join(svelteDir, "package.json"),
      JSON.stringify({ devDependencies: { "@sveltejs/kit": "2.0.0", typescript: "5.8.0" } }),
    );
    writeFileSync(path.join(svelteDir, "bun.lock"), "");
    const svelte = detectProject(svelteDir);
    expect(svelte.framework).toBe("sveltekit");
    expect(svelte.packageManager).toBe("bun");

    const expressDir = makeTempDir();
    writeFileSync(
      path.join(expressDir, "package.json"),
      JSON.stringify({ dependencies: { express: "5.0.0" } }),
    );
    mkdirSync(path.join(expressDir, "lib", "pcific"), { recursive: true });
    writeFileSync(
      path.join(expressDir, "lib", "pcific", "client.js"),
      "// @pcific-generated 2026-12-01 mode=copy\n",
    );
    const express = detectProject(expressDir);
    expect(express.framework).toBe("express");
    expect(express.existingMode).toBe("copy");
    expect(express.existingCopyDir).toBe("lib/pcific");
  });

  it("does not misclassify hand-written src/lib/pcific files without @pcific-generated as copy mode", () => {
    const pkgDir = makeTempDir();
    writeFileSync(
      path.join(pkgDir, "package.json"),
      JSON.stringify({
        name: "handwritten-pkg-shop",
        dependencies: { "@pcific/sdk": "0.3.0", next: "15.0.0" },
      }),
    );
    mkdirSync(path.join(pkgDir, "src", "lib", "pcific"), { recursive: true });
    writeFileSync(
      path.join(pkgDir, "src", "lib", "pcific", "client.ts"),
      'import { createPcificClient } from "@pcific/sdk";\nexport const pcific = createPcificClient();\n',
    );

    const detectedPkg = detectProject(pkgDir);
    expect(detectedPkg.existingMode).toBe("package");
    expect(detectedPkg.existingCopyDir).toBeUndefined();

    const plainDir = makeTempDir();
    writeFileSync(path.join(plainDir, "package.json"), JSON.stringify({ name: "handwritten-none" }));
    mkdirSync(path.join(plainDir, "src", "lib", "pcific"), { recursive: true });
    writeFileSync(
      path.join(plainDir, "src", "lib", "pcific", "client.ts"),
      "export const customHelper = () => true;\n",
    );

    const detectedPlain = detectProject(plainDir);
    expect(detectedPlain.existingMode).toBe("none");
    expect(detectedPlain.existingCopyDir).toBeUndefined();
  });

  it("detects Python projects when pyproject.toml exists without package.json", () => {
    const dir = makeTempDir();
    writeFileSync(path.join(dir, "pyproject.toml"), '[project]\nname = "shop-backend"\n');
    mkdirSync(path.join(dir, ".cursor", "rules"), { recursive: true });

    const detected = detectProject(dir);
    expect(detected.language).toBe("python");
    expect(detected.framework).toBe("python");
    expect(detected.projectName).toBe("shop-backend");
    expect(detected.agentFiles).toEqual([".cursor/rules"]);
  });
});
