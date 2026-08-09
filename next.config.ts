import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Hide the on-screen "Rendering…" / route indicator in development
  devIndicators: false,
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default nextConfig;
