import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { detectProject } from "../detect.js";
import { CliError, resolveCliConfig } from "../env.js";
import { renderPythonClient } from "../python/template.js";
import {
  formatIsoDate,
  hasGeneratedStamp,
  listManagedCopyFiles,
  packageUpdateCommand,
  readPcificGenerationMeta,
  refreshManagedCopyFiles,
  resolveInsideWorkspace,
  runPackageManagerCommand,
} from "../templates.js";
import type { CliUi } from "../ui.js";

export interface SyncCommandOptions {
  cwd: string;
  baseUrl?: string;
  dir?: string;
  apply?: boolean;
  force?: boolean;
  ui: CliUi;
  env?: Record<string, string | undefined>;
  fetch?: typeof globalThis.fetch;
  runPackageManager?: (cwd: string, command: string, args: string[]) => Promise<void>;
}

export interface SyncResult {
  ok: boolean;
  exitCode: number;
  mode: "copy" | "package";
  applied?: boolean;
  since?: string;
  changelog?: string;
  filesUpdated: string[];
  filesSkipped?: string[];
  filesWouldUpdate?: string[];
  updateCommand?: string;
}

async function fetchChangelog(
  fetchImpl: typeof globalThis.fetch,
  baseUrl: string,
  since: string | undefined,
): Promise<{ text?: string; warning?: string }> {
  const query = since ? `?since=${encodeURIComponent(since)}` : "";
  const url = `${baseUrl}/changelog.txt${query}`;

  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers: { accept: "text/plain" },
    });

    if (!response.ok) {
      return { warning: `Could not fetch ${url} (HTTP ${response.status}).` };
    }

    const text = (await response.text()).trim();

    return { text };
  } catch (failure) {
    const message = failure instanceof Error ? failure.message : "Network error";

    return { warning: `Could not reach ${url} (${message}).` };
  }
}

export async function runSync(options: SyncCommandOptions): Promise<SyncResult> {
  const { cwd, ui } = options;
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const runPm = options.runPackageManager ?? runPackageManagerCommand;

  ui.header("Sync", "Checking changelog and updating managed PCIFIC files");

  const config = resolveCliConfig(cwd, { baseUrl: options.baseUrl, env: options.env });
  const project = detectProject(cwd);
  const meta = readPcificGenerationMeta(cwd, project);

  if (!meta) {
    throw new CliError("No existing PCIFIC setup was found in this project.", {
      code: "PCIFIC_NOT_INITIALIZED",
      tryThis: "Run npx pcific init to scaffold PCIFIC files first.",
    });
  }

  const changelogSpin = ui.spinner(
    meta.date
      ? `Fetching changelog since ${meta.date}`
      : "Fetching PCIFIC changelog",
  );

  const changelogResult = await fetchChangelog(fetchImpl, config.baseUrl, meta.date);

  if (changelogResult.warning) {
    changelogSpin.warn(changelogResult.warning);
  } else if (changelogResult.text) {
    changelogSpin.succeed(
      meta.date ? `Loaded changelog since ${meta.date}` : "Loaded latest PCIFIC changelog",
    );
    const previewLines = changelogResult.text.split(/\r?\n/).slice(0, 12);
    ui.box("What changed", previewLines);
  } else {
    changelogSpin.succeed("No new changelog entries since your last sync.");
  }

  if (meta.mode === "package") {
    const updateCmd = packageUpdateCommand(project.packageManager);
    let ranUpdate = false;

    if (options.apply) {
      const spin = ui.spinner(`Running ${updateCmd.display}`);
      await runPm(cwd, updateCmd.command, updateCmd.args);
      spin.succeed(`Updated @pcific/sdk via ${updateCmd.display}`);
      ranUpdate = true;
    } else if (ui.interactive) {
      const confirmed = await ui.confirm(
        `Run "${updateCmd.display}" now to update @pcific/sdk?`,
        true,
      );

      if (confirmed) {
        const spin = ui.spinner(`Running ${updateCmd.display}`);
        await runPm(cwd, updateCmd.command, updateCmd.args);
        spin.succeed(`Updated @pcific/sdk via ${updateCmd.display}`);
        ranUpdate = true;
      } else {
        ui.info(`Run "${updateCmd.display}" whenever you want to update @pcific/sdk.`);
      }
    } else {
      ui.info(`Package mode detected. Run "${updateCmd.display}" to update @pcific/sdk.`);
    }

    if (ui.json) {
      ui.emitJson({
        command: "sync",
        ok: true,
        mode: "package",
        since: meta.date ?? null,
        changelog: changelogResult.text ?? null,
        updateCommand: updateCmd.display,
        updated: ranUpdate,
        filesUpdated: [],
      });
    }

    return {
      ok: true,
      exitCode: 0,
      mode: "package",
      since: meta.date,
      changelog: changelogResult.text,
      filesUpdated: [],
      updateCommand: updateCmd.display,
    };
  }

  const isPython = project.language === "python" || Boolean(meta.clientFile?.endsWith(".py"));

  const rawTargetDir =
    options.dir ??
    meta.targetDir ??
    (isPython ? "." : `${project.defaultLibDir}/pcific`);

  const targetDir = rawTargetDir.replace(/\/+$/, "") || ".";
  const absTargetDir = resolveInsideWorkspace(cwd, targetDir);

  let pythonClientAbs: string | undefined;
  let pythonClientRel: string | undefined;

  if (isPython) {
    if (!options.dir && meta.clientFile && meta.clientFile.endsWith(".py")) {
      const cleanedClient = meta.clientFile.replace(/^\.\//, "");
      pythonClientAbs = resolveInsideWorkspace(cwd, cleanedClient);
    } else {
      pythonClientAbs = path.join(absTargetDir, "pcific_client.py");
    }

    pythonClientRel = path.relative(cwd, pythonClientAbs).replace(/\\/g, "/");
  }

  const filesWouldUpdate = isPython
    ? [
        pythonClientRel!,
        ...(existsSync(path.join(cwd, "PCIFIC.md")) ? ["PCIFIC.md"] : []),
      ]
    : listManagedCopyFiles({
        cwd,
        targetDir,
        language: project.language,
      });

  let shouldApply = Boolean(options.apply);

  if (!shouldApply && ui.interactive) {
    shouldApply = await ui.confirm(
      `Refresh ${filesWouldUpdate.length} managed file(s) in ${targetDir}?`,
      true,
    );
  }

  if (!shouldApply) {
    ui.info(
      `Preview only (no files modified). ${filesWouldUpdate.length} managed file(s) would refresh in ${targetDir}.`,
    );
    ui.info("Run `npx pcific sync --apply` to apply these updates.");

    if (ui.json) {
      ui.emitJson({
        command: "sync",
        ok: true,
        mode: "copy",
        applied: false,
        since: meta.date ?? null,
        targetDir,
        changelog: changelogResult.text ?? null,
        filesUpdated: [],
        filesWouldUpdate,
      });
    }

    return {
      ok: true,
      exitCode: 0,
      mode: "copy",
      applied: false,
      since: meta.date,
      changelog: changelogResult.text,
      filesUpdated: [],
      filesWouldUpdate,
    };
  }

  let syncedDate: string;
  let filesUpdated: string[];
  let filesSkipped: string[] = [];

  if (isPython) {
    const refreshSpin = ui.spinner(`Refreshing Python client (${pythonClientRel!})`);
    syncedDate = formatIsoDate();
    mkdirSync(path.dirname(pythonClientAbs!), { recursive: true });
    filesUpdated = [];

    if (
      existsSync(pythonClientAbs!) &&
      !options.force &&
      !hasGeneratedStamp(readFileSync(pythonClientAbs!, "utf8"))
    ) {
      filesSkipped.push(pythonClientRel!);
    } else {
      writeFileSync(
        pythonClientAbs!,
        renderPythonClient({ generatedDate: syncedDate, defaultBaseUrl: config.baseUrl }),
        "utf8",
      );
      filesUpdated.push(pythonClientRel!);
    }

    const guidePath = path.join(cwd, "PCIFIC.md");

    if (existsSync(guidePath)) {
      const existing = readFileSync(guidePath, "utf8");

      if (!options.force && !hasGeneratedStamp(existing)) {
        filesSkipped.push("PCIFIC.md");
      } else {
        const updated = existing
          .replace(/<!-- @pcific-generated \d{4}-\d{2}-\d{2} mode=copy -->/, `<!-- @pcific-generated ${syncedDate} mode=copy -->`)
          .replace(/- Generated: `\d{4}-\d{2}-\d{2}`/, `- Generated: \`${syncedDate}\``)
          .replace(/\?since=\d{4}-\d{2}-\d{2}/, `?since=${syncedDate}`);

        writeFileSync(guidePath, updated, "utf8");
        filesUpdated.push("PCIFIC.md");
      }
    }

    refreshSpin.succeed(`Updated ${filesUpdated.length} managed file(s) (${filesUpdated.join(", ") || "none"}).`);
  } else {
    const refreshSpin = ui.spinner(`Refreshing managed PCIFIC files in ${targetDir}`);

    const refreshed = refreshManagedCopyFiles({
      cwd,
      targetDir,
      language: project.language,
      baseUrl: config.baseUrl,
      force: options.force,
    });

    syncedDate = refreshed.date;
    filesUpdated = refreshed.filesUpdated;
    filesSkipped = refreshed.filesSkipped;
    refreshSpin.succeed(
      `Updated ${filesUpdated.length} managed file(s) in ${targetDir} (user routes untouched).`,
    );
  }

  if (filesSkipped.length > 0) {
    ui.warn(
      `Skipped ${filesSkipped.length} existing file(s) without @pcific-generated stamp: ${filesSkipped.join(", ")}. Pass --force to overwrite or --dir <other> to choose another folder.`,
    );
  }

  if (ui.json) {
    ui.emitJson({
      command: "sync",
      ok: true,
      mode: "copy",
      applied: true,
      since: meta.date ?? null,
      syncedDate,
      targetDir,
      changelog: changelogResult.text ?? null,
      filesUpdated,
      filesSkipped,
    });
  }

  return {
    ok: true,
    exitCode: 0,
    mode: "copy",
    applied: true,
    since: meta.date,
    changelog: changelogResult.text,
    filesUpdated,
    filesSkipped,
  };
}
