import path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import { executeBrowserCode, type BrowserExecuteParameters } from "../src/browser-execute.js";
import { SessionStore } from "../src/session-store.js";
import { resolveProfileDir, resolveLaunchBrowser } from "./browser-config.js";

console.error("[DEBUG] browser-execute.ts: Extension loading...");

const MAX_METADATA_LENGTH = 30_000;

const BrowserExecuteParams = Type.Object({
  code: Type.String({
    description:
      "JavaScript snippet to execute. `session` (persistent CDP Session) and captured `console` are in scope. Use await import(...) for external modules.",
  }),
  description: Type.String({
    description:
      "Clear, concise description of what this snippet does in 3-7 words. Examples: Connect to local Chrome; Scrape product titles; Screenshot homepage.",
  }),
  profileDir: Type.Optional(
    Type.String({
      description: "Chrome user-data directory. If provided, connects to (or launches) Chrome with --user-data-dir=profileDir. E.g. /home/user/.ds4/browser",
    }),
  ),
  launchBrowser: Type.Optional(
    Type.Boolean({
      description: "When true and no browser is detected at profileDir, launch Chrome automatically. Default true when profileDir is provided.",
    }),
  ),
  timeout: Type.Optional(
    Type.Number({
      description: "Optional timeout in milliseconds. Default 60000; maximum 600000. CPU-bound snippets without await yield points may overrun.",
    }),
  ),
  wsUrl: Type.Optional(
    Type.String({
      description: "WebSocket URL to connect to an existing Chrome instance. E.g. ws://127.0.0.1:9333/devtools/browser/<id>",
    }),
  ),
});

function preview(text: string): string {
  return text.length <= MAX_METADATA_LENGTH ? text : "...\n\n" + text.slice(-MAX_METADATA_LENGTH);
}

function workspaceDirOf(cwd: string): string {
  return path.join(cwd, ".pi", "browser-execute-workspace");
}

function sessionIDOf(ctx: { sessionId?: string; sessionID?: string; cwd: string }): string {
  return ctx.sessionId ?? ctx.sessionID ?? `cwd:${ctx.cwd}`;
}

export function formatBrowserExecuteCall(
  args: Partial<BrowserExecuteParameters> | undefined,
  theme: any,
  context?: { expanded?: boolean; isPartial?: boolean; argsComplete?: boolean }
): string {
  let header = theme.fg("toolTitle", theme.bold("browser_execute"));

  const desc = args?.description?.trim();
  if (desc) {
    header += " " + theme.fg("accent", desc);
  }

  const timeout = args?.timeout;
  if (timeout) {
    header += theme.fg("muted", ` (timeout ${Math.round(timeout / 1000)}s)`);
  }

  const code = typeof args?.code === "string" ? args.code : "";
  if (code) {
    const lines = code.split("\n");
    let displayLines: string[];
    let extraHint = "";

    if (context?.expanded) {
      displayLines = lines;
    } else if (!context?.argsComplete && context?.isPartial) {
      // Model is actively streaming code right now: show live code progress
      if (lines.length <= 25) {
        displayLines = lines;
      } else {
        // Keep top 5 lines for context and bottom 18 lines for live streaming
        displayLines = [
          ...lines.slice(0, 5),
          theme.fg("muted", `  ... (${lines.length - 23} lines hidden) ...`),
          ...lines.slice(-18),
        ];
      }
    } else {
      // Generation completed, collapsed view
      const maxLines = 12;
      displayLines = lines.slice(0, maxLines);
      const remaining = lines.length - maxLines;
      if (remaining > 0) {
        extraHint = `\n${theme.fg("muted", `... (${remaining} more lines, expand with Tab/Ctrl+O)`)}`;
      }
    }

    const formattedCode = displayLines.map((l) => theme.fg("toolOutput", l)).join("\n");
    header += "\n" + formattedCode + extraHint;
  } else if (!desc && context?.isPartial) {
    header += " " + theme.fg("muted", "...");
  }

  return header;
}

export function formatBrowserExecuteResult(
  result: any,
  options: { expanded: boolean; isPartial: boolean },
  theme: any,
  context?: any
): Text {
  if (options.isPartial) {
    const liveOutput = result?.content?.[0]?.text?.trim();
    if (liveOutput) {
      const lines = liveOutput.split("\n");
      const maxLines = options.expanded ? lines.length : 8;
      const display = lines.slice(-maxLines).map((l: string) => theme.fg("toolOutput", l)).join("\n");
      return new Text(theme.fg("warning", "[running] ") + display, 0, 0);
    }
    return new Text(theme.fg("warning", "[running in browser...]"), 0, 0);
  }

  if (context?.isError || result?.isError) {
    const errText = result?.content?.[0]?.text || "Execution failed";
    return new Text(theme.fg("error", errText), 0, 0);
  }

  const details = result?.details;
  const parts: string[] = [];

  if (details?.result && details.result !== "null" && details.result !== "undefined") {
    parts.push(theme.fg("success", `=> ${details.result}`));
  }
  if (details?.screenshotCount) {
    parts.push(theme.fg("accent", `📷 ${details.screenshotCount} screenshot(s)`));
  }

  const rawOut = result?.content?.[0]?.text?.trim() ?? "";
  if (rawOut && rawOut !== "browser_execute completed") {
    const lines = rawOut.split("\n");
    const max = options.expanded ? lines.length : 8;
    const remaining = lines.length - max;
    const formatted = lines.slice(0, max).map((l: string) => theme.fg("toolOutput", l)).join("\n");
    parts.push(formatted);
    if (remaining > 0) {
      parts.push(theme.fg("muted", `... (${remaining} more lines)`));
    }
  }

  return new Text(parts.join("\n") || theme.fg("muted", "Done"), 0, 0);
}

export default function browserExecuteExtension(pi: ExtensionAPI) {
  if (typeof pi.on === "function") {
    pi.on("session_shutdown", () => {
      SessionStore.closeAll();
    });
  }

  pi.registerTool({
    name: "browser_execute",
    label: "Browser Execute",
    description: `Execute JavaScript against a Chromium browser through the Chrome DevTools Protocol (CDP).

The snippet receives a persistent CDP session as \`session\` and a captured \`console\`. Connect once with \`await session.connect()\`, \`await session.connect({ wsUrl })\`, \`await session.connect({ profileDir })\`, or \`await session.connect({ profileDir, launchBrowser: true })\` to auto-launch Chrome. Then attach a page target with \`await session.use(targetId)\`. The session persists across later browser_execute calls in the same Pi process/session key. Every successful \`Page.captureScreenshot\` call is returned as an image part. Reusable scripts belong in \`.pi/browser-execute-workspace\` and can be loaded with \`await import(absPath + "?t=" + Date.now())\`.

Security: CDP controls the connected browser. Only use this tool against browsers/endpoints the user authorized.`,
    promptSnippet: "Execute JavaScript snippets against a real Chromium browser via CDP.",
    promptGuidelines: [
      "Use browser_execute whenever the task requires driving, inspecting, or screenshotting a real browser through CDP.",
      "Always use console.log(...) to output step-by-step progress, intermediate findings, URLs, and DOM inspection details during execution; console output streams live to the user and is returned in the tool result.",
      "Before using browser_execute for page operations, connect with session.connect(), choose a page target from Target.getTargets, and call session.use(targetId).",
      "Connect via wsUrl (e.g. ws://127.0.0.1:9333/devtools/browser/<id>) or profileDir + launchBrowser.",
      "browser_execute snippets have session and console in scope; write reusable helper modules under .pi/browser-execute-workspace and import them with await import(...).",
      "browser_execute automatically returns Page.captureScreenshot results as image parts; do not manually decode screenshots unless processing bytes is required.",
      "To launch Chrome with a specific profile directory, pass { profileDir: '/path', launchBrowser: true } to session.connect().",
      "To stream web page logs or errors, call await session.Runtime.enable() and forward Runtime.consoleAPICalled / Runtime.exceptionThrown events via console.log.",
    ],
    parameters: BrowserExecuteParams,
    renderCall(args, theme, context) {
      const text = context?.lastComponent instanceof Text ? context.lastComponent : new Text("", 0, 0);
      text.setText(formatBrowserExecuteCall(args as any, theme, context));
      return text;
    },
    renderResult(result, options, theme, context) {
      return formatBrowserExecuteResult(result, options, theme, context);
    },
    async execute(_toolCallId, params, _signal, onUpdate, ctx) {
      const sessionID = sessionIDOf(ctx as { sessionId?: string; sessionID?: string; cwd: string });
      const workspaceDir = workspaceDirOf(ctx.cwd);

      try {
        const result = await executeBrowserCode(params as BrowserExecuteParameters, {
          sessionID,
          workspaceDir,
          profileDir: resolveProfileDir(params.profileDir),
          launchBrowser: resolveLaunchBrowser(params.launchBrowser),
          wsUrl: params.wsUrl,
          onChunk: (output: string) => {
            onUpdate?.({
              content: [{ type: "text", text: preview(output) }],
              details: { output: preview(output) },
            });
          },
        } as any);

        const text = [
          result.output.trimEnd(),
          result.result === "null" ? "" : `=> ${result.result}`,
          result.screenshots.length > 0
            ? `(${result.screenshots.length} screenshot${result.screenshots.length === 1 ? "" : "s"} attached)`
            : "",
        ]
          .filter(Boolean)
          .join("\n\n");

        return {
          content: [
            { type: "text" as const, text: text || "browser_execute completed" },
            ...result.screenshots.map((screenshot) => ({
              type: "image" as const,
              mimeType: screenshot.mime,
              data: screenshot.base64,
            })),
          ],
          details: {
            description: params.description,
            code: result.code,
            result: result.result,
            output: preview(result.output),
            screenshotCount: result.screenshots.length,
            workspaceDir,
          },
        };
      } catch (error) {
        const errMessage = error instanceof Error ? error.message : String(error);
        return {
          content: [
            { type: "text" as const, text: `Error: browser_execute failed:\n${errMessage}` },
          ],
          details: {
            description: params.description,
            code: params.code,
            error: errMessage,
            workspaceDir,
          },
        };
      }
    },
  });
}
