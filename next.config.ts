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
    }, {
      source: "/shortcuts/HPlus-Multi-Agendas.shortcut",
      headers: [
        { key: "Content-Type", value: "application/octet-stream" },
        { key: "Content-Disposition", value: 'attachment; filename="HPlus-Multi-Agendas.shortcut"' },
        { key: "Cache-Control", value: "no-store, max-age=0, must-revalidate" },
        { key: "X-Content-Type-Options", value: "nosniff" },
      ],
    }];
  },
};

export default nextConfig;
