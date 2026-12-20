import type { NextConfig } from "next";

// Same-origin proxy for local development, mirroring nginx on the hosted profile (/api -> backend,
// /lessons -> AI service). Lets the app run with NEXT_PUBLIC_API_URL=/api and NEXT_PUBLIC_LESSON_API= (empty),
// which browsers that block cross-port localhost requests need. /api/internal still needs INTERNAL_API_KEY.
const BACKEND_ORIGIN = process.env.DEV_BACKEND_ORIGIN ?? "http://localhost:4000";
const AI_ORIGIN = process.env.DEV_AI_ORIGIN ?? "http://localhost:8000";

const nextConfig: NextConfig = {
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${BACKEND_ORIGIN}/api/:path*` },
      { source: "/lessons", destination: `${AI_ORIGIN}/lessons` },
      { source: "/lessons/:path*", destination: `${AI_ORIGIN}/lessons/:path*` },
    ];
  },
  /* config options here */
  experimental: {
    agentFeedback: true,
    // Lesson analysis can take minutes; the dev proxy would otherwise cut it off after 30 s.
    proxyTimeout: 600_000,
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
