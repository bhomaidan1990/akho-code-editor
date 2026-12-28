import { copyFileSync, cpSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import esbuild from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "dist");
const require = createRequire(join(root, "package.json"));

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

await esbuild.build({
  entryPoints: {
    workbench: join(root, "workbench.ts"),
    "editor.worker": require.resolve("monaco-editor/editor/editor.worker.js"),
    "json.worker":
      require.resolve("monaco-editor/languages/features/json/json.worker.js"),
    "css.worker":
      require.resolve("monaco-editor/languages/features/css/css.worker.js"),
    "html.worker":
      require.resolve("monaco-editor/languages/features/html/html.worker.js"),
    "ts.worker":
      require.resolve("monaco-editor/languages/features/typescript/ts.worker.js"),
    "pdf.worker": require.resolve("pdfjs-dist/build/pdf.worker.mjs"),
  },
  outdir: outDir,
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "chrome140",
  loader: { ".ttf": "file", ".woff2": "file" },
  minify: true,
  logLevel: "warning",
});

copyFileSync(join(root, "index.html"), join(outDir, "index.html"));
copyFileSync(join(root, "icon.svg"), join(outDir, "icon.svg"));
const pdfjsDir = dirname(require.resolve("pdfjs-dist/package.json"));
for (const assets of ["cmaps", "standard_fonts", "wasm"]) {
  cpSync(join(pdfjsDir, assets), join(outDir, "pdfjs", assets), {
    recursive: true,
  });
}
console.log(`akho-code-editor built to ${outDir}`);
