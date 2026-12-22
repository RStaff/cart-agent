import path from "path";
import { fileURLToPath } from "url";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const staffordosRoot = path.resolve(currentDir, "../..");

/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir: process.env.STAFFORDOS_BLUEPRINT_PRODUCTION_OPERATOR_ENABLED === "1" ? ".next-blueprint-production" : ".next",
  reactStrictMode: true,
  logging: {
    incomingRequests: {
      ignore: [/^\/api\/operator\/auth(?:\/|$)/],
    },
  },
  experimental: {
    externalDir: true,
  },
  turbopack: {
    root: staffordosRoot,
  },
};

export default nextConfig;
