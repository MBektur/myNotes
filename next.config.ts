import type { NextConfig } from "next";
import { execSync } from "node:child_process";
import pkg from "./package.json" with { type: "json" };

// Version: package.json "major.minor" + git commit count => 0.1.<count> (every commit bumps it).
// Order: APP_VERSION env override -> git -> package.json version (git yoq bolsa, mes. deploy).
function git(cmd: string): string | undefined {
  try {
    return execSync(`git ${cmd}`, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim() || undefined;
  } catch {
    return undefined;
  }
}
function resolveVersion(): string {
  if (process.env.APP_VERSION) return process.env.APP_VERSION;
  const count = git("rev-list --count HEAD");
  if (!count) return pkg.version;
  const [major, minor] = pkg.version.split(".");
  return `${major}.${minor}.${count}`;
}
const sha = process.env.RAILWAY_GIT_COMMIT_SHA?.slice(0, 7) ?? process.env.SOURCE_COMMIT?.slice(0, 7) ?? git("rev-parse --short HEAD") ?? "";

const nextConfig: NextConfig = {
  output: "standalone",
  env: { NEXT_PUBLIC_APP_VERSION: resolveVersion(), NEXT_PUBLIC_APP_COMMIT: sha },
  // Clickjacking: bashqa saytlar iframe'ge alalmaydu. Öz sahipimiz (PDF körüsh) ochuq; OAuth izin ekrani héch yerde.
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
        { key: "X-Frame-Options", value: "SAMEORIGIN" },
      ],
    },
    {
      source: "/oauth/:path*",
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Frame-Options", value: "DENY" },
      ],
    },
  ],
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
