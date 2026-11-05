import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // output: 'standalone' bundles only what's needed to run the app
  // into .next/standalone/ — no node_modules required in the Docker runner image.
  // This dramatically reduces the final image size.
  output: "standalone",
  // Build/dev output folder. Override with NEXT_DIST_DIR to run a second dev
  // server from the same checkout (each folder has its own dev lock), e.g.
  // the local two-node SFU test: NEXT_DIST_DIR=.next-node-b PORT=3001 pnpm dev
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  // Smaller, quieter production bundles: drop console.log/info/debug but keep
  // warnings and errors for diagnosing calls.
  compiler: {
    removeConsole: process.env.NODE_ENV === "production" ? { exclude: ["error", "warn"] } : false,
  },
  experimental: {
    // Import only the icons/modules actually used from these packages.
    optimizePackageImports: ["lucide-react", "sonner", "zod"],
  },
  // Allow LiveKit egress agent to access dev server for recording
  allowedDevOrigins: ["webhook.pugly.in"],
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "dfdx9u0psdezh.cloudfront.net",
        pathname: "/**",
      },
    ],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          // 'same-origin' (not 'no-referrer') because the /api/server/* routes
          // rely on same-origin Referer/Origin as a CSRF-style check, while
          // still preventing referrer leakage to external sites.
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "Permissions-Policy", value: "geolocation=(), payment=()" },
        ],
      },
      {
        // Meeting pages may be embedded by SDK consumers; everything else
        // must not be frameable.
        source: "/((?!meet/).*)",
        headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }],
      },
    ];
  },
};

export default nextConfig;
