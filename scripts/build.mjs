import { createHash } from "node:crypto";
import { copyFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
    workbench: join(root, "src/workbench.ts"),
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

const hash = (file) =>
  createHash("sha256").update(readFileSync(join(outDir, file))).digest("hex").slice(0, 12);
const index = readFileSync(join(root, "index.html"), "utf8")
  .replace("./workbench.css", `./workbench.css?v=${hash("workbench.css")}`)
  .replace("./workbench.js", `./workbench.js?v=${hash("workbench.js")}`);
writeFileSync(join(outDir, "index.html"), index);
copyFileSync(join(root, "icon.svg"), join(outDir, "icon.svg"));
const pdfjsDir = dirname(require.resolve("pdfjs-dist/package.json"));
for (const assets of ["cmaps", "standard_fonts", "wasm"]) {
  cpSync(join(pdfjsDir, assets), join(outDir, "pdfjs", assets), {
    recursive: true,
  });
}
console.log(`akho-code-editor built to ${outDir}`);
