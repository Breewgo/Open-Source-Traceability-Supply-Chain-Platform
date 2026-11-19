import type { NextConfig } from "next";
import { withSerwist } from "@serwist/turbopack";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,
  experimental: {
    // The GitHub Actions runner can deny signals sent to build child processes.
    workerThreads: process.env.GITHUB_ACTIONS === "true",
  },
    compiler: {
        define: {
            __DEV__: false,
            "process.env.EXPO_OS": "web",
        },
    },
    transpilePackages: [
        "expo",
        "expo-camera",
        "expo-modules-core",
        "react-native",
        "react-native-web",
    ],
  allowedDevOrigins: ["192.168.1.118", "localhost"],
    turbopack: {
        resolveAlias: {
            "react-native": "react-native-web",
        },
        rules: {
            "*.css": {
                loaders: ["@tailwindcss/turbopack"],
                as: "*.css",
            },
        },
        resolveExtensions: [
            ".web.tsx",
            ".web.ts",
            ".web.jsx",
            ".web.js",
            ".tsx",
            ".ts",
            ".jsx",
            ".js",
            ".mjs",
            ".json",
            ".node",
        ],
    },
};

export default withSerwist(nextConfig);
