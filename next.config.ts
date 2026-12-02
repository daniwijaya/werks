import type { NextConfig } from "next";

const localCspReportOnly = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "img-src 'self' data: blob:",
  "font-src 'self' https://fonts.gstatic.com",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  async headers() {
    const headers = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ];

    // Local-only CSP compatibility probe. Report-Only does not block the app,
    // has no remote reporting endpoint, and is omitted from production builds.
    if (process.env.NODE_ENV === "development") {
      headers.push({ key: "Content-Security-Policy-Report-Only", value: localCspReportOnly });
    }

    return [{ source: "/(.*)", headers }];
  },
  // Auth.js OAuth callback URLs contain short-lived authorization codes.
  // Do not print this request path in Next.js development request logs.
  logging: {
    incomingRequests: {
      ignore: [/\/api\/auth\/callback\/google(?:\?|$)/],
    },
  },
};
export default nextConfig;
