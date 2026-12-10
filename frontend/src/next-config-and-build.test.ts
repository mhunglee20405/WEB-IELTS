import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import nextConfig, { buildSecurityHeaders } from "../next.config";
import * as playwrightConfigModule from "../playwright.config";
import pkgJson from "../package.json";

describe("Next.js security headers, proxy loop guard & standalone build (F-01..F-04)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("allows blob:/data: in connect-src, base-uri 'self', and worker-src/frame-src blob: for TinyMCE 8 (F-01)", () => {
    const headers = buildSecurityHeaders("production");
    const csp = headers.find((h) => h.key === "Content-Security-Policy")?.value ?? "";

    expect(csp).toContain("connect-src 'self' blob: data: https: http:");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).not.toContain("base-uri 'none'");
    expect(csp).toContain("worker-src 'self' blob:");
    expect(csp).toContain("frame-src 'self' blob:");
  });

  it("removes invalid focus-without-user-activation directive from Permissions-Policy (F-02)", () => {
    const headers = buildSecurityHeaders("production");
    const permissionsPolicy =
      headers.find((h) => h.key === "Permissions-Policy")?.value ?? "";

    expect(permissionsPolicy).not.toContain("focus-without-user-activation");
    expect(permissionsPolicy).toBe("camera=(), geolocation=(), microphone=()");
  });

  it("defaults BACKEND_INTERNAL_URL to http://127.0.0.1:3001 and prevents self-looping into Next.js port (F-04)", async () => {
    vi.stubEnv("BACKEND_INTERNAL_URL", "");
    vi.stubEnv("PORT", "");
    const defaultRewrites = await nextConfig.rewrites!();
    expect(defaultRewrites).toEqual([
      {
        source: "/api/v1/:path*",
        destination: "http://127.0.0.1:3001/api/v1/:path*",
      },
    ]);

    vi.stubEnv("PORT", "3000");
    vi.stubEnv("BACKEND_INTERNAL_URL", "http://localhost:3000");
    const selfLoopLocalhost = await nextConfig.rewrites!();
    expect(selfLoopLocalhost).toEqual([
      {
        source: "/api/v1/:path*",
        destination: "http://127.0.0.1:3001/api/v1/:path*",
      },
    ]);

    vi.stubEnv("PORT", "3100");
    vi.stubEnv("BACKEND_INTERNAL_URL", "http://127.0.0.1:3100/");
    const selfLoopCustomPort = await nextConfig.rewrites!();
    expect(selfLoopCustomPort).toEqual([
      {
        source: "/api/v1/:path*",
        destination: "http://127.0.0.1:3001/api/v1/:path*",
      },
    ]);

    vi.stubEnv("PORT", "3000");
    vi.stubEnv("BACKEND_INTERNAL_URL", "http://backend-api:3000");
    const dockerInternal = await nextConfig.rewrites!();
    expect(dockerInternal).toEqual([
      {
        source: "/api/v1/:path*",
        destination: "http://backend-api:3000/api/v1/:path*",
      },
    ]);
  });

  it("wires prepare-standalone.js into package.json build and start scripts (F-03)", () => {
    expect(pkgJson.scripts.build).toBe(
      "node scripts/copy-tinymce.js && next build --webpack && node scripts/prepare-standalone.js",
    );
    expect(pkgJson.scripts.start).toBe(
      "node scripts/prepare-standalone.js && node .next/standalone/server.js",
    );
  });

  it("syncs public and .next/static into .next/standalone and records .build-api-mode via prepare-standalone.js (F-03)", () => {
    const scriptPath = path.resolve(__dirname, "../scripts/prepare-standalone.js");
    expect(fs.existsSync(scriptPath)).toBe(true);

    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "web-ielts-standalone-"));
    try {
      // No-op when .next/standalone does not exist
      execFileSync(process.execPath, [scriptPath], {
        cwd: tempRoot,
        env: { ...process.env, NEXT_PUBLIC_API_MODE: "mock", PREPARE_STANDALONE_ROOT: tempRoot },
      });
      expect(fs.existsSync(path.join(tempRoot, ".next", "standalone"))).toBe(false);

      // Populate public, .next/static, and .next/standalone
      fs.mkdirSync(path.join(tempRoot, "public", "tinymce"), { recursive: true });
      fs.writeFileSync(path.join(tempRoot, "public", "tinymce", "tinymce.min.js"), "/* tinymce */");
      fs.mkdirSync(path.join(tempRoot, ".next", "static", "chunks"), { recursive: true });
      fs.writeFileSync(path.join(tempRoot, ".next", "static", "chunks", "app.js"), "/* chunk */");
      fs.mkdirSync(path.join(tempRoot, ".next", "standalone"), { recursive: true });
      fs.writeFileSync(path.join(tempRoot, ".next", "standalone", "server.js"), "// server");

      execFileSync(process.execPath, [scriptPath], {
        cwd: tempRoot,
        env: { ...process.env, NEXT_PUBLIC_API_MODE: " mock ", PREPARE_STANDALONE_ROOT: tempRoot },
      });

      expect(
        fs.readFileSync(
          path.join(tempRoot, ".next", "standalone", "public", "tinymce", "tinymce.min.js"),
          "utf8",
        ),
      ).toBe("/* tinymce */");
      expect(
        fs.readFileSync(
          path.join(tempRoot, ".next", "standalone", ".next", "static", "chunks", "app.js"),
          "utf8",
        ),
      ).toBe("/* chunk */");
      expect(
        fs.readFileSync(path.join(tempRoot, ".next", "standalone", ".build-api-mode"), "utf8"),
      ).toBe("mock");
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("selects standalone server in Playwright ONLY when standalone was built in mock mode with static assets (F-03)", () => {
    const resolveCmd = (
      playwrightConfigModule as unknown as {
        resolvePlaywrightWebServerCommand?: (
          rootDir: string,
          port: number,
          host: string,
        ) => string;
      }
    ).resolvePlaywrightWebServerCommand;

    expect(typeof resolveCmd).toBe("function");

    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "web-ielts-pw-"));
    try {
      // Missing standalone altogether -> next dev --webpack
      expect(resolveCmd!(tempRoot, 3100, "127.0.0.1")).toBe(
        "node node_modules/next/dist/bin/next dev -p 3100 -H 127.0.0.1 --webpack",
      );

      // Standalone built in live mode -> must use next dev --webpack so mock env is honored
      fs.mkdirSync(path.join(tempRoot, ".next", "standalone", ".next", "static"), {
        recursive: true,
      });
      fs.writeFileSync(path.join(tempRoot, ".next", "standalone", "server.js"), "// server");
      fs.writeFileSync(path.join(tempRoot, ".next", "standalone", ".build-api-mode"), "live");

      expect(resolveCmd!(tempRoot, 3100, "127.0.0.1")).toBe(
        "node node_modules/next/dist/bin/next dev -p 3100 -H 127.0.0.1 --webpack",
      );

      // Standalone built in mock mode AND static exists -> fast standalone server
      fs.writeFileSync(path.join(tempRoot, ".next", "standalone", ".build-api-mode"), "mock\n");
      expect(resolveCmd!(tempRoot, 3100, "127.0.0.1")).toBe(
        "node .next/standalone/server.js",
      );
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
