import path from "node:path";
import type { NextConfig } from "next";

const config: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  turbopack: { root: path.resolve(".") },
  poweredByHeader: false,
  outputFileTracingIncludes: { "/**": ["./lib/schema.sql"] },
  async headers() {
    const base = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    ];
    return [
      { source: "/:path*", headers: base },
      // The signed-in app must never be framed. /chat and /b are meant to be embedded on client websites.
      ...["/app/:path*", "/agency/:path*", "/login", "/i/:path*"].map((source) => ({
        source, headers: [{ key: "Content-Security-Policy", value: "frame-ancestors 'none'" }],
      })),
    ];
  },
};
export default config;
