<div align="center">
  <h1>pi-browser-cdp-fetch-search</h1>
  <p>A real-browser CDP execution extension for Pi agents.</p>
  <p>
    <a href="https://www.npmjs.com/package/pi-browser-cdp-fetch-search"><img alt="npm version" src="https://img.shields.io/npm/v/pi-browser-cdp-fetch-search.svg"></a>
    <a href="./package.json"><img alt="Pi package" src="https://img.shields.io/badge/Pi-package-6f42c1.svg"></a>
    <a href="./package.json"><img alt="Node.js" src="https://img.shields.io/badge/node-%3E%3D20.6.0-339933.svg"></a>
    <a href="#validation"><img alt="CI" src="https://img.shields.io/badge/CI-typecheck%20%2B%20tests-brightgreen.svg"></a>
    <a href="./LICENSE"><img alt="License" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
    <a href="https://github.com/dpavlin/pi-browser-cdp-fetch-search"><img alt="GitHub stars" src="https://img.shields.io/github/stars/dpavlin/pi-browser-cdp-fetch-search.svg?style=social"></a>
  </p>
</div>

A CDP-powered browser execution extension for Pi. It adds a BrowserCode-style `browser_execute` tool to `pi-coding-agent`, allowing Pi to connect to Chromium/Chrome through the DevTools Protocol, run JavaScript, drive pages, inspect the DOM, capture screenshots, and return screenshots as image results.

The motivation is simple: `pi-coding-agent` is excellent for code work, but it does not provide built-in web search or browser access. This project gives Pi a small, explicit bridge to a user-authorized browser, so an agent can work with live web pages when the task requires it.

This is not a standalone browser testing framework and does not host a daemon. It is a Pi extension: `browser_execute` reuses a persistent CDP session inside the Pi process, while `web_search` and `web_fetch` open a short-lived session and tab per call.

中文文档: [README.zh-CN.md](./README.zh-CN.md)

## Fork notes

This is a hard fork of `citrolabs/pi-browser-cdp-extension` (upstream v1.1.0, commit `0975e75`, 2026-05-13). The upstream GitHub repository is gone (404) and the upstream npm package `pi-browser-cdp-extension` is deprecated, so this fork is maintained independently as `pi-browser-cdp-fetch-search` at [dpavlin/pi-browser-cdp-fetch-search](https://github.com/dpavlin/pi-browser-cdp-fetch-search).

Install this fork from npm, git, or a local path. Do **not** use `npm:pi-browser-cdp-extension` — that name on npm still resolves to the deprecated upstream package, not this fork.

What this fork adds on top of upstream:

- `web_search` and `web_fetch` tools (visible Chrome, Google consent handling, dynamic scroll, markdown extraction).
- Config system (`extensions/browser-config.ts`, `/browser` command, `extensions/browser-config.json` auto-created at runtime and gitignored).
- Chrome discovery: `/proc` socket scan, fixed-port probing, `DevToolsActivePort` with stale-file removal.
- Chrome auto-launch, left running when the CDP session closes.
- Session lifecycle fixes: idempotent connect, retries, page-level fallback, shutdown cleanup, timer cleanup.
- Error isolation so snippet failures do not crash the Pi agent.
- Live `renderCall` streaming and progress updates for web tools.
- Test suite grown from 27 to 85 tests; tests use a temp config file and never touch the real one.

## How it differs from other Pi browser/web packages

| Package | Browser | API keys | Daemon / extension | Tools |
|---|---|---|---|---|
| **this package** | your running Chrome via CDP (port 9333) | none | none | `browser_execute`, `web_search`, `web_fetch` |
| `pi-web-access` | HTTP fetch (+ optional cookie extraction) | Exa keyless / many providers | none | `web_search`, `fetch_content`, `source_check`, `get_search_content`, MCP |
| `pi-browser-harness` | your running Chrome via CDP | none | daemon over Unix socket | 40 `browser_*` tools incl. `browser_web_search`, `browser_read_page` |
| `pi-agent-browser-native` | own managed profile via `agent-browser` CLI | Exa/Brave for search | `agent-browser` CLI | `agent_browser`, `agent_browser_web_search` |
| `pi-chrome` | your running Chrome via companion extension | none | Chrome extension bridge | page tools + `chrome_cdp` |

Pick this package when you want the smallest zero-key bridge: no API keys, no daemon, no companion extension, no second browser profile — just CDP to the Chrome you already run.

## Tools

### `browser_execute`
Run arbitrary JavaScript in a visible Chrome browser via CDP. Supports console capture, screenshot collection, and workspace imports.

### `web_search`
Search Google using a visible Chrome browser via CDP. Extracts up to 20 visible result links along with a text snapshot of the search results page as structured markdown. Handles Google consent dialogs automatically.

### `web_fetch`
Fetch and extract page content from any URL using a visible Chrome browser. Dynamically scrolls to trigger lazy loading, then extracts structured markdown from semantic HTML elements (headings, paragraphs, lists, code blocks, blockquotes). Truncates content at 900KB.

All three tools share the same Chrome profile for session continuity and can use `profileDir` to reuse an existing Chrome session. When `chromeProfileDir` is empty, the extension attaches to the already-running browser instead of launching a new one.

`web_search` and `web_fetch` open their own tab per call and close it after extraction. Tabs are never reused, so parallel calls cannot overwrite each other's navigation.

### `/browser` command

A Pi command for managing browser tools:

| Command | Description |
|---------|-------------|
| `/browser` | Show Chrome connection status, open tab count, last tool used, and all config values |
| `/browser tabs` | List open Chrome tabs with URLs and titles |
| `/browser close [index\|all]` | Close specific tab by index or all tabs |
| `/browser set KEY=VAL` | Set a configuration value (persisted to `extensions/browser-config.json`) |
| `/browser reset` | Clear in-memory runtime state (last error, last tool) |

Configuration values (all settable via `/browser set`):

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `chromePort` | number | 9333 | Chrome `--remote-debugging-port` number. |
| `chromeProfileDir` | string | "" | Chrome user-data dir (empty = auto-detect running browser). |
| `scrollDynamicDefault` | boolean | true | Auto-scroll pages to trigger lazy loading. |
| `browserTimeoutMs` | number | 60000 | Default timeout for `browser_execute` snippets (Ms). |
| `browserLaunchBrowser` | boolean | true | Auto-launch Chrome if not running. |
| `maxTimeoutMs` | number | 600000 | Hard cap on execution timeout (Ms). |
| `maxMetadataLength` | number | 30000 | Output truncation threshold (chars). |

## Quick Start

### 1. Install the extension

```bash
pi install npm:pi-browser-cdp-fetch-search
# or from git:
pi install git:github.com/dpavlin/pi-browser-cdp-fetch-search
```

For local development:

```bash
pi install .
```

After installation, talk to Pi normally and ask it to use the browser. Pi can call the extension's `browser_execute` tool when it needs to operate a real page.

Example:

```text
Open https://example.com in the browser, tell me the page title, and return a screenshot.
```

Pi will connect to an authorized Chromium browser, drive the page, inspect the result, and attach the screenshot.

## What it gives Pi

- `browser_execute`: Pi-callable tool for running arbitrary JavaScript in the browser.
- `web_search`: Pi-callable tool for Google search via a visible Chrome browser.
- `web_fetch`: Pi-callable tool for fetching and extracting page content as structured markdown.
- `/browser`: Pi command for managing browser tools — status, tabs, config.
- `session`: persistent CDP session; multiple calls in the same Pi session reuse browser state.
- `console`: captures `log`, `error`, `warn`, `info`, and `debug` output and streams it back in the tool result.
- Screenshot collection: successful `Page.captureScreenshot` calls are automatically converted into Pi image content.
- Workspace support: reusable scripts can live in `.pi/browser-execute-workspace` and be loaded from snippets with `await import(...)`.

## Why not just web search?

Web-search tools help Pi find and summarize information. `pi-browser-cdp-fetch-search` gives Pi hands-on control of a real Chromium browser, so it can complete tasks that search/fetch tools cannot represent as plain text.

| Capability | `pi-web-access` / `@ollama/pi-web-search` | `pi-browser-cdp-fetch-search` |
| --- | --- | --- |
| Search the public web | Strong fit | Not the primary goal |
| Fetch and summarize static pages | Strong fit | Possible, but usually overkill |
| Click buttons, type into forms, and follow UI flows | Limited or unavailable | Native browser automation through CDP |
| Use authenticated sessions | Usually requires API-level access or copied cookies | Reuses the user's authorized browser profile/session |
| Work with browser extensions and real browser behavior | No | Yes, because Pi drives the actual browser |
| Inspect dynamic DOM state after JavaScript runs | Limited to fetched HTML or rendered text | Direct live DOM and DevTools Protocol access |
| Verify what the user would actually see | Text-first | Screenshots returned as Pi image results |
| Keep state across multiple agent steps | Tool/backend dependent | Persistent CDP session inside the Pi process |

Use web-search packages when the task is "find information." Use this extension when the task is "operate the website."

## Who should use this

Use this when you need:

- Pi to operate a real Chrome page instead of only reading HTML.
- Login state, browser extensions, real browser behavior, or direct DevTools Protocol access.
- A coding agent to reuse one browser session across multiple tool calls.

Do not use this for:

- Pure unit testing; Playwright or Vitest is more direct.
- Untrusted pages or untrusted CDP endpoints. CDP can control the connected browser, so only connect to browsers you authorize.

## Auto-launching Chrome

When you pass a `profileDir` to `browser_execute`, the extension can automatically launch Chrome if no browser with remote debugging is already connected.

The tool accepts a `profileDir` parameter:

```javascript
await session.connect({
  profileDir: '/home/user/.ds4/browser',
  launchBrowser: true,
});
```

The extension will:
1. Create the profile directory if it doesn't exist
2. Launch Chrome with `--remote-debugging-port=0 --user-data-dir=<profileDir> --no-first-run --no-default-browser-check`
3. Wait for Chrome to write `DevToolsActivePort` and connect

If the directory already has a Chrome instance running with remote debugging, it reuses that instance. A stale `DevToolsActivePort` whose port is unreachable is removed as soon as the probe fails, so later sessions skip it.

A Chrome launched by the extension is left running when the CDP session closes, so cookies, consent and bot-protection state survive across tool calls.

To customize the Chrome executable path, set `BROWSER_PATH` or `CHROME_BIN` environment variable.

## Configuration

### Configuration file

Config lives next to the extension file: `extensions/browser-config.json`. It is auto-created on first load with defaults and can be edited directly or via the `/browser` command.

```bash
# Show current config
/browser

# Set a value
/browser set chromePort=9222

# Show tabs
/browser tabs

# Close a tab
/browser close 0
```

### Configurable values

| Key | Type | Default | Description |
|-----|------|---------|-------------|
| `chromePort` | number | 9333 | Chrome `--remote-debugging-port` number. |
| `chromeProfileDir` | string | "" | Chrome user-data dir (empty = auto-detect running browser). |
| `scrollDynamicDefault` | boolean | true | Auto-scroll pages to trigger lazy loading. |
| `browserTimeoutMs` | number | 60000 | Default timeout for `browser_execute` snippets (Ms). |
| `browserLaunchBrowser` | boolean | true | Auto-launch Chrome if not running. |
| `maxTimeoutMs` | number | 600000 | Hard cap on execution timeout (Ms). |
| `maxMetadataLength` | number | 30000 | Output truncation threshold (chars). |

### Environment variables

- `BU_CDP_WS` / `BU_CDP_URL`: default browser WebSocket endpoint used by `session.connect()`.
- `BCODE_SCREENSHOT_DIR`: optional directory where screenshots are also dumped locally.
- `BROWSER_CONFIG_PATH`: override the config file location (tests use a temp file so they never touch the real config).

### One-off extension load

```bash
pi -e ./extensions/browser-execute.ts
```

## Validation

The repository covers core execution, CDP session helpers, and the Pi extension adapter.

```bash
npm run typecheck
npm test
```

Current tests cover session reuse/isolation, workspace imports, console streaming, timeout handling, screenshot collection, CDP target filtering, active `sessionId` routing, Pi image content conversion, web search and fetch logic, Google consent handling, dynamic scrolling, Pi extension adapter integration, and the `/browser` command with config loading, validation, and Chrome HTTP API helpers. Tests run against a temp config file (`BROWSER_CONFIG_PATH`) and never modify `extensions/browser-config.json`.

## Acknowledgements

The shape of this project was inspired by the following work:

- [browser-use/browser-harness](https://github.com/browser-use/browser-harness)
- [browser-use/browsercode](https://github.com/browser-use/browsercode)
- [vercel-labs/agent-browser](https://github.com/vercel-labs/agent-browser)

## Star History

[![Star History Chart](https://api.star-history.com/svg?repos=dpavlin/pi-browser-cdp-fetch-search&type=Date)](https://star-history.com/#dpavlin/pi-browser-cdp-fetch-search&Date)
