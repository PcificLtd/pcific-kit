import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { detectProject } from "../detect.js";
import {
  CliError,
  ensureEnvGitignored,
  resolveCliConfig,
  type GitignoreResult,
} from "../env.js";
import {
  collectKeyLink,
  openBrowser as defaultOpenBrowser,
  startKeyLink,
  waitForKeyLink,
} from "../keyLink.js";
import { installMcpAgentSetup, type McpInstallResult } from "../mcp/install.js";
import {
  buildPcificGuide,
  formatIsoDate,
  hasGeneratedStamp,
  packageInstallCommand,
  resolveInsideWorkspace,
  runPackageManagerCommand,
  scaffoldProject,
  shouldGenerateRouteByDefault,
  shouldIncludeKitByDefault,
  type ScaffoldMode,
  type ScaffoldResult,
} from "../templates.js";
import type { CliJsonObject, CliUi } from "../ui.js";
import { runDoctor, verifyTestKey, type DoctorResult } from "./doctor.js";

export interface InitCommandOptions {
  cwd: string;
  mode?: ScaffoldMode;
  yes?: boolean;
  skipAuth?: boolean;
  skipInstall?: boolean;
  reauth?: boolean;
  force?: boolean;
  setupAgent?: boolean;
  withKit?: boolean;
  withRoute?: boolean;
  noRoute?: boolean;
  baseUrl?: string;
  dir?: string;
  shop?: string;
  ui: CliUi;
  stderr?: NodeJS.WritableStream;
  env?: Record<string, string | undefined>;
  fetch?: typeof globalThis.fetch;
  openBrowser?: (url: string) => Promise<boolean>;
  runPackageManager?: (cwd: string, command: string, args: string[]) => Promise<void>;
  maxWaitRounds?: number;
  waitSeconds?: number;
}

export interface InitResult {
  ok: boolean;
  exitCode: number;
  mode: ScaffoldMode;
  authStatus: "linked" | "reused" | "skipped";
  gitignore: GitignoreResult;
  scaffold: ScaffoldResult;
  doctor?: DoctorResult;
  agentSetup?: McpInstallResult;
}

interface PythonTemplateModule {
  renderPythonClient?: (options: { generatedDate: string; defaultBaseUrl?: string }) => string;
}

async function tryRunPythonTemplate(options: {
  cwd: string;
  baseUrl: string;
  dir?: string;
  force?: boolean;
}): Promise<ScaffoldResult | null> {
  const specifier = "../python/template.js";

  try {
    // SAFETY: Optional sibling module built by parallel CLI feature; checked before invoking.
    const mod = (await import(specifier)) as PythonTemplateModule;

    if (!mod.renderPythonClient) {
      return null;
    }

    const date = formatIsoDate();
    const targetDir = (options.dir ?? ".").replace(/\/+$/, "") || ".";
    const outDir = resolveInsideWorkspace(options.cwd, targetDir);
    mkdirSync(outDir, { recursive: true });
    const clientAbs = path.join(outDir, "pcific_client.py");
    const clientRel = path.relative(options.cwd, clientAbs).replace(/\\/g, "/");
    const filesWritten: string[] = [];
    const filesSkipped: string[] = [];

    if (
      existsSync(clientAbs) &&
      !options.force &&
      !hasGeneratedStamp(readFileSync(clientAbs, "utf8"))
    ) {
      filesSkipped.push(clientRel);
    } else {
      writeFileSync(
        clientAbs,
        mod.renderPythonClient({ generatedDate: date, defaultBaseUrl: options.baseUrl }),
        "utf8",
      );
      filesWritten.push(clientRel);
    }

    const guideAbs = path.join(options.cwd, "PCIFIC.md");

    if (
      existsSync(guideAbs) &&
      !options.force &&
      !hasGeneratedStamp(readFileSync(guideAbs, "utf8"))
    ) {
      filesSkipped.push("PCIFIC.md");
    } else {
      writeFileSync(
        guideAbs,
        buildPcificGuide({
          mode: "copy",
          date,
          baseUrl: options.baseUrl,
          clientImportPath: `./${clientRel}`,
          targetDir,
        }),
        "utf8",
      );
      filesWritten.push("PCIFIC.md");
    }

    return {
      mode: "copy",
      date,
      targetDir,
      clientFile: clientRel,
      guideFile: "PCIFIC.md",
      filesWritten,
      filesSkipped,
    };
  } catch {
    return null;
  }
}

export async function runInit(options: InitCommandOptions): Promise<InitResult> {
  const { cwd, ui } = options;
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const openBrowserFn = options.openBrowser ?? defaultOpenBrowser;
  const runPm = options.runPackageManager ?? runPackageManagerCommand;

  ui.header("Init", "Link a test key, scaffold your client, and verify your setup");

  const project = detectProject(cwd);

  const config = resolveCliConfig(cwd, {
    baseUrl: options.baseUrl,
    env: options.env,
    allowReplaceDotEnvLiveKey: Boolean(options.reauth),
  });

  if (options.dir !== undefined) {
    resolveInsideWorkspace(cwd, options.dir);
  }

  ui.info(
    `Detected ${project.language} (${project.framework}) using ${project.packageManager}${project.agentFiles.length > 0 ? ` | agent docs: ${project.agentFiles.join(", ")}` : ""}`,
  );

  // 1. Ensure .gitignore covers .env BEFORE collecting any key into .env
  const gitignore = ensureEnvGitignored(cwd);

  if (gitignore.status === "already-ignored") {
    ui.ok(".env is already ignored in .gitignore.");
  } else if (gitignore.status === "added") {
    ui.ok("Added .env to .gitignore.");
  } else {
    ui.ok("Created .gitignore with .env.");
  }

  // 2. Key linking (skip if existing PCIFIC_TEST_KEY already verifies unless --reauth)
  let authStatus: "linked" | "reused" | "skipped" = "skipped";

  if (!options.skipAuth) {
    let needsLink = true;

    if (config.testKey && !options.reauth) {
      const checkSpin = ui.spinner("Checking existing PCIFIC_TEST_KEY");

      const verification = await verifyTestKey({
        baseUrl: config.baseUrl,
        testKey: config.testKey,
        fetch: fetchImpl,
      });

      if (verification.valid && (!options.shop || verification.marketplaceName === options.shop)) {
        checkSpin.succeed(
          `Existing PCIFIC_TEST_KEY is valid${verification.name ? ` (${verification.name})` : ""}; skipping re-link.`,
        );
        authStatus = "reused";
        needsLink = false;
      } else if (verification.valid && options.shop) {
        checkSpin.warn(
          `Existing PCIFIC_TEST_KEY is for ${verification.marketplaceName ?? "all shops"}, not "${options.shop}"; starting a fresh link.`,
        );
      } else {
        checkSpin.warn(
          `Existing PCIFIC_TEST_KEY could not be verified (${verification.error ?? "rejected"}); starting a fresh link.`,
        );
      }
    }

    if (needsLink) {
      const startSpin = ui.spinner("Starting PCIFIC test key connection");
      let started;

      try {
        started = await startKeyLink({
          baseUrl: config.baseUrl,
          suggestedName: project.projectName,
          shop: options.shop,
          fetch: fetchImpl,
        });
      } catch (failure) {
        startSpin.fail("Could not start PCIFIC test key connection.");

        throw failure;
      }

      startSpin.succeed("Key connection started.");

      const boxLines = [
        `Confirmation code: ${started.confirmationCode}`,
        `Approval link:     ${started.approvalUrl}`,
        "",
        "Open the link, type the code, review permissions, and click Generate.",
      ];

      if (started.shopNote) {
        boxLines.push("", started.shopNote);
      }

      if (ui.json) {
        const errStream = options.stderr ?? process.stderr;
        errStream.write(`${boxLines.join("\n")}\n`);
      } else {
        ui.box("Approve test key in PCIFIC", boxLines);
      }

      if (ui.interactive) {
        const opened = await openBrowserFn(started.approvalUrl);

        if (opened) {
          ui.info("Opened approval link in your default browser.");
        }
      }

      const waitSpin = ui.spinner("Waiting for key approval in browser");
      let waitResult;

      try {
        waitResult = await waitForKeyLink({
          baseUrl: config.baseUrl,
          id: started.id,
          pollToken: started.pollToken,
          maxRounds: options.maxWaitRounds ?? 12,
          waitSeconds: options.waitSeconds ?? 25,
          fetch: fetchImpl,
          onTick: ({ round, maxRounds }) => {
            waitSpin.update(`Waiting for key approval (round ${round}/${maxRounds})`);
          },
        });
      } catch (failure) {
        waitSpin.fail("Waiting for key approval failed.");

        throw failure;
      }

      if (waitResult.status === "ready") {
        waitSpin.succeed("Approval received. Collecting test key into .env.");

        const collected = await collectKeyLink({
          baseUrl: config.baseUrl,
          id: started.id,
          pollToken: started.pollToken,
          cwd,
          fetch: fetchImpl,
        });

        ui.ok(
          `Saved ${collected.keysWritten.join(", ")} to .env (mode 0600, secret never printed).`,
        );
        authStatus = "linked";
      } else if (waitResult.timedOut) {
        waitSpin.fail("Timed out waiting for key approval.");

        throw new CliError("Timed out waiting for the key connection to be approved.", {
          code: "KEY_LINK_TIMEOUT",
          tryThis: "Run npx pcific init again and click Generate within 5 minutes.",
        });
      } else {
        waitSpin.fail(`Key connection ended with status "${waitResult.status}".`);

        throw new CliError(`Key connection cannot be collected because it is ${waitResult.status}.`, {
          code: "KEY_LINK_ENDED",
          tryThis: "Run npx pcific init to start a new key connection.",
        });
      }
    }
  } else {
    ui.info("Skipped key linking (--skip-auth).");
  }

  // 3. Choose Package mode (default #1 for Node/TS/JS) vs Copy mode (#2; default for Python)
  let chosenMode: ScaffoldMode;

  const defaultMode: ScaffoldMode =
    project.language === "python"
      ? "copy"
      : project.existingMode === "copy"
        ? "copy"
        : "package";

  if (options.mode) {
    chosenMode = options.mode;
  } else if (options.yes || !ui.interactive) {
    chosenMode = defaultMode;
  } else if (project.language === "python") {
    chosenMode = await ui.select<ScaffoldMode>(
      "How should PCIFIC be added to this project?",
      [
        {
          value: "copy",
          label: "Copy mode (Recommended for Python)",
          hint: "Zero-dependency pcific_client.py copied directly into your repo",
        },
        {
          value: "package",
          label: "Package mode",
          hint: "Install @pcific/sdk and create a thin client wrapper",
        },
      ],
      0,
    );
  } else {
    chosenMode = await ui.select<ScaffoldMode>(
      "How should PCIFIC be added to this project?",
      [
        {
          value: "package",
          label: "Package mode (Recommended)",
          hint: "Install @pcific/sdk and create a thin client wrapper",
        },
        {
          value: "copy",
          label: "Copy mode",
          hint: "Zero-dependency SDK files copied directly into your repo",
        },
      ],
      defaultMode === "copy" ? 1 : 0,
    );
  }

  // 4. Scaffold files
  let scaffold: ScaffoldResult;

  if (project.language === "python" && chosenMode === "copy") {
    const pyResult = await tryRunPythonTemplate({
      cwd,
      baseUrl: config.baseUrl,
      dir: options.dir,
      force: options.force,
    });

    if (pyResult) {
      ui.ok(`Scaffolded Python client (${pyResult.filesWritten.join(", ") || "none"}).`);

      if (pyResult.filesSkipped.length > 0) {
        ui.warn(
          `Kept existing hand-written file(s) untouched: ${pyResult.filesSkipped.join(", ")}. Pass --force to overwrite or --dir <other> to choose another folder.`,
        );
      }

      scaffold = pyResult;
    } else {
      throw new CliError("Python Copy mode template module is not installed in this build.", {
        code: "PYTHON_TEMPLATE_MISSING",
        tryThis: "Rebuild pcific with the Python template module included, or use TypeScript/JavaScript.",
      });
    }
  } else {
    if (chosenMode === "package" && !options.skipInstall) {
      const installCmd = packageInstallCommand(project.packageManager);
      const installSpin = ui.spinner(`Installing @pcific/sdk (${installCmd.display})`);
      await runPm(cwd, installCmd.command, installCmd.args);
      installSpin.succeed(`Installed @pcific/sdk via ${installCmd.display}.`);
    }

    const withRoute = options.noRoute
      ? false
      : options.withRoute !== undefined
        ? options.withRoute
        : shouldGenerateRouteByDefault(project.framework);

    const scaffoldSpin = ui.spinner(
      chosenMode === "copy"
        ? "Copying zero-dependency PCIFIC SDK files"
        : "Writing PCIFIC client wrapper",
    );

    scaffold = scaffoldProject({
      cwd,
      mode: chosenMode,
      project,
      baseUrl: config.baseUrl,
      libDir: options.dir,
      withKit: options.withKit ?? shouldIncludeKitByDefault(project.framework),
      withRoute,
      force: options.force,
    });
    scaffoldSpin.succeed(
      `Wrote ${scaffold.filesWritten.length} file(s) (${scaffold.mode} mode -> ${scaffold.clientFile}).`,
    );

    if (scaffold.filesSkipped.length > 0) {
      ui.warn(
        `Kept existing file(s) untouched: ${scaffold.filesSkipped.join(", ")}. Pass --force to overwrite or --dir <other> to choose another folder.`,
      );
    }
  }

  // 4b. Opt-in coding-agent MCP & docs setup
  let agentSetup: McpInstallResult | undefined;

  const hasAgentEnvironment =
    project.agentFiles.length > 0 ||
    existsSync(path.join(cwd, ".cursor")) ||
    existsSync(path.join(cwd, ".mcp.json"));

  let shouldRunAgentSetup = Boolean(options.setupAgent);

  if (!shouldRunAgentSetup && !options.yes && ui.interactive && hasAgentEnvironment) {
    shouldRunAgentSetup = await ui.confirm(
      "Configure the test-key-only PCIFIC MCP server and agent docs for your coding agent?",
      false,
    );
  }

  if (shouldRunAgentSetup) {
    agentSetup = installMcpAgentSetup({ cwd });
    const touched: string[] = [];

    for (const change of agentSetup.changes) {
      if (change.action !== "unchanged") {
        touched.push(`${change.path} (${change.action})`);
      }
    }

    if (touched.length > 0) {
      ui.ok(`Configured coding-agent MCP setup: ${touched.join(", ")}.`);
    } else {
      ui.info("Coding-agent MCP setup is already up to date.");
    }
  }

  // 5. Run doctor check at the end unless auth was skipped
  let doctor: DoctorResult | undefined;

  if (!options.skipAuth) {
    ui.blank();
    ui.step("Verifying setup with pcific doctor");
    doctor = await runDoctor({
      cwd,
      baseUrl: config.baseUrl,
      ui,
      env: options.env,
      fetch: fetchImpl,
      suppressHeader: true,
      suppressJson: true,
    });
  }

  // 6. Next steps
  const nextSteps = [
    `Client:       ${scaffold.clientFile}`,
    ...(scaffold.kitFile ? [`PCIFIC Kit:   ${scaffold.kitFile}`] : []),
    ...(scaffold.routeFile ? [`Embed route:  ${scaffold.routeFile}`] : []),
    `Agent guide:  ${scaffold.guideFile}`,
    "",
    "Run `npx pcific doctor` anytime to re-check connectivity.",
    "Run `npx pcific smoke` to verify each permitted tool with free stub calls.",
    "Run `npx pcific sync` to check /changelog.txt and refresh managed files.",
  ];

  ui.box("PCIFIC is ready", nextSteps);

  const ok = doctor ? doctor.ok : true;

  if (ui.json) {
    const payload: CliJsonObject = {
      command: "init",
      ok,
      mode: scaffold.mode,
      authStatus,
      gitignoreStatus: gitignore.status,
      clientFile: scaffold.clientFile,
      kitFile: scaffold.kitFile ?? null,
      routeFile: scaffold.routeFile ?? null,
      guideFile: scaffold.guideFile,
      filesWritten: scaffold.filesWritten,
      filesSkipped: scaffold.filesSkipped,
      doctorOk: doctor ? doctor.ok : null,
      agentSetup: agentSetup
        ? {
            ok: agentSetup.ok,
            changes: agentSetup.changes.map((c) => ({
              path: c.path,
              action: c.action,
              kind: c.kind,
            })),
          }
        : null,
    };

    ui.emitJson(payload);
  }

  return {
    ok,
    exitCode: ok ? 0 : 1,
    mode: scaffold.mode,
    authStatus,
    gitignore,
    scaffold,
    doctor,
    agentSetup,
  };
}
