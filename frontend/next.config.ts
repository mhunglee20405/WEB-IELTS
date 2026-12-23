import type { NextConfig } from "next";

export function buildSecurityHeaders(
  nodeEnv: string | undefined = process.env.NODE_ENV,
): Array<{ key: string; value: string }> {
  const isProd = nodeEnv === "production";
  const scriptSrc = isProd
    ? "script-src 'self' 'unsafe-inline'"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval'";

  const headers: Array<{ key: string; value: string }> = [
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), geolocation=(), microphone=()",
    },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
    { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
    {
      key: "Content-Security-Policy",
      value: [
        "default-src 'self'",
        scriptSrc + " https://accounts.google.com/gsi/client",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com/gsi/style",
        "font-src 'self' data: https://fonts.gstatic.com",
        "img-src 'self' data: blob: https: http:",
        "media-src 'self' data: blob: https: http:",
        "connect-src 'self' blob: data: https: http:",
        "worker-src 'self' blob:",
        "frame-src 'self' blob: https://accounts.google.com/gsi/",
        "object-src 'none'",
        "base-uri 'self'",
        "frame-ancestors 'none'",
        "form-action 'self'",
      ].join("; "),
    },
  ];

  if (isProd) {
    headers.push({
      key: "Strict-Transport-Security",
      value: "max-age=63072000; includeSubDomains; preload",
    });
  }

  return headers;
}

const DEFAULT_BACKEND_INTERNAL_URL = "http://127.0.0.1:3001";
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "0.0.0.0", "::1", "[::1]"]);

export function resolveBackendInternalUrl(
  rawUrl: string | undefined = process.env.BACKEND_INTERNAL_URL,
  frontendPort: string | undefined = process.env.PORT,
): string {
  const trimmed = rawUrl?.trim().replace(/\/+$/, "");
  if (!trimmed) {
    return DEFAULT_BACKEND_INTERNAL_URL;
  }

  try {
    const parsed = new URL(trimmed);
    const effectiveFrontendPort = (frontendPort?.trim() || "3000");
    const targetPort = parsed.port || (parsed.protocol === "https:" ? "443" : "80");
    if (
      LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase()) &&
      targetPort === effectiveFrontendPort
    ) {
      return effectiveFrontendPort === "3001"
        ? "http://127.0.0.1:3002"
        : DEFAULT_BACKEND_INTERNAL_URL;
    }
    return trimmed;
  } catch {
    return DEFAULT_BACKEND_INTERNAL_URL;
  }
}

const SECURITY_HEADERS = buildSecurityHeaders();

const nextConfig: NextConfig = {
  output: "standalone",
  reactStrictMode: true,
  poweredByHeader: false,
  compress: true,
  experimental: {
    optimizePackageImports: ["lucide-react", "@tanstack/react-query"],
    proxyTimeout: 120_000,
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: SECURITY_HEADERS,
      },
    ];
  },
  async rewrites() {
    const backendUrl = resolveBackendInternalUrl();
    return [
      {
        source: "/api/v1/:path*",
        destination: `${backendUrl}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
