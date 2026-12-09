import { defineConfig, devices } from "@playwright/test";
import * as fs from "fs";
import * as path from "path";

// Ensure local loopback probes bypass any corporate/environment HTTP_PROXY so webServer starts reliably
const loopbackBypass = ["localhost", "127.0.0.1", "::1"];
const existingNoProxy = (process.env.NO_PROXY || process.env.no_proxy || "")
  .split(",")
  .map((entry) => entry.trim())
  .filter(Boolean);
const mergedNoProxy = Array.from(new Set([...existingNoProxy, ...loopbackBypass])).join(",");
process.env.NO_PROXY = mergedNoProxy;
process.env.no_proxy = mergedNoProxy;

const HOST = "127.0.0.1";
const PORT = 3100;
const BASE_URL = `http://${HOST}:${PORT}`;
const BROWSER_CHANNEL = process.env.PLAYWRIGHT_CHANNEL || (process.env.CI ? undefined : "msedge");
const STANDALONE_ENTRY = path.join(__dirname, ".next", "standalone", "server.js");
const WEB_SERVER_COMMAND = fs.existsSync(STANDALONE_ENTRY)
  ? "node .next/standalone/server.js"
  : `node node_modules/next/dist/bin/next start -p ${PORT} -H ${HOST}`;

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.ts",
  testIgnore: ["**/scripts/**", "**/*.mjs"],
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  use: {
    baseURL: BASE_URL,
    ...(BROWSER_CHANNEL ? { channel: BROWSER_CHANNEL } : {}),
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "desktop-edge",
      use: {
        ...devices["Desktop Edge"],
        ...(BROWSER_CHANNEL ? { channel: BROWSER_CHANNEL } : {}),
        viewport: { width: 1280, height: 800 },
      },
    },
  ],
  webServer: {
    command: WEB_SERVER_COMMAND,
    url: `${BASE_URL}/login`,
    timeout: 60_000,
    reuseExistingServer: !process.env.CI,
    env: {
      HOSTNAME: HOST,
      PORT: String(PORT),
      NEXT_PUBLIC_API_BASE_URL: "http://localhost:3001/api/v1",
      NEXT_PUBLIC_API_MODE: "mock",
      NEXT_PUBLIC_DEFAULT_TIMEZONE: "Asia/Ho_Chi_Minh",
    },
  },
});
