import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

export async function launchChromium(profile) {
  const browser = spawn(process.env.CHROMIUM_BIN ?? "chromium", [
    "--headless", "--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--no-first-run",
    "--disable-background-networking", "--disable-breakpad", "--no-default-browser-check",
    "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0",
    "--user-data-dir=" + profile, "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"] });
  let diagnostic = "";
  let launchError;
  browser.on("error", error => { launchError = error; });
  browser.stderr.setEncoding("utf8");
  browser.stderr.on("data", value => { diagnostic = (diagnostic + value).slice(-3500); });
  const close = async () => {
    if (!browser.pid || browser.exitCode !== null || browser.signalCode !== null) return;
    const exit = once(browser, "exit");
    browser.kill("SIGTERM");
    await Promise.race([exit, delay(2000, undefined, { ref: false })]);
    if (browser.exitCode === null && browser.signalCode === null) {
      browser.kill("SIGKILL");
      await exit;
    }
  };

  try {
    for (let i = 0; i < 250; i++) {
      if (launchError) throw launchError;
      if (browser.exitCode !== null || browser.signalCode !== null) break;
      const activePort = await readFile(join(profile, "DevToolsActivePort"), "utf8").catch(() => "");
      const port = Number(activePort.split("\n", 1)[0]);
      if (Number.isInteger(port) && port > 0 && port <= 65535) {
        const endpoint = "http://127.0.0.1:" + port;
        const targets = await fetch(endpoint + "/json/list", { signal: AbortSignal.timeout(500) })
          .then(response => response.ok ? response.json() : null, () => null);
        // Chromium distributions differ on whether the initial page is about:blank or chrome://newtab.
        const target = targets?.find(item => item.type === "page" && item.webSocketDebuggerUrl);
        if (target) {
          const ws = new WebSocket(target.webSocketDebuggerUrl);
          await once(ws, "open", { signal: AbortSignal.timeout(5000) });
          return { ws, close };
        }
      }
      await delay(100);
    }
    throw new Error("Chromium DevTools unavailable. " + diagnostic.replace(/\s+/g, " ").trim());
  } catch (error) {
    await close();
    throw error;
  }
}
