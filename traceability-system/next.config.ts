import type { NextConfig } from "next";
import { withSerwist } from "@serwist/turbopack";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,
    experimental: { workerThreads: process.env.CI === "true", cpus: 2 },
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
  allowedDevOrigins: ["192.168.1.118", "localhost", '10.34.55.227'],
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
