import { build } from "esbuild";

await build({
  entryPoints: ["packages/vscode/src/extension.ts"],
  outfile: "packages/vscode/dist/extension.cjs",
  bundle: true,
  external: ["vscode"],
  format: "cjs",
  platform: "node",
  target: "node24",
  sourcemap: true,
  logLevel: "warning",
});

console.log("VS Code extension bundle is ready.");
