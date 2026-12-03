import { emitKeypressEvents } from "node:readline";
import type { Readable, Writable } from "node:stream";

export type CliJsonValue =
  | string
  | number
  | boolean
  | null
  | CliJsonValue[]
  | { [key: string]: CliJsonValue };

export type CliJsonObject = { [key: string]: CliJsonValue };

const SECRET_PATTERN =
  /\bpcific_(test|live)_(?!safeguard\b|orbit\b|ask\b|message_check\b|pixel_trace\b|dispute_pack\b)[A-Za-z0-9_-]{6,}/g;

const WEBHOOK_SECRET_PATTERN = /whsec_[A-Za-z0-9_-]+/g;

const BRAILLE_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"] as const;

const ANSI = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  cyan: "\x1b[36m",
  blue: "\x1b[34m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  red: "\x1b[31m",
  hideCursor: "\x1b[?25l",
  showCursor: "\x1b[?25h",
  clearLine: "\x1b[2K\r",
} as const;

export interface UiOptions {
  plain?: boolean;
  json?: boolean;
  stdin?: Readable & { isTTY?: boolean; isRaw?: boolean; setRawMode?: (mode: boolean) => void };
  stdout?: Writable & { isTTY?: boolean; columns?: number };
  stderr?: Writable & { isTTY?: boolean };
  env?: Record<string, string | undefined>;
  now?: () => number;
}

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
}

export interface SpinnerHandle {
  update(label: string): void;
  succeed(label?: string): void;
  warn(label?: string): void;
  fail(label?: string): void;
  stop(): void;
}

export interface CliUi {
  readonly interactive: boolean;
  readonly plain: boolean;
  readonly json: boolean;
  header(title: string, subtitle?: string): void;
  step(message: string): void;
  info(message: string): void;
  ok(message: string): void;
  warn(message: string): void;
  error(message: string, tryThis?: string): void;
  blank(): void;
  box(title: string, lines: string[]): void;
  spinner(label: string): SpinnerHandle;
  select<T extends string>(
    prompt: string,
    options: readonly SelectOption<T>[],
    defaultIndex?: number,
  ): Promise<T>;
  confirm(prompt: string, defaultValue?: boolean): Promise<boolean>;
  emitJson(payload: CliJsonObject): void;
}

/**
 * Redacts any PCIFIC test or live API key and webhook signing secret anywhere
 * in a string so secrets can never leak to terminal output or JSON logs.
 */
export function redactSecrets(text: string): string {
  return text
    .replace(SECRET_PATTERN, (_match, mode: string) => `pcific_${mode}_[REDACTED]`)
    .replace(WEBHOOK_SECRET_PATTERN, "whsec_[REDACTED]");
}

function isStringValue(value: CliJsonValue): value is string {
  return typeof value === "string";
}

function isJsonObjectValue(value: CliJsonValue): value is CliJsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function redactJsonValue(value: CliJsonValue): CliJsonValue {
  if (isStringValue(value)) {
    return redactSecrets(value);
  }

  if (Array.isArray(value)) {
    return value.map(redactJsonValue);
  }

  if (isJsonObjectValue(value)) {
    const clean: CliJsonObject = {};

    for (const [key, item] of Object.entries(value)) {
      clean[key] = redactJsonValue(item);
    }

    return clean;
  }

  return value;
}

function isTruthyEnv(value: string | undefined): boolean {
  if (!value) return false;
  const trimmed = value.trim().toLowerCase();

  return trimmed.length > 0 && trimmed !== "0" && trimmed !== "false";
}

const ESC = String.fromCharCode(0x1b);

const ANSI_PATTERN = new RegExp(`${ESC}\\[[0-9;]*[a-zA-Z]`, "g");

function stripAnsi(text: string): string {
  return text.replace(ANSI_PATTERN, "");
}

function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));

  return `${seconds}s`;
}

export function createUi(options: UiOptions = {}): CliUi {
  const env = options.env ?? process.env;
  const stdin = options.stdin ?? process.stdin;
  const stdout = options.stdout ?? process.stdout;
  const stderr = options.stderr ?? process.stderr;
  const now = options.now ?? (() => Date.now());

  const json = Boolean(options.json);

  const plain =
    Boolean(options.plain) ||
    json ||
    !stdout.isTTY ||
    isTruthyEnv(env.CI) ||
    isTruthyEnv(env.NO_COLOR) ||
    env.TERM === "dumb";

  const interactive = !plain && Boolean(stdin.isTTY) && Boolean(stdout.isTTY);

  const paint = (code: string, text: string): string =>
    plain ? text : `${code}${text}${ANSI.reset}`;

  const writeOut = (text: string): void => {
    if (json) return;
    stdout.write(redactSecrets(text));
  };

  const writeErr = (text: string): void => {
    if (json) return;
    stderr.write(redactSecrets(text));
  };

  const header = (title: string, subtitle?: string): void => {
    if (json) return;

    if (plain) {
      writeOut(`[pcific] ${title}${subtitle ? ` - ${subtitle}` : ""}\n`);

      return;
    }

    writeOut(`\n  ${paint(ANSI.bold + ANSI.cyan, "PCIFIC")} ${paint(ANSI.bold, title)}\n`);

    if (subtitle) {
      writeOut(`  ${paint(ANSI.dim, subtitle)}\n`);
    }

    writeOut("\n");
  };

  const step = (message: string): void => {
    if (json) return;

    if (plain) {
      writeOut(`[step] ${message}\n`);

      return;
    }

    writeOut(`  ${paint(ANSI.cyan, "→")} ${message}\n`);
  };

  const info = (message: string): void => {
    if (json) return;

    if (plain) {
      writeOut(`[info] ${message}\n`);

      return;
    }

    writeOut(`  ${paint(ANSI.dim, message)}\n`);
  };

  const ok = (message: string): void => {
    if (json) return;

    if (plain) {
      writeOut(`[ok] ${message}\n`);

      return;
    }

    writeOut(`  ${paint(ANSI.green, "✓")} ${message}\n`);
  };

  const warn = (message: string): void => {
    if (json) return;

    if (plain) {
      writeOut(`[warn] ${message}\n`);

      return;
    }

    writeOut(`  ${paint(ANSI.yellow, "!")} ${message}\n`);
  };

  const error = (message: string, tryThis?: string): void => {
    if (json) return;

    if (plain) {
      writeErr(`[error] ${message}\n`);

      if (tryThis) {
        writeErr(`[next] ${tryThis}\n`);
      }

      return;
    }

    writeErr(`  ${paint(ANSI.red, "✗")} ${message}\n`);

    if (tryThis) {
      writeErr(`    ${paint(ANSI.dim, tryThis)}\n`);
    }
  };

  const blank = (): void => {
    if (json || plain) return;
    writeOut("\n");
  };

  const box = (title: string, lines: string[]): void => {
    if (json) return;

    const cleanLines = lines.map((line) => redactSecrets(line));
    const cleanTitle = redactSecrets(title);

    if (plain) {
      writeOut(`[box] ${cleanTitle}\n`);

      for (const line of cleanLines) {
        writeOut(`  ${line}\n`);
      }

      return;
    }

    let contentWidth = stripAnsi(cleanTitle).length + 2;

    for (const line of cleanLines) {
      const length = stripAnsi(line).length;

      if (length > contentWidth) {
        contentWidth = length;
      }
    }

    const innerWidth = Math.min(Math.max(contentWidth + 2, 36), (stdout.columns ?? 80) - 6);
    const titleSegment = ` ${cleanTitle} `;
    const topFill = Math.max(1, innerWidth - stripAnsi(titleSegment).length);

    writeOut(
      `\n  ${paint(ANSI.cyan, "╭─")}${paint(ANSI.bold + ANSI.cyan, titleSegment)}${paint(ANSI.cyan, `${"─".repeat(topFill)}╮`)}\n`,
    );

    for (const line of cleanLines) {
      const visible = stripAnsi(line).length;
      const pad = Math.max(0, innerWidth - visible);
      writeOut(`  ${paint(ANSI.cyan, "│")} ${line}${" ".repeat(pad)} ${paint(ANSI.cyan, "│")}\n`);
    }

    writeOut(`  ${paint(ANSI.cyan, `╰${"─".repeat(innerWidth + 2)}╯`)}\n\n`);
  };

  const spinner = (initialLabel: string): SpinnerHandle => {
    let label = initialLabel;
    const startedAt = now();
    let frameIndex = 0;
    let active = true;
    let timer: ReturnType<typeof setInterval> | null = null;

    if (plain || json) {
      if (!json) {
        writeOut(`[step] ${label}\n`);
      }

      return {
        update(nextLabel: string) {
          label = nextLabel;

          if (!json) {
            writeOut(`[step] ${label}\n`);
          }
        },
        succeed(doneLabel?: string) {
          if (!active) return;
          active = false;
          ok(doneLabel ?? label);
        },
        warn(warnLabel?: string) {
          if (!active) return;
          active = false;
          warn(warnLabel ?? label);
        },
        fail(failLabel?: string) {
          if (!active) return;
          active = false;
          error(failLabel ?? label);
        },
        stop() {
          active = false;
        },
      };
    }

    const renderFrame = () => {
      if (!active) return;
      const frame = BRAILLE_FRAMES[frameIndex % BRAILLE_FRAMES.length]!;
      frameIndex += 1;
      const elapsed = formatElapsed(now() - startedAt);
      writeOut(
        `${ANSI.clearLine}  ${paint(ANSI.cyan, frame)} ${label} ${paint(ANSI.dim, `(${elapsed})`)}`,
      );
    };

    const cleanup = () => {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }

      if (active) {
        active = false;
        writeOut(`${ANSI.clearLine}${ANSI.showCursor}`);
      }
    };

    writeOut(ANSI.hideCursor);
    renderFrame();
    timer = setInterval(renderFrame, 80);
    timer.unref?.();

    return {
      update(nextLabel: string) {
        label = nextLabel;
        renderFrame();
      },
      succeed(doneLabel?: string) {
        cleanup();
        ok(doneLabel ?? label);
      },
      warn(warnLabel?: string) {
        cleanup();
        warn(warnLabel ?? label);
      },
      fail(failLabel?: string) {
        cleanup();
        error(failLabel ?? label);
      },
      stop() {
        cleanup();
      },
    };
  };

  const select = async <T extends string>(
    prompt: string,
    choices: readonly SelectOption<T>[],
    defaultIndex = 0,
  ): Promise<T> => {
    if (choices.length === 0) {
      throw new Error("select() requires at least one option.");
    }

    const safeDefault = Math.min(Math.max(defaultIndex, 0), choices.length - 1);

    if (!interactive) {
      return choices[safeDefault]!.value;
    }

    let selectedIndex = safeDefault;
    let renderedLines = 0;

    const render = () => {
      if (renderedLines > 0) {
        writeOut(`\x1b[${renderedLines}A`);
      }

      const lines: string[] = [
        `  ${paint(ANSI.bold, prompt)} ${paint(ANSI.dim, "(arrows or 1-9, Enter to confirm)")}`,
      ];

      choices.forEach((choice, index) => {
        const active = index === selectedIndex;
        const marker = active ? paint(ANSI.cyan, "❯") : " ";
        const num = paint(ANSI.dim, `${index + 1}.`);
        const labelText = active ? paint(ANSI.bold + ANSI.cyan, choice.label) : choice.label;
        const hintText = choice.hint ? ` ${paint(ANSI.dim, choice.hint)}` : "";
        lines.push(`  ${marker} ${num} ${labelText}${hintText}`);
      });

      for (const line of lines) {
        writeOut(`${ANSI.clearLine}${line}\n`);
      }

      renderedLines = lines.length;
    };

    return await new Promise<T>((resolve, reject) => {
      const wasRaw = Boolean(stdin.isRaw);

      const restoreTerminal = () => {
        stdin.off("keypress", onKeypress);
        process.off("SIGINT", onSigint);
        process.off("exit", restoreCursor);

        if (stdin.setRawMode) {
          try {
            stdin.setRawMode(wasRaw);
          } catch {
            // Ignore terminal restoration failures when stream is already closed.
          }
        }

        stdin.pause();
        writeOut(ANSI.showCursor);
      };

      const restoreCursor = () => {
        stdout.write(ANSI.showCursor);
      };

      const onSigint = () => {
        restoreTerminal();
        reject(new Error("Cancelled by user."));
      };

      const onKeypress = (str: string | undefined, key: { name?: string; ctrl?: boolean }) => {
        if (key?.ctrl && key.name === "c") {
          onSigint();

          return;
        }

        if (key?.name === "up" || key?.name === "k") {
          selectedIndex = (selectedIndex - 1 + choices.length) % choices.length;
          render();

          return;
        }

        if (key?.name === "down" || key?.name === "j") {
          selectedIndex = (selectedIndex + 1) % choices.length;
          render();

          return;
        }

        if (str && /^[1-9]$/.test(str)) {
          const picked = Number(str) - 1;

          if (picked >= 0 && picked < choices.length) {
            selectedIndex = picked;
            render();
            restoreTerminal();
            resolve(choices[selectedIndex]!.value);

            return;
          }
        }

        if (key?.name === "return" || key?.name === "enter") {
          restoreTerminal();
          resolve(choices[selectedIndex]!.value);
        }
      };

      emitKeypressEvents(stdin);

      if (stdin.setRawMode) {
        stdin.setRawMode(true);
      }

      stdin.resume();
      writeOut(ANSI.hideCursor);
      process.on("SIGINT", onSigint);
      process.on("exit", restoreCursor);
      stdin.on("keypress", onKeypress);
      render();
    });
  };

  const confirm = async (prompt: string, defaultValue = true): Promise<boolean> => {
    if (!interactive) {
      return defaultValue;
    }

    const answer = await select<"yes" | "no">(
      prompt,
      [
        { value: "yes", label: "Yes" },
        { value: "no", label: "No" },
      ],
      defaultValue ? 0 : 1,
    );

    return answer === "yes";
  };

  const emitJson = (payload: CliJsonObject): void => {
    const clean = redactJsonValue(payload);
    stdout.write(`${JSON.stringify(clean, null, 2)}\n`);
  };

  return {
    interactive,
    plain,
    json,
    header,
    step,
    info,
    ok,
    warn,
    error,
    blank,
    box,
    spinner,
    select,
    confirm,
    emitJson,
  };
}
