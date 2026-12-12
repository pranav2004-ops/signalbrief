import type { NextConfig } from "next";
import { withEve } from "eve/next";

const nextConfig: NextConfig = {
  webpack: (config, { isServer }) => {
    config.resolve.extensionAlias = {
      ...(config.resolve.extensionAlias ?? {}),
      ".js": [".ts", ".tsx", ".js"],
    };
    if (isServer) {
      config.externals = [...(Array.isArray(config.externals) ? config.externals : []), "jsdom", "node:sqlite"];
    }
    return config;
  },
};

export default withEve(nextConfig);
