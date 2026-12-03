import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { detectProject, type PackageManager, type ProjectFramework } from "../detect.js";
import { CliError } from "../env.js";
import {
  formatIsoDate,
  hasGeneratedStamp,
  resolveInsideWorkspace,
  runPackageManagerCommand,
} from "../templates.js";
import type { CliJsonObject, CliJsonValue, CliUi } from "../ui.js";

export const ADDABLE_TOOLS = [
  "safeguard",
  "orbit",
  "ask",
  "pixel-trace",
  "trust",
  "chat",
  "emails",
] as const;

export type AddableTool = (typeof ADDABLE_TOOLS)[number];

export type AddTargetKind = "svelte" | "react" | "plain";

export interface AddCommandOptions {
  cwd: string;
  tools: string[];
  dir?: string;
  force?: boolean;
  skipInstall?: boolean;
  frameworkOverride?: AddTargetKind;
  ui: CliUi;
  runPackageManager?: (cwd: string, command: string, args: string[]) => Promise<void>;
}

export interface AddCommandResult {
  ok: boolean;
  exitCode: number;
  target: AddTargetKind;
  targetDir: string;
  tools: AddableTool[];
  filesWritten: string[];
  filesSkipped: string[];
  peerDependencies: string[];
  installedPeerDependencies: string[];
}

interface TsConfigPathAlias {
  aliasPrefix: string;
  dirPrefix: string;
}

const VALID_TOOL_SET = new Set<string>(ADDABLE_TOOLS);

function isJsonObject(value: CliJsonValue | undefined): value is CliJsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: CliJsonValue | undefined): value is string {
  return typeof value === "string";
}

function readPackageDeps(cwd: string): Set<string> {
  const deps = new Set<string>();
  const pkgPath = path.join(cwd, "package.json");

  if (!existsSync(pkgPath)) return deps;

  try {
    // SAFETY: JSON.parse returns JSON values matching CliJsonValue.
    const parsed = JSON.parse(readFileSync(pkgPath, "utf8")) as CliJsonValue;

    if (!isJsonObject(parsed)) return deps;

    for (const field of ["dependencies", "devDependencies", "peerDependencies"]) {
      const section = parsed[field];

      if (isJsonObject(section)) {
        for (const key of Object.keys(section)) {
          deps.add(key);
        }
      }
    }
  } catch {
    return deps;
  }

  return deps;
}

export function resolveUiTemplatesDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));

  const candidates = [
    path.resolve(here, "../templates/ui"),
    path.resolve(here, "../../dist/templates/ui"),
    path.resolve(here, "../../../ui"),
  ];

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  throw new CliError("Could not locate bundled PCIFIC UI templates.", {
    code: "MISSING_UI_TEMPLATES",
    tryThis: "Rebuild pcific (npm run build inside packages/pcific-kit/cli) and retry.",
  });
}

function detectAddTarget(
  framework: ProjectFramework,
  deps: Set<string>,
  override?: AddTargetKind,
): AddTargetKind {
  if (override) return override;

  if (
    framework === "sveltekit" ||
    (framework === "astro" && (deps.has("@astrojs/svelte") || deps.has("svelte"))) ||
    deps.has("svelte")
  ) {
    return "svelte";
  }

  if (
    framework === "nextjs-app" ||
    framework === "nextjs-pages" ||
    framework === "remix" ||
    deps.has("react") ||
    deps.has("react-dom")
  ) {
    return "react";
  }

  return "plain";
}

function expandRequestedTools(rawTools: string[]): AddableTool[] {
  if (rawTools.length === 0) {
    throw new CliError("Missing tool name for `pcific add`.", {
      code: "MISSING_ADD_TOOL",
      tryThis: `Pass one or more tool names (${ADDABLE_TOOLS.join(", ")}) or "all", for example: npx pcific add safeguard`,
    });
  }

  const resolved: AddableTool[] = [];

  for (const raw of rawTools) {
    const normalized = raw.trim().toLowerCase();

    if (normalized === "all") {
      for (const tool of ADDABLE_TOOLS) {
        if (!resolved.includes(tool)) {
          resolved.push(tool);
        }
      }

      continue;
    }

    if (!VALID_TOOL_SET.has(normalized)) {
      throw new CliError(`Unknown component "${raw}" for \`pcific add\`.`, {
        code: "UNKNOWN_ADD_TOOL",
        tryThis: `Choose from: ${ADDABLE_TOOLS.join(", ")}, or all.`,
      });
    }

    // SAFETY: VALID_TOOL_SET checks exact membership in ADDABLE_TOOLS.
    const tool = normalized as AddableTool;

    if (!resolved.includes(tool)) {
      resolved.push(tool);
    }
  }

  return resolved;
}

function readMatchingTsConfigAlias(cwd: string, targetDirRelPosix: string): TsConfigPathAlias | null {
  const tsconfigPath = path.join(cwd, "tsconfig.json");

  if (!existsSync(tsconfigPath)) return null;

  try {
    const raw = readFileSync(tsconfigPath, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|\s)\/\/.*$/gm, "");

    // SAFETY: JSON.parse returns JSON values matching CliJsonValue.
    const parsed = JSON.parse(raw) as CliJsonValue;

    if (!isJsonObject(parsed)) return null;

    const compilerOptions = parsed.compilerOptions;

    if (!isJsonObject(compilerOptions) || !isJsonObject(compilerOptions.paths)) {
      return null;
    }

    const baseUrl = isString(compilerOptions.baseUrl)
      ? compilerOptions.baseUrl.replace(/^\.\//, "").replace(/\/+$/, "")
      : "";

    let bestMatch: TsConfigPathAlias | null = null;

    for (const [aliasPattern, targets] of Object.entries(compilerOptions.paths)) {
      if (!aliasPattern.endsWith("/*") || !Array.isArray(targets)) continue;

      const firstTarget = targets[0];

      if (!isString(firstTarget) || !firstTarget.endsWith("/*")) continue;

      const cleanedTarget = firstTarget
        .slice(0, -2)
        .replace(/^\.\//, "")
        .replace(/\/+$/, "");

      const dirPrefix = baseUrl
        ? path.posix.join(baseUrl, cleanedTarget)
        : cleanedTarget;

      const normalizedTargetDir = targetDirRelPosix.replace(/^\.\//, "").replace(/\/+$/, "");

      if (
        normalizedTargetDir === dirPrefix ||
        normalizedTargetDir.startsWith(`${dirPrefix}/`)
      ) {
        if (!bestMatch || dirPrefix.length > bestMatch.dirPrefix.length) {
          bestMatch = {
            aliasPrefix: aliasPattern.slice(0, -1),
            dirPrefix,
          };
        }
      }
    }

    return bestMatch;
  } catch {
    return null;
  }
}

function rewriteRelativeImportsToAlias(options: {
  content: string;
  fileRelInTarget: string;
  targetDirRelPosix: string;
  alias: TsConfigPathAlias;
}): string {
  const fromPosix = path.posix.join(options.targetDirRelPosix, options.fileRelInTarget);
  const fromDir = path.posix.dirname(fromPosix);
  const normalizedTargetRoot = options.targetDirRelPosix.replace(/\/+$/, "");

  return options.content.replace(
    /(from\s+["']|import\s+["'])(\.\.?\/[^"']+)(["'])/g,
    (fullMatch, prefix: string, relSpec: string, quote: string) => {
      const resolved = path.posix.normalize(path.posix.join(fromDir, relSpec));

      if (
        resolved !== normalizedTargetRoot &&
        !resolved.startsWith(`${normalizedTargetRoot}/`)
      ) {
        return fullMatch;
      }

      const suffix =
        options.alias.dirPrefix.length > 0 && resolved.startsWith(`${options.alias.dirPrefix}/`)
          ? resolved.slice(options.alias.dirPrefix.length + 1)
          : resolved;

      return `${prefix}${options.alias.aliasPrefix}${suffix}${quote}`;
    },
  );
}

function stampAddContent(relPath: string, content: string, date: string): string {
  if (hasGeneratedStamp(content)) return content;

  if (relPath.endsWith(".svelte")) {
    return `<!-- @pcific-generated ${date} mode=add -->\n${content}`;
  }

  if (relPath.endsWith(".css")) {
    return `/* @pcific-generated ${date} mode=add */\n${content}`;
  }

  if (content.startsWith('"use client";\n')) {
    return `"use client";\n// @pcific-generated ${date} mode=add\n${content.slice('"use client";\n'.length)}`;
  }

  return `// @pcific-generated ${date} mode=add\n${content}`;
}

function writeAddFile(options: {
  cwd: string;
  absPath: string;
  content: string;
  force: boolean;
  filesWritten: string[];
  filesSkipped: string[];
}): boolean {
  const relPath = path.relative(options.cwd, options.absPath).replace(/\\/g, "/");

  if (existsSync(options.absPath) && !options.force) {
    const existing = readFileSync(options.absPath, "utf8");

    if (!hasGeneratedStamp(existing)) {
      options.filesSkipped.push(relPath);

      return false;
    }
  }

  mkdirSync(path.dirname(options.absPath), { recursive: true });
  writeFileSync(options.absPath, options.content, "utf8");
  options.filesWritten.push(relPath);

  return true;
}

interface SvelteToolManifest {
  toolFiles: string[];
  uiPrimitives: string[];
  libFiles: string[];
  needsProtocol?: boolean;
}

const SVELTE_BASE_FILES = [
  "shared/theme.ts",
  "shared/embed/fields.ts",
  "shared/embed/protocol.ts",
  "shared/frame/frame.css",
  "shared/frame/ui.module.css",
  "shared/frame/api.ts",
  "shared/frame/recorded.ts",
  "shared/frame/tools/tools.module.css",
  "shared/lib/zodConfig.ts",
  "svelte/css-modules.d.ts",
  "svelte/frame/frameContext.svelte.ts",
  "svelte/frame/ui/types.ts",
  "svelte/lib/motion.ts",
  "svelte/lib/motionPreference.ts",
];

const PRIMITIVE_EXPORT_LINES = new Map<string, string>([
  ["FrameButton.svelte", 'export { default as Button } from "./FrameButton.svelte";'],
  ["Spinner.svelte", 'export { default as Spinner } from "./Spinner.svelte";'],
  ["Field.svelte", 'export { default as Field } from "./Field.svelte";'],
  ["Shimmer.svelte", 'export { default as Shimmer } from "./Shimmer.svelte";'],
  ["Steps.svelte", 'export { default as Steps } from "./Steps.svelte";'],
  ["ScoreRing.svelte", 'export { default as ScoreRing } from "./ScoreRing.svelte";'],
  ["Pill.svelte", 'export { default as Pill } from "./Pill.svelte";'],
  ["ProblemNote.svelte", 'export { default as ProblemNote } from "./ProblemNote.svelte";'],
  ["Photos.svelte", 'export { default as Photos } from "./Photos.svelte";'],
  ["Stage.svelte", 'export { default as Stage } from "./Stage.svelte";'],
  ["Reveal.svelte", 'export { default as Reveal } from "./Reveal.svelte";'],
  ["Lead.svelte", 'export { default as Lead } from "./Lead.svelte";'],
  ["Actions.svelte", 'export { default as Actions } from "./Actions.svelte";'],
  ["Accordion.svelte", 'export { default as Accordion } from "./Accordion.svelte";'],
  ["Card.svelte", 'export { default as Card } from "./Card.svelte";'],
]);

const SVELTE_TOOL_MANIFESTS: Record<Exclude<AddableTool, "emails">, SvelteToolManifest> = {
  safeguard: {
    toolFiles: [
      "svelte/frame/tools/Safeguard.svelte",
      "svelte/frame/tools/CheckingSteps.svelte",
      "shared/frame/tools/shared.ts",
    ],
    uiPrimitives: [
      "Accordion.svelte",
      "Actions.svelte",
      "Card.svelte",
      "Field.svelte",
      "FrameButton.svelte",
      "Lead.svelte",
      "Photos.svelte",
      "Pill.svelte",
      "ProblemNote.svelte",
      "Reveal.svelte",
      "ScoreRing.svelte",
      "Stage.svelte",
      "StepMark.svelte",
      "Steps.svelte",
    ],
    libFiles: [],
  },
  orbit: {
    toolFiles: [
      "svelte/frame/tools/Orbit.svelte",
      "svelte/frame/tools/PhoneCapture.svelte",
      "svelte/frame/tools/pixelTraceTypes.ts",
      "shared/frame/tools/shared.ts",
    ],
    uiPrimitives: [
      "Accordion.svelte",
      "Actions.svelte",
      "Card.svelte",
      "Field.svelte",
      "FrameButton.svelte",
      "Lead.svelte",
      "Photos.svelte",
      "Pill.svelte",
      "ProblemNote.svelte",
      "Reveal.svelte",
      "ScoreRing.svelte",
      "Stage.svelte",
      "StepMark.svelte",
      "Steps.svelte",
    ],
    libFiles: [
      "svelte/lib/QrCode.svelte",
      "shared/lib/pixelTraceClient.ts",
      "shared/lib/pixelTraceContract.ts",
      "shared/lib/liveSignals.ts",
    ],
  },
  ask: {
    toolFiles: ["svelte/frame/tools/Ask.svelte"],
    uiPrimitives: ["FrameButton.svelte", "ProblemNote.svelte", "Reveal.svelte", "Shimmer.svelte"],
    libFiles: [],
  },
  "pixel-trace": {
    toolFiles: [
      "svelte/frame/tools/PixelTrace.svelte",
      "svelte/frame/tools/PhoneCapture.svelte",
      "svelte/frame/tools/pixelTraceTypes.ts",
    ],
    uiPrimitives: [
      "Actions.svelte",
      "FrameButton.svelte",
      "Lead.svelte",
      "Photos.svelte",
      "ProblemNote.svelte",
      "Stage.svelte",
      "StepMark.svelte",
      "Steps.svelte",
    ],
    libFiles: [
      "svelte/lib/QrCode.svelte",
      "shared/lib/pixelTraceClient.ts",
      "shared/lib/pixelTraceContract.ts",
      "shared/lib/liveSignals.ts",
    ],
  },
  trust: {
    toolFiles: ["svelte/frame/tools/Trust.svelte"],
    uiPrimitives: [],
    libFiles: [],
  },
  chat: {
    toolFiles: ["svelte/frame/tools/MessageCheck.svelte", "svelte/frame/tools/messageCheckHelpers.ts"],
    uiPrimitives: ["FrameButton.svelte", "ProblemNote.svelte", "Spinner.svelte"],
    libFiles: [],
  },
};

interface ReactToolManifest {
  toolFiles: string[];
  libFiles: string[];
}

const REACT_BASE_FILES = [
  "shared/theme.ts",
  "shared/embed/fields.ts",
  "shared/embed/protocol.ts",
  "shared/frame/frame.css",
  "shared/frame/host.module.css",
  "shared/frame/ui.module.css",
  "shared/frame/api.ts",
  "shared/frame/recorded.ts",
  "shared/frame/tools/tools.module.css",
  "shared/lib/zodConfig.ts",
  "react/css-modules.d.ts",
  "react/frame/host.tsx",
  "react/frame/ui.tsx",
];

const REACT_TOOL_MANIFESTS: Record<Exclude<AddableTool, "emails">, ReactToolManifest> = {
  safeguard: {
    toolFiles: ["react/frame/tools/Safeguard.tsx", "shared/frame/tools/shared.ts"],
    libFiles: [],
  },
  orbit: {
    toolFiles: [
      "react/frame/tools/Orbit.tsx",
      "react/frame/tools/PixelTrace.tsx",
      "shared/frame/tools/shared.ts",
    ],
    libFiles: [
      "react/lib/QrCode.tsx",
      "shared/lib/pixelTraceClient.ts",
      "shared/lib/pixelTraceContract.ts",
      "shared/lib/liveSignals.ts",
    ],
  },
  ask: {
    toolFiles: ["react/frame/tools/Ask.tsx"],
    libFiles: [],
  },
  "pixel-trace": {
    toolFiles: ["react/frame/tools/PixelTrace.tsx"],
    libFiles: [
      "react/lib/QrCode.tsx",
      "shared/lib/pixelTraceClient.ts",
      "shared/lib/pixelTraceContract.ts",
      "shared/lib/liveSignals.ts",
    ],
  },
  trust: {
    toolFiles: ["react/frame/tools/Trust.tsx"],
    libFiles: [],
  },
  chat: {
    toolFiles: ["react/frame/tools/MessageCheck.tsx"],
    libFiles: [],
  },
};

interface NativeWrapperSpec {
  wrapperName: string;
  innerComponent: string;
  innerPath: string;
  defaultTitle: string;
}

const REACT_WRAPPER_SPECS: Record<Exclude<AddableTool, "emails">, NativeWrapperSpec> = {
  safeguard: {
    wrapperName: "PcificSafeguard",
    innerComponent: "Safeguard",
    innerPath: "./react/frame/tools/Safeguard",
    defaultTitle: "Safeguard",
  },
  orbit: {
    wrapperName: "PcificOrbit",
    innerComponent: "Orbit",
    innerPath: "./react/frame/tools/Orbit",
    defaultTitle: "Orbit",
  },
  ask: {
    wrapperName: "PcificAsk",
    innerComponent: "Ask",
    innerPath: "./react/frame/tools/Ask",
    defaultTitle: "Ask PCIFIC",
  },
  "pixel-trace": {
    wrapperName: "PcificPixelTrace",
    innerComponent: "PixelTrace",
    innerPath: "./react/frame/tools/PixelTrace",
    defaultTitle: "PixelTrace",
  },
  trust: {
    wrapperName: "PcificTrust",
    innerComponent: "Trust",
    innerPath: "./react/frame/tools/Trust",
    defaultTitle: "Trust",
  },
  chat: {
    wrapperName: "PcificChat",
    innerComponent: "MessageCheck",
    innerPath: "./react/frame/tools/MessageCheck",
    defaultTitle: "Message Check",
  },
};

function renderReactFrameHost(): string {
  return [
    '"use client";',
    "",
    'import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";',
    'import { MotionConfig } from "motion/react";',
    'import type { ChatMessage, ChatSendPayload, EmbedValues, InitMessage, OrbitOptions } from "./shared/embed/protocol";',
    'import { resolveTheme, themeVariables, type Theme } from "./shared/theme";',
    'import { liveApi, type Api } from "./shared/frame/api";',
    'import { FrameContext, type ChatSessionInfo, type FrameApi } from "./react/frame/host";',
    'import "./shared/frame/frame.css";',
    "",
    "export type PcificFrameProps = {",
    "  session?: string;",
    "  theme?: Theme;",
    "  title?: string;",
    "  logo?: string;",
    "  itemId?: string;",
    "  orbit?: OrbitOptions;",
    "  api?: Api | null;",
    "  chatSession?: ChatSessionInfo | null;",
    "  read?: () => Promise<Record<string, string>>;",
    "  fill?: (values: EmbedValues) => Promise<void>;",
    "  chatLoad?: () => Promise<ChatMessage[]>;",
    "  chatSend?: (payload: ChatSendPayload) => Promise<ChatMessage | null>;",
    "  onState?: (state: { id: string; label: string; link?: string }) => void;",
    "  onProblem?: (message: string) => void;",
    "  onChatBlocked?: (verdict: string) => void;",
    "  onClose?: () => void;",
    "  children: ReactNode;",
    "};",
    "",
    "const EMPTY_THEME: Theme = {};",
    "const EMPTY_ORBIT: OrbitOptions = {};",
    "const DEFAULT_READ = async (): Promise<Record<string, string>> => ({});",
    "const DEFAULT_FILL = async (): Promise<void> => {};",
    "const DEFAULT_CHAT_LOAD = async (): Promise<ChatMessage[]> => [];",
    "const DEFAULT_CHAT_SEND = async (): Promise<ChatMessage | null> => null;",
    "",
    "export function PcificFrame({",
    '  session = "",',
    "  theme: themeInput = EMPTY_THEME,",
    '  title = "",',
    '  logo = "",',
    "  itemId,",
    "  orbit = EMPTY_ORBIT,",
    "  api: customApi,",
    "  chatSession = null,",
    "  read = DEFAULT_READ,",
    "  fill = DEFAULT_FILL,",
    "  chatLoad = DEFAULT_CHAT_LOAD,",
    "  chatSend = DEFAULT_CHAT_SEND,",
    "  onState,",
    "  onProblem,",
    "  onChatBlocked,",
    "  onClose,",
    "  children,",
    "}: PcificFrameProps) {",
    "  const [prefersDark, setPrefersDark] = useState(",
    '    () => typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches,',
    "  );",
    "  const chatPushHandlers = useRef(new Set<(message: ChatMessage) => void>());",
    "  const chatRefreshHandlers = useRef(new Set<() => void>());",
    "",
    "  useEffect(() => {",
    '    if (typeof window === "undefined") return undefined;',
    '    const query = window.matchMedia("(prefers-color-scheme: dark)");',
    "    const onChange = () => setPrefersDark(query.matches);",
    '    query.addEventListener("change", onChange);',
    '    return () => query.removeEventListener("change", onChange);',
    "  }, []);",
    "",
    "  const resolvedTheme = useMemo(() => resolveTheme(themeInput, prefersDark), [themeInput, prefersDark]);",
    "  const cssVars = useMemo(() => themeVariables(resolvedTheme) as CSSProperties, [resolvedTheme]);",
    "  const api = useMemo(",
    "    () =>",
    "      customApi !== undefined",
    "        ? customApi",
    "        : session",
    '          ? liveApi(session, typeof window !== "undefined" ? window.location.origin : "")',
    "          : null,",
    "    [customApi, session],",
    "  );",
    "",
    "  const init = useMemo<InitMessage>(",
    "    () => ({",
    '      type: "pcific:init",',
    "      theme: themeInput,",
    "      logo,",
    "      session,",
    "      title,",
    "      orbit,",
    "      launcher: false,",
    "      simulate: false,",
    '      inheritedFont: "",',
    "      item: itemId ? { id: itemId } : {},",
    "    }),",
    "    [themeInput, logo, session, title, orbit, itemId],",
    "  );",
    "",
    "  const frame = useMemo<FrameApi>(",
    "    () => ({",
    "      init,",
    "      api,",
    "      theme: resolvedTheme,",
    "      chatSession,",
    "      read,",
    "      fill,",
    "      chatLoad,",
    "      chatSend,",
    "      chatBlocked: (verdict) => onChatBlocked?.(verdict),",
    "      problem: (message) => onProblem?.(message),",
    "      onChatPush: (handler) => {",
    "        chatPushHandlers.current.add(handler);",
    "        return () => {",
    "          chatPushHandlers.current.delete(handler);",
    "        };",
    "      },",
    "      onChatRefresh: (handler) => {",
    "        chatRefreshHandlers.current.add(handler);",
    "        return () => {",
    "          chatRefreshHandlers.current.delete(handler);",
    "        };",
    "      },",
    "      state: (id, label, link) => onState?.({ id, label, link }),",
    "      close: () => onClose?.(),",
    "    }),",
    "    [init, api, resolvedTheme, chatSession, read, fill, chatLoad, chatSend, onChatBlocked, onProblem, onState, onClose],",
    "  );",
    "",
    "  return (",
    '    <MotionConfig reducedMotion="user" transition={{ type: "spring", stiffness: 380, damping: 34, mass: 0.9 }}>',
    "      <FrameContext.Provider value={frame}>",
    '        <div className="pcific-frame" style={cssVars} data-scheme={resolvedTheme.scheme}>',
    "          {children}",
    "        </div>",
    "      </FrameContext.Provider>",
    "    </MotionConfig>",
    "  );",
    "}",
    "",
  ].join("\n");
}

function renderReactToolWrapper(tool: Exclude<AddableTool, "emails">): string {
  const spec = REACT_WRAPPER_SPECS[tool];

  return [
    '"use client";',
    "",
    'import { PcificFrame, type PcificFrameProps } from "./PcificFrame";',
    `import { ${spec.innerComponent} } from "${spec.innerPath}";`,
    "",
    `export type ${spec.wrapperName}Props = Omit<PcificFrameProps, "children">;`,
    "",
    `export function ${spec.wrapperName}({ title = "${spec.defaultTitle}", ...rest }: ${spec.wrapperName}Props) {`,
    "  return (",
    "    <PcificFrame title={title} {...rest}>",
    `      <${spec.innerComponent} />`,
    "    </PcificFrame>",
    "  );",
    "}",
    "",
  ].join("\n");
}

interface ReactComponentSpec {
  componentName: string;
  tagName: string;
  extraPropsTs: string[];
  extraAttrAssignments: string[];
  hasChatEvents?: boolean;
}

const REACT_SPECS: Record<Exclude<AddableTool, "emails">, ReactComponentSpec> = {
  safeguard: {
    componentName: "PcificSafeguard",
    tagName: "pcific-safeguard",
    extraPropsTs: [],
    extraAttrAssignments: [],
  },
  orbit: {
    componentName: "PcificOrbit",
    tagName: "pcific-orbit",
    extraPropsTs: [
      '  pixelTrace?: "on" | "off";',
      '  safeguard?: "on" | "off";',
      '  faq?: "on" | "off";',
      '  price?: "on" | "off";',
      '  editChat?: "on" | "off";',
    ],
    extraAttrAssignments: [
      "      pixel-trace={props.pixelTrace}",
      "      safeguard={props.safeguard}",
      "      faq={props.faq}",
      "      price={props.price}",
      "      edit-chat={props.editChat}",
    ],
  },
  ask: {
    componentName: "PcificAsk",
    tagName: "pcific-ask",
    extraPropsTs: ["  itemId?: string;"],
    extraAttrAssignments: ["      item-id={props.itemId}"],
  },
  "pixel-trace": {
    componentName: "PcificPixelTrace",
    tagName: "pcific-pixel-trace",
    extraPropsTs: [],
    extraAttrAssignments: [],
  },
  trust: {
    componentName: "PcificTrust",
    tagName: "pcific-trust",
    extraPropsTs: [],
    extraAttrAssignments: [],
  },
  chat: {
    componentName: "PcificChat",
    tagName: "pcific-chat",
    extraPropsTs: [
      "  messagesUrl?: string;",
      "  sendUrl?: string;",
      "  sessionUrl?: string;",
      "  pollSeconds?: number | string;",
      "  onMessageSent?: (detail: PcificMessageSentEventDetail) => void;",
      "  onMessageBlocked?: (detail: PcificMessageBlockedEventDetail) => void;",
    ],
    extraAttrAssignments: [
      "      messages-url={props.messagesUrl}",
      "      send-url={props.sendUrl}",
      "      session-url={props.sessionUrl}",
      "      poll-seconds={props.pollSeconds}",
    ],
    hasChatEvents: true,
  },
};

function renderReactWrapper(
  tool: Exclude<AddableTool, "emails">,
  isTs: boolean,
  date: string,
): string {
  const spec = REACT_SPECS[tool];

  if (!isTs) {
    return [
      `// @pcific-generated ${date} mode=add`,
      '"use client";',
      "",
      'import { useEffect, useRef } from "react";',
      'import { loadPcificKit, onPcificEvent } from "@pcific/sdk/kit";',
      "",
      `export function ${spec.componentName}(props) {`,
      "  const elementRef = useRef(null);",
      "",
      "  useEffect(() => {",
      "    void loadPcificKit({ baseUrl: props.baseUrl, ignoreSsr: true });",
      "  }, [props.baseUrl]);",
      "",
      "  useEffect(() => {",
      "    const el = elementRef.current;",
      "    if (!el) return undefined;",
      "    const cleanups = [];",
      '    if (props.onResult) cleanups.push(onPcificEvent(el, "pcific:result", props.onResult));',
      '    if (props.onState) cleanups.push(onPcificEvent(el, "pcific:state", props.onState));',
      '    if (props.onProblem) cleanups.push(onPcificEvent(el, "pcific:problem", props.onProblem));',
      ...(spec.hasChatEvents
        ? [
            '    if (props.onMessageSent) cleanups.push(onPcificEvent(el, "pcific:message-sent", props.onMessageSent));',
            '    if (props.onMessageBlocked) cleanups.push(onPcificEvent(el, "pcific:message-blocked", props.onMessageBlocked));',
          ]
        : []),
      "    return () => { for (const off of cleanups) off(); };",
      `  }, [props.onResult, props.onState, props.onProblem${spec.hasChatEvents ? ", props.onMessageSent, props.onMessageBlocked" : ""}]);`,
      "",
      "  return (",
      `    <${spec.tagName}`,
      "      ref={elementRef}",
      "      className={props.className}",
      "      session={props.session}",
      "      read={props.read}",
      "      fill={props.fill}",
      "      form={props.form}",
      "      accent={props.accent}",
      "      mode={props.mode}",
      "      radius={props.radius}",
      "      font={props.font}",
      "      theme={props.theme}",
      "      logo={props.logo}",
      "      launcher={props.launcher}",
      "      title={props.title}",
      ...spec.extraAttrAssignments,
      "    />",
      "  );",
      "}",
      "",
    ].join("\n");
  }

  const extraTypeImports = spec.hasChatEvents
    ? [
        "  type PcificMessageBlockedEventDetail,",
        "  type PcificMessageSentEventDetail,",
      ]
    : [];

  return [
    `// @pcific-generated ${date} mode=add`,
    '"use client";',
    "",
    'import { useEffect, useRef } from "react";',
    "import {",
    "  loadPcificKit,",
    "  onPcificEvent,",
    "  type PcificKitElement,",
    "  type PcificKitFont,",
    "  type PcificKitLauncher,",
    "  type PcificKitThemeMode,",
    ...extraTypeImports,
    "  type PcificProblemEventDetail,",
    "  type PcificResultEventDetail,",
    "  type PcificStateEventDetail,",
    '} from "@pcific/sdk/kit";',
    "",
    `export interface ${spec.componentName}Props {`,
    "  session?: string;",
    "  read?: string;",
    "  fill?: string;",
    "  form?: string;",
    "  accent?: string;",
    "  mode?: PcificKitThemeMode;",
    "  radius?: number | string;",
    "  font?: PcificKitFont;",
    "  theme?: string;",
    "  logo?: string;",
    "  launcher?: PcificKitLauncher;",
    "  title?: string;",
    "  className?: string;",
    "  baseUrl?: string;",
    ...spec.extraPropsTs,
    "  onResult?: (detail: PcificResultEventDetail) => void;",
    "  onState?: (detail: PcificStateEventDetail) => void;",
    "  onProblem?: (detail: PcificProblemEventDetail) => void;",
    "}",
    "",
    `export function ${spec.componentName}(props: ${spec.componentName}Props) {`,
    "  const elementRef = useRef<PcificKitElement | null>(null);",
    "",
    "  useEffect(() => {",
    "    void loadPcificKit({ baseUrl: props.baseUrl, ignoreSsr: true });",
    "  }, [props.baseUrl]);",
    "",
    "  useEffect(() => {",
    "    const el = elementRef.current;",
    "    if (!el) return undefined;",
    "    const cleanups: Array<() => void> = [];",
    '    if (props.onResult) cleanups.push(onPcificEvent(el, "pcific:result", props.onResult));',
    '    if (props.onState) cleanups.push(onPcificEvent(el, "pcific:state", props.onState));',
    '    if (props.onProblem) cleanups.push(onPcificEvent(el, "pcific:problem", props.onProblem));',
    ...(spec.hasChatEvents
      ? [
          '    if (props.onMessageSent) cleanups.push(onPcificEvent(el, "pcific:message-sent", props.onMessageSent));',
          '    if (props.onMessageBlocked) cleanups.push(onPcificEvent(el, "pcific:message-blocked", props.onMessageBlocked));',
        ]
      : []),
    "    return () => {",
    "      for (const off of cleanups) off();",
    "    };",
    `  }, [props.onResult, props.onState, props.onProblem${spec.hasChatEvents ? ", props.onMessageSent, props.onMessageBlocked" : ""}]);`,
    "",
    "  return (",
    `    <${spec.tagName}`,
    "      ref={elementRef}",
    "      className={props.className}",
    "      session={props.session}",
    "      read={props.read}",
    "      fill={props.fill}",
    "      form={props.form}",
    "      accent={props.accent}",
    "      mode={props.mode}",
    "      radius={props.radius}",
    "      font={props.font}",
    "      theme={props.theme}",
    "      logo={props.logo}",
    "      launcher={props.launcher}",
    "      title={props.title}",
    ...spec.extraAttrAssignments,
    "    />",
    "  );",
    "}",
    "",
  ].join("\n");
}

interface PackageAddSpec {
  command: string;
  args: string[];
  display: string;
}

function buildPackageAddArgs(pm: PackageManager, packages: string[]): PackageAddSpec {
  if (pm === "pnpm") {
    return { command: "pnpm", args: ["add", ...packages], display: `pnpm add ${packages.join(" ")}` };
  }

  if (pm === "yarn") {
    return { command: "yarn", args: ["add", ...packages], display: `yarn add ${packages.join(" ")}` };
  }

  if (pm === "bun") {
    return { command: "bun", args: ["add", ...packages], display: `bun add ${packages.join(" ")}` };
  }

  return { command: "npm", args: ["install", ...packages], display: `npm install ${packages.join(" ")}` };
}

const SVELTE_WRAPPER_SPECS: Record<Exclude<AddableTool, "emails">, NativeWrapperSpec> = {
  safeguard: {
    wrapperName: "PcificSafeguard",
    innerComponent: "Safeguard",
    innerPath: "./svelte/frame/tools/Safeguard.svelte",
    defaultTitle: "Safeguard",
  },
  orbit: {
    wrapperName: "PcificOrbit",
    innerComponent: "Orbit",
    innerPath: "./svelte/frame/tools/Orbit.svelte",
    defaultTitle: "Orbit",
  },
  ask: {
    wrapperName: "PcificAsk",
    innerComponent: "Ask",
    innerPath: "./svelte/frame/tools/Ask.svelte",
    defaultTitle: "Ask PCIFIC",
  },
  "pixel-trace": {
    wrapperName: "PcificPixelTrace",
    innerComponent: "PixelTrace",
    innerPath: "./svelte/frame/tools/PixelTrace.svelte",
    defaultTitle: "PixelTrace",
  },
  trust: {
    wrapperName: "PcificTrust",
    innerComponent: "Trust",
    innerPath: "./svelte/frame/tools/Trust.svelte",
    defaultTitle: "Trust",
  },
  chat: {
    wrapperName: "PcificChat",
    innerComponent: "MessageCheck",
    innerPath: "./svelte/frame/tools/MessageCheck.svelte",
    defaultTitle: "Message Check",
  },
};

function renderSvelteFrameHost(): string {
  return [
    '<script lang="ts">',
    '  import type { Snippet } from "svelte";',
    '  import type { ChatMessage, ChatSendPayload, EmbedValues, InitMessage, OrbitOptions } from "./shared/embed/protocol";',
    '  import { resolveTheme, themeVariables, type Theme } from "./shared/theme";',
    '  import { liveApi, type Api } from "./shared/frame/api";',
    '  import { setFrameContext, type ChatSessionInfo, type FrameApi } from "./svelte/frame/frameContext.svelte";',
    '  import "./shared/frame/frame.css";',
    "",
    "  export type PcificFrameProps = {",
    "    session?: string;",
    "    theme?: Theme;",
    "    title?: string;",
    "    logo?: string;",
    "    itemId?: string;",
    "    orbit?: OrbitOptions;",
    "    api?: Api | null;",
    "    chatSession?: ChatSessionInfo | null;",
    "    read?: () => Promise<Record<string, string>>;",
    "    fill?: (values: EmbedValues) => Promise<void>;",
    "    chatLoad?: () => Promise<ChatMessage[]>;",
    "    chatSend?: (payload: ChatSendPayload) => Promise<ChatMessage | null>;",
    "    onState?: (state: { id: string; label: string; link?: string }) => void;",
    "    onProblem?: (message: string) => void;",
    "    onChatBlocked?: (verdict: string) => void;",
    "    onClose?: () => void;",
    "    children: Snippet;",
    "  };",
    "",
    "  let {",
    '    session = "",',
    "    theme: themeInput = {},",
    '    title = "",',
    '    logo = "",',
    "    itemId,",
    "    orbit = {},",
    "    api: customApi,",
    "    chatSession = null,",
    "    read = async () => ({}),",
    "    fill = async () => {},",
    "    chatLoad = async () => [],",
    "    chatSend = async () => null,",
    "    onState,",
    "    onProblem,",
    "    onChatBlocked,",
    "    onClose,",
    "    children,",
    "  }: PcificFrameProps = $props();",
    "",
    "  let prefersDark = $state(",
    '    typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: dark)").matches : false,',
    "  );",
    "",
    "  const chatPushHandlers = new Set<(message: ChatMessage) => void>();",
    "  const chatRefreshHandlers = new Set<() => void>();",
    "",
    "  $effect(() => {",
    '    if (typeof window === "undefined") return;',
    '    const query = window.matchMedia("(prefers-color-scheme: dark)");',
    "    const onChange = () => {",
    "      prefersDark = query.matches;",
    "    };",
    '    query.addEventListener("change", onChange);',
    '    return () => query.removeEventListener("change", onChange);',
    "  });",
    "",
    "  let resolvedTheme = $derived(resolveTheme(themeInput, prefersDark));",
    "  let cssVars = $derived(",
    "    Object.entries(themeVariables(resolvedTheme))",
    '      .map(([key, value]) => `${key}:${value}`)',
    '      .join(";"),',
    "  );",
    "",
    "  let api = $derived(",
    "    customApi !== undefined",
    "      ? customApi",
    "      : session",
    '        ? liveApi(session, typeof window !== "undefined" ? window.location.origin : "")',
    "        : null,",
    "  );",
    "",
    "  let init = $derived<InitMessage>({",
    '    type: "pcific:init",',
    "    theme: themeInput,",
    "    logo,",
    "    session,",
    "    title,",
    "    orbit,",
    "    launcher: false,",
    "    simulate: false,",
    '    inheritedFont: "",',
    "    item: itemId ? { id: itemId } : {},",
    "  });",
    "",
    "  const frame: FrameApi = {",
    "    get init() {",
    "      return init;",
    "    },",
    "    get api() {",
    "      return api;",
    "    },",
    "    get theme() {",
    "      return resolvedTheme;",
    "    },",
    "    get chatSession() {",
    "      return chatSession;",
    "    },",
    "    read: () => read(),",
    "    fill: (values) => fill(values),",
    "    chatLoad: () => chatLoad(),",
    "    chatSend: (payload) => chatSend(payload),",
    "    chatBlocked: (verdict) => onChatBlocked?.(verdict),",
    "    problem: (message) => onProblem?.(message),",
    "    onChatPush: (handler) => {",
    "      chatPushHandlers.add(handler);",
    "      return () => {",
    "        chatPushHandlers.delete(handler);",
    "      };",
    "    },",
    "    onChatRefresh: (handler) => {",
    "      chatRefreshHandlers.add(handler);",
    "      return () => {",
    "        chatRefreshHandlers.delete(handler);",
    "      };",
    "    },",
    "    state: (id, label, link) => onState?.({ id, label, link }),",
    "    close: () => onClose?.(),",
    "  };",
    "",
    "  setFrameContext(frame);",
    "</script>",
    "",
    '<div class="pcific-frame" style={cssVars}>',
    "  {@render children()}",
    "</div>",
    "",
  ].join("\n");
}

function renderSvelteToolWrapper(tool: Exclude<AddableTool, "emails">): string {
  const spec = SVELTE_WRAPPER_SPECS[tool];

  return [
    '<script lang="ts">',
    '  import PcificFrame, { type PcificFrameProps } from "./PcificFrame.svelte";',
    `  import ${spec.innerComponent} from "${spec.innerPath}";`,
    "",
    '  type Props = Omit<PcificFrameProps, "children">;',
    "",
    `  let { title = "${spec.defaultTitle}", ...rest }: Props = $props();`,
    "</script>",
    "",
    "<PcificFrame {title} {...rest}>",
    `  <${spec.innerComponent} />`,
    "</PcificFrame>",
    "",
  ].join("\n");
}

function buildSvelteUiBarrel(destUiDir: string, requiredPrimitives: Set<string>, date: string): string {
  const lines: string[] = [`// @pcific-generated ${date} mode=add`];

  for (const [fileName, exportLine] of PRIMITIVE_EXPORT_LINES.entries()) {
    if (requiredPrimitives.has(fileName) || existsSync(path.join(destUiDir, fileName))) {
      lines.push(exportLine);
    }
  }

  lines.push(
    'export { inputClass, type Photo, type ProblemLike, type StepItem, type StepStatus, type Tone } from "./types";',
    "",
  );

  return lines.join("\n");
}

export async function runAddCommand(options: AddCommandOptions): Promise<AddCommandResult> {
  const { cwd, ui } = options;
  const runPm = options.runPackageManager ?? runPackageManagerCommand;
  const tools = expandRequestedTools(options.tools);
  const project = detectProject(cwd);
  const installedDeps = readPackageDeps(cwd);
  const target = detectAddTarget(project.framework, installedDeps, options.frameworkOverride);
  const date = formatIsoDate();
  const force = Boolean(options.force);

  const defaultTargetDir = project.srcDir ? "src/components/pcific" : "components/pcific";
  const rawDir = (options.dir ?? defaultTargetDir).replace(/\/+$/, "") || defaultTargetDir;
  const absTargetDir = resolveInsideWorkspace(cwd, rawDir);
  const targetDirRelPosix = path.relative(cwd, absTargetDir).replace(/\\/g, "/");

  const uiTemplatesDir = resolveUiTemplatesDir();
  const filesWritten: string[] = [];
  const filesSkipped: string[] = [];
  const peerDeps = new Set<string>();

  ui.header("Add", `Adding PCIFIC component(s): ${tools.join(", ")} (${target})`);

  const uiTools = tools.filter((t): t is Exclude<AddableTool, "emails"> => t !== "emails");
  const wantsEmails = tools.includes("emails");
  const alias = readMatchingTsConfigAlias(cwd, targetDirRelPosix);
  const copiedRelFiles = new Set<string>();

  const copyTemplateFile = (relFile: string): void => {
    if (copiedRelFiles.has(relFile)) return;
    const srcPath = path.join(uiTemplatesDir, relFile);

    if (!existsSync(srcPath)) return;

    copiedRelFiles.add(relFile);
    let content = readFileSync(srcPath, "utf8");

    if (alias && (relFile.endsWith(".svelte") || relFile.endsWith(".ts") || relFile.endsWith(".tsx"))) {
      content = rewriteRelativeImportsToAlias({
        content,
        fileRelInTarget: relFile,
        targetDirRelPosix,
        alias,
      });
    }

    content = stampAddContent(relFile, content, date);
    writeAddFile({
      cwd,
      absPath: path.join(absTargetDir, relFile),
      content,
      force,
      filesWritten,
      filesSkipped,
    });
  };

  const writeGeneratedFile = (relFile: string, rawContent: string): void => {
    let content = rawContent;

    if (alias && (relFile.endsWith(".svelte") || relFile.endsWith(".ts") || relFile.endsWith(".tsx"))) {
      content = rewriteRelativeImportsToAlias({
        content,
        fileRelInTarget: relFile,
        targetDirRelPosix,
        alias,
      });
    }

    content = stampAddContent(relFile, content, date);
    writeAddFile({
      cwd,
      absPath: path.join(absTargetDir, relFile),
      content,
      force,
      filesWritten,
      filesSkipped,
    });
  };

  if (wantsEmails) {
    for (const relFile of ["shared/emails.ts", "shared/theme.ts", "shared/embed/fields.ts"]) {
      copyTemplateFile(relFile);
    }

    writeGeneratedFile("emails.ts", 'export * from "./shared/emails";\n');
    peerDeps.add("zod");
  }

  if (uiTools.length > 0 && target === "svelte") {
    const filesToCopy = new Set<string>(SVELTE_BASE_FILES);
    const requiredPrimitives = new Set<string>();

    for (const tool of uiTools) {
      const manifest = SVELTE_TOOL_MANIFESTS[tool];

      for (const file of manifest.toolFiles) {
        filesToCopy.add(file);
      }

      for (const prim of manifest.uiPrimitives) {
        requiredPrimitives.add(prim);
        filesToCopy.add(`svelte/frame/ui/${prim}`);
      }

      for (const libFile of manifest.libFiles) {
        filesToCopy.add(libFile);
      }
    }

    for (const relFile of filesToCopy) {
      copyTemplateFile(relFile);
    }

    const uiBarrelDir = path.join(absTargetDir, "svelte", "frame", "ui");
    const uiBarrelPath = path.join(uiBarrelDir, "index.ts");

    const uiBarrelContent = buildSvelteUiBarrel(uiBarrelDir, requiredPrimitives, date);

    writeAddFile({
      cwd,
      absPath: uiBarrelPath,
      content: uiBarrelContent,
      force,
      filesWritten,
      filesSkipped,
    });

    writeGeneratedFile("PcificFrame.svelte", renderSvelteFrameHost());

    const wrapperNames: string[] = [];

    for (const tool of uiTools) {
      const spec = SVELTE_WRAPPER_SPECS[tool];
      writeGeneratedFile(`${spec.wrapperName}.svelte`, renderSvelteToolWrapper(tool));
      wrapperNames.push(spec.wrapperName);
    }

    const rootBarrelPath = path.join(absTargetDir, "index.ts");
    const svelteExports = new Set<string>(["PcificFrame"]);

    if (existsSync(rootBarrelPath)) {
      const existingBarrel = readFileSync(rootBarrelPath, "utf8");

      for (const match of existingBarrel.matchAll(
        /export \{ default as (\w+) \} from "[^"]+\.svelte";/g,
      )) {
        if (match[1]) svelteExports.add(match[1]);
      }
    }

    for (const name of wrapperNames) {
      svelteExports.add(name);
    }

    const rootBarrelLines = [
      ...[...svelteExports]
        .sort()
        .map((name) => `export { default as ${name} } from "./${name}.svelte";`),
      'export type { PcificFrameProps } from "./PcificFrame.svelte";',
      "",
    ];

    writeGeneratedFile("index.ts", rootBarrelLines.join("\n"));

    for (const dep of ["svelte", "zod", "classnames", "@lucide/svelte"]) {
      peerDeps.add(dep);
    }

    if (uiTools.includes("pixel-trace") || uiTools.includes("orbit")) {
      peerDeps.add("qrcode");
    }
  } else if (uiTools.length > 0 && target === "react") {
    const filesToCopy = new Set<string>(REACT_BASE_FILES);

    for (const tool of uiTools) {
      const manifest = REACT_TOOL_MANIFESTS[tool];

      for (const file of manifest.toolFiles) {
        filesToCopy.add(file);
      }

      for (const libFile of manifest.libFiles) {
        filesToCopy.add(libFile);
      }
    }

    for (const relFile of filesToCopy) {
      copyTemplateFile(relFile);
    }

    writeGeneratedFile("PcificFrame.tsx", renderReactFrameHost());

    const wrapperNames: string[] = [];

    for (const tool of uiTools) {
      const spec = REACT_WRAPPER_SPECS[tool];
      writeGeneratedFile(`${spec.wrapperName}.tsx`, renderReactToolWrapper(tool));
      wrapperNames.push(spec.wrapperName);
    }

    const rootBarrelPath = path.join(absTargetDir, "index.ts");
    const reactExports = new Set<string>();

    if (existsSync(rootBarrelPath)) {
      const existingBarrel = readFileSync(rootBarrelPath, "utf8");

      for (const match of existingBarrel.matchAll(/export \{ (\w+)(?:, type \w+Props)? \} from "[^"]+";/g)) {
        if (match[1] && match[1] !== "PcificFrame") reactExports.add(match[1]);
      }
    }

    for (const name of wrapperNames) {
      reactExports.add(name);
    }

    const rootBarrelLines = [
      'export { PcificFrame, type PcificFrameProps } from "./PcificFrame";',
      ...[...reactExports]
        .sort()
        .map((name) => `export { ${name}, type ${name}Props } from "./${name}";`),
      "",
    ];

    writeGeneratedFile("index.ts", rootBarrelLines.join("\n"));

    for (const dep of ["react", "react-dom", "lucide-react", "motion", "zod", "classnames"]) {
      peerDeps.add(dep);
    }

    if (uiTools.includes("pixel-trace") || uiTools.includes("orbit")) {
      peerDeps.add("qrcode");
    }
  } else if (uiTools.length > 0) {
    const isTs = project.language !== "javascript";
    const ext = isTs ? "tsx" : "jsx";
    const barrelExt = isTs ? "ts" : "js";
    const exportedNames: string[] = [];

    for (const tool of uiTools) {
      const spec = REACT_SPECS[tool];
      const fileName = `${spec.componentName}.${ext}`;
      const content = renderReactWrapper(tool, isTs, date);
      writeAddFile({
        cwd,
        absPath: path.join(absTargetDir, fileName),
        content,
        force,
        filesWritten,
        filesSkipped,
      });
      exportedNames.push(spec.componentName);
    }

    const barrelPath = path.join(absTargetDir, `index.${barrelExt}`);
    const existingExports = new Set<string>();

    if (existsSync(barrelPath)) {
      const existingBarrel = readFileSync(barrelPath, "utf8");

      for (const match of existingBarrel.matchAll(/export \{ (\w+) \} from "\.\/(\w+)\.js";/g)) {
        if (match[1]) existingExports.add(match[1]);
      }
    }

    for (const name of exportedNames) {
      existingExports.add(name);
    }

    const barrelLines = [
      `// @pcific-generated ${date} mode=add`,
      ...[...existingExports].sort().map((name) => `export { ${name} } from "./${name}.js";`),
      "",
    ];

    writeAddFile({
      cwd,
      absPath: barrelPath,
      content: barrelLines.join("\n"),
      force,
      filesWritten,
      filesSkipped,
    });

    peerDeps.add("@pcific/sdk");
  }

  const peerList = [...peerDeps];
  const missingPeers = peerList.filter((dep) => !installedDeps.has(dep));
  const installedPeerDependencies: string[] = [];

  if (missingPeers.length > 0 && !options.skipInstall) {
    const installSpec = buildPackageAddArgs(project.packageManager, missingPeers);
    const spin = ui.spinner(`Installing peer dependencies (${installSpec.display})`);
    await runPm(cwd, installSpec.command, installSpec.args);
    spin.succeed(`Installed peer dependencies via ${installSpec.display}.`);
    installedPeerDependencies.push(...missingPeers);
  } else if (missingPeers.length > 0) {
    const installSpec = buildPackageAddArgs(project.packageManager, missingPeers);
    ui.info(`Skipped peer install (--skip-install). Run: ${installSpec.display}`);
  }

  if (filesWritten.length > 0) {
    ui.ok(`Wrote ${filesWritten.length} file(s) into ${targetDirRelPosix}.`);
  }

  if (filesSkipped.length > 0) {
    ui.warn(
      `Skipped ${filesSkipped.length} existing file(s) without @pcific-generated stamp: ${filesSkipped.join(", ")}. Pass --force to overwrite or --dir <other>.`,
    );
  }

  const result: AddCommandResult = {
    ok: true,
    exitCode: 0,
    target,
    targetDir: targetDirRelPosix,
    tools,
    filesWritten,
    filesSkipped,
    peerDependencies: peerList,
    installedPeerDependencies,
  };

  if (ui.json) {
    ui.emitJson({
      command: "add",
      ok: result.ok,
      target: result.target,
      targetDir: result.targetDir,
      tools: result.tools,
      filesWritten: result.filesWritten,
      filesSkipped: result.filesSkipped,
      peerDependencies: result.peerDependencies,
      installedPeerDependencies: result.installedPeerDependencies,
    });
  }

  return result;
}
