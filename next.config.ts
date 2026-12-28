import type { NextConfig } from "next";

// Le service worker public/sw.js est autonome et inscrit explicitement.
// Ne pas générer avec next-pwa un précache de chemins de build éphémères.
const nextConfig: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ["ws"],
  async headers() {
    return [{
      source: "/sw.js",
      headers: [
        { key: "Cache-Control", value: "no-store, max-age=0, must-revalidate" },
        { key: "Service-Worker-Allowed", value: "/" },
      ],
    }];
  },
};

export default nextConfig;
