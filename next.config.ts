import type { NextConfig } from "next";

// ⚠️ utiliser require ici
const withPWA = require("next-pwa")({
  dest: "public",
  register: true,
  skipWaiting: true,
  customWorkerDir: "worker",
  disable: process.env.NODE_ENV === "development",
});

const nextConfig: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ['ws'],
};

export default withPWA(nextConfig);
