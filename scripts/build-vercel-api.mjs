import { build } from "esbuild";

await build({
  entryPoints: ["src/server/api.ts"],
  outfile: "api/_api.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  packages: "external",
  sourcemap: false,
});

console.log("Built Vercel serverless API bundle: api/_api.mjs");
