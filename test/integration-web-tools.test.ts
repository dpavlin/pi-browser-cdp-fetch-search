/**
 * Integration tests that connect to a real Chrome browser via CDP.
 *
 * Chrome must be running with --remote-debugging-port=9333:
 *   chromium --remote-debugging-port=9333
 *
 * Skipped automatically when no Chrome is listening on that port.
 */

import { describe, it, expect } from "vitest";
import { Session } from "../src/cdp/session.js";

const CHROME_PORT = 9333;

async function getChromeWsUrl(): Promise<string> {
  const res = await fetch(`http://127.0.0.1:${CHROME_PORT}/json/version`);
  const data = (await res.json()) as { webSocketDebuggerUrl?: string };
  const wsUrl = data.webSocketDebuggerUrl;
  if (!wsUrl) throw new Error("no webSocketDebuggerUrl from Chrome");
  return wsUrl;
}

const chromeAvailable = await fetch(`http://127.0.0.1:${CHROME_PORT}/json/version`)
  .then((res) => res.ok)
  .catch(() => false);

async function waitForReady(session: Session, timeoutMs = 10000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const probe = await session.domains.Runtime.evaluate({
      expression: "document.readyState",
    });
    const state = (probe as { result?: { value?: string } })?.result?.value;
    if (state === "complete") return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("page did not reach readyState=complete");
}

describe.skipIf(!chromeAvailable)("integration: real Chrome via CDP", () => {
  it(
    "connects to Chrome, opens a tab, navigates to Google, closes the tab",
    async () => {
      const session = new Session();
      const wsUrl = await getChromeWsUrl();
      await session.connect({ wsUrl });
      let targetId: string | undefined;

      try {
        // Verify Chrome is alive
        const version = await session.domains.Browser.getVersion();
        const productName = (version as { product?: string })?.product;
        expect(productName).toMatch(/Chrome|Chromium/i);

        // Open a new tab
        const target = await session.domains.Target.createTarget({ url: "about:blank" });
        targetId = target.targetId;
        await session.use(targetId);
        await session.domains.Page.enable();

        await session.domains.Page.navigate({ url: "https://www.google.com/search?q=ds4+antirez" });
        await waitForReady(session);

        const titleResult = await session.domains.Runtime.evaluate({
          expression: "document.title",
        });
        const title = (titleResult as { result?: { value?: string } })?.result?.value;
        expect(title).toMatch(/Google/i);
      } finally {
        if (targetId) {
          await session.domains.Target.closeTarget({ targetId }).catch(() => {});
        }
        session.close();
      }
    },
    30000,
  );

  it(
    "navigates to example.com and extracts content",
    async () => {
      const session = new Session();
      const wsUrl = await getChromeWsUrl();
      await session.connect({ wsUrl });
      let targetId: string | undefined;

      try {
        const target = await session.domains.Target.createTarget({ url: "about:blank" });
        targetId = target.targetId;
        await session.use(targetId);
        await session.domains.Page.enable();

        await session.domains.Page.navigate({ url: "https://example.com" });
        await waitForReady(session);

        const titleResult = await session.domains.Runtime.evaluate({
          expression: "document.title",
        });
        const title = (titleResult as { result?: { value?: string } })?.result?.value;
        expect(title).toContain("Example Domain");

        const contentResult = await session.domains.Runtime.evaluate({
          expression: "document.body.innerText",
        });
        const content = (contentResult as { result?: { value?: string } })?.result?.value;
        expect(content?.length ?? 0).toBeGreaterThan(50);
      } finally {
        if (targetId) {
          await session.domains.Target.closeTarget({ targetId }).catch(() => {});
        }
        session.close();
      }
    },
    30000,
  );
});
