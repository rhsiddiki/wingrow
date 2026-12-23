import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ['better-sqlite3'],
  allowedDevOrigins: ['119.148.100.106', '172.30.0.253'],
  experimental: {
    turbopackFileSystemCacheForDev: false,
    agentUpgrade: 'security',
  },
};

export default nextConfig;
